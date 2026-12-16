"""FastAPI request/response DTOs."""

from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, Field


class ProjectCreateRequest(BaseModel):
    name: str = Field(min_length=1, max_length=255)
    description: str = ""


class ProjectUpdateRequest(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=255)
    description: str | None = None


class ProjectResponse(BaseModel):
    id: str
    name: str
    description: str
    ownerId: str
    createdAt: datetime
    updatedAt: datetime


class DocumentCreateRequest(BaseModel):
    kind: Literal["schematic", "simulation-config", "hdl", "pcb"] = "schematic"
    name: str = Field(min_length=1, max_length=255)
    content: dict[str, Any] | None = None


class DocumentSaveRequest(BaseModel):
    baseRevision: int = Field(ge=1)
    content: dict[str, Any]
    kind: Literal["autosave", "checkpoint"] = "autosave"
    message: str = ""
    name: str | None = None


class DocumentCommandRequest(BaseModel):
    baseRevision: int = Field(ge=1)
    command: dict[str, Any]
    kind: Literal["autosave", "checkpoint"] = "checkpoint"
    message: str = "Apply command"


class DocumentRestoreRequest(BaseModel):
    baseRevision: int = Field(ge=1)
    message: str | None = None


class DocumentResponse(BaseModel):
    id: str
    projectId: str
    kind: str
    name: str
    content: dict[str, Any]
    schemaVersion: int
    revision: int
    ownerId: str
    createdAt: datetime
    updatedAt: datetime


class DocumentRevisionResponse(BaseModel):
    id: str
    documentId: str
    revision: int
    kind: Literal["autosave", "checkpoint"]
    actorId: str
    source: str
    message: str
    createdAt: datetime


class PluginResponse(BaseModel):
    id: str
    name: str
    version: str
    apiVersion: str
    kind: list[str]
    status: str
    error: str | None = None
    registeredExtensions: list[str] = Field(default_factory=list)
