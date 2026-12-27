"""Deleting a paper or a job removes the files from the disk too."""
from pathlib import Path

from app.config import get_settings
from app.database import SessionLocal
from app.models.document import Document
from app.services.file_service import remove_files
from tests.conftest import shipment_payload, signup

ROOT = Path(get_settings().UPLOAD_DIR)


def add_job(client, h, vin, papers):
    url = "/api/shipments/" + str(client.post("/api/shipments", json=shipment_payload(vin), headers=h).json()["id"])
    ids = [client.post(url + "/documents", headers=h, data={"doc_type": "other"}, files={"file": ("a.pdf", b"%PDF-1.4 x", "application/pdf")}).json()["id"]
           for _ in range(papers)]
    return url, ids


def stored(ids):
    with SessionLocal() as db:
        return [Path(d.file_path) for d in db.query(Document).filter(Document.id.in_(ids)).order_by(Document.id)]


def test_deleting_a_paper_removes_only_its_file(client):
    h = signup(client, "o@a.example.com")
    url, ids = add_job(client, h, "1HGCM82633A004352", 2)
    first, second = stored(ids)
    assert first.exists() and second.exists()
    assert client.delete(f"{url}/documents/{ids[0]}", headers=h).status_code == 204
    assert not first.exists() and second.exists()
    assert client.get(f"{url}/documents/{ids[1]}/download", headers=h).status_code == 200


def test_deleting_a_job_removes_all_its_papers_and_nobody_elses(client):
    a, b = signup(client, "o@a.example.com"), signup(client, "o@b.example.com", name="B")
    url, ids = add_job(client, a, "1HGCM82633A004352", 2)
    _, others = add_job(client, b, "1HGCM82633A004352", 1)
    mine, theirs = stored(ids), stored(others)
    assert client.delete(url, headers=b).status_code == 404
    assert all(p.exists() for p in mine)
    assert client.delete(url, headers=a).status_code == 204
    assert not any(p.exists() for p in mine) and theirs[0].exists()


def test_a_missing_file_does_not_stop_the_deletion(client):
    h = signup(client, "o@a.example.com")
    url, ids = add_job(client, h, "1HGCM82633A004352", 1)
    stored(ids)[0].unlink()
    assert client.delete(f"{url}/documents/{ids[0]}", headers=h).status_code == 204


def test_nothing_outside_the_upload_folder_is_ever_removed():
    outside = ROOT.parent / "keep-me.txt"
    outside.write_text("x")
    remove_files([str(outside), "../keep-me.txt"])
    assert outside.exists()
    outside.unlink()
