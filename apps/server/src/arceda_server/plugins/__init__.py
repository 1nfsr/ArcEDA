"""ArcEDA Plugin Host & Registry (Plugin API v0.1).

Only host infrastructure, contracts, and registry live here.
All built-in and example plugins live in the top-level `plugins/` directory.
"""

from .contracts import PluginManifest, PluginStatus
from .host import LoadedPlugin, PluginContext, PluginHost

__all__ = [
    "LoadedPlugin",
    "PluginContext",
    "PluginHost",
    "PluginManifest",
    "PluginStatus",
]
