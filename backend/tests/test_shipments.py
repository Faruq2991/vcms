"""Vehicles, containers, and one job per bill of lading."""
from app.database import SessionLocal
from app.models.shipment import Shipment, Vehicle
from tests.conftest import car, invite_and_join, signup, shipment_payload

V1, V2, V3 = "1HGCM82633A004352", "2HGCM82633A004353", "3HGCM82633A004354"


def box(number="MSCU1234566", **extra):
    return {"number": number, "size": "40ft", "vehicles": [], **extra}


def create(client, h, **changes):
    r = client.post("/api/shipments", json=shipment_payload(**changes), headers=h)
    assert r.status_code == 201, r.text
    return r.json()


def test_single_vehicle(client):
    h = signup(client, "o@a.example.com")
    s = create(client, h, terminal="Five Star Logistics", arrival_date="2026-12-20", client_email="", bl_number=" BL1 ")
    assert s["title"] == "2019 Toyota Camry" and s["contents"] == V1 and s["containers"] == []
    assert s["arrival_date"] == "2026-12-20" and s["client_email"] is None and s["bl_number"] == "BL1"


def old_mixed_job(client, h):
    """A container and a loose car in one job, as could be saved before they were kept apart."""
    s = create(client, h, vehicles=[], containers=[box(vehicles=[car(V2)])])
    with SessionLocal() as db:
        row = db.get(Shipment, s["id"])
        row.vehicles.append(Vehicle(organisation_id=row.organisation_id, vin=V1, make="Toyota", model="Camry", year=2019))
        db.commit()
    return client.get(f"/api/shipments/{s['id']}", headers=h).json()


def batch(client, h, *jobs):
    return client.post("/api/shipments/batch", json={"shipments": list(jobs)}, headers=h)


def test_several_containers_share_one_job(client):
    h = signup(client, "o@a.example.com")
    s = create(client, h, vehicles=[], containers=[
        box("mscu 123456-6", vehicles=[car(V2), car(V3, make="Lexus", model="RX")]),
        box("TGHU7654321", cargo_description="Used tyres")])
    assert s["title"] == "2 containers" and s["vehicles"] == []
    assert s["containers"][0]["number"] == "MSCU1234566" and [v["vin"] for v in s["containers"][0]["vehicles"]] == [V2, V3]
    assert s["contents"] == "2019 Toyota Camry, 2019 Lexus RX, Used tyres"
    for term in ("tghu7654", "lexus", V3[-6:], "tyres", "client x"):
        assert len(client.get("/api/shipments", params={"search": term}, headers=h).json()) == 1, term
    assert client.get("/api/shipments", params={"search": "100%"}, headers=h).json() == []


def test_a_vehicle_on_its_own_never_shares_a_job(client):
    h = signup(client, "o@a.example.com")
    for mix in ({"vehicles": [car(V1), car(V2)]}, {"vehicles": [car(V1)], "containers": [box(cargo_description="x")]}):
        r = client.post("/api/shipments", json=shipment_payload(**mix), headers=h)
        assert r.status_code == 422 and "separate job" in r.text
    alone = create(client, h, vehicles=[car(V1)])
    boxed = create(client, h, vehicles=[], containers=[box(vehicles=[car(V2)])])
    for s, change in ((alone, {"containers": [box(cargo_description="x")]}), (alone, {"vehicles": [car(V1), car(V3)]}), (boxed, {"vehicles": [car(V3)]})):
        assert client.patch(f"/api/shipments/{s['id']}", json=change, headers=h).status_code == 422


def test_old_mixed_jobs_can_be_edited_and_taken_apart_but_not_added_to(client):
    h = signup(client, "o@a.example.com")
    s = old_mixed_job(client, h)
    url = f"/api/shipments/{s['id']}"
    assert s["title"] == "Container MSCU1234566 and 2019 Toyota Camry"
    assert client.patch(url, json={"client_name": "New"}, headers=h).status_code == 200
    assert client.patch(url, json={"vehicles": [car(V1), car(V3)]}, headers=h).status_code == 422
    assert client.patch(url, json={"vehicles": []}, headers=h).json()["title"] == "Container MSCU1234566"
    assert create(client, h, vehicles=[car(V1)])["title"] == "2019 Toyota Camry"  # now a job of its own


def test_jobs_saved_together_each_keep_their_own_details(client):
    h = signup(client, "o@a.example.com")
    r = batch(client, h,
              shipment_payload(client_name="Aisha", vehicles=[car(V1)], port="Tin Can Island Port", bl_number="BL-1", stage="arrived"),
              shipment_payload(client_name="Aisha", vehicles=[], containers=[box(vehicles=[car(V2)])], port="Onne Port", bl_number="BL-2", stage="in_transit"))
    assert r.status_code == 201, r.text
    a, b = r.json()
    assert (a["port"], a["bl_number"], a["stage"], a["paar_status"]) == ("Tin Can Island Port", "BL-1", "arrived", None)
    assert (b["port"], b["bl_number"], b["stage"], b["paar_status"]) == ("Onne Port", "BL-2", "in_transit", "not_applied")
    assert client.post(f"/api/shipments/{a['id']}/stage", json={"stage": "duty_paid"}, headers=h).status_code == 200
    assert client.get(f"/api/shipments/{b['id']}", headers=h).json()["stage"] == "in_transit"
    assert client.get(f"/api/shipments/{a['id']}/financials", headers=h).status_code == 200
    create(client, h, vehicles=[car(V3)], client_name="Aisha Bello")
    assert {x["id"] for x in client.get("/api/shipments", params={"client": " aisha "}, headers=h).json()} == {a["id"], b["id"]}


def test_jobs_saved_together_are_all_or_nothing(client):
    h = signup(client, "o@a.example.com")
    create(client, h, vehicles=[car(V3)])
    good = shipment_payload(vehicles=[car(V1)])
    for bad, code in ((shipment_payload(vehicles=[car(V3)]), 409), (shipment_payload(vehicles=[car(V2)], port="Atlantis"), 422),
                      (shipment_payload(vehicles=[car(V1)]), 422), (shipment_payload(vehicles=[car(V2)], assigned_to_id=999), 422)):
        assert batch(client, h, good, bad).status_code == code
        assert len(client.get("/api/shipments", headers=h).json()) == 1
    assert batch(client, h).status_code == 422
    assert batch(client, h, *[good] * 21).status_code == 422


def test_saving_together_follows_the_usual_permissions(client):
    a, b = signup(client, "o@a.example.com"), signup(client, "o@b.example.com", name="B")
    staff = invite_and_join(client, a, "s@a.example.com", "staff")
    assert client.post("/api/shipments/batch", json={"shipments": [shipment_payload()]}).status_code == 401
    mine = batch(client, staff, shipment_payload(client_name="Aisha", vehicles=[car(V1)])).json()
    create(client, a, client_name="Aisha", vehicles=[car(V2)])
    look = lambda h: [x["id"] for x in client.get("/api/shipments", params={"client": "Aisha"}, headers=h).json()]
    assert look(staff) == [mine[0]["id"]] and len(look(a)) == 2 and look(b) == []


def test_editing_keeps_what_is_not_sent(client):
    h = signup(client, "o@a.example.com")
    s = old_mixed_job(client, h)
    client.patch(f"/api/shipments/{s['id']}", json={"notes": "Handle with care"}, headers=h)
    url = f"/api/shipments/{s['id']}"
    r = client.patch(url, json={"client_name": "New Client"}, headers=h).json()
    assert r["client_name"] == "New Client" and r["notes"] == "Handle with care" and len(r["containers"]) == 1
    # move the loose car into the container, drop the other, correct a colour
    r = client.patch(url, json={"vehicles": [], "containers": [box(vehicles=[car(V1, color="Red")])]}, headers=h).json()
    assert r["vehicles"] == [] and r["containers"][0]["vehicles"] == [
        {"vin": V1, "make": "Toyota", "model": "Camry", "year": 2019, "color": "Red"}]
    create(client, h, vehicles=[car(V2)])  # the dropped VIN is free again
    r = client.patch(url, json={"containers": [], "vehicles": [car(V1)]}, headers=h).json()
    assert r["title"] == "2019 Toyota Camry" and r["containers"] == []


def test_bad_input_rejected(client):
    h = signup(client, "o@a.example.com")
    bad = [
        {"vehicles": []}, {"vehicles": [car("SHORT")]}, {"vehicles": [car("1HGCM82633A00435O")]},
        {"vehicles": [car(V1), car(V1)]}, {"vehicles": [car(V1)], "containers": [box(vehicles=[car(V1)])]},
        {"containers": [box()]}, {"containers": [box("MSCU12", cargo_description="x")]},
        {"containers": [box(cargo_description="x"), box(cargo_description="y")]},
        {"port": "Atlantis"}, {"client_name": "  "}, {"client_email": "nope"},
        {"containers": [box(vehicles=[car(f"1HGCM82633A0{n:05}") for n in range(11)])]},
    ]
    for change in bad:
        assert client.post("/api/shipments", json=shipment_payload(**change), headers=h).status_code == 422, change
    s = create(client, h)
    for change in ({"vehicles": []}, {"client_name": ""}, {"port": "Atlantis"}, {"stage": "released"}):
        assert client.patch(f"/api/shipments/{s['id']}", json=change, headers=h).status_code == 422, change
    assert client.get(f"/api/shipments/{s['id']}", headers=h).json()["client_name"] == "Client X"


def test_vin_belongs_to_one_shipment(client):
    h = signup(client, "o@a.example.com")
    create(client, h)
    r = client.post("/api/shipments", json=shipment_payload(vehicles=[], containers=[box(vehicles=[car(V1)])]), headers=h)
    assert r.status_code == 409 and V1 in r.json()["detail"]
    other = create(client, h, vehicles=[car(V2)])
    assert client.patch(f"/api/shipments/{other['id']}", json={"vehicles": [car(V1)]}, headers=h).status_code == 409


def test_edit_cannot_touch_ownership(client):
    a, b = signup(client, "o@a.example.com"), signup(client, "o@b.example.com", name="B")
    s = create(client, a)
    client.patch(f"/api/shipments/{s['id']}", json={"organisation_id": 2, "id": 99}, headers=a)
    assert client.get("/api/shipments", headers=b).json() == []
    assert client.get(f"/api/shipments/{s['id']}", headers=a).status_code == 200


def test_ports_list_remembers_own_terminals_only(client):
    a, b = signup(client, "o@a.example.com"), signup(client, "o@b.example.com", name="B")
    create(client, a, terminal="My Yard Bonded Terminal")
    port = lambda h: next(p for p in client.get("/api/reference/ports", headers=h).json() if p["name"] == "Tin Can Island Port")
    assert port(a)["yours"] == ["My Yard Bonded Terminal"] and port(b)["yours"] == []
    assert "Five Star Logistics" in port(a)["terminals"] and len(port(a)["bonded"]) > 10
