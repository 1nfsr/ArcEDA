"""Celery worker skeleton with explicit queue routing (sim.analog / sim.digital / pcb.kicad)."""

from __future__ import annotations

from celery import Celery

from ..infra.config import Settings

_settings = Settings()

celery_app = Celery(
    "arceda",
    broker=_settings.redis_url,
    backend=_settings.redis_url,
)

celery_app.conf.update(
    task_serializer="json",
    result_serializer="json",
    accept_content=["json"],
    task_routes={
        "arceda.sim.analog.*": {"queue": "sim.analog"},
        "arceda.sim.digital.*": {"queue": "sim.digital"},
        "arceda.pcb.kicad.*": {"queue": "pcb.kicad"},
        "arceda.sim.cleanup_expired": {"queue": "sim.analog"},
    },
    beat_schedule={
        "cleanup-expired-simulations": {
            "task": "arceda.sim.cleanup_expired",
            "schedule": 6 * 3600.0,
        }
    },
)
