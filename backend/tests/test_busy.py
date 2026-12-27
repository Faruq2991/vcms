"""A crowd waits in line instead of freezing the app."""
import asyncio

from app.core.busy import AT_ONCE, WaitInLine
from app.database import POOL_OVERFLOW, POOL_SIZE, engine
from tests.conftest import shipment_payload, signup


def crowd(app, people, path="/x", at_once=3):
    async def go():
        line = WaitInLine(app, at_once)
        return await asyncio.gather(*[line({"type": "http", "path": path}, None, app.send) for _ in range(people)], return_exceptions=True)
    return asyncio.run(go())


class FakeApp:
    def __init__(self, after=0.0, fail=False):
        self.now = self.most = self.answered = 0
        self.after, self.fail = after, fail

    async def send(self, message):
        self.answered += 1

    async def __call__(self, scope, receive, send):
        self.now += 1
        self.most = max(self.most, self.now)
        await asyncio.sleep(0.01)
        self.now -= 1
        if self.fail:
            raise RuntimeError
        await send({"type": "http.response.body", "body": b""})
        await asyncio.sleep(self.after)


def test_only_a_few_at_a_time_and_everyone_is_answered():
    app = FakeApp()
    crowd(app, 20)
    assert (app.most, app.answered) == (3, 20)
    assert AT_ONCE < POOL_SIZE + POOL_OVERFLOW


def test_a_failure_gives_its_place_back():
    assert len(crowd(FakeApp(fail=True), 10)) == 10  # would hang if places were lost


def test_slow_work_after_the_answer_keeps_nobody_waiting():
    async def timed():
        app = FakeApp(after=0.5)
        line = WaitInLine(app, 1)
        jobs = [asyncio.create_task(line({"type": "http", "path": "/x"}, None, app.send)) for _ in range(5)]
        await asyncio.sleep(0.3)
        answered = app.answered
        await asyncio.gather(*jobs)
        return answered
    assert asyncio.run(timed()) == 5


def test_the_health_check_never_waits():
    app = FakeApp()
    crowd(app, 10, path="/health", at_once=1)
    assert app.most == 10


def test_the_connection_is_given_back_before_webhooks_run(client, monkeypatch):
    """Otherwise a customer's slow webhook would hold a database connection."""
    if engine.dialect.name != "postgresql":
        return  # SQLite shares one connection
    seen = []
    from app.api.routers import shipments

    async def slow_webhook(*args):
        seen.append(engine.pool.checkedout())
    monkeypatch.setattr(shipments, "dispatch_event", slow_webhook)
    h = signup(client, "o@a.example.com")
    assert client.post("/api/shipments", json=shipment_payload(), headers=h).status_code == 201
    assert seen == [0]
