"""Stages from the ship to pickup, the PAAR beside them, history, and the stuck flag."""
from datetime import datetime, timedelta, timezone

from app.core.dates import today
from app.database import SessionLocal
from app.models.shipment import Shipment
from tests.conftest import invite_and_join, signup, shipment_payload

BOX = {"vehicles": [], "containers": [{"number": "MSCU1234566", "cargo_description": "Tyres"}]}


def create(client, h, **changes):
    r = client.post("/api/shipments", json=shipment_payload(**changes), headers=h)
    assert r.status_code == 201, r.text
    return r.json()


def move(client, h, s, stage, **extra):
    return client.post(f"/api/shipments/{s['id']}/stage", json={"stage": stage, **extra}, headers=h)


def age(sid, **delta):
    with SessionLocal() as db:
        db.get(Shipment, sid).stage_changed_at = datetime.now(timezone.utc) - timedelta(**delta)
        db.commit()


def stuck_ids(client, h):
    rows = client.get("/api/shipments", params={"stuck": True}, headers=h).json()
    assert all(r["is_stuck"] for r in rows)
    everything = client.get("/api/shipments", headers=h).json()
    assert {r["id"] for r in everything if r["is_stuck"]} == {r["id"] for r in rows}  # both rules agree
    assert client.get("/api/dashboard", headers=h).json()["shipments"]["stuck"] == len(rows)
    return [r["id"] for r in rows]


def paar(client, h, s, status, **extra):
    return client.post(f"/api/shipments/{s['id']}/paar", json={"status": status, **extra}, headers=h)


def day(offset):
    return str(today() + timedelta(days=offset))


def test_new_jobs_start_in_transit(client):
    h = signup(client, "o@a.example.com")
    body = {k: v for k, v in shipment_payload(arrival_date=day(9)).items() if k != "stage"}
    car = client.post("/api/shipments", json=body, headers=h).json()
    assert (car["stage"], car["arrival_date"], car["paar_status"], car["is_stuck"]) == ("in_transit", day(9), None, False)
    box = create(client, h, **BOX, stage="in_transit")
    assert box["paar_status"] == "not_applied" and [x["to_stage"] for x in box["history"]] == ["in_transit"]
    assert {r["id"] for r in client.get("/api/shipments", params={"stage": "in_transit"}, headers=h).json()} == {car["id"], box["id"]}
    assert create(client, h, vehicles=[], containers=[{"number": "CSQU3054383", "cargo_description": "x"}], stage="duty_paid")["paar_status"] == "approved"


def test_cargo_that_has_arrived_cannot_arrive_in_the_future(client):
    h = signup(client, "o@a.example.com")
    assert client.post("/api/shipments", json=shipment_payload(arrival_date=day(1)), headers=h).status_code == 422
    s = create(client, h, arrival_date=day(0))
    url = f"/api/shipments/{s['id']}"
    assert client.patch(url, json={"arrival_date": day(1)}, headers=h).status_code == 422
    assert client.patch(url, json={"arrival_date": day(-2)}, headers=h).status_code == 200


def test_arriving_replaces_the_expected_day_with_the_real_one(client):
    h = signup(client, "o@a.example.com")
    s = create(client, h, stage="in_transit", arrival_date=day(5))
    assert move(client, h, s, "arrived", arrival_date=day(1)).status_code == 422
    assert move(client, h, s, "arrived").json()["arrival_date"] == day(0)
    assert move(client, h, s, "duty_paid").json()["arrival_date"] == day(0)
    back = move(client, h, s, "in_transit", reason="Wrong ship").json()
    assert back["arrival_date"] is None
    assert move(client, h, s, "arrived", arrival_date=day(-2)).json()["arrival_date"] == day(-2)


def test_paar_runs_beside_the_journey(client):
    h = signup(client, "o@a.example.com")
    staff = invite_and_join(client, h, "s@a.example.com", "staff")
    s = create(client, staff, **BOX, stage="in_transit", arrival_date=day(6))
    r = paar(client, staff, s, "applied").json()
    assert (r["stage"], r["paar_status"]) == ("in_transit", "applied")
    assert move(client, staff, s, "arrived").json()["paar_status"] == "applied"  # it can land first
    r = paar(client, staff, s, "approved", number=" PAAR-9 ").json()
    assert (r["stage"], r["paar_status"], r["paar_number"]) == ("arrived", "approved", "PAAR-9")
    assert paar(client, staff, s, "applied").status_code == 422
    assert paar(client, staff, s, "applied", reason="Customs withdrew it").json()["paar_status"] == "applied"
    moves = [(x["from_stage"], x["to_stage"], x["by"]) for x in reversed(client.get(f"/api/shipments/{s['id']}", headers=h).json()["history"])]
    assert moves == [(None, "in_transit", "Member"), ("paar_not_applied", "paar_applied", "Member"), ("in_transit", "arrived", "Member"),
                     ("paar_applied", "paar_approved", "Member"), ("paar_approved", "paar_applied", "Member")]
    assert "shipment.paar_changed" in [a["action"] for a in client.get("/api/dashboard", headers=h).json()["recent_activity"]]


def test_no_duty_without_an_approved_paar(client):
    h = signup(client, "o@a.example.com")
    s = create(client, h, **BOX, stage="in_transit")
    assert paar(client, h, s, "approved").status_code == 409  # applied for first
    move(client, h, s, "arrived")  # the ship lands whether or not the PAAR is ready
    for status in ("not_applied", "applied"):
        for stage in ("duty_paid", "examination", "released", "picked_up"):  # and no jumping over it
            r = move(client, h, s, stage)
            assert r.status_code == 409 and "PAAR must be approved" in r.json()["detail"]
        paar(client, h, s, "applied")
    paar(client, h, s, "approved")
    assert move(client, h, s, "duty_paid").status_code == 200
    # once duty is paid the approval can't be taken back
    assert paar(client, h, s, "applied", reason="x").status_code == 409
    move(client, h, s, "arrived", reason="Withdrawn")
    assert paar(client, h, s, "applied", reason="x").status_code == 200


def test_no_way_round_the_paar_rule_when_adding_or_editing(client):
    h = signup(client, "o@a.example.com")
    for status in ("not_applied", "applied"):
        assert client.post("/api/shipments", json=shipment_payload(**BOX, stage="released", paar_status=status), headers=h).status_code == 422
    assert create(client, h, **BOX, stage="released", paar_status="approved")["stage"] == "released"
    car = create(client, h, stage="duty_paid")  # vehicles never need one
    extra = {"vehicles": [], "containers": [{"number": "CSQU3054383", "cargo_description": "x"}]}
    assert client.patch(f"/api/shipments/{car['id']}", json=extra, headers=h).status_code == 422
    move(client, h, car, "arrived", reason="x")
    assert client.patch(f"/api/shipments/{car['id']}", json=extra, headers=h).json()["paar_status"] == "not_applied"
    assert move(client, h, car, "duty_paid").status_code == 409


def test_paar_never_applies_to_vehicles_on_their_own(client):
    h = signup(client, "o@a.example.com")
    assert client.post("/api/shipments", json=shipment_payload(paar_status="applied"), headers=h).status_code == 422
    car = create(client, h, paar_number="PAAR-2")
    assert car["paar_number"] is None and paar(client, h, car, "applied").status_code == 422
    # swapping the container for a car ends its PAAR, and the other way round starts one
    box = create(client, h, **BOX, paar_status="applied", paar_number="PAAR-1")
    swap = {"containers": [], "vehicles": [{"vin": "2HGCM82633A004353", "make": "A", "model": "B", "year": 2020}]}
    r = client.patch(f"/api/shipments/{box['id']}", json=swap, headers=h).json()
    assert r["paar_status"] is None and r["paar_number"] is None
    assert client.patch(f"/api/shipments/{box['id']}", json=BOX, headers=h).json()["paar_status"] == "not_applied"


def test_paar_is_private_to_the_organisation_and_the_assignee(client):
    a, b = signup(client, "o@a.example.com"), signup(client, "o@b.example.com", name="B")
    staff = invite_and_join(client, a, "s@a.example.com", "staff")
    s = create(client, a, **BOX)
    assert paar(client, b, s, "applied").status_code == 404 and paar(client, staff, s, "applied").status_code == 404
    assert client.post(f"/api/shipments/{s['id']}/paar", json={"status": "applied"}).status_code == 401


def test_full_journey_is_recorded(client):
    h = signup(client, "o@a.example.com")
    staff = invite_and_join(client, h, "s@a.example.com", "staff")
    s = create(client, staff, stage="in_transit")
    order = ["arrived", "duty_paid", "examination", "released", "picked_up"]
    for stage in order:
        assert move(client, staff, s, stage).json()["stage"] == stage
    history = client.get(f"/api/shipments/{s['id']}", headers=h).json()["history"]
    assert [x["to_stage"] for x in reversed(history)] == ["in_transit"] + order
    assert history[0]["from_stage"] == "released" and history[0]["by"] == "Member"


def test_moving_back_needs_a_reason(client):
    h = signup(client, "o@a.example.com")
    s = create(client, h, stage="released")
    assert move(client, h, s, "examination").status_code == 422
    assert move(client, h, s, "examination", reason="   ").status_code == 422
    r = move(client, h, s, "examination", reason="Customs recalled it").json()
    assert r["stage"] == "examination" and r["history"][0]["reason"] == "Customs recalled it"
    assert len(move(client, h, s, "examination").json()["history"]) == 2  # staying put adds nothing


def test_stuck_after_24_hours_longest_first(client):
    h = signup(client, "o@a.example.com")
    a, b = create(client, h), create(client, h, **BOX)
    assert stuck_ids(client, h) == []
    age(a["id"], hours=23)
    assert stuck_ids(client, h) == []
    age(a["id"], hours=25)
    age(b["id"], days=3)
    assert stuck_ids(client, h) == [b["id"], a["id"]]
    move(client, h, a, "duty_paid")  # moving restarts the clock
    assert stuck_ids(client, h) == [b["id"]]


def test_finished_and_at_sea_are_not_stuck_but_a_late_ship_is(client):
    h = signup(client, "o@a.example.com")
    done, sea = create(client, h, stage="picked_up"), create(client, h, **BOX, stage="in_transit", arrival_date=day(0))
    for s in (done, sea):
        age(s["id"], days=9)
    assert stuck_ids(client, h) == []  # due today isn't late yet
    client.patch(f"/api/shipments/{sea['id']}", json={"arrival_date": day(-1)}, headers=h)
    assert stuck_ids(client, h) == [sea["id"]]
    landed = create(client, h, vehicles=[{"vin": "3HGCM82633A004354", "make": "A", "model": "B", "year": 2020}])
    age(landed["id"], days=2)
    assert stuck_ids(client, h) == [landed["id"], sea["id"]]  # landed cargo costs money, so it comes first


def test_waiting_a_day_for_a_paar_is_stuck_even_at_sea(client):
    h = signup(client, "o@a.example.com")
    s = create(client, h, **BOX, stage="in_transit", paar_status="applied", arrival_date=day(20))
    assert stuck_ids(client, h) == []
    with SessionLocal() as db:
        db.get(Shipment, s["id"]).paar_changed_at = datetime.now(timezone.utc) - timedelta(hours=25)
        db.commit()
    assert stuck_ids(client, h) == [s["id"]]
    assert client.get(f"/api/shipments/{s['id']}", headers=h).json()["stuck_on"] == ["paar"]
    paar(client, h, s, "approved")
    assert stuck_ids(client, h) == []
