"""Staff see only the jobs assigned to them, everywhere."""
from tests.conftest import car, invite_and_join, signup, shipment_payload

V = [f"1HGCM82633A00{n}" for n in range(4350, 4359)]


def uid(client, h):
    return client.get("/api/auth/me", headers=h).json()["id"]


def team(client):
    owner = signup(client, "o@a.example.com")
    return (owner, invite_and_join(client, owner, "m@a.example.com", "manager"),
            invite_and_join(client, owner, "s1@a.example.com", "staff"), invite_and_join(client, owner, "s2@a.example.com", "staff"))


def create(client, h, vin, **extra):
    r = client.post("/api/shipments", json=shipment_payload(vin, **extra), headers=h)
    assert r.status_code == 201, r.text
    return r.json()


def ids(client, h, **params):
    return {s["id"] for s in client.get("/api/shipments", params=params, headers=h).json()}


def test_staff_cannot_reach_other_jobs_by_any_route(client):
    owner, manager, s1, s2 = team(client)
    job = create(client, owner, V[0], client_name="Hidden Client", terminal="Hidden Yard", assigned_to_id=uid(client, s1))
    url = f"/api/shipments/{job['id']}"
    doc = client.post(url + "/documents", headers=owner, data={"doc_type": "other"}, files={"file": ("a.pdf", b"%PDF-1.4 x", "application/pdf")}).json()["id"]
    client.patch(url + "/financials", json={"customs_duty": 900}, headers=owner)
    client.post(url + "/financials/payments", json={"amount": 300}, headers=owner)

    for h in (owner, manager, s1):
        assert client.get(url, headers=h).status_code == 200
    for method, path, kw in [
        ("get", "", {}), ("patch", "", {"json": {"notes": "x"}}), ("post", "/stage", {"json": {"stage": "released"}}),
        ("get", "/documents", {}), ("get", f"/documents/{doc}/download", {}), ("get", "/financials", {}), ("get", "/financials/payments", {}),
        ("post", "/documents", {"data": {"doc_type": "other"}, "files": {"file": ("a.pdf", b"%PDF-1.4 x", "application/pdf")}}),
    ]:
        assert getattr(client, method)(url + path, headers=s2, **kw).status_code == 404, (method, path)
    assert ids(client, s2) == ids(client, s2, search="Hidden") == ids(client, s2, stuck=True) == ids(client, s2, assigned_to=uid(client, s1)) == set()
    d = client.get("/api/dashboard", headers=s2).json()
    assert d["shipments"]["total"] == 0 and d["financials"] == {"total_billed": 0, "total_paid": 0, "outstanding": 0} and d["recent_activity"] == []
    assert "Hidden Yard" not in client.get("/api/reference/ports", headers=s2).text
    assert client.get("/api/dashboard", headers=s1).json()["financials"]["outstanding"] == 600


def test_staff_keep_the_job_they_add_and_cannot_give_it_away(client):
    owner, _, s1, s2 = team(client)
    job = create(client, s1, V[0], assigned_to_id=uid(client, s2))
    assert job["assigned_to_id"] == uid(client, s1)
    assert client.put(f"/api/shipments/{job['id']}/assignee", json={"user_id": uid(client, s2)}, headers=s1).status_code == 403
    client.patch(f"/api/shipments/{job['id']}", json={"assigned_to_id": uid(client, s2)}, headers=s1)
    assert ids(client, s1) == {job["id"]} and ids(client, s2) == set()


def test_reassigning_moves_access_at_once(client):
    owner, manager, s1, s2 = team(client)
    job = create(client, manager, V[0])
    url = f"/api/shipments/{job['id']}/assignee"
    assert ids(client, manager, assigned_to=0) == {job["id"]} and ids(client, s1) == set()
    assert client.put(url, json={"user_id": uid(client, s1)}, headers=manager).json()["assigned_to_name"] == "Member"
    assert ids(client, s1) == {job["id"]}
    client.put(url, json={"user_id": uid(client, s2)}, headers=manager)
    assert ids(client, s1) == set() and ids(client, s2) == {job["id"]}
    client.put(url, json={"user_id": None}, headers=manager)
    assert ids(client, s2) == set() and ids(client, owner) == {job["id"]}


def test_only_active_members_of_the_same_organisation_can_be_assigned(client):
    owner, _, s1, _ = team(client)
    other = signup(client, "o@b.example.com", name="B")
    job = create(client, owner, V[0])
    url = f"/api/shipments/{job['id']}/assignee"
    assert client.put(url, json={"user_id": uid(client, other)}, headers=owner).status_code == 422
    assert client.post("/api/shipments", json=shipment_payload(V[1], assigned_to_id=uid(client, other)), headers=owner).status_code == 422
    client.put(url, json={"user_id": uid(client, s1)}, headers=owner)
    sid = uid(client, s1)
    client.patch(f"/api/team/members/{sid}", json={"is_active": False}, headers=owner)
    assert ids(client, owner, assigned_to=0) == {job["id"]}  # back in the pile
    assert client.put(url, json={"user_id": sid}, headers=owner).status_code == 422


def test_promotion_and_demotion_change_what_is_visible(client):
    owner, manager, _, _ = team(client)
    job = create(client, owner, V[0])
    member = f"/api/team/members/{uid(client, manager)}"
    assert ids(client, manager) == {job["id"]}
    client.patch(member, json={"role": "staff"}, headers=owner)
    assert ids(client, manager) == set()


def test_team_details_are_for_the_owner(client):
    owner, manager, s1, _ = team(client)
    assert client.get("/api/team/members", headers=manager).status_code == 403
    assert client.get("/api/team/assignees", headers=s1).status_code == 403
    assert set(client.get("/api/team/assignees", headers=manager).json()[0]) == {"id", "full_name", "role"}
