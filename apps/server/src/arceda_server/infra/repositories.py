"""SQLAlchemy repository implementations for projects, documents, and revisions."""

from __future__ import annotations

import copy
import uuid
from datetime import UTC, datetime
from typing import Any, cast

from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, sessionmaker

from ..domain.errors import ConflictError, NotFoundError
from ..domain.ports import (
    ChangeSource,
    DocumentRecord,
    DocumentRevisionRecord,
    ProjectRecord,
    RequestContext,
    RevisionKind,
)
from .db import DocumentORM, DocumentRevisionORM, ProjectORM, utcnow


def _ensure_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=UTC)
    return dt.astimezone(UTC)


def _to_project(row: ProjectORM) -> ProjectRecord:
    return ProjectRecord(
        id=row.id,
        name=row.name,
        description=row.description,
        owner_id=row.owner_id,
        created_at=_ensure_utc(row.created_at),
        updated_at=_ensure_utc(row.updated_at),
        deleted_at=_ensure_utc(row.deleted_at) if row.deleted_at else None,
    )


def _to_document(row: DocumentORM) -> DocumentRecord:
    return DocumentRecord(
        id=row.id,
        project_id=row.project_id,
        kind=row.kind,
        name=row.name,
        content=copy.deepcopy(row.content),
        schema_version=row.schema_version,
        revision=row.revision,
        owner_id=row.owner_id,
        created_at=_ensure_utc(row.created_at),
        updated_at=_ensure_utc(row.updated_at),
        deleted_at=_ensure_utc(row.deleted_at) if row.deleted_at else None,
    )


def _to_revision(row: DocumentRevisionORM) -> DocumentRevisionRecord:
    return DocumentRevisionRecord(
        id=row.id,
        document_id=row.document_id,
        revision=row.revision,
        kind=cast(RevisionKind, row.kind),
        content=copy.deepcopy(row.content),
        actor_id=row.actor_id,
        source=cast(ChangeSource, row.source),
        message=row.message,
        created_at=_ensure_utc(row.created_at),
    )


class SqlAlchemyProjectRepository:
    def __init__(self, session_factory: sessionmaker[Session]) -> None:
        self._sf = session_factory

    def create(self, name: str, description: str, owner_id: str) -> ProjectRecord:
        now = utcnow()
        row = ProjectORM(
            id=f"prj_{uuid.uuid4().hex[:12]}",
            name=name,
            description=description,
            owner_id=owner_id,
            created_at=now,
            updated_at=now,
        )
        with self._sf() as session:
            session.add(row)
            session.commit()
            session.refresh(row)
            return _to_project(row)

    def list_by_owner(self, owner_id: str, limit: int, offset: int) -> list[ProjectRecord]:
        stmt = (
            select(ProjectORM)
            .where(ProjectORM.owner_id == owner_id, ProjectORM.deleted_at.is_(None))
            .order_by(ProjectORM.updated_at.desc())
            .limit(limit)
            .offset(offset)
        )
        with self._sf() as session:
            return [_to_project(r) for r in session.scalars(stmt).all()]

    def get_by_id(self, project_id: str, owner_id: str) -> ProjectRecord | None:
        stmt = select(ProjectORM).where(
            ProjectORM.id == project_id,
            ProjectORM.owner_id == owner_id,
            ProjectORM.deleted_at.is_(None),
        )
        with self._sf() as session:
            row = session.scalar(stmt)
            return _to_project(row) if row else None

    def update(
        self,
        project_id: str,
        owner_id: str,
        name: str | None = None,
        description: str | None = None,
    ) -> ProjectRecord | None:
        with self._sf() as session:
            row = session.scalar(
                select(ProjectORM).where(
                    ProjectORM.id == project_id,
                    ProjectORM.owner_id == owner_id,
                    ProjectORM.deleted_at.is_(None),
                )
            )
            if row is None:
                return None
            if name is not None:
                row.name = name
            if description is not None:
                row.description = description
            row.updated_at = utcnow()
            session.commit()
            session.refresh(row)
            return _to_project(row)

    def soft_delete(self, project_id: str, owner_id: str) -> bool:
        with self._sf() as session:
            row = session.scalar(
                select(ProjectORM).where(
                    ProjectORM.id == project_id,
                    ProjectORM.owner_id == owner_id,
                    ProjectORM.deleted_at.is_(None),
                )
            )
            if row is None:
                return False
            row.deleted_at = utcnow()
            session.commit()
            return True


class SqlAlchemyDocumentRepository:
    def __init__(self, session_factory: sessionmaker[Session]) -> None:
        self._sf = session_factory

    def create(
        self,
        project_id: str,
        kind: str,
        name: str,
        content: dict[str, Any],
        schema_version: int,
        ctx: RequestContext,
        message: str = "Initial version",
    ) -> DocumentRecord:
        now = utcnow()
        doc_id = f"doc_{uuid.uuid4().hex[:12]}"
        if kind == "pcb":
            doc_id = "pcb_" + content["schematicId"]
        stored_content = copy.deepcopy(content)
        if stored_content.get("id") in (None, "", "pending"):
            stored_content["id"] = doc_id

        doc_row = DocumentORM(
            id=doc_id,
            project_id=project_id,
            kind=kind,
            name=name,
            content=stored_content,
            schema_version=schema_version,
            revision=1,
            owner_id=ctx.owner_id,
            created_at=now,
            updated_at=now,
        )
        rev_row = DocumentRevisionORM(
            id=f"rev_{uuid.uuid4().hex[:12]}",
            document_id=doc_id,
            revision=1,
            kind="checkpoint",
            content=stored_content,
            actor_id=ctx.actor_id,
            source=ctx.source,
            message=message,
            created_at=now,
        )
        with self._sf() as session:
            session.add(doc_row)
            session.add(rev_row)
            try:
                session.commit()
            except IntegrityError as exc:
                if kind == "pcb":
                    raise ConflictError("PCB already exists. Reload the project.") from exc
                raise
            session.refresh(doc_row)
            return _to_document(doc_row)

    def list_by_project(
        self, project_id: str, owner_id: str, limit: int, offset: int
    ) -> list[DocumentRecord]:
        stmt = (
            select(DocumentORM)
            .where(
                DocumentORM.project_id == project_id,
                DocumentORM.owner_id == owner_id,
                DocumentORM.deleted_at.is_(None),
            )
            .order_by(DocumentORM.updated_at.desc())
            .limit(limit)
            .offset(offset)
        )
        with self._sf() as session:
            return [_to_document(r) for r in session.scalars(stmt).all()]

    def get_by_id(self, document_id: str, owner_id: str) -> DocumentRecord | None:
        stmt = select(DocumentORM).where(
            DocumentORM.id == document_id,
            DocumentORM.owner_id == owner_id,
            DocumentORM.deleted_at.is_(None),
        )
        with self._sf() as session:
            row = session.scalar(stmt)
            return _to_document(row) if row else None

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
    ) -> DocumentRecord:
        now = utcnow()
        with self._sf() as session:
            doc = session.scalar(
                select(DocumentORM).where(
                    DocumentORM.id == document_id,
                    DocumentORM.owner_id == ctx.owner_id,
                    DocumentORM.deleted_at.is_(None),
                )
            )
            if doc is None:
                raise NotFoundError(f"Document not found: {document_id}")
            if doc.revision != base_revision:
                raise ConflictError(
                    f"Revision conflict for document {document_id}: "
                    f"expected {base_revision}, current is {doc.revision}."
                )

            new_revision = doc.revision + 1
            stored_content = copy.deepcopy(content)
            # Claim this revision before touching history, including merged autosaves.
            claimed = session.scalar(
                update(DocumentORM)
                .where(
                    DocumentORM.id == document_id,
                    DocumentORM.owner_id == ctx.owner_id,
                    DocumentORM.deleted_at.is_(None),
                    DocumentORM.revision == base_revision,
                )
                .values(revision=new_revision)
                .returning(DocumentORM.id)
            )
            if claimed is None:
                raise ConflictError("Revision conflict. Reload the document.")
            doc.content = stored_content
            doc.schema_version = schema_version
            doc.revision = new_revision
            if name is not None:
                doc.name = name
            doc.updated_at = now

            if kind == "autosave":
                latest_rev = session.scalar(
                    select(DocumentRevisionORM)
                    .where(DocumentRevisionORM.document_id == document_id)
                    .order_by(DocumentRevisionORM.revision.desc())
                    .limit(1)
                )
                can_merge = (
                    latest_rev is not None
                    and latest_rev.kind == "autosave"
                    and latest_rev.actor_id == ctx.actor_id
                    and latest_rev.source == ctx.source
                    and (now - _ensure_utc(latest_rev.created_at)).total_seconds()
                    <= autosave_window_sec
                )
                if can_merge and latest_rev is not None:
                    latest_rev.revision = new_revision
                    latest_rev.content = stored_content
                    latest_rev.message = message or latest_rev.message
                    latest_rev.created_at = now
                else:
                    session.add(
                        DocumentRevisionORM(
                            id=f"rev_{uuid.uuid4().hex[:12]}",
                            document_id=document_id,
                            revision=new_revision,
                            kind="autosave",
                            content=stored_content,
                            actor_id=ctx.actor_id,
                            source=ctx.source,
                            message=message or "Autosave",
                            created_at=now,
                        )
                    )
                    session.flush()
                    autosaves = session.scalars(
                        select(DocumentRevisionORM)
                        .where(
                            DocumentRevisionORM.document_id == document_id,
                            DocumentRevisionORM.kind == "autosave",
                        )
                        .order_by(DocumentRevisionORM.revision.desc())
                    ).all()
                    for stale in autosaves[autosave_max_count:]:
                        session.delete(stale)
            else:
                session.add(
                    DocumentRevisionORM(
                        id=f"rev_{uuid.uuid4().hex[:12]}",
                        document_id=document_id,
                        revision=new_revision,
                        kind="checkpoint",
                        content=stored_content,
                        actor_id=ctx.actor_id,
                        source=ctx.source,
                        message=message or f"Checkpoint r{new_revision}",
                        created_at=now,
                    )
                )

            session.commit()
            session.refresh(doc)
            return _to_document(doc)

    def soft_delete(self, document_id: str, owner_id: str) -> bool:
        with self._sf() as session:
            doc = session.scalar(
                select(DocumentORM).where(
                    DocumentORM.id == document_id,
                    DocumentORM.owner_id == owner_id,
                    DocumentORM.deleted_at.is_(None),
                )
            )
            if doc is None:
                return False
            doc.deleted_at = utcnow()
            session.commit()
            return True

    def list_revisions(
        self, document_id: str, owner_id: str, limit: int, offset: int
    ) -> list[DocumentRevisionRecord]:
        stmt = (
            select(DocumentRevisionORM)
            .join(DocumentORM, DocumentORM.id == DocumentRevisionORM.document_id)
            .where(
                DocumentRevisionORM.document_id == document_id,
                DocumentORM.owner_id == owner_id,
                DocumentORM.deleted_at.is_(None),
            )
            .order_by(DocumentRevisionORM.revision.desc())
            .limit(limit)
            .offset(offset)
        )
        with self._sf() as session:
            return [_to_revision(r) for r in session.scalars(stmt).all()]

    def get_revision(
        self, document_id: str, revision: int, owner_id: str
    ) -> DocumentRevisionRecord | None:
        stmt = (
            select(DocumentRevisionORM)
            .join(DocumentORM, DocumentORM.id == DocumentRevisionORM.document_id)
            .where(
                DocumentRevisionORM.document_id == document_id,
                DocumentRevisionORM.revision == revision,
                DocumentORM.owner_id == owner_id,
                DocumentORM.deleted_at.is_(None),
            )
        )
        with self._sf() as session:
            row = session.scalar(stmt)
            return _to_revision(row) if row else None
