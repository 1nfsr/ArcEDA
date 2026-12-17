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


class LibraryItemResponse(BaseModel):
    id: str
    libraryId: str
    kind: str
    category: str
    name: str
    description: str
    source: str
    license: str
    data: dict[str, Any]


class ExampleSummaryResponse(BaseModel):
    id: str
    name: str
    description: str
    simulationConfigCount: int


class ExampleImportResponse(BaseModel):
    schematic: DocumentResponse
    simulationConfigs: list[DocumentResponse]


class ValidateDocumentRequest(BaseModel):
    simConfig: dict[str, Any] | None = None
    engine: str = "arceda.spice-ngspice"


class SimulationCreateRequest(BaseModel):
    documentId: str
    config: dict[str, Any]
    configDocId: str | None = None


class SimulationMeasureRequest(BaseModel):
    channel: str
    xMin: float | None = None
    xMax: float | None = None


class SimulationJobResponse(BaseModel):
    id: str
    projectId: str
    documentId: str
    configDocId: str | None = None
    engine: str
    engineVersion: str
    config: dict[str, Any]
    status: str
    error: str | None = None
    createdAt: datetime
    startedAt: datetime | None = None
    finishedAt: datetime | None = None
    waveformMetadata: dict[str, Any] | None = None


class LoginRequest(BaseModel):
    password: str = Field(min_length=1)


class AuthMeResponse(BaseModel):
    authMode: str
    authenticated: bool
    actorId: str | None = None
    ownerId: str | None = None
    scopes: list[str] = Field(default_factory=list)


class ApiTokenCreateRequest(BaseModel):
    name: str = Field(min_length=1, max_length=128)
    scope: Literal["read", "write"] = "read"
    expiresInDays: int | None = Field(default=None, ge=1, le=3650)


class ApiTokenResponse(BaseModel):
    id: str
    name: str
    scope: str
    lastUsedAt: datetime | None = None
    expiresAt: datetime | None = None
    createdAt: datetime


class ApiTokenCreatedResponse(ApiTokenResponse):
    token: str


class LibraryImportRequest(BaseModel):
    format: Literal["kicad_sym", "spice_model"]
    libraryName: str = Field(default="Imported", min_length=1, max_length=128)
    content: str = Field(min_length=1)
    source: str = "User import"
    license: str = "Custom"
    simDefaults: dict[str, Any] | None = None


class AuditLogResponse(BaseModel):
    id: str
    actorId: str
    source: str
    action: str
    resourceType: str
    resourceId: str
    paramsSummary: dict[str, Any]
    status: str
    durationMs: int
    createdAt: datetime
