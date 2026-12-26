"""Issues, the demurrage clock, missing documents and the dashboard's order."""
from datetime import datetime, timedelta, timezone

from app.core import dates
from app.database import SessionLocal
from app.models.shipment import Shipment
from tests.conftest import invite_and_join, signup, shipment_payload

PDF = {"file": ("a.pdf", b"%PDF-1.4 x", "application/pdf")}


def box(number="MSCU1234566", **extra):
    return {"vehicles": [], "containers": [{"number": number, "cargo_description": "Tyres", **extra}]}


def create(client, h, vin="1HGCM82633A004352", **changes):
    r = client.post("/api/shipments", json=shipment_payload(vin, **changes), headers=h)
    assert r.status_code == 201, r.text
    return r.json()


def get(client, h, s):
    return client.get(f"/api/shipments/{s['id']}", headers=h).json()


def uid(client, h):
    return client.get("/api/auth/me", headers=h).json()["id"]


def day(offset):
    return str(dates.today() + timedelta(days=offset))


def move(client, h, s, stage, **kw):
    return client.post(f"/api/shipments/{s['id']}/stage", json={"stage": stage, **kw}, headers=h)


def age(sid, **delta):
    with SessionLocal() as db:
        db.get(Shipment, sid).stage_changed_at = datetime.now(timezone.utc) - timedelta(**delta)
        db.commit()


# --- Issues ---

def test_several_issues_open_close_reopen(client):
    h = signup(client, "o@a.example.com")
    s = create(client, h)
    url = f"/api/shipments/{s['id']}/issues"
    since = (datetime.now(timezone.utc) - timedelta(days=4)).isoformat()
    a = client.post(url, json={"type": "officer_assignment", "opened_at": since}, headers=h).json()
    client.post(url, json={"type": "customs_query", "notes": "Asked for proof of value"}, headers=h)
    assert [i["type"] for i in get(client, h, s)["open_issues"]] == ["officer_assignment", "customs_query"]
    assert client.get("/api/shipments", params={"issues": True}, headers=h).json()[0]["id"] == s["id"]
    assert client.post(f"{url}/{a['id']}/close", json={"resolution": "  "}, headers=h).status_code == 422
    r = client.post(f"{url}/{a['id']}/close", json={"resolution": "Officer assigned"}, headers=h).json()
    assert r["closed_by_name"] == "Test o@a.example.com" and r["resolution"] == "Officer assigned"
    assert client.post(f"{url}/{a['id']}/close", json={"resolution": "x"}, headers=h).status_code == 409
    assert client.patch(f"{url}/{a['id']}", json={"notes": "x"}, headers=h).status_code == 409
    assert [i["type"] for i in client.get(url, headers=h).json()] == ["customs_query", "officer_assignment"]  # open first
    assert client.post(f"{url}/{a['id']}/reopen", headers=h).json()["closed_at"] is None
    assert len(get(client, h, s)["open_issues"]) == 2


def test_issue_input_checked(client):
    h = signup(client, "o@a.example.com")
    url = f"/api/shipments/{create(client, h)['id']}/issues"
    future = (datetime.now(timezone.utc) + timedelta(hours=2)).isoformat()
    for bad in ({}, {"type": "nope"}, {"type": "other", "opened_at": future}, {"type": "other", "opened_at": "2026-12-01T10:00:00"}, {"type": "other", "handler_id": 999}):
        assert client.post(url, json=bad, headers=h).status_code == 422, bad


def test_open_issues_block_pickup(client):
    h = signup(client, "o@a.example.com")
    s = create(client, h, stage="released")
    i = client.post(f"/api/shipments/{s['id']}/issues", json={"type": "other"}, headers=h).json()
    assert move(client, h, s, "picked_up").status_code == 409
    client.post(f"/api/shipments/{s['id']}/issues/{i['id']}/close", json={"resolution": "Done"}, headers=h)
    assert move(client, h, s, "picked_up").status_code == 200
    assert client.post(f"/api/shipments/{s['id']}/issues", json={"type": "other"}, headers=h).status_code == 409
    assert client.post(f"/api/shipments/{s['id']}/issues/{i['id']}/reopen", headers=h).status_code == 409


def test_issues_follow_the_visibility_rule(client):
    owner = signup(client, "o@a.example.com")
    s1, s2 = invite_and_join(client, owner, "s1@a.example.com", "staff"), invite_and_join(client, owner, "s2@a.example.com", "staff")
    other = signup(client, "o@b.example.com", name="B")
    s = create(client, owner, assigned_to_id=uid(client, s1))
    url = f"/api/shipments/{s['id']}/issues"
    i = client.post(url, json={"type": "other", "handler_id": uid(client, s1)}, headers=s1).json()
    for h in (s2, other):
        assert client.get(url, headers=h).status_code == 404
        assert client.post(url, json={"type": "other"}, headers=h).status_code == 404
        assert client.patch(f"{url}/{i['id']}", json={"notes": "x"}, headers=h).status_code == 404
        assert client.post(f"{url}/{i['id']}/close", json={"resolution": "x"}, headers=h).status_code == 404
        assert client.post(f"{url}/{i['id']}/reopen", headers=h).status_code == 404
    # an issue can't be reached through a different shipment
    mine = create(client, s2, "2HGCM82633A004353")
    assert client.patch(f"/api/shipments/{mine['id']}/issues/{i['id']}", json={"notes": "x"}, headers=s2).status_code == 404
    # nor given to someone who can't open the shipment
    for h in (s2, other):
        assert client.patch(f"{url}/{i['id']}", json={"handler_id": uid(client, h)}, headers=owner).status_code == 422


def test_open_issues_move_with_the_job(client):
    owner = signup(client, "o@a.example.com")
    s1, s2 = invite_and_join(client, owner, "s1@a.example.com", "staff"), invite_and_join(client, owner, "s2@a.example.com", "staff")
    s = create(client, owner, assigned_to_id=uid(client, s1))
    url = f"/api/shipments/{s['id']}/issues"
    client.post(url, json={"type": "other", "handler_id": uid(client, s1)}, headers=owner)
    client.post(url, json={"type": "customs_query", "handler_id": uid(client, owner)}, headers=owner)
    client.put(f"/api/shipments/{s['id']}/assignee", json={"user_id": uid(client, s2)}, headers=owner)
    assert [i["handler_id"] for i in client.get(url, headers=owner).json()] == [uid(client, s2), uid(client, owner)]
    client.patch(f"/api/team/members/{uid(client, s2)}", json={"is_active": False}, headers=owner)
    assert [i["handler_id"] for i in client.get(url, headers=owner).json()] == [None, uid(client, owner)]


def test_documents_can_belong_to_an_issue(client):
    h = signup(client, "o@a.example.com")
    a, b = create(client, h), create(client, h, "2HGCM82633A004353")
    i = client.post(f"/api/shipments/{a['id']}/issues", json={"type": "document_rejected"}, headers=h).json()
    up = lambda s: client.post(f"/api/shipments/{s['id']}/documents", headers=h, data={"doc_type": "other", "issue_id": i["id"]}, files=PDF)
    assert up(a).status_code == 201 and up(b).status_code == 404
    assert len(client.get(f"/api/shipments/{a['id']}/issues", headers=h).json()[0]["documents"]) == 1


# --- Demurrage ---

def test_clock_counts_the_first_day_and_the_last_day(client):
    h = signup(client, "o@a.example.com")
    s = create(client, h, **box(free_days=7, free_days_start=day(0)))
    c = s["containers"][0]
    assert c["last_free_day"] == day(6) and c["days_left"] == 6 and s["demurrage"] == "ok"
    for start, left, state in ((-3, 3, "soon"), (-6, 0, "soon"), (-7, -1, "over"), (-10, -4, "over")):
        r = client.patch(f"/api/shipments/{s['id']}", json={"containers": box(free_days=7, free_days_start=day(start))["containers"]}, headers=h).json()
        assert (r["days_left"], r["demurrage"]) == (left, state)


def test_clock_uses_the_worst_container_and_stops_at_pickup(client):
    h = signup(client, "o@a.example.com")
    boxes = box(free_days=5, free_days_start=day(-1))["containers"] + box("CSQU3054383", free_days=5, free_days_start=day(-9))["containers"]
    s = create(client, h, vehicles=[], containers=boxes, stage="released")
    assert s["days_left"] == -5 and s["demurrage"] == "over"
    move(client, h, s, "picked_up")
    age(s["id"], days=3)  # picked up three days ago: two days over, and no longer counting
    r = get(client, h, s)
    assert r["demurrage"] is None and r["containers"][1]["days_left"] == -2


def test_clock_needs_both_values(client):
    h = signup(client, "o@a.example.com")
    for bad in ({"free_days": 5}, {"free_days_start": day(0)}, {"free_days": -1, "free_days_start": day(0)}):
        assert client.post("/api/shipments", json=shipment_payload(**box(**bad)), headers=h).status_code == 422
    assert create(client, h, **box(free_days="", free_days_start=""))["demurrage"] is None


def test_edit_keeps_the_clock(client):
    h = signup(client, "o@a.example.com")
    s = create(client, h, **box(free_days=7, free_days_start=day(0)))
    assert client.patch(f"/api/shipments/{s['id']}", json={"notes": "x"}, headers=h).json()["days_left"] == 6


# --- Missing documents ---

def test_missing_documents_depend_on_stage_and_contents(client):
    h = signup(client, "o@a.example.com")
    car, b = create(client, h), create(client, h, **box())
    assert car["missing_documents"] == ["bill_of_lading"]
    assert b["missing_documents"] == ["bill_of_lading", "form_m", "commercial_invoice"]
    paar = lambda status: client.post(f"/api/shipments/{b['id']}/paar", json={"status": status}, headers=h).json()["missing_documents"]
    assert "paar" not in paar("applied") and "paar" in paar("approved")
    r = move(client, h, car, "duty_paid").json()
    assert r["missing_documents"] == ["bill_of_lading", "duty_receipt"]  # never a PAAR for a vehicle
    for t in ("bill_of_lading", "duty_receipt"):
        client.post(f"/api/shipments/{car['id']}/documents", headers=h, data={"doc_type": t}, files=PDF)
    assert get(client, h, car)["missing_documents"] == []
    assert move(client, h, car, "picked_up").json()["missing_documents"] == []


# --- Dashboard ---

def test_dashboard_puts_demurrage_then_time_stuck_first(client):
    h = signup(client, "o@a.example.com")
    fine = create(client, h)
    stuck2 = create(client, h, "2HGCM82633A004353")
    stuck5 = create(client, h, "3HGCM82633A004354")
    soon = create(client, h, **box(free_days=5, free_days_start=day(-3)))
    over = create(client, h, **box("CSQU3054383", free_days=5, free_days_start=day(-8)))
    issue = create(client, h, "4HGCM82633A004355")
    client.post(f"/api/shipments/{issue['id']}/issues", json={"type": "customs_query"}, headers=h)
    age(stuck2["id"], days=2)
    age(stuck5["id"], days=5)
    d = client.get("/api/dashboard", headers=h).json()
    assert [s["id"] for s in d["attention"]] == [x["id"] for x in (over, soon, stuck5, stuck2, issue)]
    assert fine["id"] not in [s["id"] for s in d["attention"]] and d["attention_total"] == 5
    assert [c["days_left"] for c in d["containers"]] == [-4, 1]
    assert d["shipments"]["stuck"] == 2 and d["shipments"]["open_issues"] == 1 and d["shipments"]["unassigned"] == 6
    assert d["recent_activity"][0]["action"] == "issue.opened" and d["recent_activity"][0]["title"] == "2019 Toyota Camry"


def test_dashboard_for_staff_covers_only_their_jobs(client):
    owner = signup(client, "o@a.example.com")
    staff = invite_and_join(client, owner, "s@a.example.com", "staff")
    s = create(client, owner, **box(free_days=5, free_days_start=day(-8)))
    client.post(f"/api/shipments/{s['id']}/issues", json={"type": "customs_query"}, headers=owner)
    d = client.get("/api/dashboard", headers=staff).json()
    assert d["attention"] == d["containers"] == d["missing_documents"] == d["recent_activity"] == []
    assert d["shipments"]["unassigned"] is None
    client.put(f"/api/shipments/{s['id']}/assignee", json={"user_id": uid(client, staff)}, headers=owner)
    d = client.get("/api/dashboard", headers=staff).json()
    assert len(d["attention"]) == len(d["containers"]) == 1


def test_view_only_accounts_cannot_change_issues(client):
    from app.models.organisation import Organisation
    h = signup(client, "o@a.example.com")
    s = create(client, h)
    url = f"/api/shipments/{s['id']}/issues"
    i = client.post(url, json={"type": "other"}, headers=h).json()
    with SessionLocal() as db:
        db.query(Organisation).update({"trial_ends_at": datetime.now(timezone.utc) - timedelta(days=1)})
        db.commit()
    assert client.get(url, headers=h).status_code == 200
    assert client.post(url, json={"type": "other"}, headers=h).status_code == 402
    assert client.post(f"{url}/{i['id']}/close", json={"resolution": "x"}, headers=h).status_code == 402
