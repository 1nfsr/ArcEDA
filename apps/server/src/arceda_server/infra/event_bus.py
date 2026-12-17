"""In-process WebSocket event bus for real-time Live Watch & simulation updates."""

from __future__ import annotations

import asyncio
from typing import Any

from fastapi import WebSocket


class ProjectEventBus:
    """Broadcasts fine-grained project events (`document.updated`, `simulation.status`, etc.)."""

    def __init__(self) -> None:
        self._subscribers: dict[str, set[WebSocket]] = {}
        self._loop: asyncio.AbstractEventLoop | None = None

    def bind_loop(self, loop: asyncio.AbstractEventLoop) -> None:
        self._loop = loop

    def subscribe(self, project_id: str, ws: WebSocket) -> None:
        key = project_id or "*"
        self._subscribers.setdefault(key, set()).add(ws)

    def unsubscribe(self, project_id: str, ws: WebSocket) -> None:
        key = project_id or "*"
        group = self._subscribers.get(key)
        if group:
            group.discard(ws)

    async def publish_async(self, project_id: str, event: dict[str, Any]) -> None:
        targets = set(self._subscribers.get(project_id, set())) | set(
            self._subscribers.get("*", set())
        )
        dead: list[tuple[str, WebSocket]] = []
        for ws in targets:
            try:
                await ws.send_json(event)
            except Exception:
                dead.append((project_id, ws))
        for pid, ws in dead:
            self.unsubscribe(pid, ws)
            self.unsubscribe("*", ws)

    def publish_sync(self, project_id: str, event: dict[str, Any]) -> None:
        """Fire-and-forget bridge for synchronous route/MCP handlers."""
        try:
            running = asyncio.get_running_loop()
            running.create_task(self.publish_async(project_id, event))
            return
        except RuntimeError:
            pass
        if self._loop is not None and self._loop.is_running():
            asyncio.run_coroutine_threadsafe(self.publish_async(project_id, event), self._loop)
