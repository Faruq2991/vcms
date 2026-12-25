from tests.conftest import PW, invite_and_join, signup, shipment_payload

PDF = b"%PDF-1.4 test"


def test_signup_login_me(client):
    signup(client, "a@a.example.com")
    r = client.post("/api/auth/login", json={"email": "A@A.example.com", "password": PW})
    assert r.status_code == 200
    me = client.get("/api/auth/me", headers={"Authorization": "Bearer " + r.json()["access_token"]}).json()
    assert me["role"] == "owner" and me["organisation"]["name"] == "Org"


def test_individual_gets_one_seat_and_cannot_invite(client):
    h = signup(client, "solo@a.example.com", "individual")
    assert client.get("/api/auth/me", headers=h).json()["organisation"]["total_seats"] == 1
    r = client.post("/api/team/invites", json={"email": "x@a.example.com", "role": "staff"}, headers=h)
    assert r.status_code == 402


def test_weak_password_and_duplicate_email_rejected(client):
    r = client.post("/api/auth/signup", json={"full_name": "A", "email": "w@a.example.com", "password": "short", "account_type": "individual"})
    assert r.status_code == 422
    signup(client, "dup@a.example.com")
    r = client.post("/api/auth/signup", json={"full_name": "A", "email": "dup@a.example.com", "password": PW, "account_type": "individual"})
    assert r.status_code == 409


def test_wrong_password_same_error_as_unknown_user(client):
    signup(client, "a@a.example.com")
    r1 = client.post("/api/auth/login", json={"email": "a@a.example.com", "password": "wrong-password-123"})
    r2 = client.post("/api/auth/login", json={"email": "nobody@a.example.com", "password": "wrong-password-123"})
    assert r1.status_code == r2.status_code == 401 and r1.json() == r2.json()


def test_token_types_not_interchangeable(client):
    r = client.post("/api/auth/signup", json={"full_name": "A", "email": "t@a.example.com", "password": PW, "account_type": "individual"}).json()
    assert client.get("/api/auth/me", headers={"Authorization": "Bearer " + r["refresh_token"]}).status_code == 401
    assert client.post("/api/auth/refresh", headers={"Authorization": "Bearer " + r["access_token"]}).status_code == 401
    assert client.post("/api/auth/refresh", headers={"Authorization": "Bearer " + r["refresh_token"]}).status_code == 200


def test_requests_without_token_rejected(client):
    for path in ("/api/shipments", "/api/dashboard", "/api/team/members", "/api/webhooks", "/api/platform/organisations"):
        assert client.get(path).status_code == 401, path


def test_organisations_cannot_see_each_other(client):
    a = signup(client, "a@a.example.com", name="Org A")
    b = signup(client, "b@b.example.com", name="Org B")
    vid = client.post("/api/shipments", json=shipment_payload(), headers=a).json()["id"]
    client.post(f"/api/shipments/{vid}/financials/payments", json={"amount": "500"}, headers=a)
    up = client.post(f"/api/shipments/{vid}/documents", headers=a, data={"doc_type": "other"},
                     files={"file": ("x.pdf", PDF, "application/pdf")})
    assert up.status_code == 201, up.text
    did = up.json()["id"]

    assert client.get("/api/shipments", headers=b).json() == []
    for method, path, kw in [
        ("get", f"/api/shipments/{vid}", {}),
        ("patch", f"/api/shipments/{vid}", {"json": {"notes": "x"}}),
        ("post", f"/api/shipments/{vid}/stage", {"json": {"stage": "released"}}),
        ("delete", f"/api/shipments/{vid}", {}),
        ("get", f"/api/shipments/{vid}/documents", {}),
        ("get", f"/api/shipments/{vid}/documents/{did}/download", {}),
        ("delete", f"/api/shipments/{vid}/documents/{did}", {}),
        ("get", f"/api/shipments/{vid}/financials", {}),
        ("patch", f"/api/shipments/{vid}/financials", {"json": {"customs_duty": "1"}}),
        ("post", f"/api/shipments/{vid}/financials/payments", {"json": {"amount": "1"}}),
        ("get", f"/api/shipments/{vid}/financials/payments", {}),
    ]:
        r = getattr(client, method)(path, headers=b, **kw)
        assert r.status_code == 404, (method, path, r.status_code)

    assert client.get("/api/dashboard", headers=b).json()["financials"]["total_paid"] == 0
    assert client.get("/api/dashboard", headers=a).json()["financials"]["total_paid"] == 500
    # Same VIN is fine in a different organisation, and A's data is untouched.
    assert client.post("/api/shipments", json=shipment_payload(), headers=b).status_code == 201
    assert client.get(f"/api/shipments/{vid}", headers=a).json()["stage"] == "arrived"


def test_roles(client):
    owner = signup(client, "o@a.example.com")
    manager = invite_and_join(client, owner, "m@a.example.com", "manager")
    staff = invite_and_join(client, owner, "s@a.example.com", "staff")
    vid = client.post("/api/shipments", json=shipment_payload(), headers=staff).json()["id"]

    assert client.post(f"/api/shipments/{vid}/stage", json={"stage": "duty_paid"}, headers=staff).status_code == 200
    # staff: no money, no delete, no team admin, no webhooks
    assert client.post(f"/api/shipments/{vid}/financials/payments", json={"amount": "1"}, headers=staff).status_code == 403
    assert client.patch(f"/api/shipments/{vid}/financials", json={"customs_duty": "1"}, headers=staff).status_code == 403
    assert client.delete(f"/api/shipments/{vid}", headers=staff).status_code == 403
    assert client.get("/api/webhooks", headers=staff).status_code == 403
    assert client.post("/api/team/invites", json={"email": "z@a.example.com", "role": "staff"}, headers=staff).status_code == 403
    # manager: money yes, team no
    assert client.post(f"/api/shipments/{vid}/financials/payments", json={"amount": "10"}, headers=manager).status_code == 201
    assert client.post("/api/team/invites", json={"email": "z@a.example.com", "role": "staff"}, headers=manager).status_code == 403
    assert client.delete(f"/api/shipments/{vid}", headers=manager).status_code == 204


def test_owner_cannot_be_demoted_and_cannot_touch_other_org_members(client):
    owner_a = signup(client, "o@a.example.com")
    owner_b = signup(client, "o@b.example.com", name="B")
    staff_b = invite_and_join(client, owner_b, "s@b.example.com", "staff")
    sid = client.get("/api/auth/me", headers=staff_b).json()["id"]
    assert client.patch(f"/api/team/members/{sid}", json={"is_active": False}, headers=owner_a).status_code == 404
    oid = client.get("/api/auth/me", headers=owner_a).json()["id"]
    assert client.patch(f"/api/team/members/{oid}", json={"role": "staff"}, headers=owner_a).status_code == 400


def test_deactivated_member_loses_access_immediately(client):
    owner = signup(client, "o@a.example.com")
    staff = invite_and_join(client, owner, "s@a.example.com", "staff")
    sid = client.get("/api/auth/me", headers=staff).json()["id"]
    client.patch(f"/api/team/members/{sid}", json={"is_active": False}, headers=owner)
    assert client.get("/api/shipments", headers=staff).status_code == 401


def test_invite_is_single_use_and_seat_limited(client):
    owner = signup(client, "o@a.example.com")  # company: 5 seats
    r = client.post("/api/team/invites", json={"email": "s@a.example.com", "role": "staff"}, headers=owner).json()
    body = {"token": r["token"], "full_name": "S", "password": PW}
    assert client.post("/api/auth/accept-invite", json=body).status_code == 201
    assert client.post("/api/auth/accept-invite", json=body).status_code == 400
    assert client.post("/api/auth/accept-invite", json={**body, "token": "n" * 40}).status_code == 400
    for i in range(3):
        invite_and_join(client, owner, f"x{i}@a.example.com", "staff")
    assert client.post("/api/team/invites", json={"email": "over@a.example.com", "role": "staff"}, headers=owner).status_code == 402


def test_platform_admin_cannot_read_tenant_data_but_can_suspend(client):
    owner = signup(client, "o@a.example.com")
    client.post("/api/shipments", json=shipment_payload(), headers=owner)
    r = client.post("/api/auth/login", json={"email": "root@platform.example.com", "password": "platform-admin-password-1"})
    admin = {"Authorization": "Bearer " + r.json()["access_token"]}
    assert client.get("/api/shipments", headers=admin).status_code == 403
    assert client.get("/api/dashboard", headers=admin).status_code == 403
    orgs = client.get("/api/platform/organisations", headers=admin).json()
    assert client.get("/api/platform/organisations", headers=owner).status_code == 403
    client.patch(f"/api/platform/organisations/{orgs[0]['id']}", json={"is_active": False}, headers=admin)
    assert client.get("/api/shipments", headers=owner).status_code == 403


def test_upload_rejects_fake_files(client):
    h = signup(client, "o@a.example.com")
    vid = client.post("/api/shipments", json=shipment_payload(), headers=h).json()["id"]
    r = client.post(f"/api/shipments/{vid}/documents", headers=h, data={"doc_type": "other"},
                    files={"file": ("evil.pdf", b"<script>alert(1)</script>", "application/pdf")})
    assert r.status_code == 400
    r = client.post(f"/api/shipments/{vid}/documents", headers=h, data={"doc_type": "other"},
                    files={"file": ("a.exe", b"MZ", "application/x-msdownload")})
    assert r.status_code == 400


def test_webhook_rejects_internal_and_http_urls(client):
    h = signup(client, "o@a.example.com")
    for url in ("http://example.com/hook", "https://127.0.0.1/hook", "https://169.254.169.254/latest/meta-data", "https://localhost/x"):
        r = client.post("/api/webhooks", headers=h, json={"name": "n", "url": url, "events": ["shipment.created"]})
        assert r.status_code == 422, url
