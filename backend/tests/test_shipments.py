"""Vehicles, containers and mixed shipments."""
from tests.conftest import car, signup, shipment_payload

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


def test_several_containers_and_loose_vehicles_together(client):
    h = signup(client, "o@a.example.com")
    s = create(client, h, vehicles=[car(V1)], containers=[
        box("mscu 123456-6", vehicles=[car(V2), car(V3, make="Lexus", model="RX")]),
        box("TGHU7654321", cargo_description="Used tyres")])
    assert s["title"] == "2 containers and 2019 Toyota Camry"
    assert [v["vin"] for v in s["vehicles"]] == [V1]  # only the loose one
    assert s["containers"][0]["number"] == "MSCU1234566" and [v["vin"] for v in s["containers"][0]["vehicles"]] == [V2, V3]
    assert s["contents"] == "2019 Toyota Camry, 2019 Toyota Camry, 2019 Lexus RX, Used tyres"
    for term in ("tghu7654", "lexus", V3[-6:], "tyres", "client x"):
        assert len(client.get("/api/shipments", params={"search": term}, headers=h).json()) == 1, term
    assert client.get("/api/shipments", params={"search": "100%"}, headers=h).json() == []


def test_editing_keeps_what_is_not_sent(client):
    h = signup(client, "o@a.example.com")
    s = create(client, h, vehicles=[car(V1)], containers=[box(vehicles=[car(V2)])], notes="Handle with care", stage="arrived")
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
