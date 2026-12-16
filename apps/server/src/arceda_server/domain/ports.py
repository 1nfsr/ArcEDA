"""Domain entities, RequestContext, and port protocols (hexagonal boundaries)."""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime
from typing import Any, Literal, Protocol

ChangeSource = Literal["web", "mcp", "api", "system"]
RevisionKind = Literal["autosave", "checkpoint"]


@dataclass(frozen=True, slots=True)
class RequestContext:
    actor_id: str
    owner_id: str
    source: ChangeSource = "web"
    scopes: frozenset[str] = field(default_factory=lambda: frozenset({"read", "write"}))


@dataclass(frozen=True, slots=True)
class ProjectRecord:
    id: str
    name: str
    description: str
    owner_id: str
    created_at: datetime
    updated_at: datetime
    deleted_at: datetime | None = None


@dataclass(frozen=True, slots=True)
class DocumentRecord:
    id: str
    project_id: str
    kind: str
    name: str
    content: dict[str, Any]
    schema_version: int
    revision: int
    owner_id: str
    created_at: datetime
    updated_at: datetime
    deleted_at: datetime | None = None


@dataclass(frozen=True, slots=True)
class DocumentRevisionRecord:
    id: str
    document_id: str
    revision: int
    kind: RevisionKind
    content: dict[str, Any]
    actor_id: str
    source: ChangeSource
    message: str
    created_at: datetime


class ProjectRepositoryPort(Protocol):
    def create(self, name: str, description: str, owner_id: str) -> ProjectRecord: ...
    def list_by_owner(self, owner_id: str, limit: int, offset: int) -> list[ProjectRecord]: ...
    def get_by_id(self, project_id: str, owner_id: str) -> ProjectRecord | None: ...
    def update(
        self,
        project_id: str,
        owner_id: str,
        name: str | None = None,
        description: str | None = None,
    ) -> ProjectRecord | None: ...
    def soft_delete(self, project_id: str, owner_id: str) -> bool: ...


class DocumentRepositoryPort(Protocol):
    def create(
        self,
        project_id: str,
        kind: str,
        name: str,
        content: dict[str, Any],
        schema_version: int,
        ctx: RequestContext,
        message: str = "Initial version",
    ) -> DocumentRecord: ...
    def list_by_project(
        self, project_id: str, owner_id: str, limit: int, offset: int
    ) -> list[DocumentRecord]: ...
    def get_by_id(self, document_id: str, owner_id: str) -> DocumentRecord | None: ...
    def save_content(
        self,
        document_id: str,
        base_revision: int,
        content: dict[str, Any],
        schema_version: int,
        kind: RevisionKind,
        ctx: RequestContext,
        message: str,
        autosave_window_sec: int,
        autosave_max_count: int,
        name: str | None = None,
    ) -> DocumentRecord: ...
    def soft_delete(self, document_id: str, owner_id: str) -> bool: ...
    def list_revisions(
        self, document_id: str, owner_id: str, limit: int, offset: int
    ) -> list[DocumentRevisionRecord]: ...
    def get_revision(
        self, document_id: str, revision: int, owner_id: str
    ) -> DocumentRevisionRecord | None: ...


class StoragePort(Protocol):
    def put_bytes(self, key: str, data: bytes) -> str: ...
    def get_bytes(self, key: str) -> bytes: ...
    def exists(self, key: str) -> bool: ...
    def delete(self, key: str) -> None: ...
    def delete_prefix(self, prefix: str) -> int: ...
