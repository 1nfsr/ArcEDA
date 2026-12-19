"""Library & Simulation application services (shared by REST, Workers, and MCP)."""

from __future__ import annotations

import copy
import json
from pathlib import Path
from typing import Any

from ..domain.errors import NotFoundError, ValidationError
from ..domain.netlist import validate_and_build_netlist
from ..domain.ports import DocumentRecord, RequestContext, StoragePort
from ..domain.waveform import (
    WaveformDataset,
    measure_waveform_channel,
    query_waveform_viewport,
    read_waveform_metadata,
    write_waveform_bundle,
)
from ..infra.library_repository import SqlAlchemyLibraryRepository
from ..infra.sandbox import SandboxLimits, run_in_sandbox
from ..infra.sim_repository import SimulationJobRecord, SqlAlchemySimulationRepository
from ..plugins.contracts import ExampleCircuitSpec, LibraryItemSpec
from ..plugins.host import PluginHost
from .services import DocumentService


class LibraryService:
    def __init__(
        self,
        plugin_host: PluginHost,
        library_repo: SqlAlchemyLibraryRepository | None = None,
    ) -> None:
        self._plugins = plugin_host
        self._repo = library_repo

    def list_libraries(self) -> list[dict[str, str]]:
        return [
            {"id": p.id, "name": p.name}
            for p in sorted(self._plugins.library_providers.values(), key=lambda x: x.id)
        ]

    def search_items(
        self,
        query: str = "",
        category: str | None = None,
        owner_id: str | None = None,
    ) -> list[LibraryItemSpec]:
        q = query.strip().lower()
        cat = category.strip().lower() if category else None
        results: list[LibraryItemSpec] = []
        all_items: list[LibraryItemSpec] = []
        for provider in sorted(self._plugins.library_providers.values(), key=lambda x: x.id):
            all_items.extend(provider.list_items())
        if self._repo is not None and owner_id:
            all_items.extend(self._repo.list_items_by_owner(owner_id))

        for item in all_items:
            if cat and item.category.lower() != cat:
                continue
            if (
                q
                and q not in item.name.lower()
                and q not in item.id.lower()
                and q not in item.description.lower()
            ):
                continue
            results.append(item)
        return results

    def collect_spice_models(self, owner_id: str | None = None) -> dict[str, str]:
        merged: dict[str, str] = {}
        for provider in sorted(self._plugins.library_providers.values(), key=lambda x: x.id):
            merged.update(provider.get_spice_models())
        if self._repo is not None and owner_id:
            merged.update(self._repo.get_spice_models_by_owner(owner_id))
        return merged

    def import_library_content(
        self,
        format_name: str,
        content: str,
        library_name: str,
        ctx: RequestContext,
        source: str = "User import",
        license_name: str = "Custom",
        sim_defaults: dict[str, Any] | None = None,
    ) -> list[dict[str, Any]]:
        if self._repo is None:
            raise ValidationError("Library repository is not configured.")
        importer = next(
            (
                imp
                for imp in self._plugins.importers.values()
                if format_name.lower() in imp.supported_formats
            ),
            None,
        )
        if importer is None:
            raise ValidationError(f"No importer plugin loaded for format '{format_name}'.")
        try:
            parsed = importer.parse(
                content=content,
                format_name=format_name,
                library_name=library_name,
                source=source,
                license=license_name,
                sim_defaults=sim_defaults,
            )
        except ValueError as exc:
            raise ValidationError(str(exc)) from exc

        lib_id = self._repo.ensure_library(
            owner_id=ctx.owner_id,
            name=library_name.strip() or "Imported",
            source=source,
            license_name=license_name,
        )
        imported: list[dict[str, Any]] = []
        for entry in parsed:
            kind = str(entry.get("kind", "symbol"))
            name = str(entry["name"])
            item_id = self._repo.upsert_item(
                library_id=lib_id,
                kind=kind,
                name=name,
                version=str(entry.get("sourceVersion", "1.0.0")),
                data=entry,
            )
            imported.append({"id": item_id, "kind": kind, "name": name, "libraryId": lib_id})
        return imported

    def list_examples(self) -> list[ExampleCircuitSpec]:
        out: list[ExampleCircuitSpec] = []
        for provider in sorted(self._plugins.library_providers.values(), key=lambda x: x.id):
            out.extend(provider.list_examples())
        return out

    def get_example(self, example_id: str) -> ExampleCircuitSpec:
        for ex in self.list_examples():
            if ex.id == example_id:
                return ex
        raise NotFoundError(f"Example circuit not found: {example_id}")


class SimulationService:
    def __init__(
        self,
        sim_repo: SqlAlchemySimulationRepository,
        documents: DocumentService,
        libraries: LibraryService,
        plugin_host: PluginHost,
        storage: StoragePort,
        executor_mode: str = "local",
        limits: SandboxLimits | None = None,
        retention_days: int = 30,
    ) -> None:
        self._sims = sim_repo
        self._docs = documents
        self._libs = libraries
        self._plugins = plugin_host
        self._storage = storage
        self._executor_mode = executor_mode
        self._limits = limits or SandboxLimits()
        self._retention_days = retention_days

    def validate_document(
        self,
        document_id: str,
        ctx: RequestContext,
        sim_config: dict[str, Any] | None = None,
        engine_id: str = "arceda.spice-ngspice",
    ) -> dict[str, Any]:
        doc = self._docs.get_document(document_id, ctx)
        if doc.kind != "schematic":
            raise ValidationError("Validation requires a schematic document.")

        models = self._libs.collect_spice_models(owner_id=ctx.owner_id)
        build = validate_and_build_netlist(doc.content, sim_config, models)
        issues = list(build.issues)

        engine = self._plugins.simulation_engines.get(engine_id)
        if engine is not None and sim_config is not None:
            issues.extend(engine.validate(build.netlist, sim_config, models))

        netlist_text = ""
        exporter = self._plugins.netlist_exporters.get(engine_id)
        if exporter is not None:
            netlist_text = exporter.export_netlist(build.netlist, sim_config, models)

        return {
            "valid": not any(i.severity == "error" for i in issues),
            "nets": [n.to_dict() for n in build.netlist.connectivity.nets],
            "issues": [i.to_dict() for i in issues],
            "netlist": netlist_text,
        }

    def submit_simulation(
        self,
        document_id: str,
        config: dict[str, Any],
        ctx: RequestContext,
        config_doc_id: str | None = None,
    ) -> SimulationJobRecord:
        doc = self._docs.get_document(document_id, ctx)
        if doc.kind != "schematic":
            raise ValidationError("Simulations can only target schematic documents.")

        engine_id = str(config.get("engine", "arceda.spice-ngspice"))
        engine = self._plugins.simulation_engines.get(engine_id)
        if engine is None:
            raise ValidationError(f"Simulation engine plugin not loaded: {engine_id}")

        models = self._libs.collect_spice_models(owner_id=ctx.owner_id)
        build = validate_and_build_netlist(doc.content, config, models)
        all_issues = [*build.issues, *engine.validate(build.netlist, config, models)]
        errors = [i for i in all_issues if i.severity == "error"]
        if errors:
            summary = "; ".join(f"[{e.code}] {e.message}" for e in errors)
            raise ValidationError(f"Pre-simulation validation failed: {summary}")

        job = self._sims.create(
            project_id=doc.project_id,
            document_id=doc.id,
            engine=engine_id,
            config=config,
            config_doc_id=config_doc_id,
            retention_days=self._retention_days,
        )
        # Snapshot schematic & merged models to StoragePort so remote Workers need zero DB access
        self._storage.put_bytes(
            f"simulations/{job.id}/schematic.json",
            json.dumps(doc.content, sort_keys=True).encode("utf-8"),
        )
        self._storage.put_bytes(
            f"simulations/{job.id}/models.json",
            json.dumps(models, sort_keys=True).encode("utf-8"),
        )
        self._plugins.emit(
            "simulation.queued", {"jobId": job.id, "documentId": doc.id, "engine": engine_id}
        )

        if self._executor_mode == "celery":
            from ..workers.celery_app import celery_app

            celery_app.send_task(
                "arceda.sim.analog.run_simulation",
                args=[job.id],
                queue=engine.queue,
            )
            return job

        return self.execute_job(job.id)

    def execute_job(self, job_id: str) -> SimulationJobRecord:
        job = self._sims.get_by_id_internal(job_id)
        if job is None:
            raise NotFoundError(f"Simulation job not found: {job_id}")

        engine = self._plugins.simulation_engines.get(job.engine)
        if engine is None:
            updated = self._sims.mark_finished(
                job_id, "failed", "", None, f"Engine not loaded: {job.engine}"
            )
            assert updated is not None
            return updated

        self._sims.mark_running(job_id)
        self._plugins.emit("simulation.started", {"jobId": job_id, "engine": job.engine})

        prefix = f"simulations/{job_id}"
        try:
            doc_content = json.loads(
                self._storage.get_bytes(f"{prefix}/schematic.json").decode("utf-8")
            )
            if self._storage.exists(f"{prefix}/models.json"):
                models = json.loads(
                    self._storage.get_bytes(f"{prefix}/models.json").decode("utf-8")
                )
            else:
                models = self._libs.collect_spice_models()
            build = validate_and_build_netlist(doc_content, job.config, models)
            input_files = engine.build_input(build.netlist, job.config, models)

            if input_files:
                self._storage.put_bytes(
                    f"{prefix}/netlist.cir", input_files[0].content.encode("utf-8")
                )

            def _parse_hook(workdir: Path, version: str) -> WaveformDataset:
                return engine.parse_result(workdir, job.config, version)

            run_res, parsed = run_in_sandbox(
                spec_factory=engine.run_spec,
                input_files=input_files,
                limits=self._limits,
                post_run=_parse_hook,
            )

            log_text = f"--- STDOUT ---\n{run_res.stdout}\n--- STDERR ---\n{run_res.stderr}\n"
            self._storage.put_bytes(f"{prefix}/engine.log", log_text.encode("utf-8"))

            hints = engine.parse_errors(run_res.stdout, run_res.stderr)
            self._storage.put_bytes(
                f"{prefix}/hints.json",
                json.dumps(
                    [
                        {"code": h.code, "message": h.message, "suggestion": h.suggestion}
                        for h in hints
                    ],
                    indent=2,
                ).encode("utf-8"),
            )

            if run_res.timed_out:
                err_msg = f"Simulation timed out after {self._limits.timeout_sec}s."
                fin = self._sims.mark_finished(
                    job_id, "failed", run_res.engine_version, prefix, err_msg
                )
                self._plugins.emit("simulation.failed", {"jobId": job_id, "error": err_msg})
                assert fin is not None
                return fin

            if run_res.returncode != 0 or parsed is None:
                hint_msg = (
                    hints[0].message if hints else f"Engine exited with code {run_res.returncode}."
                )
                fin = self._sims.mark_finished(
                    job_id, "failed", run_res.engine_version, prefix, hint_msg
                )
                self._plugins.emit("simulation.failed", {"jobId": job_id, "error": hint_msg})
                assert fin is not None
                return fin

            assert isinstance(parsed, WaveformDataset)
            write_waveform_bundle(parsed, self._storage, f"{prefix}/waves")
            fin = self._sims.mark_finished(
                job_id, "succeeded", run_res.engine_version, prefix, None
            )
            self._plugins.emit("simulation.finished", {"jobId": job_id, "status": "succeeded"})
            assert fin is not None
            return fin
        except Exception as exc:
            err_msg = str(exc)
            fin = self._sims.mark_finished(job_id, "failed", "", prefix, err_msg)
            self._plugins.emit("simulation.failed", {"jobId": job_id, "error": err_msg})
            assert fin is not None
            return fin

    def get_job(self, job_id: str, ctx: RequestContext) -> SimulationJobRecord:
        job = self._sims.get_by_id(job_id, ctx.owner_id)
        if job is None:
            raise NotFoundError(f"Simulation job not found: {job_id}")
        return job

    def list_jobs(self, document_id: str, ctx: RequestContext) -> list[SimulationJobRecord]:
        self._docs.get_document(document_id, ctx)
        return self._sims.list_by_document(document_id, ctx.owner_id)

    def get_job_metadata(self, job: SimulationJobRecord) -> dict[str, Any] | None:
        if job.status != "succeeded" or not job.result_ref:
            return None
        try:
            return read_waveform_metadata(self._storage, f"{job.result_ref}/waves")
        except Exception:
            return None

    def get_job_artifacts(self, job_id: str, ctx: RequestContext) -> dict[str, Any]:
        job = self.get_job(job_id, ctx)
        prefix = job.result_ref or f"simulations/{job.id}"
        netlist = (
            self._storage.get_bytes(f"{prefix}/netlist.cir").decode("utf-8", errors="replace")
            if self._storage.exists(f"{prefix}/netlist.cir")
            else ""
        )
        log = (
            self._storage.get_bytes(f"{prefix}/engine.log").decode("utf-8", errors="replace")
            if self._storage.exists(f"{prefix}/engine.log")
            else ""
        )
        hints = (
            json.loads(self._storage.get_bytes(f"{prefix}/hints.json").decode("utf-8"))
            if self._storage.exists(f"{prefix}/hints.json")
            else []
        )
        return {"jobId": job.id, "netlist": netlist, "log": log, "hints": hints}

    def get_waves(
        self,
        job_id: str,
        ctx: RequestContext,
        channels: list[str] | None = None,
        x_min: float | None = None,
        x_max: float | None = None,
        max_points: int = 2000,
    ) -> dict[str, Any]:
        job = self.get_job(job_id, ctx)
        if job.status != "succeeded" or not job.result_ref:
            raise ValidationError(
                f"Simulation job {job_id} has no waveform results (status={job.status})."
            )
        return query_waveform_viewport(
            storage=self._storage,
            prefix=f"{job.result_ref}/waves",
            channels=channels,
            x_min=x_min,
            x_max=x_max,
            max_points=max(10, min(max_points, 20000)),
        )

    def measure_channel(
        self,
        job_id: str,
        channel: str,
        ctx: RequestContext,
        x_min: float | None = None,
        x_max: float | None = None,
    ) -> dict[str, Any]:
        job = self.get_job(job_id, ctx)
        if job.status != "succeeded" or not job.result_ref:
            raise ValidationError(f"Simulation job {job_id} has no waveform results.")
        try:
            return measure_waveform_channel(
                storage=self._storage,
                prefix=f"{job.result_ref}/waves",
                channel=channel,
                x_min=x_min,
                x_max=x_max,
            )
        except ValueError as exc:
            raise ValidationError(str(exc)) from exc

    def import_example_into_project(
        self, project_id: str, example_id: str, ctx: RequestContext
    ) -> tuple[DocumentRecord, list[DocumentRecord]]:
        ex = self._libs.get_example(example_id)
        sch_payload = copy.deepcopy(ex.schematic)
        sch_payload["id"] = "pending"
        sch_doc = self._docs.create_document(
            project_id=project_id,
            kind="schematic",
            name=ex.name,
            content=sch_payload,
            ctx=ctx,
        )
        cfg_docs: list[DocumentRecord] = []
        for cfg in ex.simulation_configs:
            cfg_payload = copy.deepcopy(cfg)
            cfg_payload["id"] = "pending"
            cfg_payload["targetDocumentId"] = sch_doc.id
            cfg_doc = self._docs.create_document(
                project_id=project_id,
                kind="simulation-config",
                name=str(cfg_payload["name"]),
                content=cfg_payload,
                ctx=ctx,
            )
            cfg_docs.append(cfg_doc)
        return sch_doc, cfg_docs

    def cleanup_expired_simulations(self, max_per_project: int = 50) -> dict[str, int]:
        """Reclaim expired or over-quota simulation DB rows and StoragePort artifacts."""
        removed = self._sims.find_and_delete_expired_or_excess(max_per_project=max_per_project)
        files_deleted = 0
        for job in removed:
            prefix = job.result_ref or f"simulations/{job.id}"
            files_deleted += self._storage.delete_prefix(prefix)
        return {"jobsDeleted": len(removed), "filesDeleted": files_deleted}
