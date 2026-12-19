"""Integration tests for SVG renderer, KiCad importer, S3 storage, and MCP Agent closed loop."""

from __future__ import annotations

import shutil
import time
from io import BytesIO
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from arceda_server.api.app import create_app
from arceda_server.domain.svg_renderer import render_schematic_svg
from arceda_server.infra.auth import hash_password
from arceda_server.infra.config import Settings
from arceda_server.infra.s3_storage import S3Storage

REPO_ROOT = Path(__file__).resolve().parents[3]
HAS_NGSPICE = shutil.which("ngspice") is not None

SAMPLE_KICAD_SYM = """
(kicad_symbol_lib (version 20231120) (generator kicad_symbol_editor)
  (symbol "R_Custom" (in_bom yes) (on_board yes)
    (property "Reference" "R" (at 2.032 0 90))
    (property "Value" "R_Custom" (at 0 0 90))
    (symbol "R_Custom_0_1"
      (rectangle (start -1.016 -2.54) (end 1.016 2.54))
    )
    (symbol "R_Custom_1_1"
      (pin passive line (at 0 3.81 270) (length 1.27)
        (name "~") (number "1"))
      (pin passive line (at 0 -3.81 90) (length 1.27)
        (name "~") (number "2"))
    )
  )
)
"""

SAMPLE_CUSTOM_SPICE_MODEL = """
.model D_CUSTOM D(IS=5n RS=0.4 N=1.6 BV=60)
"""


class _FakeS3Client:
    def __init__(self) -> None:
        self.objects: dict[tuple[str, str], bytes] = {}

    def put_object(self, Bucket: str, Key: str, Body: bytes) -> None:
        self.objects[(Bucket, Key)] = Body

    def get_object(self, Bucket: str, Key: str) -> dict[str, Any]:
        if (Bucket, Key) not in self.objects:
            raise KeyError(Key)
        return {"Body": BytesIO(self.objects[(Bucket, Key)])}

    def head_object(self, Bucket: str, Key: str) -> dict[str, Any]:
        if (Bucket, Key) not in self.objects:
            raise KeyError(Key)
        return {"ContentLength": len(self.objects[(Bucket, Key)])}

    def delete_object(self, Bucket: str, Key: str) -> None:
        self.objects.pop((Bucket, Key), None)

    def list_objects_v2(self, Bucket: str, Prefix: str, **_kwargs: Any) -> dict[str, Any]:
        keys = [k for (b, k) in self.objects if b == Bucket and k.startswith(Prefix)]
        return {"Contents": [{"Key": k} for k in sorted(keys)], "IsTruncated": False}

    def delete_objects(self, Bucket: str, Delete: dict[str, Any]) -> None:
        for obj in Delete["Objects"]:
            self.objects.pop((Bucket, obj["Key"]), None)


def _make_client(tmp_path: Path, **overrides: Any) -> TestClient:
    kwargs: dict[str, Any] = {
        "database_url": f"sqlite:///{tmp_path / 'p1b.db'}",
        "storage_dir": tmp_path / "storage",
        "plugins_dirs": [REPO_ROOT / "plugins"],
        "auth_mode": "none",
        "sim_executor": "local",
    }
    kwargs.update(overrides)
    settings = Settings(**kwargs)
    return TestClient(create_app(settings))


def test_s3_storage_port_adapter() -> None:
    fake = _FakeS3Client()
    storage = S3Storage(bucket="arceda-test", client=fake)

    storage.put_bytes("simulations/job1/netlist.cir", b"* test")
    storage.put_bytes("simulations/job1/waves/x.f64", b"\x00\x01")
    assert storage.exists("simulations/job1/netlist.cir")
    assert storage.get_bytes("simulations/job1/netlist.cir") == b"* test"

    removed = storage.delete_prefix("simulations/job1")
    assert removed == 2
    assert not storage.exists("simulations/job1/netlist.cir")


def test_kicad_symbol_y_flip_import_and_custom_spice_model(tmp_path: Path) -> None:
    with _make_client(tmp_path) as client:
        # Import KiCad symbol (.kicad_sym) -> verify Y-axis negation and orientation flip
        r_sym = client.post(
            "/api/v1/libraries/import",
            json={
                "format": "kicad_sym",
                "libraryName": "UserDevice",
                "content": SAMPLE_KICAD_SYM,
            },
        )
        assert r_sym.status_code == 201
        assert r_sym.json()["importedCount"] == 1

        items = client.get("/api/v1/libraries/items?q=R_Custom").json()
        assert len(items) == 1
        sym = items[0]["data"]
        pin1 = next(p for p in sym["pins"] if p["number"] == "1")
        pin2 = next(p for p in sym["pins"] if p["number"] == "2")
        # KiCad (0, +3.81, 270) -> ArcEDA Y-down (0, -3.81, 90)
        assert pin1["at"] == {"x": 0.0, "y": -3.81}
        assert pin1["orientation"] == 90
        # KiCad (0, -3.81, 90) -> ArcEDA Y-down (0, +3.81, 270)
        assert pin2["at"] == {"x": 0.0, "y": 3.81}
        assert pin2["orientation"] == 270

        # Import custom SPICE .model
        r_mod = client.post(
            "/api/v1/libraries/import",
            json={
                "format": "spice_model",
                "libraryName": "MyModels",
                "content": SAMPLE_CUSTOM_SPICE_MODEL,
            },
        )
        assert r_mod.status_code == 201
        assert r_mod.json()["items"][0]["name"] == "D_CUSTOM"


def test_svg_headless_preview_light_dark_and_ansi_iec(tmp_path: Path) -> None:
    with _make_client(tmp_path) as client:
        prj_id = client.post("/api/v1/projects", json={"name": "SvgTest"}).json()["id"]
        imp = client.post(f"/api/v1/projects/{prj_id}/examples/example-rc-lowpass").json()
        doc_id = imp["schematic"]["id"]

        t0 = time.perf_counter()
        svg_light = client.get(f"/api/v1/documents/{doc_id}/preview?theme=light&style=ansi")
        elapsed_ms = (time.perf_counter() - t0) * 1000
        assert svg_light.status_code == 200
        assert "image/svg+xml" in svg_light.headers["content-type"]
        assert "<svg " in svg_light.text
        assert "R1" in svg_light.text and "VOUT" in svg_light.text
        assert elapsed_ms < 250  # generous HTTP margin; pure render is <20ms

        svg_iec = render_schematic_svg(imp["schematic"]["content"], theme="dark", style="iec")
        assert "<polygon" in svg_iec  # IEC resistor box renders as polygon

        png_resp = client.get(f"/api/v1/documents/{doc_id}/preview?format=png&theme=light")
        assert png_resp.status_code == 200
        assert png_resp.headers["content-type"] == "image/png"
        assert png_resp.content.startswith(b"\x89PNG\r\n\x1a\n")
        assert len(png_resp.content) > 500


@pytest.mark.skipif(not HAS_NGSPICE, reason="ngspice binary not installed on PATH")
def test_mcp_agent_closed_loop_semantic_build_preview_simulate_tune_and_audit(
    tmp_path: Path,
) -> None:
    pw_hash = hash_password("agent-pass")
    with _make_client(
        tmp_path,
        auth_mode="single_user",
        single_user_owner_id="owner-mcp",
        single_user_password_hash=pw_hash,
        session_secret="mcp-test-secret",
    ) as client:
        # Login & mint one read-only token + one read/write token
        assert client.post("/api/v1/auth/login", json={"password": "agent-pass"}).status_code == 200
        read_tok = client.post(
            "/api/v1/auth/tokens", json={"name": "AgentRO", "scope": "read"}
        ).json()["token"]
        write_tok = client.post(
            "/api/v1/auth/tokens", json={"name": "AgentRW", "scope": "write"}
        ).json()["token"]
        client.post("/api/v1/auth/logout")

        rw_headers = {"Authorization": f"Bearer {write_tok}"}
        ro_headers = {"Authorization": f"Bearer {read_tok}"}

        def mcp_call(
            method: str, params: dict[str, Any] | None = None, headers: dict[str, str] = rw_headers
        ) -> dict[str, Any]:
            resp = client.post(
                "/mcp",
                json={"jsonrpc": "2.0", "id": 1, "method": method, "params": params or {}},
                headers=headers,
            )
            assert resp.status_code == 200
            return resp.json()  # type: ignore[no-any-return]

        # 1. Initialize & list tools
        init = mcp_call("initialize")
        assert init["result"]["serverInfo"]["name"] == "arceda-mcp"
        tools = mcp_call("tools/list")["result"]["tools"]
        tool_names = {t["name"] for t in tools}
        assert {
            "get_circuit_summary",
            "render_schematic_preview",
            "place_and_connect_circuit",
            "apply_document_commands",
            "run_simulation",
            "measure_waveform",
        } <= tool_names

        # Read-only token is blocked from write tool
        blocked = mcp_call(
            "tools/call",
            {"name": "create_project", "arguments": {"name": "ShouldFail"}},
            headers=ro_headers,
        )
        assert "error" in blocked
        assert blocked["error"]["code"] == -32001

        # 2. Create project + schematic
        created = mcp_call(
            "tools/call",
            {"name": "create_project", "arguments": {"name": "AgentRC"}},
        )["result"]["structuredContent"]
        doc_id = created["schematicId"]

        # 3. Semantically place & connect an RC low-pass filter (R=1k, C=159.15n -> fc ≈ 1kHz)
        built = mcp_call(
            "tools/call",
            {
                "name": "place_and_connect_circuit",
                "arguments": {
                    "documentId": doc_id,
                    "components": [
                        {
                            "symbol": "builtin:VAC",
                            "ref": "V1",
                            "value": "DC 0 AC 1",
                            "pins": {"1": "VIN", "2": "GND"},
                        },
                        {
                            "symbol": "builtin:R",
                            "ref": "R1",
                            "value": "1k",
                            "pins": {"1": "VIN", "2": "VOUT"},
                        },
                        {
                            "symbol": "builtin:C",
                            "ref": "C1",
                            "value": "159.15n",
                            "pins": {"1": "VOUT", "2": "GND"},
                        },
                    ],
                },
            },
        )["result"]["structuredContent"]
        assert built["summary"]["floatingPins"] == []

        # 4. Visual self-check SVG & PNG preview
        preview = mcp_call(
            "tools/call",
            {"name": "render_schematic_preview", "arguments": {"documentId": doc_id}},
        )["result"]["structuredContent"]
        assert "<svg " in preview["svg"] and "VOUT" in preview["svg"]

        preview_png = mcp_call(
            "tools/call",
            {
                "name": "render_schematic_preview",
                "arguments": {"documentId": doc_id, "format": "png"},
            },
        )["result"]["structuredContent"]
        assert preview_png["format"] == "png"
        assert len(preview_png["pngBase64"]) > 200

        # 5. Run AC simulation & measure -3dB bandwidth ≈ 1000 Hz
        ac_cfg = {
            "schemaVersion": 1,
            "kind": "simulation-config",
            "id": "mcp-ac",
            "name": "AC",
            "targetDocumentId": doc_id,
            "engine": "arceda.spice-ngspice",
            "saveAll": True,
            "analysis": {
                "type": "ac",
                "variation": "dec",
                "points": 40,
                "fstart": 10.0,
                "fstop": 100000.0,
            },
            "probes": [{"kind": "node_voltage", "net": "VOUT"}],
            "directives": [],
        }
        sim1 = mcp_call(
            "tools/call",
            {"name": "run_simulation", "arguments": {"documentId": doc_id, "config": ac_cfg}},
        )["result"]["structuredContent"]
        assert sim1["status"] == "succeeded"

        meas1 = mcp_call(
            "tools/call",
            {
                "name": "measure_waveform",
                "arguments": {"jobId": sim1["jobId"], "channel": "V(VOUT)"},
            },
        )["result"]["structuredContent"]
        assert 950.0 <= meas1["bandwidth3dbHz"] <= 1050.0

        # 6. Agent tunes R1 from 1k -> 2k via apply_document_commands -> fc ≈ 500 Hz!
        r1_comp = next(c for c in built["summary"]["components"] if c["ref"] == "R1")
        mcp_call(
            "tools/call",
            {
                "name": "apply_document_commands",
                "arguments": {
                    "documentId": doc_id,
                    "command": {
                        "op": "update_component_properties",
                        "sheetId": "sheet-1",
                        "componentId": r1_comp["id"],
                        "properties": {"value": "2k"},
                    },
                },
            },
        )
        sim2 = mcp_call(
            "tools/call",
            {"name": "run_simulation", "arguments": {"documentId": doc_id, "config": ac_cfg}},
        )["result"]["structuredContent"]
        meas2 = mcp_call(
            "tools/call",
            {
                "name": "measure_waveform",
                "arguments": {"jobId": sim2["jobId"], "channel": "V(VOUT)"},
            },
        )["result"]["structuredContent"]
        assert 475.0 <= meas2["bandwidth3dbHz"] <= 525.0

        # 7. Persistent audit logs recorded all MCP calls (including denied RO call!)
        audits = client.get("/api/v1/audit-logs?source=mcp", headers=rw_headers).json()
        actions = {a["action"] for a in audits}
        assert "mcp:place_and_connect_circuit" in actions
        assert "mcp:run_simulation" in actions
        assert any(a["action"] == "mcp:create_project" and a["status"] == "error" for a in audits)


@pytest.mark.skipif(not HAS_NGSPICE, reason="ngspice required")
def test_kicad_reverse_binding(tmp_path: Path) -> None:
    with _make_client(tmp_path) as client:
        source = SAMPLE_KICAD_SYM.replace('"Reference" "R"', '"Reference" "U"')
        source = source.replace("0 3.81 270", "-3.81 0 0").replace("0 -3.81 90", "3.81 0 180")
        model = ".subckt BUF OUT IN\nE1 MID 0 IN 0 2\nR1 MID OUT 1k\n.ends BUF"
        for fmt, content in [("kicad_sym", source), ("spice_model", model)]:
            response = client.post(
                "/api/v1/libraries/import",
                json={
                    "format": fmt,
                    "libraryName": "Test",
                    "content": content,
                },
            )
            assert response.status_code == 201
        symbol = client.get("/api/v1/libraries/items?q=R_Custom").json()[0]["data"]
        assert not symbol["simDefaults"]
        project = client.post("/api/v1/projects", json={"name": "Buffer"}).json()["id"]
        rc = client.post(f"/api/v1/projects/{project}/examples/example-rc-lowpass").json()
        doc = rc["schematic"]
        url = "/api/v1/documents/" + doc["id"]
        circuit = doc["content"]
        circuit["libSymbols"][symbol["id"]] = symbol
        component = next(c for c in circuit["sheets"][0]["components"] if c["ref"] == "R1")
        component.update(symbol=symbol["id"], ref="U1")
        for order in [["2"], ["2", "2"], ["3", "1"], ["2", "1"]]:
            component["simOverride"] = {"modelRef": "BUF", "pinOrder": order}
            saved = client.patch(
                url,
                json={"baseRevision": doc["revision"], "content": circuit, "kind": "checkpoint"},
            )
            assert saved.status_code == 200, saved.text
            doc = saved.json()
            result = client.post(url + "/validate", json={}).json()
            if order != ["2", "1"]:
                assert any(i["code"] == "invalid_pin_order" for i in result["issues"])
        assert "XU1 VOUT VIN BUF" in result["netlist"]
        job = client.post(
            "/api/v1/simulations",
            json={
                "documentId": doc["id"],
                "config": rc["simulationConfigs"][0]["content"],
            },
        ).json()
        assert job["status"] == "succeeded", job
        metrics = client.post(
            f"/api/v1/simulations/{job['id']}/measure", json={"channel": "V(VOUT)"}
        ).json()
        assert metrics["dcGainDb"] == pytest.approx(6.02, abs=0.05)
        assert 950 < metrics["bandwidth3dbHz"] < 1050
