"""FastAPI application factory, DI wiring, REST routes, health probes, and WebSocket endpoint."""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from dataclasses import dataclass
from typing import Annotated, Any

from fastapi import Depends, FastAPI, Header, Query, Request, WebSocket, WebSocketDisconnect, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy.engine import Engine

from ..application.services import DocumentService, PluginService, ProjectService
from ..domain.errors import (
    CommandError,
    ConflictError,
    NotFoundError,
    UnauthorizedError,
    ValidationError,
)
from ..domain.ports import (
    DocumentRecord,
    DocumentRevisionRecord,
    ProjectRecord,
    RequestContext,
)
from ..infra.auth import AuthProvider, build_auth_provider
from ..infra.config import Settings
from ..infra.db import Base, check_db_ready, create_db_engine, create_session_factory
from ..infra.repositories import SqlAlchemyDocumentRepository, SqlAlchemyProjectRepository
from ..infra.storage import LocalFilesystemStorage
from ..plugins.host import PluginHost
from .schemas import (
    DocumentCommandRequest,
    DocumentCreateRequest,
    DocumentResponse,
    DocumentRestoreRequest,
    DocumentRevisionResponse,
    DocumentSaveRequest,
    PluginResponse,
    ProjectCreateRequest,
    ProjectResponse,
    ProjectUpdateRequest,
)


@dataclass
class AppContainer:
    settings: Settings
    engine: Engine
    auth: AuthProvider
    plugin_host: PluginHost
    projects: ProjectService
    documents: DocumentService
    plugins: PluginService
    storage: LocalFilesystemStorage


def _to_project_dto(rec: ProjectRecord) -> ProjectResponse:
    return ProjectResponse(
        id=rec.id,
        name=rec.name,
        description=rec.description,
        ownerId=rec.owner_id,
        createdAt=rec.created_at,
        updatedAt=rec.updated_at,
    )


def _to_doc_dto(rec: DocumentRecord) -> DocumentResponse:
    return DocumentResponse(
        id=rec.id,
        projectId=rec.project_id,
        kind=rec.kind,
        name=rec.name,
        content=rec.content,
        schemaVersion=rec.schema_version,
        revision=rec.revision,
        ownerId=rec.owner_id,
        createdAt=rec.created_at,
        updatedAt=rec.updated_at,
    )


def _to_rev_dto(rec: DocumentRevisionRecord) -> DocumentRevisionResponse:
    return DocumentRevisionResponse(
        id=rec.id,
        documentId=rec.document_id,
        revision=rec.revision,
        kind=rec.kind,
        actorId=rec.actor_id,
        source=rec.source,
        message=rec.message,
        createdAt=rec.created_at,
    )


def create_app(settings: Settings | None = None) -> FastAPI:
    cfg = settings or Settings()

    if cfg.database_url.startswith("sqlite:///"):
        db_file = cfg.database_url.removeprefix("sqlite:///")
        if db_file and db_file != ":memory:":
            from pathlib import Path

            Path(db_file).parent.mkdir(parents=True, exist_ok=True)

    engine = create_db_engine(cfg.database_url)
    Base.metadata.create_all(bind=engine)
    sf = create_session_factory(engine)

    plugin_host = PluginHost()
    project_repo = SqlAlchemyProjectRepository(sf)
    doc_repo = SqlAlchemyDocumentRepository(sf)

    container = AppContainer(
        settings=cfg,
        engine=engine,
        auth=build_auth_provider(cfg),
        plugin_host=plugin_host,
        projects=ProjectService(repo=project_repo, plugin_host=plugin_host),
        documents=DocumentService(
            doc_repo=doc_repo,
            project_repo=project_repo,
            plugin_host=plugin_host,
            autosave_window_sec=cfg.autosave_merge_window_sec,
            autosave_max_count=cfg.autosave_max_count,
        ),
        plugins=PluginService(host=plugin_host),
        storage=LocalFilesystemStorage(cfg.storage_dir),
    )

    @asynccontextmanager
    async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
        container.plugin_host.discover_and_load(cfg.plugins_dirs)
        yield
        engine.dispose()

    app = FastAPI(title="ArcEDA API", version="0.1.0", lifespan=lifespan)
    app.state.container = container

    app.add_middleware(
        CORSMiddleware,
        allow_origins=cfg.allowed_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.exception_handler(NotFoundError)
    async def _handle_not_found(_req: Request, exc: NotFoundError) -> JSONResponse:
        return JSONResponse(status_code=404, content={"detail": str(exc)})

    @app.exception_handler(ConflictError)
    async def _handle_conflict(_req: Request, exc: ConflictError) -> JSONResponse:
        return JSONResponse(status_code=409, content={"detail": str(exc)})

    @app.exception_handler(ValidationError)
    @app.exception_handler(CommandError)
    async def _handle_validation(_req: Request, exc: Exception) -> JSONResponse:
        return JSONResponse(status_code=422, content={"detail": str(exc)})

    @app.exception_handler(UnauthorizedError)
    async def _handle_unauthorized(_req: Request, exc: UnauthorizedError) -> JSONResponse:
        return JSONResponse(status_code=401, content={"detail": str(exc)})

    def get_ctx(
        request: Request,
        authorization: Annotated[str | None, Header()] = None,
    ) -> RequestContext:
        cookie = request.cookies.get("arceda_session")
        return container.auth.authenticate_headers(authorization, cookie)

    CtxDep = Annotated[RequestContext, Depends(get_ctx)]

    # --- Probes (K8s-ready) ---
    @app.get("/health")
    def health() -> dict[str, str]:
        return {"status": "ok"}

    @app.get("/ready")
    def ready() -> JSONResponse:
        db_ok = check_db_ready(container.engine)
        code = status.HTTP_200_OK if db_ok else status.HTTP_503_SERVICE_UNAVAILABLE
        return JSONResponse(
            status_code=code,
            content={"status": "ready" if db_ok else "degraded", "database": db_ok},
        )

    # --- Projects ---
    @app.get("/api/v1/projects", response_model=list[ProjectResponse])
    def list_projects(
        ctx: CtxDep,
        limit: int = Query(default=50, ge=1, le=200),
        offset: int = Query(default=0, ge=0),
    ) -> list[ProjectResponse]:
        return [_to_project_dto(p) for p in container.projects.list_projects(ctx, limit, offset)]

    @app.post("/api/v1/projects", response_model=ProjectResponse, status_code=201)
    def create_project(body: ProjectCreateRequest, ctx: CtxDep) -> ProjectResponse:
        return _to_project_dto(
            container.projects.create_project(body.name, body.description, ctx)
        )

    @app.get("/api/v1/projects/{project_id}", response_model=ProjectResponse)
    def get_project(project_id: str, ctx: CtxDep) -> ProjectResponse:
        return _to_project_dto(container.projects.get_project(project_id, ctx))

    @app.patch("/api/v1/projects/{project_id}", response_model=ProjectResponse)
    def update_project(
        project_id: str, body: ProjectUpdateRequest, ctx: CtxDep
    ) -> ProjectResponse:
        return _to_project_dto(
            container.projects.update_project(project_id, ctx, body.name, body.description)
        )

    @app.delete("/api/v1/projects/{project_id}", status_code=204)
    def delete_project(project_id: str, ctx: CtxDep) -> None:
        container.projects.delete_project(project_id, ctx)

    # --- Documents & Revisions ---
    @app.get("/api/v1/projects/{project_id}/documents", response_model=list[DocumentResponse])
    def list_documents(
        project_id: str,
        ctx: CtxDep,
        limit: int = Query(default=50, ge=1, le=200),
        offset: int = Query(default=0, ge=0),
    ) -> list[DocumentResponse]:
        return [
            _to_doc_dto(d)
            for d in container.documents.list_documents(project_id, ctx, limit, offset)
        ]

    @app.post(
        "/api/v1/projects/{project_id}/documents",
        response_model=DocumentResponse,
        status_code=201,
    )
    def create_document(
        project_id: str, body: DocumentCreateRequest, ctx: CtxDep
    ) -> DocumentResponse:
        return _to_doc_dto(
            container.documents.create_document(project_id, body.kind, body.name, body.content, ctx)
        )

    @app.get("/api/v1/documents/{document_id}", response_model=DocumentResponse)
    def get_document(document_id: str, ctx: CtxDep) -> DocumentResponse:
        return _to_doc_dto(container.documents.get_document(document_id, ctx))

    @app.patch("/api/v1/documents/{document_id}", response_model=DocumentResponse)
    def save_document(
        document_id: str, body: DocumentSaveRequest, ctx: CtxDep
    ) -> DocumentResponse:
        return _to_doc_dto(
            container.documents.save_document(
                document_id=document_id,
                base_revision=body.baseRevision,
                content=body.content,
                ctx=ctx,
                kind=body.kind,
                message=body.message,
                name=body.name,
            )
        )

    @app.post("/api/v1/documents/{document_id}/commands", response_model=DocumentResponse)
    def apply_commands(
        document_id: str, body: DocumentCommandRequest, ctx: CtxDep
    ) -> DocumentResponse:
        return _to_doc_dto(
            container.documents.apply_document_command(
                document_id=document_id,
                base_revision=body.baseRevision,
                command=body.command,
                ctx=ctx,
                revision_kind=body.kind,
                message=body.message,
            )
        )

    @app.delete("/api/v1/documents/{document_id}", status_code=204)
    def delete_document(document_id: str, ctx: CtxDep) -> None:
        container.documents.delete_document(document_id, ctx)

    @app.get(
        "/api/v1/documents/{document_id}/revisions",
        response_model=list[DocumentRevisionResponse],
    )
    def list_revisions(
        document_id: str,
        ctx: CtxDep,
        limit: int = Query(default=50, ge=1, le=200),
        offset: int = Query(default=0, ge=0),
    ) -> list[DocumentRevisionResponse]:
        return [
            _to_rev_dto(r)
            for r in container.documents.list_revisions(document_id, ctx, limit, offset)
        ]

    @app.post(
        "/api/v1/documents/{document_id}/revisions/{revision}/restore",
        response_model=DocumentResponse,
    )
    def restore_revision(
        document_id: str, revision: int, body: DocumentRestoreRequest, ctx: CtxDep
    ) -> DocumentResponse:
        return _to_doc_dto(
            container.documents.restore_revision(
                document_id=document_id,
                target_revision=revision,
                base_revision=body.baseRevision,
                ctx=ctx,
                message=body.message,
            )
        )

    # --- Plugins ---
    @app.get("/api/v1/plugins", response_model=list[PluginResponse])
    def list_plugins(ctx: CtxDep) -> list[PluginResponse]:
        _ = ctx
        return [
            PluginResponse(
                id=p.manifest.id,
                name=p.manifest.name,
                version=p.manifest.version,
                apiVersion=p.manifest.api_version,
                kind=list(p.manifest.kind),
                status=p.status,
                error=p.error,
                registeredExtensions=list(p.registered_extensions),
            )
            for p in container.plugins.list_plugins()
        ]

    # --- WebSocket skeleton (with Origin & session checks) ---
    @app.websocket("/ws/events")
    async def ws_events(websocket: WebSocket, project_id: str = "") -> None:
        origin = websocket.headers.get("origin")
        if origin and origin not in cfg.allowed_origins:
            await websocket.close(code=1008)
            return
        try:
            container.auth.authenticate_headers(
                websocket.headers.get("authorization"),
                websocket.cookies.get("arceda_session"),
            )
        except UnauthorizedError:
            await websocket.close(code=1008)
            return

        await websocket.accept()
        await websocket.send_json({"event": "connected", "projectId": project_id})
        try:
            while True:
                msg: Any = await websocket.receive_text()
                if msg == "ping":
                    await websocket.send_json({"event": "pong"})
        except WebSocketDisconnect:
            return

    return app


app = create_app()
