"""Example no-op ArcEDA plugin for Phase 0."""

from __future__ import annotations

from typing import Any

EVENTS_OBSERVED: list[dict[str, Any]] = []


def _on_document_saved(payload: dict[str, Any]) -> None:
    EVENTS_OBSERVED.append(payload)


def register(ctx: Any) -> None:
    """Register a lightweight document.saved hook via PluginContext."""
    ctx.on("document.saved", _on_document_saved)
