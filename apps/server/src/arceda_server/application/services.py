"""Core application services enforcing domain invariants and plugin event emission."""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field, FiniteFloat, PositiveInt, StrictInt
from pydantic import ValidationError as PayloadError

from ..domain.commands import apply_command, canonicalize_document
from ..domain.errors import NotFoundError, ValidationError
from ..domain.ports import (
    DocumentRecord,
    DocumentRepositoryPort,
    DocumentRevisionRecord,
    ProjectRecord,
    ProjectRepositoryPort,
    RequestContext,
    RevisionKind,
)
from ..plugins.host import LoadedPlugin, PluginHost

SUPPORTED_SCHEMA_VERSION = 1


class BoardPoint(BaseModel):
    x: FiniteFloat
    y: FiniteFloat


class Position(BoardPoint):
    footprint: Literal["R0603", "R0805", "C0603", "C0805", "R-DIN0207", "C-Disc5"] | None = None


class Via(BoardPoint):
    group: StrictInt = Field(ge=0)


class Board(BaseModel):
    kind: Literal["pcb"]
    schemaVersion: Literal[1]
    schematicId: str
    signature: str = Field(min_length=1)
    width: PositiveInt
    height: PositiveInt
    positions: list[Position] = Field(min_length=1)
    traces: list[list[StrictInt | Literal["F.Cu", "B.Cu"]]]
    vias: list[Via] = Field(default_factory=list)


def _validate_document_payload(kind: str, content: dict[str, Any], schema_version: int) -> None:
    if schema_version > SUPPORTED_SCHEMA_VERSION:
        raise ValidationError(
            f"Unsupported schemaVersion {schema_version}; "
            f"server supports up to v{SUPPORTED_SCHEMA_VERSION}."
        )
    if schema_version < 1:
        raise ValidationError(f"Invalid schemaVersion: {schema_version}")
    if kind == "schematic" and "sheets" not in content:
        raise ValidationError("Schematic document must contain 'sheets'.")


class ProjectService:
    def __init__(self, repo: ProjectRepositoryPort, plugin_host: PluginHost) -> None:
        self._repo = repo
        self._plugins = plugin_host

    def create_project(self, name: str, description: str, ctx: RequestContext) -> ProjectRecord:
        clean_name = name.strip()
        if not clean_name:
            raise ValidationError("Project name must not be empty.")
        project = self._repo.create(
            name=clean_name, description=description.strip(), owner_id=ctx.owner_id
        )
        self._plugins.emit(
            "project.created",
            {"projectId": project.id, "ownerId": project.owner_id, "source": ctx.source},
        )
        return project

    def list_projects(
        self, ctx: RequestContext, limit: int = 50, offset: int = 0
    ) -> list[ProjectRecord]:
        return self._repo.list_by_owner(
            owner_id=ctx.owner_id, limit=min(max(limit, 1), 200), offset=max(offset, 0)
        )

    def get_project(self, project_id: str, ctx: RequestContext) -> ProjectRecord:
        project = self._repo.get_by_id(project_id=project_id, owner_id=ctx.owner_id)
        if project is None:
            raise NotFoundError(f"Project not found: {project_id}")
        return project

    def update_project(
        self,
        project_id: str,
        ctx: RequestContext,
        name: str | None = None,
        description: str | None = None,
    ) -> ProjectRecord:
        if name is not None and not name.strip():
            raise ValidationError("Project name must not be empty.")
        project = self._repo.update(
            project_id=project_id,
            owner_id=ctx.owner_id,
            name=name.strip() if name is not None else None,
            description=description.strip() if description is not None else None,
        )
        if project is None:
            raise NotFoundError(f"Project not found: {project_id}")
        return project

    def delete_project(self, project_id: str, ctx: RequestContext) -> None:
        if not self._repo.soft_delete(project_id=project_id, owner_id=ctx.owner_id):
            raise NotFoundError(f"Project not found: {project_id}")


class DocumentService:
    def __init__(
        self,
        doc_repo: DocumentRepositoryPort,
        project_repo: ProjectRepositoryPort,
        plugin_host: PluginHost,
        autosave_window_sec: int = 300,
        autosave_max_count: int = 20,
    ) -> None:
        self._docs = doc_repo
        self._projects = project_repo
        self._plugins = plugin_host
        self._autosave_window_sec = autosave_window_sec
        self._autosave_max_count = autosave_max_count

    def _validate_board(
        self, payload: dict[str, Any], project_id: str, ctx: RequestContext
    ) -> None:
        try:
            board = Board.model_validate(payload, strict=True)
        except PayloadError as exc:
            raise ValidationError("Invalid PCB document.") from exc
        source = self.get_document(board.schematicId, ctx)
        if source.kind != "schematic" or source.project_id != project_id:
            raise ValidationError("PCB requires a schematic in this project.")
        if any(
            not (0 <= p.x <= board.width and 0 <= p.y <= board.height)
            for p in [*board.positions, *board.vias]
        ) or any(
            len(t) not in (2, 3)
            or any(not isinstance(i, int) or i < 0 for i in t[:2])
            or t[0] == t[1]
            or (len(t) == 3 and isinstance(t[2], int))
            for t in board.traces
        ):
            raise ValidationError("Invalid PCB geometry.")

    def create_document(
        self,
        project_id: str,
        kind: str,
        name: str,
        content: dict[str, Any] | None,
        ctx: RequestContext,
    ) -> DocumentRecord:
        project = self._projects.get_by_id(project_id=project_id, owner_id=ctx.owner_id)
        if project is None:
            raise NotFoundError(f"Project not found: {project_id}")
        clean_name = name.strip()
        if not clean_name:
            raise ValidationError("Document name must not be empty.")

        if content is None:
            if kind == "schematic":
                payload: dict[str, Any] = {
                    "schemaVersion": 1,
                    "kind": "schematic",
                    "id": "pending",
                    "name": clean_name,
                    "units": "mm",
                    "libSymbols": {},
                    "sheets": [
                        {
                            "id": "sheet-1",
                            "name": "Sheet1",
                            "components": [],
                            "wires": [],
                            "labels": [],
                            "junctions": [],
                            "directives": [],
                        }
                    ],
                }
            else:
                payload = {"schemaVersion": 1, "kind": kind, "name": clean_name}
        else:
            payload = content

        if kind == "pcb":
            self._validate_board(payload, project_id, ctx)
        schema_version = int(payload.get("schemaVersion", 1))
        _validate_document_payload(kind, payload, schema_version)
        if kind == "schematic":
            payload = canonicalize_document(payload)

        doc = self._docs.create(
            project_id=project_id,
            kind=kind,
            name=clean_name,
            content=payload,
            schema_version=schema_version,
            ctx=ctx,
        )
        self._plugins.emit(
            "document.saved",
            {"documentId": doc.id, "revision": doc.revision, "source": ctx.source},
        )
        return doc

    def list_documents(
        self, project_id: str, ctx: RequestContext, limit: int = 50, offset: int = 0
    ) -> list[DocumentRecord]:
        if self._projects.get_by_id(project_id=project_id, owner_id=ctx.owner_id) is None:
            raise NotFoundError(f"Project not found: {project_id}")
        return self._docs.list_by_project(
            project_id=project_id,
            owner_id=ctx.owner_id,
            limit=min(max(limit, 1), 200),
            offset=max(offset, 0),
        )

    def get_document(self, document_id: str, ctx: RequestContext) -> DocumentRecord:
        doc = self._docs.get_by_id(document_id=document_id, owner_id=ctx.owner_id)
        if doc is None:
            raise NotFoundError(f"Document not found: {document_id}")
        return doc

    def save_document(
        self,
        document_id: str,
        base_revision: int,
        content: dict[str, Any],
        ctx: RequestContext,
        kind: RevisionKind = "autosave",
        message: str = "",
        name: str | None = None,
    ) -> DocumentRecord:
        existing = self.get_document(document_id, ctx)
        if existing.kind == "pcb":
            self._validate_board(content, existing.project_id, ctx)
            if content["schematicId"] != existing.content.get("schematicId"):
                raise ValidationError("Cannot reassign PCB.")
        schema_version = int(content.get("schemaVersion", existing.schema_version))
        _validate_document_payload(existing.kind, content, schema_version)
        normalized = canonicalize_document(content) if existing.kind == "schematic" else content

        updated = self._docs.save_content(
            document_id=document_id,
            base_revision=base_revision,
            content=normalized,
            schema_version=schema_version,
            kind=kind,
            ctx=ctx,
            message=message,
            autosave_window_sec=self._autosave_window_sec,
            autosave_max_count=self._autosave_max_count,
            name=name.strip() if name is not None else None,
        )
        self._plugins.emit(
            "document.saved",
            {"documentId": updated.id, "revision": updated.revision, "source": ctx.source},
        )
        return updated

    def apply_document_command(
        self,
        document_id: str,
        base_revision: int,
        command: dict[str, Any],
        ctx: RequestContext,
        revision_kind: RevisionKind = "checkpoint",
        message: str = "Apply command",
    ) -> DocumentRecord:
        existing = self.get_document(document_id, ctx)
        if existing.kind != "schematic":
            raise ValidationError("Document commands are currently supported for schematic docs.")
        next_content = apply_command(existing.content, command)
        return self.save_document(
            document_id=document_id,
            base_revision=base_revision,
            content=next_content,
            ctx=ctx,
            kind=revision_kind,
            message=message,
        )

    def delete_document(self, document_id: str, ctx: RequestContext) -> None:
        if not self._docs.soft_delete(document_id=document_id, owner_id=ctx.owner_id):
            raise NotFoundError(f"Document not found: {document_id}")

    def list_revisions(
        self, document_id: str, ctx: RequestContext, limit: int = 50, offset: int = 0
    ) -> list[DocumentRevisionRecord]:
        self.get_document(document_id, ctx)
        return self._docs.list_revisions(
            document_id=document_id,
            owner_id=ctx.owner_id,
            limit=min(max(limit, 1), 200),
            offset=max(offset, 0),
        )

    def restore_revision(
        self,
        document_id: str,
        target_revision: int,
        base_revision: int,
        ctx: RequestContext,
        message: str | None = None,
    ) -> DocumentRecord:
        rev = self._docs.get_revision(
            document_id=document_id, revision=target_revision, owner_id=ctx.owner_id
        )
        if rev is None:
            raise NotFoundError(f"Revision {target_revision} not found for document {document_id}")
        return self.save_document(
            document_id=document_id,
            base_revision=base_revision,
            content=rev.content,
            ctx=ctx,
            kind="checkpoint",
            message=message or f"Restored from revision {target_revision}",
        )


class PluginService:
    def __init__(self, host: PluginHost) -> None:
        self._host = host

    def list_plugins(self) -> list[LoadedPlugin]:
        return sorted(self._host.plugins.values(), key=lambda p: p.manifest.id)
