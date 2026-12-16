"""Simulation job persistence repository."""

from __future__ import annotations

import copy
import uuid
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from .db import ProjectORM, SimulationJobORM, utcnow


def _ensure_utc(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=UTC)
    return dt.astimezone(UTC)


@dataclass(frozen=True, slots=True)
class SimulationJobRecord:
    id: str
    project_id: str
    document_id: str
    config_doc_id: str | None
    engine: str
    engine_version: str
    config: dict[str, Any]
    status: str
    error: str | None
    result_ref: str | None
    created_at: datetime
    started_at: datetime | None
    finished_at: datetime | None
    expires_at: datetime | None


def _to_job(row: SimulationJobORM) -> SimulationJobRecord:
    return SimulationJobRecord(
        id=row.id,
        project_id=row.project_id,
        document_id=row.document_id,
        config_doc_id=row.config_doc_id,
        engine=row.engine,
        engine_version=row.engine_version,
        config=copy.deepcopy(row.config),
        status=row.status,
        error=row.error,
        result_ref=row.result_ref,
        created_at=_ensure_utc(row.created_at) or utcnow(),
        started_at=_ensure_utc(row.started_at),
        finished_at=_ensure_utc(row.finished_at),
        expires_at=_ensure_utc(row.expires_at),
    )


class SqlAlchemySimulationRepository:
    def __init__(self, session_factory: sessionmaker[Session]) -> None:
        self._sf = session_factory

    def create(
        self,
        project_id: str,
        document_id: str,
        engine: str,
        config: dict[str, Any],
        config_doc_id: str | None = None,
        retention_days: int = 30,
    ) -> SimulationJobRecord:
        now = utcnow()
        row = SimulationJobORM(
            id=f"sim_{uuid.uuid4().hex[:12]}",
            project_id=project_id,
            document_id=document_id,
            config_doc_id=config_doc_id,
            engine=engine,
            engine_version="",
            config=copy.deepcopy(config),
            status="queued",
            created_at=now,
            expires_at=now + timedelta(days=retention_days),
        )
        with self._sf() as session:
            session.add(row)
            session.commit()
            session.refresh(row)
            return _to_job(row)

    def get_by_id(self, job_id: str, owner_id: str) -> SimulationJobRecord | None:
        stmt = (
            select(SimulationJobORM)
            .join(ProjectORM, ProjectORM.id == SimulationJobORM.project_id)
            .where(
                SimulationJobORM.id == job_id,
                ProjectORM.owner_id == owner_id,
                ProjectORM.deleted_at.is_(None),
            )
        )
        with self._sf() as session:
            row = session.scalar(stmt)
            return _to_job(row) if row else None

    def get_by_id_internal(self, job_id: str) -> SimulationJobRecord | None:
        with self._sf() as session:
            row = session.get(SimulationJobORM, job_id)
            return _to_job(row) if row else None

    def list_by_document(
        self, document_id: str, owner_id: str, limit: int = 50, offset: int = 0
    ) -> list[SimulationJobRecord]:
        stmt = (
            select(SimulationJobORM)
            .join(ProjectORM, ProjectORM.id == SimulationJobORM.project_id)
            .where(
                SimulationJobORM.document_id == document_id,
                ProjectORM.owner_id == owner_id,
                ProjectORM.deleted_at.is_(None),
            )
            .order_by(SimulationJobORM.created_at.desc())
            .limit(limit)
            .offset(offset)
        )
        with self._sf() as session:
            return [_to_job(r) for r in session.scalars(stmt).all()]

    def mark_running(self, job_id: str) -> None:
        with self._sf() as session:
            row = session.get(SimulationJobORM, job_id)
            if row:
                row.status = "running"
                row.started_at = utcnow()
                session.commit()

    def mark_finished(
        self,
        job_id: str,
        status: str,
        engine_version: str,
        result_ref: str | None,
        error: str | None,
    ) -> SimulationJobRecord | None:
        with self._sf() as session:
            row = session.get(SimulationJobORM, job_id)
            if row is None:
                return None
            row.status = status
            row.engine_version = engine_version
            row.result_ref = result_ref
            row.error = error
            row.finished_at = utcnow()
            session.commit()
            session.refresh(row)
            return _to_job(row)

    def find_and_delete_expired_or_excess(
        self, max_per_project: int = 50, now: datetime | None = None
    ) -> list[SimulationJobRecord]:
        """Delete simulation rows past expires_at or beyond max_per_project newest per project."""
        cutoff = now or utcnow()
        to_delete: dict[str, SimulationJobORM] = {}
        with self._sf() as session:
            all_rows = session.scalars(
                select(SimulationJobORM).order_by(SimulationJobORM.created_at.desc())
            ).all()
            counts_by_project: dict[str, int] = {}
            for row in all_rows:
                exp = _ensure_utc(row.expires_at)
                if exp is not None and exp <= cutoff:
                    to_delete[row.id] = row
                    continue
                cnt = counts_by_project.get(row.project_id, 0) + 1
                counts_by_project[row.project_id] = cnt
                if cnt > max_per_project:
                    to_delete[row.id] = row

            removed_records = [_to_job(r) for r in to_delete.values()]
            for row in to_delete.values():
                session.delete(row)
            if to_delete:
                session.commit()
            return removed_records
