"""ArcEDA ngspice Simulation Engine & Netlist Exporter plugin (arceda.spice-ngspice)."""

from __future__ import annotations

from pathlib import Path
from typing import Any

from arceda_server.domain.netlist import NetlistIR, ValidationIssue
from arceda_server.domain.waveform import WaveformDataset
from arceda_server.plugins.contracts import EngineInputFile, EngineRunSpec, StructuredErrorHint

from .exporter import export_spice_netlist, validate_spice_directives
from .raw_parser import parse_engine_result, parse_ngspice_error_hints


class NgspiceEnginePlugin:
    id = "arceda.spice-ngspice"
    format_name = "spice"
    queue = "sim.analog"
    supported_analyses = {"op", "dc", "ac", "tran"}

    def validate(
        self, netlist: NetlistIR, config: dict[str, Any], models: dict[str, str]
    ) -> list[ValidationIssue]:
        _ = models
        issues = validate_spice_directives(netlist.directives)
        analysis_type = str(config.get("analysis", {}).get("type", "")).lower()
        if analysis_type not in self.supported_analyses:
            issues.append(
                ValidationIssue(
                    severity="error",
                    code="unsupported_analysis",
                    message=f"Unsupported analysis type '{analysis_type}'.",
                )
            )
        return issues

    def export_netlist(
        self, netlist: NetlistIR, config: dict[str, Any] | None, models: dict[str, str]
    ) -> str:
        return export_spice_netlist(netlist, config, models)

    def build_input(
        self, netlist: NetlistIR, config: dict[str, Any], models: dict[str, str]
    ) -> list[EngineInputFile]:
        cir = export_spice_netlist(netlist, config, models)
        return [EngineInputFile(filename="circuit.cir", content=cir)]

    def run_spec(self, workdir: Path, timeout_sec: int = 60) -> EngineRunSpec:
        return EngineRunSpec(
            executable="ngspice",
            argv=["-b", "-r", str(workdir / "output.raw"), str(workdir / "circuit.cir")],
            timeout_sec=timeout_sec,
        )

    def parse_result(
        self, workdir: Path, config: dict[str, Any], engine_version: str
    ) -> WaveformDataset:
        return parse_engine_result(workdir, config, self.id, engine_version)

    def parse_errors(self, stdout: str, stderr: str) -> list[StructuredErrorHint]:
        return parse_ngspice_error_hints(stdout, stderr)


def register(ctx: Any) -> None:
    plugin = NgspiceEnginePlugin()
    ctx.register_simulation_engine(plugin)
    ctx.register_netlist_exporter(plugin)
