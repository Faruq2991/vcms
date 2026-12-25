import os
import tempfile

# Must be set before the app is imported.
os.environ.update({
    "DATABASE_URL": os.environ.get("TEST_DATABASE_URL", "sqlite://"),  # point at a throwaway Postgres to test migrations too
    "SECRET_KEY": "x" * 64,
    "ADMIN_EMAIL": "root@platform.example.com",
    "ADMIN_PASSWORD": "platform-admin-password-1",
    "ENVIRONMENT": "development",
    "UPLOAD_DIR": tempfile.mkdtemp(),
})

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.core.limiter import limiter
from app.database import Base, engine
from app.bootstrap import init_database
from app.main import app

limiter.enabled = False
PW = "correct-horse-battery-1"


@pytest.fixture()
def client():
    Base.metadata.drop_all(bind=engine)
    with engine.begin() as conn:
        conn.execute(text("DROP TABLE IF EXISTS alembic_version"))
    init_database()
    with TestClient(app) as c:
        yield c


def signup(client, email, account_type="company", name="Org"):
    r = client.post("/api/auth/signup", json={
        "full_name": "Test " + email, "email": email, "password": PW,
        "account_type": account_type, "organisation_name": name if account_type == "company" else None,
    })
    assert r.status_code == 201, r.text
    return {"Authorization": "Bearer " + r.json()["access_token"]}


def vehicle_payload(vin="1HGCM82633A004352"):
    return {"vin": vin, "make": "Toyota", "model": "Camry", "year": 2019,
            "port": "Apapa", "client_name": "Client X"}


def invite_and_join(client, owner_h, email, role):
    r = client.post("/api/team/invites", json={"email": email, "role": role}, headers=owner_h)
    assert r.status_code == 201, r.text
    r = client.post("/api/auth/accept-invite", json={"token": r.json()["token"], "full_name": "Member", "password": PW})
    assert r.status_code == 201, r.text
    return {"Authorization": "Bearer " + r.json()["access_token"]}
