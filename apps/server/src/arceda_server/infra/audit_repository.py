"""Persistent audit logging repository (`audit_logs`) for MCP tool calls and write operations."""

from __future__ import annotations

import uuid
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from .db import AuditLogORM, utcnow


def _ensure_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=UTC)
    return dt.astimezone(UTC)


@dataclass(frozen=True, slots=True)
class AuditLogRecord:
    id: str
    actor_id: str
    source: str
    action: str
    resource_type: str
    resource_id: str
    params_summary: dict[str, Any]
    status: str
    duration_ms: int
    created_at: datetime


class SqlAlchemyAuditRepository:
    def __init__(self, session_factory: sessionmaker[Session]) -> None:
        self._sf = session_factory

    def record(
        self,
        actor_id: str,
        source: str,
        action: str,
        resource_type: str,
        resource_id: str,
        params_summary: dict[str, Any],
        status: str,
        duration_ms: int,
    ) -> AuditLogRecord:
        now = utcnow()
        row = AuditLogORM(
            id=f"aud_{uuid.uuid4().hex[:12]}",
            actor_id=actor_id,
            source=source,
            action=action,
            resource_type=resource_type,
            resource_id=resource_id,
            params_summary=params_summary,
            status=status,
            duration_ms=max(0, duration_ms),
            created_at=now,
        )
        with self._sf() as session:
            session.add(row)
            session.commit()
            session.refresh(row)
            return AuditLogRecord(
                id=row.id,
                actor_id=row.actor_id,
                source=row.source,
                action=row.action,
                resource_type=row.resource_type,
                resource_id=row.resource_id,
                params_summary=dict(row.params_summary),
                status=row.status,
                duration_ms=row.duration_ms,
                created_at=_ensure_utc(row.created_at),
            )

    def list_recent(
        self, limit: int = 50, offset: int = 0, source: str | None = None
    ) -> list[AuditLogRecord]:
        stmt = select(AuditLogORM)
        if source:
            stmt = stmt.where(AuditLogORM.source == source)
        stmt = stmt.order_by(AuditLogORM.created_at.desc()).limit(limit).offset(offset)
        with self._sf() as session:
            return [
                AuditLogRecord(
                    id=r.id,
                    actor_id=r.actor_id,
                    source=r.source,
                    action=r.action,
                    resource_type=r.resource_type,
                    resource_id=r.resource_id,
                    params_summary=dict(r.params_summary),
                    status=r.status,
                    duration_ms=r.duration_ms,
                    created_at=_ensure_utc(r.created_at),
                )
                for r in session.scalars(stmt).all()
            ]
