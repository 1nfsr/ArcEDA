"""SQLAlchemy repository for user-imported KiCad symbols and custom SPICE models."""

from __future__ import annotations

import copy
import uuid
from typing import Any, Literal

from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from ..plugins.contracts import LibraryItemSpec
from .db import LibraryItemORM, LibraryORM


class SqlAlchemyLibraryRepository:
    def __init__(self, session_factory: sessionmaker[Session]) -> None:
        self._sf = session_factory

    def ensure_library(
        self,
        owner_id: str,
        name: str,
        source: str,
        license_name: str,
        metadata: dict[str, Any] | None = None,
    ) -> str:
        with self._sf() as session:
            existing = session.scalar(
                select(LibraryORM).where(
                    LibraryORM.owner_id == owner_id,
                    LibraryORM.name == name,
                )
            )
            if existing is not None:
                return existing.id
            lib_id = f"lib_{uuid.uuid4().hex[:12]}"
            session.add(
                LibraryORM(
                    id=lib_id,
                    name=name,
                    source=source,
                    license=license_name,
                    metadata_json=metadata or {},
                    owner_id=owner_id,
                )
            )
            session.commit()
            return lib_id

    def upsert_item(
        self,
        library_id: str,
        kind: str,
        name: str,
        version: str,
        data: dict[str, Any],
    ) -> str:
        with self._sf() as session:
            existing = session.scalar(
                select(LibraryItemORM).where(
                    LibraryItemORM.library_id == library_id,
                    LibraryItemORM.kind == kind,
                    LibraryItemORM.name == name,
                )
            )
            if existing is not None:
                existing.version = version
                existing.data = copy.deepcopy(data)
                session.commit()
                return existing.id
            item_id = str(data.get("id") or f"item_{uuid.uuid4().hex[:12]}")
            session.add(
                LibraryItemORM(
                    id=item_id,
                    library_id=library_id,
                    kind=kind,
                    name=name,
                    version=version,
                    data=copy.deepcopy(data),
                )
            )
            session.commit()
            return item_id

    def list_items_by_owner(self, owner_id: str) -> list[LibraryItemSpec]:
        stmt = (
            select(LibraryItemORM, LibraryORM)
            .join(LibraryORM, LibraryORM.id == LibraryItemORM.library_id)
            .where(LibraryORM.owner_id == owner_id)
            .order_by(LibraryItemORM.name.asc())
        )
        out: list[LibraryItemSpec] = []
        with self._sf() as session:
            for item, lib in session.execute(stmt).all():
                kind_val: Literal["symbol", "model"] = "model" if item.kind == "model" else "symbol"
                out.append(
                    LibraryItemSpec(
                        id=item.id,
                        library_id=lib.id,
                        kind=kind_val,
                        category=str(item.data.get("category", "Imported")),
                        name=item.name,
                        description=str(item.data.get("description", f"Imported from {lib.name}")),
                        data=copy.deepcopy(
                            {
                                k: v
                                for k, v in item.data.items()
                                if kind_val != "symbol" or k not in {"kind", "category"}
                            }
                        ),
                        source=lib.source,
                        license=lib.license,
                    )
                )
        return out

    def get_spice_models_by_owner(self, owner_id: str) -> dict[str, str]:
        stmt = (
            select(LibraryItemORM)
            .join(LibraryORM, LibraryORM.id == LibraryItemORM.library_id)
            .where(LibraryORM.owner_id == owner_id, LibraryItemORM.kind == "model")
        )
        models: dict[str, str] = {}
        with self._sf() as session:
            for item in session.scalars(stmt).all():
                spice_text = item.data.get("spiceText")
                if isinstance(spice_text, str) and spice_text.strip():
                    models[item.name] = spice_text.strip()
        return models
