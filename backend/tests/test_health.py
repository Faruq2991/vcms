"""What the outside monitor sees."""
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session


def test_it_answers_when_all_is_well(client):
    r = client.get("/api/health")
    assert (r.status_code, r.json(), r.headers["cache-control"]) == (200, {"status": "ok"}, "no-store")
    assert client.head("/api/health").status_code == 200  # many monitors ask this way


def test_it_reports_a_lost_database_without_details(client, monkeypatch):
    def lost(*args, **kwargs):
        raise OperationalError("SELECT 1", {}, Exception("connection to server at db, user vcms failed"))
    monkeypatch.setattr(Session, "execute", lost)
    r = client.get("/api/health")
    assert (r.status_code, r.json()) == (503, {"status": "down"})
