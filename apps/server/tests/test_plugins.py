"""Tests for PluginHost discovery, Plugin API v0.1 compatibility, and fault isolation."""

from __future__ import annotations

from pathlib import Path

from arceda_server.plugins.host import PluginHost

REPO_ROOT = Path(__file__).resolve().parents[3]


def test_discover_example_noop_plugin() -> None:
    host = PluginHost()
    loaded = host.discover_and_load([REPO_ROOT / "plugins"])
    by_id = {p.manifest.id: p for p in loaded}

    assert "arceda.example-noop" in by_id
    plugin = by_id["arceda.example-noop"]
    assert plugin.status == "loaded"
    assert "hook:document.saved" in plugin.registered_extensions

    import arceda_example_noop

    before = len(arceda_example_noop.EVENTS_OBSERVED)
    host.emit("document.saved", {"documentId": "doc-test", "revision": 1})
    assert len(arceda_example_noop.EVENTS_OBSERVED) == before + 1


def test_incompatible_api_version_and_broken_plugin_isolated(tmp_path: Path) -> None:
    bad_ver = tmp_path / "future-plugin"
    bad_ver.mkdir()
    (bad_ver / "plugin.toml").write_text(
        'id = "org.example.future"\n'
        'name = "Future"\n'
        'version = "1.0.0"\n'
        'api_version = "2.0"\n'
        'entry = "future:register"\n',
        encoding="utf-8",
    )

    broken = tmp_path / "broken-plugin"
    broken.mkdir()
    (broken / "plugin.toml").write_text(
        'id = "org.example.broken"\n'
        'name = "Broken"\n'
        'version = "0.1.0"\n'
        'api_version = "0.1"\n'
        'entry = "nonexistent_mod:register"\n',
        encoding="utf-8",
    )

    host = PluginHost()
    host.discover_and_load([tmp_path, REPO_ROOT / "plugins"])

    assert host.plugins["org.example.future"].status == "failed"
    assert host.plugins["org.example.broken"].status == "failed"
    assert host.plugins["arceda.example-noop"].status == "loaded"
