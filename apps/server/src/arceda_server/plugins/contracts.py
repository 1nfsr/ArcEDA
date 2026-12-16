"""Plugin API v0.1 protocols and manifest contracts."""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Literal, Protocol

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


class SimulationEnginePlugin(Protocol):
    id: str
    queue: str
    supported_analyses: set[str]


class NetlistExporterPlugin(Protocol):
    id: str
    format_name: str


class LibraryProviderPlugin(Protocol):
    id: str
    name: str


class AppServicesPort(Protocol):
    """Restricted application service facade exposed to plugins (never raw DB)."""

    def get_host_version(self) -> str: ...
