"""Plugin discovery, SemVer api_version validation, registration, and fault isolation."""

from __future__ import annotations

import importlib
import logging
import sys
import tomllib
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from .contracts import (
    HOST_PLUGIN_API_VERSION,
    AppServicesPort,
    HookHandler,
    ImporterPlugin,
    LibraryProviderPlugin,
    McpToolSpec,
    NetlistExporterPlugin,
    PluginManifest,
    PluginStatus,
    SimulationEnginePlugin,
)

logger = logging.getLogger(__name__)


def parse_api_version(version: str) -> tuple[int, int]:
    parts = version.strip().split(".")
    if len(parts) != 2:
        raise ValueError(f"Invalid api_version '{version}'; expected 'major.minor'")
    return int(parts[0]), int(parts[1])


def is_api_version_compatible(plugin_version: str, host_version: str) -> bool:
    p_maj, p_min = parse_api_version(plugin_version)
    h_maj, h_min = parse_api_version(host_version)
    return p_maj == h_maj and p_min <= h_min


@dataclass
class LoadedPlugin:
    manifest: PluginManifest
    status: PluginStatus
    error: str | None = None
    registered_extensions: list[str] = field(default_factory=list)


class PluginContext:
    """Scoped registration context passed to a plugin's `register(ctx)` entry point."""

    def __init__(self, plugin_id: str, host: PluginHost, services: AppServicesPort) -> None:
        self.plugin_id = plugin_id
        self._host = host
        self._services = services
        self.registered_extensions: list[str] = []

    @property
    def services(self) -> AppServicesPort:
        return self._services

    def register_simulation_engine(self, engine: SimulationEnginePlugin) -> None:
        self._host.simulation_engines[engine.id] = engine
        self.registered_extensions.append(f"simulation-engine:{engine.id}")

    def register_netlist_exporter(self, exporter: NetlistExporterPlugin) -> None:
        self._host.netlist_exporters[exporter.id] = exporter
        self.registered_extensions.append(f"netlist-exporter:{exporter.id}")

    def register_library_provider(self, provider: LibraryProviderPlugin) -> None:
        self._host.library_providers[provider.id] = provider
        self.registered_extensions.append(f"library-provider:{provider.id}")

    def register_importer(self, importer: ImporterPlugin) -> None:
        self._host.importers[importer.id] = importer
        self.registered_extensions.append(f"importer:{importer.id}")

    def register_mcp_tool(self, tool: McpToolSpec) -> None:
        self._host.mcp_tools[tool.name] = tool
        self.registered_extensions.append(f"mcp-tool:{tool.name}")

    def on(self, event: str, handler: HookHandler) -> None:
        self._host.hooks.setdefault(event, []).append((self.plugin_id, handler))
        self.registered_extensions.append(f"hook:{event}")


class _DefaultServicesFacade:
    def get_host_version(self) -> str:
        return HOST_PLUGIN_API_VERSION


class PluginHost:
    """Discovers plugins from configured directories and isolates load/hook failures."""

    def __init__(
        self,
        host_api_version: str = HOST_PLUGIN_API_VERSION,
        services: AppServicesPort | None = None,
    ) -> None:
        self.host_api_version = host_api_version
        self._services: AppServicesPort = services or _DefaultServicesFacade()
        self.plugins: dict[str, LoadedPlugin] = {}
        self.simulation_engines: dict[str, SimulationEnginePlugin] = {}
        self.netlist_exporters: dict[str, NetlistExporterPlugin] = {}
        self.library_providers: dict[str, LibraryProviderPlugin] = {}
        self.importers: dict[str, ImporterPlugin] = {}
        self.mcp_tools: dict[str, McpToolSpec] = {}
        self.hooks: dict[str, list[tuple[str, HookHandler]]] = {}

    def discover_and_load(self, plugin_dirs: list[Path]) -> list[LoadedPlugin]:
        results: list[LoadedPlugin] = []
        for root in plugin_dirs:
            if not root.exists() or not root.is_dir():
                continue
            for manifest_path in sorted(root.glob("*/plugin.toml")):
                loaded = self._load_manifest_file(manifest_path)
                self.plugins[loaded.manifest.id] = loaded
                results.append(loaded)
        return results

    def _load_manifest_file(self, manifest_path: Path) -> LoadedPlugin:
        plugin_dir = manifest_path.parent
        try:
            with manifest_path.open("rb") as f:
                raw = tomllib.load(f)
            manifest = PluginManifest(
                id=str(raw["id"]),
                name=str(raw["name"]),
                version=str(raw["version"]),
                api_version=str(raw["api_version"]),
                kind=tuple(str(k) for k in raw.get("kind", [])),
                entry=str(raw["entry"]),
                description=str(raw.get("description", "")),
                capabilities=tuple(str(c) for c in raw.get("capabilities", [])),
                config_schema=dict(raw.get("config_schema", {})),
                source_dir=plugin_dir,
            )
        except Exception as exc:
            fallback = PluginManifest(
                id=f"invalid.{plugin_dir.name}",
                name=plugin_dir.name,
                version="0.0.0",
                api_version="0.0",
                kind=(),
                entry="",
                source_dir=plugin_dir,
            )
            logger.exception("Failed to parse plugin manifest %s", manifest_path)
            return LoadedPlugin(manifest=fallback, status="failed", error=str(exc))

        if not is_api_version_compatible(manifest.api_version, self.host_api_version):
            msg = (
                f"Incompatible api_version {manifest.api_version} "
                f"(host supports {self.host_api_version})"
            )
            logger.warning("Skipping plugin %s: %s", manifest.id, msg)
            return LoadedPlugin(manifest=manifest, status="failed", error=msg)

        try:
            dir_str = str(plugin_dir)
            if dir_str not in sys.path:
                sys.path.insert(0, dir_str)
            module_name, attr_name = manifest.entry.split(":", 1)
            module = importlib.import_module(module_name)
            register_fn = getattr(module, attr_name)
            ctx = PluginContext(plugin_id=manifest.id, host=self, services=self._services)
            register_fn(ctx)
            return LoadedPlugin(
                manifest=manifest,
                status="loaded",
                registered_extensions=ctx.registered_extensions,
            )
        except Exception as exc:
            logger.exception("Failed to load plugin %s", manifest.id)
            return LoadedPlugin(manifest=manifest, status="failed", error=str(exc))

    def emit(self, event: str, payload: dict[str, Any]) -> None:
        """Best-effort event dispatch: a failing plugin hook never breaks core flow."""
        for plugin_id, handler in self.hooks.get(event, []):
            try:
                handler(payload)
            except Exception:
                logger.exception("Plugin %s failed handling event %s", plugin_id, event)
