"""FastAPI application factory, DI wiring, REST routes, health probes, and WebSocket endpoint."""

import asyncio
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from dataclasses import dataclass
from typing import Annotated, Any, Literal

from fastapi import (
    Depends,
    FastAPI,
    Header,
    Query,
    Request,
    Response,
    WebSocket,
    WebSocketDisconnect,
    status,
)
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy.engine import Engine

from ..application.services import DocumentService, PluginService, ProjectService
from ..application.simulation import LibraryService, SimulationService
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
    StoragePort,
)
from ..domain.svg_renderer import render_schematic_png, render_schematic_svg
from ..infra.audit_repository import SqlAlchemyAuditRepository
from ..infra.auth import AuthProvider, build_auth_provider
from ..infra.auth_repository import SqlAlchemyApiTokenRepository
from ..infra.config import Settings
from ..infra.db import Base, check_db_ready, create_db_engine, create_session_factory
from ..infra.event_bus import ProjectEventBus
from ..infra.library_repository import SqlAlchemyLibraryRepository
from ..infra.repositories import SqlAlchemyDocumentRepository, SqlAlchemyProjectRepository
from ..infra.s3_storage import S3Storage
from ..infra.sandbox import SandboxLimits
from ..infra.sim_repository import SimulationJobRecord, SqlAlchemySimulationRepository
from ..infra.storage import LocalFilesystemStorage
from ..mcp.server import McpJsonRpcDispatcher
from ..plugins.host import PluginHost
from .schemas import (
    ApiTokenCreatedResponse,
    ApiTokenCreateRequest,
    ApiTokenResponse,
    AuditLogResponse,
    AuthMeResponse,
    DocumentCommandRequest,
    DocumentCreateRequest,
    DocumentResponse,
    DocumentRestoreRequest,
    DocumentRevisionResponse,
    DocumentSaveRequest,
    ExampleImportResponse,
    ExampleSummaryResponse,
    LibraryImportRequest,
    LibraryItemResponse,
    LoginRequest,
    PluginResponse,
    ProjectCreateRequest,
    ProjectResponse,
    ProjectUpdateRequest,
    SimulationCreateRequest,
    SimulationJobResponse,
    SimulationMeasureRequest,
    ValidateDocumentRequest,
)


@dataclass
class AppContainer:
    settings: Settings
    engine: Engine
    auth: AuthProvider
    tokens: SqlAlchemyApiTokenRepository
    audits: SqlAlchemyAuditRepository
    event_bus: ProjectEventBus
    plugin_host: PluginHost
    projects: ProjectService
    documents: DocumentService
    libraries: LibraryService
    simulations: SimulationService
    plugins: PluginService
    storage: StoragePort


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


def _to_sim_dto(
    rec: SimulationJobRecord, meta: dict[str, Any] | None = None
) -> SimulationJobResponse:
    return SimulationJobResponse(
        id=rec.id,
        projectId=rec.project_id,
        documentId=rec.document_id,
        configDocId=rec.config_doc_id,
        engine=rec.engine,
        engineVersion=rec.engine_version,
        config=rec.config,
        status=rec.status,
        error=rec.error,
        createdAt=rec.created_at,
        startedAt=rec.started_at,
        finishedAt=rec.finished_at,
        waveformMetadata=meta,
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
    sim_repo = SqlAlchemySimulationRepository(sf)
    token_repo = SqlAlchemyApiTokenRepository(sf)
    audit_repo = SqlAlchemyAuditRepository(sf)
    lib_repo = SqlAlchemyLibraryRepository(sf)
    event_bus = ProjectEventBus()

    storage: StoragePort
    if cfg.storage_backend == "s3":
        storage = S3Storage(
            bucket=cfg.s3_bucket,
            endpoint_url=cfg.s3_endpoint or None,
            access_key=cfg.s3_access_key or None,
            secret_key=cfg.s3_secret_key or None,
            region_name=cfg.s3_region,
        )
    else:
        storage = LocalFilesystemStorage(cfg.storage_dir)

    doc_service = DocumentService(
        doc_repo=doc_repo,
        project_repo=project_repo,
        plugin_host=plugin_host,
        autosave_window_sec=cfg.autosave_merge_window_sec,
        autosave_max_count=cfg.autosave_max_count,
    )
    lib_service = LibraryService(plugin_host=plugin_host, library_repo=lib_repo)
    sim_service = SimulationService(
        sim_repo=sim_repo,
        documents=doc_service,
        libraries=lib_service,
        plugin_host=plugin_host,
        storage=storage,
        executor_mode=cfg.sim_executor,
        limits=SandboxLimits(timeout_sec=cfg.sim_timeout_sec, memory_mb=cfg.sim_memory_mb),
        retention_days=cfg.sim_retention_days,
    )

    container = AppContainer(
        settings=cfg,
        engine=engine,
        auth=build_auth_provider(cfg, token_repo=token_repo),
        tokens=token_repo,
        audits=audit_repo,
        event_bus=event_bus,
        plugin_host=plugin_host,
        projects=ProjectService(repo=project_repo, plugin_host=plugin_host),
        documents=doc_service,
        libraries=lib_service,
        simulations=sim_service,
        plugins=PluginService(host=plugin_host),
        storage=storage,
    )
    mcp_dispatcher = McpJsonRpcDispatcher(container, read_only=cfg.mcp_read_only)

    @asynccontextmanager
    async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
        container.event_bus.bind_loop(asyncio.get_running_loop())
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

    def get_write_ctx(ctx: Annotated[RequestContext, Depends(get_ctx)]) -> RequestContext:
        if "write" not in ctx.scopes:
            raise UnauthorizedError("Write scope required for this operation.")
        return ctx

    CtxDep = Annotated[RequestContext, Depends(get_ctx)]
    WriteCtxDep = Annotated[RequestContext, Depends(get_write_ctx)]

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

    # --- Auth & API Tokens ---
    @app.get("/api/v1/auth/me", response_model=AuthMeResponse)
    def auth_me(
        request: Request,
        authorization: Annotated[str | None, Header()] = None,
    ) -> AuthMeResponse:
        cookie = request.cookies.get("arceda_session")
        try:
            ctx = container.auth.authenticate_headers(authorization, cookie)
            return AuthMeResponse(
                authMode=cfg.auth_mode,
                authenticated=True,
                actorId=ctx.actor_id,
                ownerId=ctx.owner_id,
                scopes=sorted(ctx.scopes),
            )
        except UnauthorizedError:
            return AuthMeResponse(authMode=cfg.auth_mode, authenticated=False)

    @app.post("/api/v1/auth/login", response_model=AuthMeResponse)
    def auth_login(body: LoginRequest, response: Response) -> AuthMeResponse:
        token = container.auth.verify_login(body.password)
        response.set_cookie(
            key="arceda_session",
            value=token,
            httponly=True,
            samesite="lax",
            secure=cfg.cookie_secure,
            path="/",
        )
        return AuthMeResponse(
            authMode=cfg.auth_mode,
            authenticated=True,
            actorId=cfg.single_user_owner_id,
            ownerId=cfg.single_user_owner_id,
            scopes=["read", "write"],
        )

    @app.post("/api/v1/auth/logout")
    def auth_logout(response: Response) -> dict[str, bool]:
        response.delete_cookie(key="arceda_session", path="/")
        return {"ok": True}

    @app.get("/api/v1/auth/tokens", response_model=list[ApiTokenResponse])
    def list_api_tokens(ctx: CtxDep) -> list[ApiTokenResponse]:
        return [
            ApiTokenResponse(
                id=t.id,
                name=t.name,
                scope=t.scope,
                lastUsedAt=t.last_used_at,
                expiresAt=t.expires_at,
                createdAt=t.created_at,
            )
            for t in container.tokens.list_by_owner(ctx.owner_id)
        ]

    @app.post("/api/v1/auth/tokens", response_model=ApiTokenCreatedResponse, status_code=201)
    def create_api_token(body: ApiTokenCreateRequest, ctx: WriteCtxDep) -> ApiTokenCreatedResponse:
        rec, plaintext = container.tokens.create(
            owner_id=ctx.owner_id,
            name=body.name,
            scope=body.scope,
            expires_in_days=body.expiresInDays,
        )
        return ApiTokenCreatedResponse(
            id=rec.id,
            name=rec.name,
            scope=rec.scope,
            lastUsedAt=rec.last_used_at,
            expiresAt=rec.expires_at,
            createdAt=rec.created_at,
            token=plaintext,
        )

    @app.delete("/api/v1/auth/tokens/{token_id}", status_code=204)
    def revoke_api_token(token_id: str, ctx: WriteCtxDep) -> None:
        if not container.tokens.revoke(token_id, ctx.owner_id):
            raise NotFoundError(f"API token not found: {token_id}")

    # --- Projects ---
    @app.get("/api/v1/projects", response_model=list[ProjectResponse])
    def list_projects(
        ctx: CtxDep,
        limit: int = Query(default=50, ge=1, le=200),
        offset: int = Query(default=0, ge=0),
    ) -> list[ProjectResponse]:
        return [_to_project_dto(p) for p in container.projects.list_projects(ctx, limit, offset)]

    @app.post("/api/v1/projects", response_model=ProjectResponse, status_code=201)
    def create_project(body: ProjectCreateRequest, ctx: WriteCtxDep) -> ProjectResponse:
        return _to_project_dto(container.projects.create_project(body.name, body.description, ctx))

    @app.get("/api/v1/projects/{project_id}", response_model=ProjectResponse)
    def get_project(project_id: str, ctx: CtxDep) -> ProjectResponse:
        return _to_project_dto(container.projects.get_project(project_id, ctx))

    @app.patch("/api/v1/projects/{project_id}", response_model=ProjectResponse)
    def update_project(
        project_id: str, body: ProjectUpdateRequest, ctx: WriteCtxDep
    ) -> ProjectResponse:
        return _to_project_dto(
            container.projects.update_project(project_id, ctx, body.name, body.description)
        )

    @app.delete("/api/v1/projects/{project_id}", status_code=204)
    def delete_project(project_id: str, ctx: WriteCtxDep) -> None:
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
        project_id: str, body: DocumentCreateRequest, ctx: WriteCtxDep
    ) -> DocumentResponse:
        return _to_doc_dto(
            container.documents.create_document(project_id, body.kind, body.name, body.content, ctx)
        )

    @app.get("/api/v1/documents/{document_id}", response_model=DocumentResponse)
    def get_document(document_id: str, ctx: CtxDep) -> DocumentResponse:
        return _to_doc_dto(container.documents.get_document(document_id, ctx))

    @app.patch("/api/v1/documents/{document_id}", response_model=DocumentResponse)
    def save_document(
        document_id: str, body: DocumentSaveRequest, ctx: WriteCtxDep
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
        document_id: str, body: DocumentCommandRequest, ctx: WriteCtxDep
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
    def delete_document(document_id: str, ctx: WriteCtxDep) -> None:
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
        document_id: str, revision: int, body: DocumentRestoreRequest, ctx: WriteCtxDep
    ) -> DocumentResponse:
        restored = container.documents.restore_revision(
            document_id=document_id,
            target_revision=revision,
            base_revision=body.baseRevision,
            ctx=ctx,
            message=body.message,
        )
        container.event_bus.publish_sync(
            restored.project_id,
            {
                "event": "document.restored",
                "documentId": restored.id,
                "revision": restored.revision,
            },
        )
        return _to_doc_dto(restored)

    @app.get("/api/v1/documents/{document_id}/preview")
    def preview_document(
        document_id: str,
        ctx: CtxDep,
        format: Literal["svg", "png"] = Query(default="svg"),
        theme: Literal["light", "dark"] = Query(default="light"),
        style: Literal["ansi", "iec"] = Query(default="ansi"),
    ) -> Response:
        doc = container.documents.get_document(document_id, ctx)
        if doc.kind != "schematic":
            raise ValidationError("Preview is only supported for schematic documents.")
        if format == "png":
            png = render_schematic_png(doc.content, theme=theme, style=style)
            return Response(content=png, media_type="image/png")
        svg = render_schematic_svg(doc.content, theme=theme, style=style)
        return Response(content=svg, media_type="image/svg+xml")

    # --- Libraries & Built-in Examples ---
    @app.get("/api/v1/libraries")
    def list_libraries(ctx: CtxDep) -> list[dict[str, str]]:
        _ = ctx
        return container.libraries.list_libraries()

    @app.get("/api/v1/libraries/items", response_model=list[LibraryItemResponse])
    def list_library_items(
        ctx: CtxDep,
        q: str = Query(default=""),
        category: str | None = Query(default=None),
    ) -> list[LibraryItemResponse]:
        from ..domain.netlist import model_terminals

        return [
            LibraryItemResponse(
                id=item.id,
                libraryId=item.library_id,
                kind=item.kind,
                category=item.category,
                name=item.name,
                description=item.description,
                source=item.source,
                license=item.license,
                data={**item.data, "terminals": model_terminals(item.data.get("spiceText", ""))[1]}
                if item.kind == "model"
                else item.data,
            )
            for item in container.libraries.search_items(q, category, owner_id=ctx.owner_id)
        ]

    @app.post("/api/v1/libraries/import", status_code=201)
    def import_library(body: LibraryImportRequest, ctx: WriteCtxDep) -> dict[str, Any]:
        imported = container.libraries.import_library_content(
            format_name=body.format,
            content=body.content,
            library_name=body.libraryName,
            ctx=ctx,
            source=body.source,
            license_name=body.license,
            sim_defaults=body.simDefaults,
        )
        return {"importedCount": len(imported), "items": imported}

    @app.get("/api/v1/examples", response_model=list[ExampleSummaryResponse])
    def list_examples(ctx: CtxDep) -> list[ExampleSummaryResponse]:
        _ = ctx
        return [
            ExampleSummaryResponse(
                id=ex.id,
                name=ex.name,
                description=ex.description,
                simulationConfigCount=len(ex.simulation_configs),
            )
            for ex in container.libraries.list_examples()
        ]

    @app.post(
        "/api/v1/projects/{project_id}/examples/{example_id}",
        response_model=ExampleImportResponse,
        status_code=201,
    )
    def import_example(project_id: str, example_id: str, ctx: CtxDep) -> ExampleImportResponse:
        sch, cfgs = container.simulations.import_example_into_project(project_id, example_id, ctx)
        return ExampleImportResponse(
            schematic=_to_doc_dto(sch),
            simulationConfigs=[_to_doc_dto(c) for c in cfgs],
        )

    # --- Validation & Simulations ---
    @app.post("/api/v1/documents/{document_id}/validate")
    def validate_document(
        document_id: str,
        ctx: CtxDep,
        body: ValidateDocumentRequest | None = None,
    ) -> dict[str, Any]:
        req = body or ValidateDocumentRequest()
        return container.simulations.validate_document(
            document_id, ctx, sim_config=req.simConfig, engine_id=req.engine
        )

    @app.post("/api/v1/simulations", response_model=SimulationJobResponse, status_code=201)
    def create_simulation(body: SimulationCreateRequest, ctx: CtxDep) -> SimulationJobResponse:
        job = container.simulations.submit_simulation(
            document_id=body.documentId,
            config=body.config,
            ctx=ctx,
            config_doc_id=body.configDocId,
        )
        return _to_sim_dto(job, container.simulations.get_job_metadata(job))

    @app.get(
        "/api/v1/documents/{document_id}/simulations", response_model=list[SimulationJobResponse]
    )
    def list_document_simulations(document_id: str, ctx: CtxDep) -> list[SimulationJobResponse]:
        return [
            _to_sim_dto(j, container.simulations.get_job_metadata(j))
            for j in container.simulations.list_jobs(document_id, ctx)
        ]

    @app.get("/api/v1/simulations/{job_id}", response_model=SimulationJobResponse)
    def get_simulation(job_id: str, ctx: CtxDep) -> SimulationJobResponse:
        job = container.simulations.get_job(job_id, ctx)
        return _to_sim_dto(job, container.simulations.get_job_metadata(job))

    @app.get("/api/v1/simulations/{job_id}/artifacts")
    def get_simulation_artifacts(job_id: str, ctx: CtxDep) -> dict[str, Any]:
        return container.simulations.get_job_artifacts(job_id, ctx)

    @app.get("/api/v1/simulations/{job_id}/waves")
    def get_simulation_waves(
        job_id: str,
        ctx: CtxDep,
        channels: str | None = Query(default=None),
        x_min: float | None = Query(default=None),
        x_max: float | None = Query(default=None),
        max_points: int = Query(default=2000, ge=10, le=20000),
    ) -> dict[str, Any]:
        chan_list = [c.strip() for c in channels.split(",") if c.strip()] if channels else None
        return container.simulations.get_waves(
            job_id=job_id,
            ctx=ctx,
            channels=chan_list,
            x_min=x_min,
            x_max=x_max,
            max_points=max_points,
        )

    @app.post("/api/v1/simulations/{job_id}/measure")
    def measure_simulation(
        job_id: str, body: SimulationMeasureRequest, ctx: CtxDep
    ) -> dict[str, Any]:
        return container.simulations.measure_channel(
            job_id=job_id,
            channel=body.channel,
            ctx=ctx,
            x_min=body.xMin,
            x_max=body.xMax,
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

    # --- Audit Logs & MCP Streamable HTTP Endpoint ---
    @app.get("/api/v1/audit-logs", response_model=list[AuditLogResponse])
    def list_audit_logs(
        ctx: CtxDep,
        limit: int = Query(default=50, ge=1, le=200),
        offset: int = Query(default=0, ge=0),
        source: str | None = Query(default=None),
    ) -> list[AuditLogResponse]:
        _ = ctx
        return [
            AuditLogResponse(
                id=row.id,
                actorId=row.actor_id,
                source=row.source,
                action=row.action,
                resourceType=row.resource_type,
                resourceId=row.resource_id,
                paramsSummary=row.params_summary,
                status=row.status,
                durationMs=row.duration_ms,
                createdAt=row.created_at,
            )
            for row in container.audits.list_recent(limit=limit, offset=offset, source=source)
        ]

    @app.post("/mcp")
    def mcp_endpoint(payload: dict[str, Any], ctx: CtxDep) -> Response:
        result = mcp_dispatcher.handle_request(payload, ctx)
        if result is None:
            return Response(status_code=status.HTTP_202_ACCEPTED)
        return JSONResponse(content=result)

    @app.delete("/mcp", status_code=204)
    def mcp_close_session(ctx: CtxDep) -> None:
        _ = ctx

    # --- WebSocket (Origin & session checks + Live Watch EventBus) ---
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
        container.event_bus.subscribe(project_id, websocket)
        try:
            await websocket.send_json({"event": "connected", "projectId": project_id})
            while True:
                msg: Any = await websocket.receive_text()
                if msg == "ping":
                    await websocket.send_json({"event": "pong"})
        except (WebSocketDisconnect, ConnectionError):
            return
        finally:
            container.event_bus.unsubscribe(project_id, websocket)

    return app


app = create_app()
