"""Email confirmation, password reset, two-factor login and session revocation."""
import re
import time
from datetime import datetime, timedelta, timezone

import pyotp
import pytest

from app.config import get_settings
from app.database import SessionLocal
from app.models.email_token import EmailToken
from app.models.trusted_device import TrustedDevice
from app.models.user import User
from app.services import email_service, two_factor
from tests.conftest import PW, shipment_payload, signup

NEW_PW = "another-long-password-2"
ME = "/api/auth/me"


@pytest.fixture()
def mail(monkeypatch):
    """Turn email on and collect what would be sent."""
    sent = []
    monkeypatch.setattr(get_settings(), "SMTP_HOST", "mail.test")
    monkeypatch.setattr(get_settings(), "APP_URL", "https://app.test")
    monkeypatch.setattr(email_service, "send_now", lambda to, subject, body: sent.append((to, subject, body)))
    return sent


@pytest.fixture()
def required(monkeypatch):
    monkeypatch.setattr(get_settings(), "REQUIRE_TWO_FACTOR", True)


def link(mail, to, path):
    body = next(b for t, _, b in reversed(mail) if t == to and path in b)
    return re.search(r"https://app\.test" + path + r"\?token=(\S+)", body).group(1)


def edit_user(email, **values):
    with SessionLocal() as db:
        u = db.query(User).filter(User.email == email).one()
        for k, v in values.items():
            setattr(u, k, v)
        db.commit()


def login(client, email, pw=PW):
    return client.post("/api/auth/login", json={"email": email, "password": pw})


def bearer(r):
    return {"Authorization": "Bearer " + r.json()["access_token"]}


def turn_on(client, h, email):
    secret = client.post("/api/auth/two-factor/setup", json={"password": PW}, headers=h).json()["secret"]
    r = client.post("/api/auth/two-factor/enable", json={"code": pyotp.TOTP(secret).now()}, headers=h)
    assert r.status_code == 200, r.text
    edit_user(email, totp_last_step=None)  # so tests needn't wait 30 seconds for a fresh code
    return pyotp.TOTP(secret), r.json()["recovery_codes"], bearer(r)


# --- Email confirmation ---

def test_must_confirm_email_before_using_the_app(client, mail):
    h = signup(client, "o@a.example.com")
    me = client.get(ME, headers=h).json()
    assert me["must_verify_email"] and not me["email_verified"]
    assert client.get("/api/shipments", headers=h).status_code == 403
    assert client.post("/api/shipments", json=shipment_payload(), headers=h).status_code == 403
    token = link(mail, "o@a.example.com", "/verify-email")
    assert client.post("/api/auth/verify-email", json={"token": "x" * 43}).status_code == 400
    assert client.post("/api/auth/verify-email", json={"token": token}).status_code == 204
    assert client.post("/api/auth/verify-email", json={"token": token}).status_code == 400  # works once
    assert client.get("/api/shipments", headers=h).status_code == 200


def test_new_link_replaces_old_and_expires_and_is_limited(client, mail):
    h = signup(client, "o@a.example.com")
    first = link(mail, "o@a.example.com", "/verify-email")
    assert client.post("/api/auth/resend-verification", headers=h).status_code == 204
    second = link(mail, "o@a.example.com", "/verify-email")
    assert client.post("/api/auth/verify-email", json={"token": first}).status_code == 400
    with SessionLocal() as db:
        db.query(EmailToken).update({"expires_at": datetime.now(timezone.utc) - timedelta(seconds=1)})
        db.commit()
    assert client.post("/api/auth/verify-email", json={"token": second}).status_code == 400
    codes = [client.post("/api/auth/resend-verification", headers=h).status_code for _ in range(4)]
    assert codes == [204, 204, 204, 429]


def test_mistyped_address_can_be_fixed_until_confirmed(client, mail):
    h = signup(client, "typo@a.example.com")
    signup(client, "taken@a.example.com")
    old = link(mail, "typo@a.example.com", "/verify-email")
    url = "/api/auth/change-email"
    assert client.post(url, json={"email": "right@a.example.com", "password": "wrong"}, headers=h).status_code == 400
    assert client.post(url, json={"email": "taken@a.example.com", "password": PW}, headers=h).status_code == 409
    assert client.post(url, json={"email": "right@a.example.com", "password": PW}, headers=h).status_code == 204
    assert client.post("/api/auth/verify-email", json={"token": old}).status_code == 400  # proves the old inbox, not the new
    client.post("/api/auth/verify-email", json={"token": link(mail, "right@a.example.com", "/verify-email")})
    assert client.get(ME, headers=h).json()["email_verified"]
    assert client.post(url, json={"email": "z@a.example.com", "password": PW}, headers=h).status_code == 400


def test_emailed_invite_is_not_shown_to_the_owner_and_confirms_the_address(client, mail):
    h = signup(client, "o@a.example.com")
    edit_user("o@a.example.com", email_verified_at=datetime.now(timezone.utc))
    r = client.post("/api/team/invites", json={"email": "s@a.example.com", "role": "staff"}, headers=h)
    assert r.json()["token"] is None
    r = client.post("/api/auth/accept-invite", json={"token": link(mail, "s@a.example.com", "/accept-invite"), "full_name": "S", "password": PW})
    assert client.get("/api/shipments", headers=bearer(r)).status_code == 200


def test_app_works_while_email_is_not_set_up(client):
    h = signup(client, "o@a.example.com")
    assert client.get("/api/shipments", headers=h).status_code == 200
    r = client.post("/api/team/invites", json={"email": "s@a.example.com", "role": "staff"}, headers=h)
    assert r.json()["token"]


# --- Password reset ---

def test_reset_password_signs_out_everywhere(client, mail):
    h = signup(client, "o@a.example.com")
    refresh = {"Authorization": "Bearer " + login(client, "o@a.example.com").json()["refresh_token"]}
    client.post("/api/auth/forgot-password", json={"email": "O@A.example.com"})
    token = link(mail, "o@a.example.com", "/reset-password")
    assert client.post("/api/auth/reset-password", json={"token": token, "password": "short"}).status_code == 422
    assert client.post("/api/auth/reset-password", json={"token": token, "password": NEW_PW}).status_code == 204
    assert client.post("/api/auth/reset-password", json={"token": token, "password": PW}).status_code == 400
    assert client.get(ME, headers=h).status_code == 401
    assert client.post("/api/auth/refresh", headers=refresh).status_code == 401
    assert login(client, "o@a.example.com").status_code == 401
    assert client.get(ME, headers=bearer(login(client, "o@a.example.com", NEW_PW))).json()["email_verified"]
    assert mail[-1][1] == "Security change on your account"


def test_forgot_password_says_the_same_for_everyone(client, mail):
    signup(client, "o@a.example.com")
    mail.clear()
    a = client.post("/api/auth/forgot-password", json={"email": "o@a.example.com"})
    b = client.post("/api/auth/forgot-password", json={"email": "nobody@a.example.com"})
    assert a.status_code == b.status_code == 202 and a.json() == b.json()
    assert [m[0] for m in mail] == ["o@a.example.com"]


def test_links_only_work_for_their_own_purpose(client, mail):
    signup(client, "o@a.example.com")
    verify = link(mail, "o@a.example.com", "/verify-email")
    assert client.post("/api/auth/reset-password", json={"token": verify, "password": NEW_PW}).status_code == 400


def test_links_are_not_stored_in_readable_form(client, mail):
    signup(client, "o@a.example.com")
    token = link(mail, "o@a.example.com", "/verify-email")
    with SessionLocal() as db:
        assert token not in [t.token_hash for t in db.query(EmailToken)]


def test_change_password_keeps_only_this_device(client):
    other = signup(client, "o@a.example.com")
    me = bearer(login(client, "o@a.example.com"))
    r = client.post("/api/auth/change-password", json={"current_password": PW, "new_password": NEW_PW}, headers=me)
    assert client.get(ME, headers=other).status_code == 401 and client.get(ME, headers=bearer(r)).status_code == 200


# --- Two-factor ---

def test_login_needs_the_code(client):
    email = "o@a.example.com"
    before = signup(client, email)
    totp, _, h = turn_on(client, before, email)
    assert client.get(ME, headers=before).status_code == 401  # password-only sessions end
    r = login(client, email).json()
    assert r["access_token"] is None and r["refresh_token"] is None
    challenge = r["two_factor_challenge"]
    for path in (ME, "/api/shipments"):  # the challenge opens nothing
        assert client.get(path, headers={"Authorization": "Bearer " + challenge}).status_code == 401
    assert client.post("/api/auth/refresh", headers={"Authorization": "Bearer " + challenge}).status_code == 401
    url = "/api/auth/login/two-factor"
    assert client.post(url, json={"challenge": challenge, "code": "000000"}).status_code == 401
    token = h["Authorization"].split()[1]
    assert client.post(url, json={"challenge": token, "code": totp.now()}).status_code == 401  # wrong token type
    code = totp.now()
    ok = client.post(url, json={"challenge": challenge, "code": code})
    assert ok.status_code == 200 and client.get(ME, headers=bearer(ok)).status_code == 200
    assert client.post(url, json={"challenge": challenge, "code": code}).status_code == 401  # a code works once


def test_wrong_codes_lock_even_with_new_challenges(client):
    email = "o@a.example.com"
    totp, recovery, _ = turn_on(client, signup(client, email), email)
    url = "/api/auth/login/two-factor"
    attempt = lambda code: client.post(url, json={"challenge": login(client, email).json()["two_factor_challenge"], "code": code}).status_code
    assert [attempt("000000") for _ in range(5)] == [401] * 5
    assert attempt(totp.now()) == 429 and attempt(recovery[0]) == 429
    edit_user(email, totp_locked_until=datetime.now(timezone.utc) - timedelta(seconds=1))
    assert attempt(totp.now()) == 200


def test_recovery_codes_work_once(client):
    email = "o@a.example.com"
    _, recovery, _ = turn_on(client, signup(client, email), email)
    assert len(set(recovery)) == 10
    use = lambda c: client.post("/api/auth/login/two-factor", json={"challenge": login(client, email).json()["two_factor_challenge"], "code": c}).status_code
    assert use(recovery[0].upper()) == 200 and use(recovery[0]) == 401 and use(recovery[1]) == 200


def test_secret_is_encrypted_and_setup_needs_password(client):
    h = signup(client, "o@a.example.com")
    assert client.post("/api/auth/two-factor/setup", json={"password": "wrong"}, headers=h).status_code == 400
    secret = client.post("/api/auth/two-factor/setup", json={"password": PW}, headers=h).json()["secret"]
    with SessionLocal() as db:
        u = db.query(User).filter(User.email == "o@a.example.com").one()
        assert secret not in u.totp_secret and not u.two_factor_enabled
    assert client.post("/api/auth/two-factor/enable", json={"code": "000000"}, headers=h).status_code == 400
    assert "two_factor_challenge" in login(client, "o@a.example.com").json() and login(client, "o@a.example.com").json()["access_token"]


def test_turning_off_needs_password_and_code(client):
    email = "o@a.example.com"
    totp, _, h = turn_on(client, signup(client, email), email)
    url = "/api/auth/two-factor/disable"
    assert client.post(url, json={"password": "wrong", "code": totp.now()}, headers=h).status_code == 400
    assert client.post(url, json={"password": PW, "code": "000000"}, headers=h).status_code == 400
    assert client.post(url, json={"password": PW, "code": totp.now()}, headers=h).status_code == 204
    assert login(client, email).json()["access_token"]


def test_password_reset_does_not_bypass_two_factor(client, mail):
    email = "o@a.example.com"
    h = signup(client, email)
    client.post("/api/auth/verify-email", json={"token": link(mail, email, "/verify-email")})
    turn_on(client, h, email)
    client.post("/api/auth/forgot-password", json={"email": email})
    client.post("/api/auth/reset-password", json={"token": link(mail, email, "/reset-password"), "password": NEW_PW})
    assert login(client, email, NEW_PW).json()["access_token"] is None


def test_owner_and_platform_admin_must_set_it_up(client, required):
    owner = signup(client, "o@a.example.com")
    assert client.get(ME, headers=owner).json()["must_set_up_two_factor"]
    assert client.get("/api/shipments", headers=owner).status_code == 403
    admin = bearer(login(client, "root@platform.example.com", "platform-admin-password-1"))
    assert client.get("/api/platform/overview", headers=admin).status_code == 403
    _, _, owner = turn_on(client, owner, "o@a.example.com")
    assert client.get("/api/shipments", headers=owner).status_code == 200
    token = client.post("/api/team/invites", json={"email": "s@a.example.com", "role": "staff"}, headers=owner).json()["token"]
    staff = bearer(client.post("/api/auth/accept-invite", json={"token": token, "full_name": "S", "password": PW}))
    assert client.get("/api/shipments", headers=staff).status_code == 200  # optional for staff


def test_lost_phone(client):
    a, b = signup(client, "o@a.example.com"), signup(client, "o@b.example.com", name="B")
    token = client.post("/api/team/invites", json={"email": "s@a.example.com", "role": "staff"}, headers=a).json()["token"]
    staff = bearer(client.post("/api/auth/accept-invite", json={"token": token, "full_name": "S", "password": PW}))
    _, _, staff = turn_on(client, staff, "s@a.example.com")
    sid = client.get(ME, headers=staff).json()["id"]
    url = f"/api/team/members/{sid}/reset-two-factor"
    assert client.post(url, headers=staff).status_code == 403 and client.post(url, headers=b).status_code == 404
    assert client.post(url, headers=a).status_code == 200
    assert client.get(ME, headers=staff).status_code == 401 and login(client, "s@a.example.com").json()["access_token"]
    # the owner's own reset goes through the platform manager
    _, _, a = turn_on(client, a, "o@a.example.com")
    me = client.get(ME, headers=a).json()
    assert client.post(f"/api/team/members/{me['id']}/reset-two-factor", headers=a).status_code == 404
    admin = bearer(login(client, "root@platform.example.com", "platform-admin-password-1"))
    r = client.post(f"/api/platform/organisations/{me['organisation']['id']}/reset-owner-two-factor", headers=admin)
    assert r.status_code == 200 and r.json()["history"][0]["action"] == "platform.owner_two_factor_reset"


def test_clock_drift_allowed_but_not_old_codes(client):
    email = "o@a.example.com"
    totp, _, _ = turn_on(client, signup(client, email), email)
    with SessionLocal() as db:
        u = db.query(User).filter(User.email == email).one()
        assert not two_factor.check_code(u, totp.at(time.time() - 120))
        assert two_factor.check_code(u, totp.at(time.time() - 30))


# --- Trusted devices ---

CODE_URL, DEVICES = "/api/auth/login/two-factor", "/api/auth/trusted-devices"


def enter_code(client, email, code, trust=True, pw=PW):
    challenge = login(client, email, pw).json()["two_factor_challenge"]
    edit_user(email, totp_last_step=None)
    return client.post(CODE_URL, json={"challenge": challenge, "code": code, "trust_device": trust},
                       headers={"User-Agent": "Mozilla/5.0 (Windows NT 10.0) Chrome/140 Safari/537"})


def needs_code(client, email, pw=PW):
    r = login(client, email, pw)
    assert r.status_code == 200, r.text
    return r.json()["access_token"] is None


def test_trusted_device_skips_the_code_but_never_the_password(client, mail):
    client.base_url = "https://testserver"  # the cookie is only sent over HTTPS when the site uses it
    email = "o@a.example.com"
    h = signup(client, email)
    client.post("/api/auth/verify-email", json={"token": link(mail, email, "/verify-email")})
    totp, _, _ = turn_on(client, h, email)
    assert login(client, email).json()["can_trust_device"]
    r = enter_code(client, email, totp.now(), trust=False)
    assert "set-cookie" not in r.headers and needs_code(client, email)  # only when asked for
    r = enter_code(client, email, totp.now())
    cookie = r.headers["set-cookie"].lower()
    assert "secure" in cookie and "httponly" in cookie and "samesite=strict" in cookie and "path=/api/auth" in cookie and "max-age=2592000" in cookie
    assert not needs_code(client, email)
    assert login(client, email, "wrong-password-123").status_code == 401
    assert any("Chrome on Windows can now sign in without a code" in b for _, _, b in mail)
    listed = client.get(DEVICES, headers=bearer(r)).json()
    assert [(d["label"], d["this_device"]) for d in listed] == [("Chrome on Windows", True)]
    with SessionLocal() as db:  # only a hash is kept
        assert db.query(TrustedDevice).one().token_hash not in r.headers["set-cookie"]
    client.cookies.clear()
    assert needs_code(client, email)  # another browser


def test_trust_ends_after_30_days_and_use_does_not_extend_it(client):
    email = "o@a.example.com"
    totp, _, _ = turn_on(client, signup(client, email), email)
    enter_code(client, email, totp.now())
    with SessionLocal() as db:
        ends = db.query(TrustedDevice).one().expires_at
    assert not needs_code(client, email)
    with SessionLocal() as db:
        d = db.query(TrustedDevice).one()
        assert d.expires_at == ends
        d.expires_at = datetime.now(timezone.utc) - timedelta(seconds=1)
        db.commit()
    assert needs_code(client, email)


def test_changing_or_resetting_the_password_ends_trust(client, mail):
    client.base_url = "https://testserver"  # the cookie is only sent over HTTPS when the site uses it
    email = "o@a.example.com"
    h = signup(client, email)
    client.post("/api/auth/verify-email", json={"token": link(mail, email, "/verify-email")})
    totp, _, _ = turn_on(client, h, email)
    h = bearer(enter_code(client, email, totp.now()))
    r = client.post("/api/auth/change-password", json={"current_password": PW, "new_password": NEW_PW}, headers=h)
    assert needs_code(client, email, NEW_PW) and client.get(DEVICES, headers=bearer(r)).json() == []
    enter_code(client, email, totp.now(), pw=NEW_PW)
    assert not needs_code(client, email, NEW_PW)
    client.post("/api/auth/forgot-password", json={"email": email})
    client.post("/api/auth/reset-password", json={"token": link(mail, email, "/reset-password"), "password": PW})
    assert needs_code(client, email)


def test_turning_two_factor_off_and_on_ends_trust(client):
    email = "o@a.example.com"
    totp, _, _ = turn_on(client, signup(client, email), email)
    h = bearer(enter_code(client, email, totp.now()))
    edit_user(email, totp_last_step=None)
    assert client.post("/api/auth/two-factor/disable", json={"password": PW, "code": totp.now()}, headers=h).status_code == 204
    turn_on(client, h, email)
    assert needs_code(client, email)


def test_removing_a_device_only_works_for_its_owner(client):
    a, b = "o@a.example.com", "o@b.example.com"
    totp_a, _, _ = turn_on(client, signup(client, a), a)
    totp_b, _, _ = turn_on(client, signup(client, b, name="B"), b)
    ha, hb = bearer(enter_code(client, a, totp_a.now())), bearer(enter_code(client, b, totp_b.now()))
    assert not needs_code(client, a) and not needs_code(client, b)  # two people sharing one browser
    mine = client.get(DEVICES, headers=ha).json()
    assert len(mine) == 1
    assert client.get(DEVICES).status_code == 401
    assert client.delete(f"{DEVICES}/{mine[0]['id']}", headers=hb).status_code == 404
    assert not needs_code(client, a)
    assert client.delete(f"{DEVICES}/{mine[0]['id']}", headers=ha).status_code == 204
    assert needs_code(client, a) and not needs_code(client, b)


def test_one_persons_cookie_is_no_use_on_another_account(client):
    a, b = "o@a.example.com", "o@b.example.com"
    totp_a, _, _ = turn_on(client, signup(client, a), a)
    turn_on(client, signup(client, b, name="B"), b)
    enter_code(client, a, totp_a.now())
    token = next(c.value for c in client.cookies.jar)
    with SessionLocal() as db:
        b_id = db.query(User).filter(User.email == b).one().id
    client.cookies.set(f"vcms_device_{b_id}", token)
    assert needs_code(client, b)


def test_recovery_codes_and_the_platform_manager_cannot_trust_a_device(client):
    email, root, root_pw = "o@a.example.com", "root@platform.example.com", "platform-admin-password-1"
    _, recovery, _ = turn_on(client, signup(client, email), email)
    assert enter_code(client, email, recovery[0]).status_code == 200 and needs_code(client, email)

    h = bearer(login(client, root, root_pw))
    secret = client.post("/api/auth/two-factor/setup", json={"password": root_pw}, headers=h).json()["secret"]
    client.post("/api/auth/two-factor/enable", json={"code": pyotp.TOTP(secret).now()}, headers=h)
    edit_user(root, totp_last_step=None)
    assert not login(client, root, root_pw).json()["can_trust_device"]
    r = enter_code(client, root, pyotp.TOTP(secret).now(), pw=root_pw)
    assert r.status_code == 200 and "set-cookie" not in r.headers and needs_code(client, root, root_pw)


def test_trust_does_not_outlive_a_disabled_account_or_a_wrong_code(client):
    email = "o@a.example.com"
    totp, _, _ = turn_on(client, signup(client, email), email)
    r = enter_code(client, email, "000000")
    assert r.status_code == 401 and "set-cookie" not in r.headers
    enter_code(client, email, totp.now())
    edit_user(email, is_active=False)
    assert login(client, email).status_code == 403
