"""Celery task entrypoints delegating strictly to Application Services."""

from __future__ import annotations

from ..application.services import DocumentService
from ..application.simulation import LibraryService, SimulationService
from ..domain.ports import StoragePort
from ..infra.config import Settings
from ..infra.db import Base, create_db_engine, create_session_factory
from ..infra.library_repository import SqlAlchemyLibraryRepository
from ..infra.repositories import SqlAlchemyDocumentRepository, SqlAlchemyProjectRepository
from ..infra.s3_storage import S3Storage
from ..infra.sandbox import SandboxLimits
from ..infra.sim_repository import SqlAlchemySimulationRepository
from ..infra.storage import LocalFilesystemStorage
from ..plugins.host import PluginHost
from .celery_app import celery_app


def _build_storage(cfg: Settings) -> StoragePort:
    if cfg.storage_backend == "s3":
        return S3Storage(
            bucket=cfg.s3_bucket,
            endpoint_url=cfg.s3_endpoint or None,
            access_key=cfg.s3_access_key or None,
            secret_key=cfg.s3_secret_key or None,
            region_name=cfg.s3_region,
        )
    return LocalFilesystemStorage(cfg.storage_dir)


@celery_app.task(name="arceda.sim.analog.run_simulation")  # type: ignore[untyped-decorator]
def run_analog_simulation(job_id: str) -> str:
    cfg = Settings()
    engine = create_db_engine(cfg.database_url)
    Base.metadata.create_all(bind=engine)
    sf = create_session_factory(engine)

    plugin_host = PluginHost()
    plugin_host.discover_and_load(cfg.plugins_dirs)

    project_repo = SqlAlchemyProjectRepository(sf)
    doc_repo = SqlAlchemyDocumentRepository(sf)
    sim_repo = SqlAlchemySimulationRepository(sf)
    storage = _build_storage(cfg)
    doc_service = DocumentService(
        doc_repo=doc_repo, project_repo=project_repo, plugin_host=plugin_host
    )
    lib_service = LibraryService(
        plugin_host=plugin_host, library_repo=SqlAlchemyLibraryRepository(sf)
    )
    sim_service = SimulationService(
        sim_repo=sim_repo,
        documents=doc_service,
        libraries=lib_service,
        plugin_host=plugin_host,
        storage=storage,
        executor_mode="local",
        limits=SandboxLimits(timeout_sec=cfg.sim_timeout_sec, memory_mb=cfg.sim_memory_mb),
        retention_days=cfg.sim_retention_days,
    )
    try:
        res = sim_service.execute_job(job_id)
        return res.status
    finally:
        engine.dispose()


@celery_app.task(name="arceda.sim.cleanup_expired")  # type: ignore[untyped-decorator]
def cleanup_expired_simulations_task() -> dict[str, int]:
    cfg = Settings()
    engine = create_db_engine(cfg.database_url)
    Base.metadata.create_all(bind=engine)
    sf = create_session_factory(engine)

    plugin_host = PluginHost()
    project_repo = SqlAlchemyProjectRepository(sf)
    doc_repo = SqlAlchemyDocumentRepository(sf)
    sim_repo = SqlAlchemySimulationRepository(sf)
    storage = _build_storage(cfg)
    doc_service = DocumentService(
        doc_repo=doc_repo, project_repo=project_repo, plugin_host=plugin_host
    )
    lib_service = LibraryService(plugin_host=plugin_host)
    sim_service = SimulationService(
        sim_repo=sim_repo,
        documents=doc_service,
        libraries=lib_service,
        plugin_host=plugin_host,
        storage=storage,
    )
    try:
        return sim_service.cleanup_expired_simulations(max_per_project=cfg.sim_max_per_project)
    finally:
        engine.dispose()
