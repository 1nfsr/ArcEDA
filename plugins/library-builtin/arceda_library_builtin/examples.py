"""4 Classic Built-in Example Circuits (used for one-click onboarding & ngspice golden tests)."""

from __future__ import annotations

import copy
from typing import Any

from .symbols import BUILTIN_SYMBOLS


def _sym_map(ids: list[str]) -> dict[str, Any]:
    return {sid: copy.deepcopy(BUILTIN_SYMBOLS[sid][2]) for sid in ids}


def _comp(
    cid: str,
    symbol: str,
    ref: str,
    x: float,
    y: float,
    value: str | None = None,
    rotation: int = 0,
) -> dict[str, Any]:
    props = {"value": value} if value is not None else {}
    return {
        "id": cid,
        "symbol": symbol,
        "unit": 1,
        "ref": ref,
        "at": {"x": x, "y": y},
        "rotation": rotation,
        "mirrorX": False,
        "mirrorY": False,
        "properties": props,
        "excludeFromSim": False,
        "excludeFromBom": False,
        "simOverride": None,
    }


def _wire(wid: str, pts: list[tuple[float, float]]) -> dict[str, Any]:
    return {"id": wid, "points": [{"x": x, "y": y} for x, y in pts]}


def _label(lid: str, name: str, x: float, y: float) -> dict[str, Any]:
    return {"id": lid, "name": name, "at": {"x": x, "y": y}, "rotation": 0}


def _junc(jid: str, x: float, y: float) -> dict[str, Any]:
    return {"id": jid, "at": {"x": x, "y": y}}


def build_example_circuits() -> list[dict[str, Any]]:
    # 1. First-order RC Low-Pass Filter: R=1k, C=159.15n -> fc = 1/(2*pi*R*C) ≈ 1000 Hz
    rc_schematic = {
        "schemaVersion": 1,
        "kind": "schematic",
        "id": "example-rc-lowpass",
        "name": "RC Low-Pass Filter (fc ≈ 1 kHz)",
        "units": "mm",
        "libSymbols": _sym_map(["builtin:VAC", "builtin:R", "builtin:C", "builtin:GND"]),
        "sheets": [
            {
                "id": "sheet-1",
                "name": "Sheet1",
                "components": [
                    _comp(
                        "c-v1",
                        "builtin:VAC",
                        "V1",
                        10.16,
                        20.32,
                        "DC 0 AC 1 PULSE(0 1 0 1u 1u 2m 4m)",
                    ),
                    _comp("c-r1", "builtin:R", "R1", 22.86, 15.24, "1k"),
                    _comp("c-c1", "builtin:C", "C1", 33.02, 20.32, "159.15n"),
                    _comp("c-gnd1", "builtin:GND", "#PWR1", 10.16, 25.4, None),
                    _comp("c-gnd2", "builtin:GND", "#PWR2", 33.02, 25.4, None),
                ],
                "wires": [
                    _wire("w-1", [(10.16, 15.24), (19.05, 15.24)]),
                    _wire("w-2", [(26.67, 15.24), (33.02, 15.24), (33.02, 16.51)]),
                    _wire("w-3", [(33.02, 24.13), (33.02, 25.4)]),
                ],
                "labels": [
                    _label("l-in", "VIN", 15.24, 15.24),
                    _label("l-out", "VOUT", 33.02, 15.24),
                ],
                "junctions": [
                    _junc("j-in", 15.24, 15.24),
                ],
                "directives": [],
            }
        ],
    }

    # 2. NPN Common-Emitter Amplifier (2N2222)
    # VCC=12V, R1=47k, R2=10k, Rc=2.2k, Re=470, Cin=10u
    npn_schematic = {
        "schemaVersion": 1,
        "kind": "schematic",
        "id": "example-npn-ce-amp",
        "name": "NPN Common-Emitter Amplifier (2N2222)",
        "units": "mm",
        "libSymbols": _sym_map(
            ["builtin:VDC", "builtin:VAC", "builtin:R", "builtin:C", "builtin:NPN", "builtin:GND"]
        ),
        "sheets": [
            {
                "id": "sheet-1",
                "name": "Sheet1",
                "components": [
                    _comp("c-vcc", "builtin:VDC", "VCC", 10.16, 15.24, "12"),
                    _comp("c-gnd-vcc", "builtin:GND", "#PWR1", 10.16, 20.32),
                    _comp(
                        "c-vin", "builtin:VAC", "VIN", 10.16, 35.56, "DC 0 AC 0.01 SIN(0 0.01 1k)"
                    ),
                    _comp("c-gnd-vin", "builtin:GND", "#PWR2", 10.16, 40.64),
                    _comp("c-cin", "builtin:C", "C1", 20.32, 30.48, "10u", rotation=90),
                    _comp("c-r1", "builtin:R", "R1", 30.48, 17.78, "47k", rotation=90),
                    _comp("c-r2", "builtin:R", "R2", 30.48, 35.56, "10k", rotation=90),
                    _comp("c-gnd-r2", "builtin:GND", "#PWR3", 30.48, 39.37),
                    _comp("c-q1", "builtin:NPN", "Q1", 43.18, 25.4, "2N2222"),
                    _comp("c-rc", "builtin:R", "RC", 45.72, 15.24, "2.2k", rotation=90),
                    _comp("c-re", "builtin:R", "RE", 45.72, 35.56, "470", rotation=90),
                    _comp("c-gnd-re", "builtin:GND", "#PWR4", 45.72, 39.37),
                ],
                "wires": [
                    # VCC rail: (10.16, 10.16) -> (30.48, 10.16) -> (45.72, 10.16)
                    _wire("w-vcc1", [(10.16, 10.16), (30.48, 10.16), (30.48, 13.97)]),
                    _wire("w-vcc2", [(30.48, 10.16), (45.72, 10.16), (45.72, 11.43)]),
                    # VIN -> Cin (rotation 90: pin1=(24.13, 30.48), pin2=(16.51, 30.48))
                    _wire("w-vin", [(10.16, 30.48), (16.51, 30.48)]),
                    # Base node tying Cin, R1 bottom, R2 top, and Q1 base
                    _wire("w-b1", [(24.13, 30.48), (30.48, 30.48), (30.48, 31.75)]),
                    _wire("w-b2", [(30.48, 21.59), (30.48, 30.48)]),
                    _wire("w-b3", [(30.48, 25.4), (39.37, 25.4)]),
                    # Collector: RC bottom (45.72, 19.05) -> Q1 C (45.72, 21.59)
                    _wire("w-c", [(45.72, 19.05), (45.72, 21.59)]),
                    # Emitter: Q1 E (45.72, 29.21) -> RE top (45.72, 31.75)
                    _wire("w-e", [(45.72, 29.21), (45.72, 31.75)]),
                ],
                "labels": [
                    _label("l-vcc", "VCC", 10.16, 10.16),
                    _label("l-in", "IN", 10.16, 30.48),
                    _label("l-base", "VB", 39.37, 25.4),
                    _label("l-out", "VOUT", 45.72, 20.32),
                    _label("l-ve", "VE", 45.72, 29.21),
                ],
                "junctions": [
                    _junc("j-vcc", 30.48, 10.16),
                    _junc("j-b1", 30.48, 30.48),
                    _junc("j-b2", 30.48, 25.4),
                    _junc("j-out", 45.72, 20.32),
                ],
                "directives": [],
            }
        ],
    }

    # 3. Diode Half-Wave Rectifier with RC Filter (1N4148, 10V 1kHz sine -> ~9.3V DC with ripple)
    rectifier_schematic = {
        "schemaVersion": 1,
        "kind": "schematic",
        "id": "example-diode-rectifier",
        "name": "Diode Half-Wave Rectifier + RC Filter",
        "units": "mm",
        "libSymbols": _sym_map(
            ["builtin:VSIN", "builtin:D", "builtin:R", "builtin:C", "builtin:GND"]
        ),
        "sheets": [
            {
                "id": "sheet-1",
                "name": "Sheet1",
                "components": [
                    _comp("c-v1", "builtin:VSIN", "V1", 10.16, 20.32, "SIN(0 10 1k)"),
                    _comp("c-d1", "builtin:D", "D1", 22.86, 15.24, "1N4148"),
                    _comp("c-c1", "builtin:C", "C1", 33.02, 20.32, "10u"),
                    _comp("c-r1", "builtin:R", "R1", 43.18, 20.32, "1k", rotation=90),
                    _comp("c-gnd1", "builtin:GND", "#PWR1", 10.16, 25.4),
                    _comp("c-gnd2", "builtin:GND", "#PWR2", 33.02, 25.4),
                    _comp("c-gnd3", "builtin:GND", "#PWR3", 43.18, 25.4),
                ],
                "wires": [
                    _wire("w-1", [(10.16, 15.24), (19.05, 15.24)]),
                    _wire("w-2", [(26.67, 15.24), (33.02, 15.24), (43.18, 15.24), (43.18, 16.51)]),
                    _wire("w-3", [(33.02, 15.24), (33.02, 16.51)]),
                    _wire("w-4", [(33.02, 24.13), (33.02, 25.4)]),
                    _wire("w-5", [(43.18, 24.13), (43.18, 25.4)]),
                ],
                "labels": [
                    _label("l-ac", "VAC_IN", 10.16, 15.24),
                    _label("l-dc", "VOUT", 33.02, 15.24),
                ],
                "junctions": [
                    _junc("j-out", 33.02, 15.24),
                ],
                "directives": [],
            }
        ],
    }

    # 4. Op-Amp Inverting Amplifier (Rin=1k, Rf=10k -> Gain = -10)
    opamp_schematic = {
        "schemaVersion": 1,
        "kind": "schematic",
        "id": "example-opamp-inverting",
        "name": "Inverting Op-Amp Amplifier (Gain = -10)",
        "units": "mm",
        "libSymbols": _sym_map(["builtin:VSIN", "builtin:R", "builtin:OPAMP", "builtin:GND"]),
        "sheets": [
            {
                "id": "sheet-1",
                "name": "Sheet1",
                "components": [
                    _comp("c-v1", "builtin:VSIN", "V1", 10.16, 30.48, "DC 0.5 AC 1 SIN(0 0.5 1k)"),
                    _comp("c-gnd1", "builtin:GND", "#PWR1", 10.16, 35.56),
                    _comp("c-rin", "builtin:R", "R1", 20.32, 25.4, "1k"),
                    _comp("c-rf", "builtin:R", "R2", 35.56, 12.7, "10k"),
                    _comp("c-u1", "builtin:OPAMP", "U1", 35.56, 22.86, "IDEAL_OPAMP"),
                    _comp("c-gnd2", "builtin:GND", "#PWR2", 30.48, 20.32),
                ],
                "wires": [
                    # V1 top (10.16, 25.4) -> R1 left (16.51, 25.4)
                    _wire("w-1", [(10.16, 25.4), (16.51, 25.4)]),
                    # R1 right (24.13, 25.4) -> U1 IN- (30.48, 25.4)
                    _wire("w-2", [(24.13, 25.4), (30.48, 25.4)]),
                    # Feedback: U1 IN- (27.94, 25.4) -> R2 left (31.75, 12.7)
                    _wire("w-3", [(27.94, 25.4), (27.94, 12.7), (31.75, 12.7)]),
                    # R2 right (39.37, 12.7) -> U1 OUT (40.64, 22.86)
                    _wire("w-4", [(39.37, 12.7), (40.64, 12.7), (40.64, 22.86)]),
                ],
                "labels": [
                    _label("l-in", "VIN", 10.16, 25.4),
                    _label("l-inv", "VINV", 27.94, 25.4),
                    _label("l-out", "VOUT", 40.64, 22.86),
                ],
                "junctions": [
                    _junc("j-inv", 27.94, 25.4),
                ],
                "directives": [],
            }
        ],
    }

    return [
        {
            "id": "example-rc-lowpass",
            "name": "RC Low-Pass Filter (fc ≈ 1 kHz)",
            "description": (
                "First-order RC filter (R=1k, C=159.15n) demonstrating AC Bode plot "
                "(-3dB @ 1kHz) and TRAN step response."
            ),
            "schematic": rc_schematic,
            "simulationConfigs": [
                {
                    "schemaVersion": 1,
                    "kind": "simulation-config",
                    "id": "sim-rc-ac",
                    "name": "AC Bode Response (10Hz - 100kHz)",
                    "targetDocumentId": "example-rc-lowpass",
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
                },
                {
                    "schemaVersion": 1,
                    "kind": "simulation-config",
                    "id": "sim-rc-tran",
                    "name": "Transient Step Response (0 - 3ms)",
                    "targetDocumentId": "example-rc-lowpass",
                    "engine": "arceda.spice-ngspice",
                    "saveAll": True,
                    "analysis": {
                        "type": "tran",
                        "tstep": 1e-5,
                        "tstop": 3e-3,
                    },
                    "probes": [
                        {"kind": "node_voltage", "net": "VIN"},
                        {"kind": "node_voltage", "net": "VOUT"},
                    ],
                    "directives": [],
                },
            ],
        },
        {
            "id": "example-npn-ce-amp",
            "name": "NPN Common-Emitter Amplifier (2N2222)",
            "description": (
                "Voltage-divider biased 2N2222 CE stage demonstrating OP bias point, "
                "AC gain, and TRAN amplification."
            ),
            "schematic": npn_schematic,
            "simulationConfigs": [
                {
                    "schemaVersion": 1,
                    "kind": "simulation-config",
                    "id": "sim-npn-op",
                    "name": "DC Operating Point",
                    "targetDocumentId": "example-npn-ce-amp",
                    "engine": "arceda.spice-ngspice",
                    "saveAll": True,
                    "analysis": {"type": "op"},
                    "probes": [
                        {"kind": "node_voltage", "net": "VB"},
                        {"kind": "node_voltage", "net": "VE"},
                        {"kind": "node_voltage", "net": "VOUT"},
                    ],
                    "directives": [],
                },
                {
                    "schemaVersion": 1,
                    "kind": "simulation-config",
                    "id": "sim-npn-tran",
                    "name": "Transient 1kHz Sine (3ms)",
                    "targetDocumentId": "example-npn-ce-amp",
                    "engine": "arceda.spice-ngspice",
                    "saveAll": True,
                    "analysis": {"type": "tran", "tstep": 1e-5, "tstop": 3e-3},
                    "probes": [
                        {"kind": "node_voltage", "net": "IN"},
                        {"kind": "node_voltage", "net": "VOUT"},
                    ],
                    "directives": [],
                },
            ],
        },
        {
            "id": "example-diode-rectifier",
            "name": "Diode Half-Wave Rectifier + RC Filter",
            "description": (
                "1N4148 rectifier with RC smoothing demonstrating nonlinear TRAN "
                "simulation and output ripple measurement."
            ),
            "schematic": rectifier_schematic,
            "simulationConfigs": [
                {
                    "schemaVersion": 1,
                    "kind": "simulation-config",
                    "id": "sim-rect-tran",
                    "name": "Transient Rectifier (5ms)",
                    "targetDocumentId": "example-diode-rectifier",
                    "engine": "arceda.spice-ngspice",
                    "saveAll": True,
                    "analysis": {"type": "tran", "tstep": 2e-5, "tstop": 5e-3},
                    "probes": [
                        {"kind": "node_voltage", "net": "VAC_IN"},
                        {"kind": "node_voltage", "net": "VOUT"},
                    ],
                    "directives": [],
                }
            ],
        },
        {
            "id": "example-opamp-inverting",
            "name": "Inverting Op-Amp Amplifier (Gain = -10)",
            "description": (
                "Ideal op-amp subcircuit macromodel demonstrating .subckt pin mapping "
                "and exact -10x (-5V from 0.5V DC) inversion."
            ),
            "schematic": opamp_schematic,
            "simulationConfigs": [
                {
                    "schemaVersion": 1,
                    "kind": "simulation-config",
                    "id": "sim-opamp-op",
                    "name": "DC Operating Point (Vin=0.5V -> Vout≈-5V)",
                    "targetDocumentId": "example-opamp-inverting",
                    "engine": "arceda.spice-ngspice",
                    "saveAll": True,
                    "analysis": {"type": "op"},
                    "probes": [
                        {"kind": "node_voltage", "net": "VIN"},
                        {"kind": "node_voltage", "net": "VOUT"},
                    ],
                    "directives": [],
                },
                {
                    "schemaVersion": 1,
                    "kind": "simulation-config",
                    "id": "sim-opamp-tran",
                    "name": "Transient 1kHz Inversion (3ms)",
                    "targetDocumentId": "example-opamp-inverting",
                    "engine": "arceda.spice-ngspice",
                    "saveAll": True,
                    "analysis": {"type": "tran", "tstep": 1e-5, "tstop": 3e-3},
                    "probes": [
                        {"kind": "node_voltage", "net": "VIN"},
                        {"kind": "node_voltage", "net": "VOUT"},
                    ],
                    "directives": [],
                },
            ],
        },
    ]
