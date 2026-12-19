"""End-to-end Phase 1a ngspice golden tests, Min-Max pyramid tests, and sandbox security tests."""

from __future__ import annotations

import os
import shutil
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from arceda_server.api.app import create_app
from arceda_server.domain.waveform import (
    WaveformColumn,
    WaveformDataset,
    query_waveform_viewport,
    write_waveform_bundle,
)
from arceda_server.infra.config import Settings
from arceda_server.infra.storage import LocalFilesystemStorage

REPO_ROOT = Path(__file__).resolve().parents[3]
HAS_NGSPICE = shutil.which("ngspice") is not None


def _make_client(tmp_path: Path) -> TestClient:
    settings = Settings(
        database_url=f"sqlite:///{tmp_path / 'sim_test.db'}",
        storage_dir=tmp_path / "storage",
        plugins_dirs=[REPO_ROOT / "plugins"],
        auth_mode="none",
        sim_executor="local",
    )
    return TestClient(create_app(settings))


def test_builtin_library_and_examples_loaded(tmp_path: Path) -> None:
    with _make_client(tmp_path) as client:
        libs = client.get("/api/v1/libraries").json()
        assert any(lib["id"] == "arceda.library-builtin" for lib in libs)

        items = client.get("/api/v1/libraries/items").json()
        ids = {i["id"] for i in items}
        assert {
            "builtin:R",
            "builtin:C",
            "builtin:D",
            "builtin:NPN",
            "builtin:OPAMP",
            "builtin:GND",
        } <= ids

        # Verify ANSI/IEC variant shares identical pin coordinates (hard constraint)
        r_item = next(i for i in items if i["id"] == "builtin:R")
        assert r_item["data"]["graphicsIec"] is not None
        assert len(r_item["data"]["pins"]) == 2

        examples = client.get("/api/v1/examples").json()
        assert len(examples) == 4


def test_minmax_pyramid_preserves_narrow_spike(tmp_path: Path) -> None:
    storage = LocalFilesystemStorage(tmp_path / "waves")
    n = 10_000
    xs = [i * 1e-6 for i in range(n)]
    ys = [1.0 if i != 4321 else 50.0 for i in range(n)]
    ys[7777] = -25.0

    ds = WaveformDataset(
        analysis_type="tran",
        engine="arceda.spice-ngspice",
        engine_version="ngspice-test",
        x_name="time",
        x_unit="s",
        x_values=xs,
        columns=[WaveformColumn(name="V(OUT)", unit="V", kind="voltage", real=ys)],
    )
    write_waveform_bundle(ds, storage, "job1/waves")

    res = query_waveform_viewport(storage, "job1/waves", channels=["V(OUT)"], max_points=400)
    assert res["downsampled"] is True
    assert res["totalPoints"] == n
    returned_y = res["series"][0]["y"]
    assert len(returned_y) <= 600
    # Strict extrema preservation: neither positive spike nor negative glitch may be dropped
    assert max(returned_y) == 50.0
    assert min(returned_y) == -25.0


def test_validation_blocks_path_traversal_and_warns_m_vs_meg(tmp_path: Path) -> None:
    with _make_client(tmp_path) as client:
        prj_id = client.post("/api/v1/projects", json={"name": "SecTest"}).json()["id"]
        imported = client.post(f"/api/v1/projects/{prj_id}/examples/example-rc-lowpass").json()
        sch = imported["schematic"]
        doc_id = sch["id"]

        # 1. Inject malicious .include /etc/passwd directive -> must fail validation with 422
        bad_cfg = dict(imported["simulationConfigs"][0]["content"])
        bad_cfg["directives"] = [".include /etc/passwd"]
        r_bad = client.post("/api/v1/simulations", json={"documentId": doc_id, "config": bad_cfg})
        assert r_bad.status_code == 422
        assert "invalid_include_path" in r_bad.json()["detail"]

        # 2. Inject parent traversal .. -> must fail
        bad_cfg["directives"] = [".lib ../secret.lib"]
        r_trav = client.post("/api/v1/simulations", json={"documentId": doc_id, "config": bad_cfg})
        assert r_trav.status_code == 422
        assert "invalid_include_path" in r_trav.json()["detail"]

        # 3. Inject forbidden .control / shell directive -> must fail
        bad_cfg["directives"] = [".control\nshell rm -rf /\n.endc"]
        r_ctl = client.post("/api/v1/simulations", json={"documentId": doc_id, "config": bad_cfg})
        assert r_ctl.status_code == 422
        assert "forbidden_spice_directive" in r_ctl.json()["detail"]

        # 4. Change R1 to "10M" -> must emit resistor_milli_warning
        updated = client.post(
            f"/api/v1/documents/{doc_id}/commands",
            json={
                "baseRevision": sch["revision"],
                "command": {
                    "op": "update_component_properties",
                    "sheetId": "sheet-1",
                    "componentId": "c-r1",
                    "properties": {"value": "10M"},
                },
            },
        )
        assert updated.status_code == 200
        val = client.post(f"/api/v1/documents/{doc_id}/validate", json={}).json()
        assert any(i["code"] == "resistor_milli_warning" for i in val["issues"])


@pytest.mark.skipif(not HAS_NGSPICE, reason="ngspice binary not installed on PATH")
def test_real_ngspice_all_four_golden_examples_and_dc_sweep(tmp_path: Path) -> None:
    os.environ["ARCEDA_SESSION_SECRET"] = "super-secret-must-not-leak"
    with _make_client(tmp_path) as client:
        prj_id = client.post("/api/v1/projects", json={"name": "GoldenSuite"}).json()["id"]

        # --- 1. RC Low-Pass Filter: AC (-3dB @ 1kHz) + TRAN + DC sweep ---
        rc = client.post(f"/api/v1/projects/{prj_id}/examples/example-rc-lowpass").json()
        rc_doc_id = rc["schematic"]["id"]
        rc_ac_cfg = rc["simulationConfigs"][0]["content"]
        rc_tran_cfg = rc["simulationConfigs"][1]["content"]

        ac_job = client.post(
            "/api/v1/simulations", json={"documentId": rc_doc_id, "config": rc_ac_cfg}
        ).json()
        assert ac_job["status"] == "succeeded", ac_job
        assert "ngspice" in ac_job["engineVersion"].lower()

        ac_meas = client.post(
            f"/api/v1/simulations/{ac_job['id']}/measure",
            json={"channel": "V(VOUT)"},
        ).json()
        assert abs(ac_meas["dcGainDb"]) < 0.1
        assert 950.0 <= ac_meas["bandwidth3dbHz"] <= 1050.0

        ac_waves = client.get(f"/api/v1/simulations/{ac_job['id']}/waves?channels=V(VOUT)").json()
        assert ac_waves["series"][0]["isComplex"] is True
        assert len(ac_waves["series"][0]["magnitudeDb"]) > 50

        tran_job = client.post(
            "/api/v1/simulations", json={"documentId": rc_doc_id, "config": rc_tran_cfg}
        ).json()
        assert tran_job["status"] == "succeeded", tran_job
        col_names = {c["name"] for c in tran_job["waveformMetadata"]["columns"]}
        assert "V(VOUT)" in col_names
        assert "I(R1)" in col_names  # verified .option savecurrents cross-probing!

        assert "I(R1)" not in {c["name"] for c in ac_job["waveformMetadata"]["columns"]}
        result = client.get(
            f"/api/v1/simulations/{tran_job['id']}/waves?channels=V(VIN),V(VOUT),I(R1),I(V1)&maxPoints=100000"
        ).json()
        signals = {c["name"]: c for c in result["series"]}
        assert signals["I(R1)"]["unit"] == signals["I(V1)"]["unit"] == "A"
        current = signals["I(R1)"]["y"]
        assert max(map(abs, current)) > 1e-6
        expected = [(a - b) / 1000 for a, b in zip(
            signals["V(VIN)"]["y"], signals["V(VOUT)"]["y"], strict=True
        )]
        assert current == pytest.approx(expected, abs=1e-9)
        assert signals["I(V1)"]["y"] == pytest.approx([-i for i in current], abs=1e-9)

        # DC sweep on V1 from 0V to 5V
        dc_cfg: dict[str, Any] = {
            "schemaVersion": 1,
            "kind": "simulation-config",
            "id": "dc-1",
            "name": "DC Sweep",
            "targetDocumentId": rc_doc_id,
            "engine": "arceda.spice-ngspice",
            "saveAll": True,
            "analysis": {"type": "dc", "source": "V1", "start": 0.0, "stop": 5.0, "step": 0.5},
            "probes": [{"kind": "node_voltage", "net": "VOUT"}],
            "directives": [],
        }
        dc_job = client.post(
            "/api/v1/simulations", json={"documentId": rc_doc_id, "config": dc_cfg}
        ).json()
        assert dc_job["status"] == "succeeded", dc_job
        dc_waves = client.get(f"/api/v1/simulations/{dc_job['id']}/waves?channels=V(VOUT)").json()
        assert dc_waves["series"][0]["y"][-1] == pytest.approx(5.0, abs=0.05)

        # --- 2. NPN Common-Emitter Amplifier (OP + TRAN) ---
        npn = client.post(f"/api/v1/projects/{prj_id}/examples/example-npn-ce-amp").json()
        npn_doc_id = npn["schematic"]["id"]
        npn_op = client.post(
            "/api/v1/simulations",
            json={"documentId": npn_doc_id, "config": npn["simulationConfigs"][0]["content"]},
        ).json()
        assert npn_op["status"] == "succeeded", npn_op
        op_vals = npn_op["waveformMetadata"]["opSummary"]
        assert 1.5 < op_vals["V(VB)"] < 2.5
        assert 0.8 < op_vals["V(VE)"] < 1.8
        assert 3.0 < op_vals["V(VOUT)"] < 10.0

        # --- 3. Diode Half-Wave Rectifier (TRAN) ---
        rect = client.post(f"/api/v1/projects/{prj_id}/examples/example-diode-rectifier").json()
        rect_job = client.post(
            "/api/v1/simulations",
            json={
                "documentId": rect["schematic"]["id"],
                "config": rect["simulationConfigs"][0]["content"],
            },
        ).json()
        assert rect_job["status"] == "succeeded", rect_job
        rect_meas = client.post(
            f"/api/v1/simulations/{rect_job['id']}/measure",
            json={"channel": "V(VOUT)"},
        ).json()
        assert 8.5 < rect_meas["max"] < 9.6
        assert rect_meas["mean"] > 7.0

        # --- 4. Op-Amp Inverting Amplifier (OP -> exact -5V for 0.5V input) ---
        opamp = client.post(f"/api/v1/projects/{prj_id}/examples/example-opamp-inverting").json()
        opamp_job = client.post(
            "/api/v1/simulations",
            json={
                "documentId": opamp["schematic"]["id"],
                "config": opamp["simulationConfigs"][0]["content"],
            },
        ).json()
        assert opamp_job["status"] == "succeeded", opamp_job
        opamp_summary = opamp_job["waveformMetadata"]["opSummary"]
        assert opamp_summary["V(VIN)"] == pytest.approx(0.5, abs=0.01)
        assert opamp_summary["V(VOUT)"] == pytest.approx(-5.0, abs=0.1)

        # Verify netlist & log artifacts are retrievable
        arts = client.get(f"/api/v1/simulations/{opamp_job['id']}/artifacts").json()
        assert ".subckt IDEAL_OPAMP" in arts["netlist"]
        assert "XU1" in arts["netlist"]


@pytest.mark.skipif(not HAS_NGSPICE, reason="ngspice binary not installed on PATH")
def test_real_ngspice_expanded_builtin_models_zener_pot_vcvs_and_7805(tmp_path: Path) -> None:
    """Verify new built-in models (BZX84C5V1, POT_STD, VCVS, LM7805, TP) in real ngspice."""
    with _make_client(tmp_path) as client:
        # Build a multi-subcircuit test bench via MCP semantic builder:
        # 1) 12V -> 1k -> 5.1V Zener (V_ZENER ≈ 5.1V)
        # 2) 10V -> POT_STD (wiper=0.3 -> V_POT ≈ 3.0V) -> VCVS gain=2 (V_AMP ≈ 6.0V)
        # 3) 12V -> LM7805_MACRO -> 5.0V (V_5V ≈ 5.0V) + TP utility skipped cleanly
        def call_mcp(name: str, arguments: dict[str, Any]) -> dict[str, Any]:
            r = client.post(
                "/mcp",
                json={
                    "jsonrpc": "2.0",
                    "id": 1,
                    "method": "tools/call",
                    "params": {"name": name, "arguments": arguments},
                },
            ).json()
            assert "result" in r, r
            return r["result"]["structuredContent"]  # type: ignore[no-any-return]

        created = call_mcp("create_project", {"name": "ExpandedLibBench"})
        doc_id = created["schematicId"]
        call_mcp(
            "place_and_connect_circuit",
            {
                "documentId": doc_id,
                "components": [
                    {
                        "symbol": "builtin:VDC",
                        "ref": "V1",
                        "value": "12",
                        "pins": {"1": "V12", "2": "GND"},
                    },
                    {
                        "symbol": "builtin:R",
                        "ref": "R1",
                        "value": "1k",
                        "pins": {"1": "V12", "2": "VZ"},
                    },
                    {
                        "symbol": "builtin:DZ",
                        "ref": "D1",
                        "value": "BZX84C5V1",
                        "pins": {"1": "GND", "2": "VZ"},
                    },
                    {
                        "symbol": "builtin:POT",
                        "ref": "RV1",
                        "value": "Rtotal=10k wiper=0.25",
                        "pins": {"1": "V12", "2": "VPOT", "3": "GND"},
                    },
                    {
                        "symbol": "builtin:VCVS",
                        "ref": "E1",
                        "value": "2",
                        "pins": {"1": "VAMP", "2": "GND", "3": "VPOT", "4": "GND"},
                    },
                    {
                        "symbol": "builtin:REG7805",
                        "ref": "U1",
                        "value": "LM7805_MACRO",
                        "pins": {"1": "V12", "2": "GND", "3": "V5"},
                    },
                    {
                        "symbol": "builtin:R",
                        "ref": "RL",
                        "value": "1k",
                        "pins": {"1": "V5", "2": "GND"},
                    },
                    {"symbol": "builtin:TP", "ref": "TP1", "pins": {"1": "V5"}},
                ],
            },
        )
        sim = call_mcp(
            "run_simulation",
            {
                "documentId": doc_id,
                "config": {
                    "schemaVersion": 1,
                    "kind": "simulation-config",
                    "id": "op-bench",
                    "name": "OP",
                    "targetDocumentId": doc_id,
                    "engine": "arceda.spice-ngspice",
                    "saveAll": True,
                    "analysis": {"type": "op"},
                    "probes": [],
                    "directives": [],
                },
            },
        )
        assert sim["status"] == "succeeded", sim
        op = sim["waveformMetadata"]["opSummary"]
        assert 4.9 < op["V(VZ)"] < 5.3
        assert op["V(VPOT)"] == pytest.approx(3.0, abs=0.05)
        assert op["V(VAMP)"] == pytest.approx(6.0, abs=0.1)
        assert op["V(V5)"] == pytest.approx(5.0, abs=0.05)
