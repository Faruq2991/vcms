"""
Requests wait in line when it is busy.

A request keeps its database connection between steps. With more requests in progress than
connections, they all end up waiting for each other and the app freezes. So each worker works on a
few less than it has connections for, and the rest wait their turn, first come, first served.
"""
import asyncio

from app.database import POOL_OVERFLOW, POOL_SIZE

AT_ONCE = POOL_SIZE + POOL_OVERFLOW - 5  # the spare ones are for webhooks, which run after the answer


class WaitInLine:
    def __init__(self, app, at_once: int = AT_ONCE):
        self.app = app
        self.places = asyncio.Semaphore(at_once)

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http" or scope["path"] == "/health":
            return await self.app(scope, receive, send)

        await self.places.acquire()
        held = True

        def leave():
            nonlocal held
            if held:
                held = False
                self.places.release()

        async def send_then_leave(message):
            await send(message)
            if message["type"] == "http.response.body" and not message.get("more_body"):
                leave()  # answered: what runs afterwards doesn't keep others waiting

        try:
            await self.app(scope, receive, send_then_leave)
        finally:
            leave()
