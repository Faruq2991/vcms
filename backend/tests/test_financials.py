"""Costs, payments and balances on a shipment."""
from tests.conftest import invite_and_join, signup, shipment_payload


def new_financials(client, h):
    return f"/api/shipments/{client.post('/api/shipments', json=shipment_payload(), headers=h).json()['id']}/financials"


def test_costs_payments_and_balance(client):
    h = signup(client, "o@a.example.com")
    url = new_financials(client, h)
    f = client.patch(url, json={"customs_duty": "1500000.50", "clearing_fee": 200000}, headers=h).json()
    assert float(f["total_cost"]) == 1700000.50
    f = client.patch(url, json={"port_charges": 100}, headers=h).json()  # the others are left alone
    assert float(f["customs_duty"]) == 1500000.50 and float(f["total_cost"]) == 1700100.50
    pid = client.post(url + "/payments", json={"amount": 700100.5, "payment_method": "cash"}, headers=h).json()["id"]
    assert float(client.get(url, headers=h).json()["balance"]) == 1000000
    d = client.get("/api/dashboard", headers=h).json()["financials"]
    assert d["outstanding"] == 1000000

    f = client.post(f"{url}/payments/{pid}/void", headers=h).json()
    assert float(f["balance"]) == 1700100.50 and f["payments"][0]["voided_at"]
    assert client.post(f"{url}/payments/{pid}/void", headers=h).status_code == 404
    assert client.get("/api/dashboard", headers=h).json()["financials"]["total_paid"] == 0


def test_bad_amounts_rejected(client):
    h = signup(client, "o@a.example.com")
    url = new_financials(client, h)
    for bad in (-1, "abc", None, 10**12, "1.234"):
        assert client.patch(url, json={"customs_duty": bad}, headers=h).status_code == 422, bad
    for bad in (0, -5, 10**12, "NaN"):
        assert client.post(url + "/payments", json={"amount": bad}, headers=h).status_code == 422, bad


def test_void_needs_manager_and_own_organisation(client):
    a, b = signup(client, "o@a.example.com"), signup(client, "o@b.example.com", name="B")
    staff = invite_and_join(client, a, "s@a.example.com", "staff")
    url = new_financials(client, a)
    pid = client.post(url + "/payments", json={"amount": 5}, headers=a).json()["id"]
    assert client.post(f"{url}/payments/{pid}/void", headers=staff).status_code == 403
    assert client.post(f"{url}/payments/{pid}/void", headers=b).status_code == 404
