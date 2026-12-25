"""Stages from PAAR to pickup, history, and the stuck flag."""
from datetime import date, datetime, timedelta, timezone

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


def test_container_starts_at_paar_and_vehicle_at_arrival(client):
    h = signup(client, "o@a.example.com")
    assert create(client, h, **BOX, paar_number="PAAR-1")["paar_number"] == "PAAR-1"
    car = create(client, h, paar_number="PAAR-2")
    assert car["stage"] == "arrived" and car["paar_number"] is None
    assert client.get("/api/shipments", params={"stage": "paar_applied"}, headers=h).json()[0]["title"] == "Container MSCU1234566"


def test_paar_never_applies_to_vehicles_on_their_own(client):
    h = signup(client, "o@a.example.com")
    for stage in ("paar_applied", "paar_approved"):
        assert client.post("/api/shipments", json=shipment_payload(stage=stage), headers=h).status_code == 422
    car = create(client, h)
    assert move(client, h, car, "paar_applied", reason="x").status_code == 422
    # ... and a container can't be swapped for a car while at a PAAR stage
    box = create(client, h, **BOX)
    swap = {"containers": [], "vehicles": [{"vin": "2HGCM82633A004353", "make": "A", "model": "B", "year": 2020}]}
    assert client.patch(f"/api/shipments/{box['id']}", json=swap, headers=h).status_code == 422
    move(client, h, box, "arrived")
    assert client.patch(f"/api/shipments/{box['id']}", json=swap, headers=h).status_code == 200


def test_full_journey_is_recorded(client):
    h = signup(client, "o@a.example.com")
    staff = invite_and_join(client, h, "s@a.example.com", "staff")
    s = create(client, staff, **BOX)
    order = ["paar_approved", "arrived", "duty_paid", "examination", "released", "picked_up"]
    for stage in order:
        assert move(client, staff, s, stage).json()["stage"] == stage
    history = client.get(f"/api/shipments/{s['id']}", headers=h).json()["history"]
    assert [x["to_stage"] for x in reversed(history)] == ["paar_applied"] + order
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


def test_finished_and_waiting_for_ship_are_not_stuck(client):
    h = signup(client, "o@a.example.com")
    done = create(client, h, stage="picked_up")
    box = create(client, h, **BOX, stage="paar_approved", arrival_date=str(date.today() + timedelta(days=10)))
    age(done["id"], days=9)
    age(box["id"], days=9)
    assert stuck_ids(client, h) == []
    client.patch(f"/api/shipments/{box['id']}", json={"arrival_date": str(date.today() - timedelta(days=3))}, headers=h)
    assert stuck_ids(client, h) == [box["id"]]  # the ship was due days ago
