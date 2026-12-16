"""SQLAlchemy repository for hashed API / MCP access tokens (`api_tokens`)."""

from __future__ import annotations

import hashlib
import secrets
import uuid
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from .db import ApiTokenORM, utcnow


def _ensure_utc(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=UTC)
    return dt.astimezone(UTC)


def hash_api_token(plaintext: str) -> str:
    return hashlib.sha256(plaintext.encode("utf-8")).hexdigest()


@dataclass(frozen=True, slots=True)
class ApiTokenRecord:
    id: str
    owner_id: str
    name: str
    scope: str  # "read" | "write"
    last_used_at: datetime | None
    expires_at: datetime | None
    revoked_at: datetime | None
    created_at: datetime


def _to_record(row: ApiTokenORM) -> ApiTokenRecord:
    return ApiTokenRecord(
        id=row.id,
        owner_id=row.owner_id,
        name=row.name,
        scope=row.scope,
        last_used_at=_ensure_utc(row.last_used_at),
        expires_at=_ensure_utc(row.expires_at),
        revoked_at=_ensure_utc(row.revoked_at),
        created_at=_ensure_utc(row.created_at) or utcnow(),
    )


class SqlAlchemyApiTokenRepository:
    def __init__(self, session_factory: sessionmaker[Session]) -> None:
        self._sf = session_factory

    def create(
        self,
        owner_id: str,
        name: str,
        scope: str = "read",
        expires_in_days: int | None = None,
    ) -> tuple[ApiTokenRecord, str]:
        plaintext = f"arceda_{secrets.token_urlsafe(32)}"
        now = utcnow()
        expires_at = now + timedelta(days=expires_in_days) if expires_in_days else None
        row = ApiTokenORM(
            id=f"tok_{uuid.uuid4().hex[:12]}",
            owner_id=owner_id,
            name=name.strip(),
            token_hash=hash_api_token(plaintext),
            scope=scope,
            expires_at=expires_at,
            created_at=now,
        )
        with self._sf() as session:
            session.add(row)
            session.commit()
            session.refresh(row)
            return _to_record(row), plaintext

    def list_by_owner(self, owner_id: str) -> list[ApiTokenRecord]:
        stmt = (
            select(ApiTokenORM)
            .where(ApiTokenORM.owner_id == owner_id, ApiTokenORM.revoked_at.is_(None))
            .order_by(ApiTokenORM.created_at.desc())
        )
        with self._sf() as session:
            return [_to_record(r) for r in session.scalars(stmt).all()]

    def revoke(self, token_id: str, owner_id: str) -> bool:
        with self._sf() as session:
            row = session.scalar(
                select(ApiTokenORM).where(
                    ApiTokenORM.id == token_id,
                    ApiTokenORM.owner_id == owner_id,
                    ApiTokenORM.revoked_at.is_(None),
                )
            )
            if row is None:
                return False
            row.revoked_at = utcnow()
            session.commit()
            return True

    def verify_plaintext(self, plaintext: str) -> ApiTokenRecord | None:
        digest = hash_api_token(plaintext)
        now = utcnow()
        with self._sf() as session:
            row = session.scalar(
                select(ApiTokenORM).where(
                    ApiTokenORM.token_hash == digest,
                    ApiTokenORM.revoked_at.is_(None),
                )
            )
            if row is None:
                return None
            exp = _ensure_utc(row.expires_at)
            if exp is not None and exp <= now:
                return None
            row.last_used_at = now
            session.commit()
            session.refresh(row)
            return _to_record(row)
