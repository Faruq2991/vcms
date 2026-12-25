"""Plans, subscriptions and the platform manager's endpoints."""
import json
from datetime import datetime, timedelta, timezone

from app.database import SessionLocal
from app.models.organisation import Organisation
from tests.conftest import invite_and_join, signup, shipment_payload


def admin_headers(client):
    r = client.post("/api/auth/login", json={"email": "root@platform.example.com", "password": "platform-admin-password-1"})
    return {"Authorization": "Bearer " + r.json()["access_token"]}


def plan(client, admin, name):
    return next(p for p in client.get("/api/platform/plans", headers=admin).json() if p["name"] == name)


def publish(client, admin, name, **changes):
    p = plan(client, admin, name)
    body = {k: p[k] for k in ("name", "description", "price_ngn", "seat_limit", "features")} | {"is_published": True} | changes
    r = client.put(f"/api/platform/plans/{p['id']}", json=body, headers=admin)
    assert r.status_code == 200, r.text
    return p["id"]


def org_id(client, h):
    return client.get("/api/auth/me", headers=h).json()["organisation"]["id"]


def set_dates(oid, **dates):
    with SessionLocal() as db:
        org = db.get(Organisation, oid)
        for k, v in dates.items():
            setattr(org, k, v)
        db.commit()


def days_from_now(iso):
    d = datetime.fromisoformat(iso)
    d = d if d.tzinfo else d.replace(tzinfo=timezone.utc)
    return (d - datetime.now(timezone.utc)).total_seconds() / 86400


def test_platform_endpoints_reject_customers_and_anonymous(client):
    owner = signup(client, "o@a.example.com")
    oid = org_id(client, owner)
    calls = [("get", "/overview"), ("get", "/organisations"), ("get", f"/organisations/{oid}"),
             ("patch", f"/organisations/{oid}"), ("post", f"/organisations/{oid}/extend-trial"),
             ("post", f"/organisations/{oid}/payments"), ("post", f"/organisations/{oid}/payments/1/void"),
             ("post", "/requests/1/dismiss"), ("get", "/plans"), ("post", "/plans"), ("put", "/plans/1"),
             ("get", "/settings"), ("put", "/settings")]
    for method, path in calls:
        kw = {} if method == "get" else {"json": {}}
        assert getattr(client, method)("/api/platform" + path, headers=owner, **kw).status_code == 403, path
        assert getattr(client, method)("/api/platform" + path, **kw).status_code == 401, path


def test_starter_plans_hidden_until_published(client):
    owner, admin = signup(client, "o@a.example.com"), admin_headers(client)
    assert client.get("/api/billing", headers=owner).json()["plans"] == []
    solo = plan(client, admin, "Solo")["id"]
    assert client.post("/api/billing/requests", json={"plan_id": solo}, headers=owner).status_code == 404
    publish(client, admin, "Team")
    assert [p["name"] for p in client.get("/api/billing", headers=owner).json()["plans"]] == ["Team"]


def test_request_payment_and_seats(client):
    owner, admin = signup(client, "o@a.example.com"), admin_headers(client)
    oid, biz = org_id(client, owner), publish(client, admin, "Business")
    r = client.post("/api/billing/requests", json={"plan_id": biz, "months": 3, "note": "Need more desks"}, headers=owner)
    assert r.status_code == 201
    client.post("/api/billing/requests", json={"plan_id": biz, "months": 1}, headers=owner)
    reqs = client.get("/api/platform/overview", headers=admin).json()["requests"]
    assert len(reqs) == 1 and reqs[0]["months"] == 1  # the second replaced the first

    d = client.post(f"/api/platform/organisations/{oid}/payments", headers=admin,
                    json={"plan_id": biz, "months": 1, "amount_ngn": "90000", "reference": "TRF-1"}).json()
    assert d["status"] == "active" and d["total_seats"] == 20 and d["open_request"] is None
    assert 57 < days_from_now(d["paid_until"]) < 62  # the 30 trial days are kept, then one month
    me = client.get("/api/auth/me", headers=owner).json()["organisation"]
    assert me["status"] == "active" and me["plan_name"] == "Business"
    over = client.get("/api/platform/overview", headers=admin).json()
    assert over["recurring_ngn"] == 90000 and over["trend"][-1]["revenue"] == 90000 and over["counts"]["active"] == 1


def test_void_only_latest_and_restores_previous(client):
    owner, admin = signup(client, "o@a.example.com"), admin_headers(client)
    oid, team, biz = org_id(client, owner), publish(client, admin, "Team"), publish(client, admin, "Business")
    url = f"/api/platform/organisations/{oid}/payments"
    first = client.post(url, headers=admin, json={"plan_id": team, "months": 1, "amount_ngn": "35000"}).json()
    second = client.post(url, headers=admin, json={"plan_id": biz, "months": 1, "amount_ngn": "90000"}).json()
    ids = [p["id"] for p in second["payments"]]
    assert client.post(f"{url}/{ids[1]}/void", headers=admin).status_code == 400
    d = client.post(f"{url}/{ids[0]}/void", headers=admin).json()
    assert d["plan_name"] == "Team" and d["paid_until"] == first["paid_until"]
    d = client.post(f"{url}/{ids[1]}/void", headers=admin).json()
    assert d["status"] == "trial" and d["paid_until"] is None and d["plan_name"] == "Free trial"
    assert client.get("/api/platform/overview", headers=admin).json()["trend"][-1]["revenue"] == 0
    assert client.get("/api/billing", headers=owner).json()["payments"] == []


def test_status_and_trial_extension(client):
    owner, admin = signup(client, "o@a.example.com"), admin_headers(client)
    oid, past = org_id(client, owner), datetime.now(timezone.utc) - timedelta(days=5)
    status = lambda: client.get(f"/api/platform/organisations/{oid}", headers=admin).json()["status"]
    assert status() == "trial"
    set_dates(oid, trial_ends_at=past)
    assert status() == "trial_ended"
    d = client.post(f"/api/platform/organisations/{oid}/extend-trial", json={"days": 14}, headers=admin).json()
    assert d["status"] == "trial" and 13.9 < days_from_now(d["trial_ends_at"]) < 14.1
    set_dates(oid, trial_ends_at=past, paid_until=past)
    assert status() == "overdue"
    set_dates(oid, paid_until=datetime.now(timezone.utc) + timedelta(days=5))
    assert client.post(f"/api/platform/organisations/{oid}/extend-trial", json={"days": 14}, headers=admin).status_code == 400


def test_extra_seats_and_plan_change_apply_everywhere(client):
    solo, admin = signup(client, "solo@a.example.com", "individual"), admin_headers(client)
    oid = org_id(client, solo)
    assert client.post("/api/team/invites", json={"email": "x@a.example.com", "role": "staff"}, headers=solo).status_code == 402
    client.patch(f"/api/platform/organisations/{oid}", json={"extra_seats": 1}, headers=admin)
    invite_and_join(client, solo, "x@a.example.com", "staff")
    team = publish(client, admin, "Team")
    client.patch(f"/api/platform/organisations/{oid}", json={"plan_id": team}, headers=admin)
    assert client.get("/api/auth/me", headers=solo).json()["organisation"]["total_seats"] == 6
    publish(client, admin, "Team", seat_limit=8)
    assert client.get("/api/auth/me", headers=solo).json()["organisation"]["total_seats"] == 9


def test_platform_sees_counts_not_customer_records(client):
    owner, admin = signup(client, "o@a.example.com"), admin_headers(client)
    client.post("/api/shipments", json=shipment_payload() | {"client_name": "Secret Client"}, headers=owner)
    oid = org_id(client, owner)
    detail = client.get(f"/api/platform/organisations/{oid}", headers=admin).json()
    assert detail["shipments_total"] == 1
    everything = json.dumps([detail, client.get("/api/platform/overview", headers=admin).json(),
                             client.get("/api/platform/organisations", headers=admin).json()])
    assert "Secret Client" not in everything and "1HGCM82633A004352" not in everything


def test_actions_are_recorded(client):
    owner, admin = signup(client, "o@a.example.com"), admin_headers(client)
    url = f"/api/platform/organisations/{org_id(client, owner)}"
    client.patch(url, json={"is_active": False}, headers=admin)
    client.patch(url, json={"is_active": True}, headers=admin)
    client.post(url + "/extend-trial", json={"days": 7}, headers=admin)
    actions = [h["action"] for h in client.get(url, headers=admin).json()["history"]]
    assert actions == ["platform.trial_extended", "platform.reactivated", "platform.suspended"]


def test_billing_is_owner_only_and_private(client):
    a, b, admin = signup(client, "o@a.example.com"), signup(client, "o@b.example.com", name="B"), admin_headers(client)
    staff = invite_and_join(client, a, "s@a.example.com", "staff")
    team = publish(client, admin, "Team")
    assert client.get("/api/billing", headers=staff).status_code == 403
    assert client.post("/api/billing/requests", json={"plan_id": team}, headers=staff).status_code == 403
    rid = client.post("/api/billing/requests", json={"plan_id": team}, headers=a).json()["id"]
    assert client.get("/api/billing", headers=b).json()["open_request"] is None
    assert client.delete(f"/api/billing/requests/{rid}", headers=b).status_code == 404
    assert client.delete(f"/api/billing/requests/{rid}", headers=a).status_code == 204


def test_bad_plan_and_payment_values_rejected(client):
    owner, admin = signup(client, "o@a.example.com"), admin_headers(client)
    oid = org_id(client, owner)
    base = {"name": "X", "price_ngn": 1, "seat_limit": 1}
    for bad in ({"price_ngn": -1}, {"seat_limit": 0}, {"name": "  "}):
        assert client.post("/api/platform/plans", json=base | bad, headers=admin).status_code == 422
    assert client.post("/api/platform/plans", json=base | {"name": "Solo"}, headers=admin).status_code == 409
    for bad in ({"amount_ngn": 0}, {"months": 0}, {"plan_id": 999}):
        r = client.post(f"/api/platform/organisations/{oid}/payments", headers=admin,
                        json={"plan_id": 1, "months": 1, "amount_ngn": 5} | bad)
        assert r.status_code in (404, 422), bad


def test_account_is_view_only_once_time_runs_out(client):
    owner, admin = signup(client, "o@a.example.com"), admin_headers(client)
    staff = invite_and_join(client, owner, "s@a.example.com", "staff")
    oid, past = org_id(client, owner), datetime.now(timezone.utc) - timedelta(days=1)
    pdf = lambda: {"file": ("x.pdf", b"%PDF-1.4 x", "application/pdf")}
    sid = client.get("/api/auth/me", headers=staff).json()["id"]
    vid = client.post("/api/shipments", json=shipment_payload(assigned_to_id=sid), headers=owner).json()["id"]
    v = f"/api/shipments/{vid}"
    did = client.post(v + "/documents", headers=owner, data={"doc_type": "other"}, files=pdf()).json()["id"]
    invite = client.post("/api/team/invites", json={"email": "p@a.example.com", "role": "staff"}, headers=owner).json()["id"]
    sid = client.get("/api/auth/me", headers=staff).json()["id"]

    def writes():
        return [
            client.post("/api/shipments", json=shipment_payload("2HGCM82633A004352"), headers=staff),
            client.patch(v, json={"notes": "x"}, headers=staff),
            client.post(v + "/stage", json={"stage": "duty_paid"}, headers=staff),
            client.post(v + "/documents", headers=staff, data={"doc_type": "other"}, files=pdf()),
            client.patch(v + "/financials", json={"customs_duty": "5"}, headers=owner),
            client.post(v + "/financials/payments", json={"amount": "5"}, headers=owner),
            client.post("/api/team/invites", json={"email": "n@a.example.com", "role": "staff"}, headers=owner),
        ]

    for dates in ({"trial_ends_at": past}, {"trial_ends_at": past, "paid_until": past}):
        set_dates(oid, **dates)
        assert [r.status_code for r in writes()] == [402] * 7
        assert client.delete(v, headers=owner).status_code == 402
        assert client.delete(f"{v}/documents/{did}", headers=owner).status_code == 402
        for path in ("/api/shipments", v, v + "/documents", f"{v}/documents/{did}/download", v + "/financials", "/api/dashboard"):
            assert client.get(path, headers=staff).status_code == 200, path
    assert client.get("/api/auth/me", headers=staff).json()["organisation"]["is_read_only"] is True

    # Still allowed: paying us, and removing access
    team = publish(client, admin, "Team")
    assert client.post("/api/billing/requests", json={"plan_id": team}, headers=owner).status_code == 201
    assert client.delete(f"/api/team/invites/{invite}", headers=owner).status_code == 204
    assert client.patch(f"/api/team/members/{sid}", json={"is_active": False}, headers=owner).status_code == 200
    assert client.patch(f"/api/team/members/{sid}", json={"is_active": True}, headers=owner).status_code == 402

    # A payment opens it up again at once
    client.post(f"/api/platform/organisations/{oid}/payments", headers=admin, json={"plan_id": team, "months": 1, "amount_ngn": 1})
    assert client.patch(f"/api/team/members/{sid}", json={"is_active": True}, headers=owner).status_code == 200
    client.put(v + "/assignee", json={"user_id": sid}, headers=owner)  # disabling them had freed the job
    assert [r.status_code for r in writes()] == [201, 200, 200, 201, 200, 201, 201]
