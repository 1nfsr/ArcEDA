"""Plugin API v0.1 protocols and manifest contracts."""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Literal, Protocol

from ..domain.netlist import NetlistIR, ValidationIssue
from ..domain.waveform import WaveformDataset

HOST_PLUGIN_API_VERSION = "0.1"
HookHandler = Callable[[dict[str, Any]], None]
PluginStatus = Literal["loaded", "disabled", "failed"]


@dataclass(frozen=True, slots=True)
class PluginManifest:
    id: str
    name: str
    version: str
    api_version: str
    kind: tuple[str, ...]
    entry: str
    description: str = ""
    capabilities: tuple[str, ...] = ()
    config_schema: dict[str, Any] = field(default_factory=dict)
    source_dir: Path | None = None


@dataclass(frozen=True, slots=True)
class McpToolSpec:
    name: str
    description: str
    scope: Literal["read", "write"]
    handler: Callable[..., Any]
    input_schema: dict[str, Any] = field(
        default_factory=lambda: {"type": "object", "properties": {}}
    )


@dataclass(frozen=True, slots=True)
class EngineInputFile:
    filename: str
    content: str


@dataclass(frozen=True, slots=True)
class EngineRunSpec:
    executable: str  # whitelisted tool name, e.g. "ngspice"
    argv: list[str]
    timeout_sec: int = 60


@dataclass(frozen=True, slots=True)
class StructuredErrorHint:
    code: str
    message: str
    suggestion: str


@dataclass(frozen=True, slots=True)
class LibraryItemSpec:
    id: str
    library_id: str
    kind: Literal["symbol", "model"]
    category: str
    name: str
    description: str
    data: dict[str, Any]
    source: str = "ArcEDA Built-in (Original)"
    license: str = "MIT"


@dataclass(frozen=True, slots=True)
class ExampleCircuitSpec:
    id: str
    name: str
    description: str
    schematic: dict[str, Any]
    simulation_configs: list[dict[str, Any]]


class SimulationEnginePlugin(Protocol):
    id: str
    queue: str
    supported_analyses: set[str]

    def validate(
        self, netlist: NetlistIR, config: dict[str, Any], models: dict[str, str]
    ) -> list[ValidationIssue]: ...

    def build_input(
        self, netlist: NetlistIR, config: dict[str, Any], models: dict[str, str]
    ) -> list[EngineInputFile]: ...

    def run_spec(self, workdir: Path, timeout_sec: int = 60) -> EngineRunSpec: ...

    def parse_result(
        self, workdir: Path, config: dict[str, Any], engine_version: str
    ) -> WaveformDataset: ...

    def parse_errors(self, stdout: str, stderr: str) -> list[StructuredErrorHint]: ...


class NetlistExporterPlugin(Protocol):
    id: str
    format_name: str

    def export_netlist(
        self, netlist: NetlistIR, config: dict[str, Any] | None, models: dict[str, str]
    ) -> str: ...


class LibraryProviderPlugin(Protocol):
    id: str
    name: str

    def list_items(self) -> list[LibraryItemSpec]: ...
    def get_spice_models(self) -> dict[str, str]: ...
    def list_examples(self) -> list[ExampleCircuitSpec]: ...


class ImporterPlugin(Protocol):
    id: str
    supported_formats: set[str]

    def parse(self, content: str, format_name: str, **options: Any) -> list[dict[str, Any]]: ...


class AppServicesPort(Protocol):
    """Restricted application service facade exposed to plugins (never raw DB)."""

    def get_host_version(self) -> str: ...
