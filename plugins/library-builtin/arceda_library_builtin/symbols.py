"""Original ArcEDA built-in analog symbol definitions (1.27 mm grid, ANSI + IEC parity)."""

from __future__ import annotations

from typing import Any


def _pin(
    number: str,
    name: str,
    x: float,
    y: float,
    orientation: int,
    length: float = 1.27,
    electrical_type: str = "passive",
) -> dict[str, Any]:
    return {
        "number": number,
        "name": name,
        "at": {"x": x, "y": y},
        "orientation": orientation,
        "length": length,
        "electricalType": electrical_type,
        "unit": 1,
    }


def _poly(points: list[tuple[float, float]], fill: bool = False) -> dict[str, Any]:
    return {
        "kind": "polyline",
        "points": [{"x": x, "y": y} for x, y in points],
        "strokeWidth": 0.254,
        "fill": fill,
    }


def _rect(x: float, y: float, w: float, h: float, fill: bool = False) -> dict[str, Any]:
    return {
        "kind": "rect",
        "x": x,
        "y": y,
        "width": w,
        "height": h,
        "strokeWidth": 0.254,
        "fill": fill,
    }


def _circle(cx: float, cy: float, r: float, fill: bool = False) -> dict[str, Any]:
    return {
        "kind": "circle",
        "center": {"x": cx, "y": cy},
        "radius": r,
        "strokeWidth": 0.254,
        "fill": fill,
    }


def _text(x: float, y: float, text: str, size: float = 1.27) -> dict[str, Any]:
    return {"kind": "text", "at": {"x": x, "y": y}, "text": text, "size": size}


BUILTIN_SYMBOLS: dict[str, tuple[str, str, dict[str, Any]]] = {
    "builtin:R": (
        "Passive",
        "Resistor (ANSI zigzag / IEC box, identical pin coordinates)",
        {
            "id": "builtin:R",
            "name": "Resistor",
            "sourceLibraryId": "arceda.library-builtin",
            "sourceVersion": "1.0.0",
            "source": "ArcEDA Built-in (Original)",
            "license": "MIT",
            "referencePrefix": "R",
            "isPowerSymbol": False,
            "powerNetName": None,
            "unitCount": 1,
            "pins": [
                _pin("1", "~", -3.81, 0.0, 0),
                _pin("2", "~", 3.81, 0.0, 180),
            ],
            "graphics": [
                _poly(
                    [
                        (-3.81, 0.0),
                        (-2.54, 0.0),
                        (-2.12, -0.9),
                        (-1.27, 0.9),
                        (-0.42, -0.9),
                        (0.42, 0.9),
                        (1.27, -0.9),
                        (2.12, 0.9),
                        (2.54, 0.0),
                        (3.81, 0.0),
                    ]
                )
            ],
            "graphicsIec": [
                _poly([(-3.81, 0.0), (-2.54, 0.0)]),
                _rect(-2.54, -0.95, 5.08, 1.9),
                _poly([(2.54, 0.0), (3.81, 0.0)]),
            ],
            "simDefaults": {
                "deviceType": "R",
                "pinOrder": ["1", "2"],
                "defaultModelRef": None,
                "defaultParams": {"value": "10k"},
            },
        },
    ),
    "builtin:C": (
        "Passive",
        "Capacitor",
        {
            "id": "builtin:C",
            "name": "Capacitor",
            "sourceLibraryId": "arceda.library-builtin",
            "sourceVersion": "1.0.0",
            "source": "ArcEDA Built-in (Original)",
            "license": "MIT",
            "referencePrefix": "C",
            "isPowerSymbol": False,
            "powerNetName": None,
            "unitCount": 1,
            "pins": [
                _pin("1", "~", 0.0, -3.81, 90),
                _pin("2", "~", 0.0, 3.81, 270),
            ],
            "graphics": [
                _poly([(0.0, -3.81), (0.0, -0.635)]),
                _poly([(-2.0, -0.635), (2.0, -0.635)]),
                _poly([(-2.0, 0.635), (2.0, 0.635)]),
                _poly([(0.0, 0.635), (0.0, 3.81)]),
            ],
            "graphicsIec": None,
            "simDefaults": {
                "deviceType": "C",
                "pinOrder": ["1", "2"],
                "defaultModelRef": None,
                "defaultParams": {"value": "100n"},
            },
        },
    ),
    "builtin:L": (
        "Passive",
        "Inductor",
        {
            "id": "builtin:L",
            "name": "Inductor",
            "sourceLibraryId": "arceda.library-builtin",
            "sourceVersion": "1.0.0",
            "source": "ArcEDA Built-in (Original)",
            "license": "MIT",
            "referencePrefix": "L",
            "isPowerSymbol": False,
            "powerNetName": None,
            "unitCount": 1,
            "pins": [
                _pin("1", "~", -3.81, 0.0, 0),
                _pin("2", "~", 3.81, 0.0, 180),
            ],
            "graphics": [
                _poly([(-3.81, 0.0), (-2.54, 0.0)]),
                {
                    "kind": "arc",
                    "center": {"x": -1.905, "y": 0.0},
                    "radius": 0.635,
                    "startAngle": 180,
                    "endAngle": 360,
                    "strokeWidth": 0.254,
                },
                {
                    "kind": "arc",
                    "center": {"x": -0.635, "y": 0.0},
                    "radius": 0.635,
                    "startAngle": 180,
                    "endAngle": 360,
                    "strokeWidth": 0.254,
                },
                {
                    "kind": "arc",
                    "center": {"x": 0.635, "y": 0.0},
                    "radius": 0.635,
                    "startAngle": 180,
                    "endAngle": 360,
                    "strokeWidth": 0.254,
                },
                {
                    "kind": "arc",
                    "center": {"x": 1.905, "y": 0.0},
                    "radius": 0.635,
                    "startAngle": 180,
                    "endAngle": 360,
                    "strokeWidth": 0.254,
                },
                _poly([(2.54, 0.0), (3.81, 0.0)]),
            ],
            "graphicsIec": None,
            "simDefaults": {
                "deviceType": "L",
                "pinOrder": ["1", "2"],
                "defaultModelRef": None,
                "defaultParams": {"value": "10m"},
            },
        },
    ),
    "builtin:VDC": (
        "Source",
        "DC Voltage Source (also supports optional AC/TRAN expression in value)",
        {
            "id": "builtin:VDC",
            "name": "DC Voltage Source",
            "sourceLibraryId": "arceda.library-builtin",
            "sourceVersion": "1.0.0",
            "source": "ArcEDA Built-in (Original)",
            "license": "MIT",
            "referencePrefix": "V",
            "isPowerSymbol": False,
            "powerNetName": None,
            "unitCount": 1,
            "pins": [
                _pin("1", "+", 0.0, -5.08, 90, electrical_type="power_out"),
                _pin("2", "-", 0.0, 5.08, 270, electrical_type="power_out"),
            ],
            "graphics": [
                _poly([(0.0, -5.08), (0.0, -2.54)]),
                _circle(0.0, 0.0, 2.54),
                _text(-0.5, -0.9, "+"),
                _text(-0.4, 1.8, "-"),
                _poly([(0.0, 2.54), (0.0, 5.08)]),
            ],
            "graphicsIec": None,
            "simDefaults": {
                "deviceType": "V",
                "pinOrder": ["1", "2"],
                "defaultModelRef": None,
                "defaultParams": {"value": "5"},
            },
        },
    ),
    "builtin:VAC": (
        "Source",
        "AC / Small-Signal Voltage Source",
        {
            "id": "builtin:VAC",
            "name": "AC Voltage Source",
            "sourceLibraryId": "arceda.library-builtin",
            "sourceVersion": "1.0.0",
            "source": "ArcEDA Built-in (Original)",
            "license": "MIT",
            "referencePrefix": "V",
            "isPowerSymbol": False,
            "powerNetName": None,
            "unitCount": 1,
            "pins": [
                _pin("1", "+", 0.0, -5.08, 90, electrical_type="power_out"),
                _pin("2", "-", 0.0, 5.08, 270, electrical_type="power_out"),
            ],
            "graphics": [
                _poly([(0.0, -5.08), (0.0, -2.54)]),
                _circle(0.0, 0.0, 2.54),
                _text(-0.7, 0.5, "~"),
                _poly([(0.0, 2.54), (0.0, 5.08)]),
            ],
            "graphicsIec": None,
            "simDefaults": {
                "deviceType": "V",
                "pinOrder": ["1", "2"],
                "defaultModelRef": None,
                "defaultParams": {"value": "DC 0 AC 1"},
            },
        },
    ),
    "builtin:VSIN": (
        "Source",
        "Sinusoidal Transient Voltage Source",
        {
            "id": "builtin:VSIN",
            "name": "Sine Voltage Source",
            "sourceLibraryId": "arceda.library-builtin",
            "sourceVersion": "1.0.0",
            "source": "ArcEDA Built-in (Original)",
            "license": "MIT",
            "referencePrefix": "V",
            "isPowerSymbol": False,
            "powerNetName": None,
            "unitCount": 1,
            "pins": [
                _pin("1", "+", 0.0, -5.08, 90, electrical_type="power_out"),
                _pin("2", "-", 0.0, 5.08, 270, electrical_type="power_out"),
            ],
            "graphics": [
                _poly([(0.0, -5.08), (0.0, -2.54)]),
                _circle(0.0, 0.0, 2.54),
                _text(-0.9, 0.5, "SIN"),
                _poly([(0.0, 2.54), (0.0, 5.08)]),
            ],
            "graphicsIec": None,
            "simDefaults": {
                "deviceType": "V",
                "pinOrder": ["1", "2"],
                "defaultModelRef": None,
                "defaultParams": {"value": "SIN(0 1 1k)"},
            },
        },
    ),
    "builtin:VPULSE": (
        "Source",
        "Pulse Transient Voltage Source",
        {
            "id": "builtin:VPULSE",
            "name": "Pulse Voltage Source",
            "sourceLibraryId": "arceda.library-builtin",
            "sourceVersion": "1.0.0",
            "source": "ArcEDA Built-in (Original)",
            "license": "MIT",
            "referencePrefix": "V",
            "isPowerSymbol": False,
            "powerNetName": None,
            "unitCount": 1,
            "pins": [
                _pin("1", "+", 0.0, -5.08, 90, electrical_type="power_out"),
                _pin("2", "-", 0.0, 5.08, 270, electrical_type="power_out"),
            ],
            "graphics": [
                _poly([(0.0, -5.08), (0.0, -2.54)]),
                _circle(0.0, 0.0, 2.54),
                _poly(
                    [(-1.2, 0.6), (-0.4, 0.6), (-0.4, -0.6), (0.4, -0.6), (0.4, 0.6), (1.2, 0.6)]
                ),
                _poly([(0.0, 2.54), (0.0, 5.08)]),
            ],
            "graphicsIec": None,
            "simDefaults": {
                "deviceType": "V",
                "pinOrder": ["1", "2"],
                "defaultModelRef": None,
                "defaultParams": {"value": "PULSE(0 5 0 1u 1u 500u 1m)"},
            },
        },
    ),
    "builtin:IDC": (
        "Source",
        "DC Current Source",
        {
            "id": "builtin:IDC",
            "name": "DC Current Source",
            "sourceLibraryId": "arceda.library-builtin",
            "sourceVersion": "1.0.0",
            "source": "ArcEDA Built-in (Original)",
            "license": "MIT",
            "referencePrefix": "I",
            "isPowerSymbol": False,
            "powerNetName": None,
            "unitCount": 1,
            "pins": [
                _pin("1", "+", 0.0, -5.08, 90, electrical_type="power_out"),
                _pin("2", "-", 0.0, 5.08, 270, electrical_type="power_out"),
            ],
            "graphics": [
                _poly([(0.0, -5.08), (0.0, -2.54)]),
                _circle(0.0, 0.0, 2.54),
                _poly([(0.0, -1.5), (0.0, 1.5)]),
                _poly([(-0.6, 0.7), (0.0, 1.5), (0.6, 0.7)]),
                _poly([(0.0, 2.54), (0.0, 5.08)]),
            ],
            "graphicsIec": None,
            "simDefaults": {
                "deviceType": "I",
                "pinOrder": ["1", "2"],
                "defaultModelRef": None,
                "defaultParams": {"value": "1m"},
            },
        },
    ),
    "builtin:GND": (
        "Power",
        "Reference Ground (maps to SPICE node 0)",
        {
            "id": "builtin:GND",
            "name": "GND",
            "sourceLibraryId": "arceda.library-builtin",
            "sourceVersion": "1.0.0",
            "source": "ArcEDA Built-in (Original)",
            "license": "MIT",
            "referencePrefix": "#PWR",
            "isPowerSymbol": True,
            "powerNetName": "GND",
            "unitCount": 1,
            "pins": [
                _pin("1", "GND", 0.0, 0.0, 270, length=0.0, electrical_type="power_in"),
            ],
            "graphics": [
                _poly([(0.0, 0.0), (0.0, 1.27)]),
                _poly([(-1.905, 1.27), (1.905, 1.27)]),
                _poly([(-1.27, 2.03), (1.27, 2.03)]),
                _poly([(-0.508, 2.79), (0.508, 2.79)]),
            ],
            "graphicsIec": None,
            "simDefaults": None,
        },
    ),
    "builtin:VCC": (
        "Power",
        "Global VCC Power Symbol",
        {
            "id": "builtin:VCC",
            "name": "VCC",
            "sourceLibraryId": "arceda.library-builtin",
            "sourceVersion": "1.0.0",
            "source": "ArcEDA Built-in (Original)",
            "license": "MIT",
            "referencePrefix": "#PWR",
            "isPowerSymbol": True,
            "powerNetName": "VCC",
            "unitCount": 1,
            "pins": [
                _pin("1", "VCC", 0.0, 0.0, 90, length=0.0, electrical_type="power_in"),
            ],
            "graphics": [
                _poly([(0.0, 0.0), (0.0, -1.905)]),
                _poly([(-1.27, -1.905), (1.27, -1.905)]),
                _text(-1.2, -2.5, "VCC"),
            ],
            "graphicsIec": None,
            "simDefaults": None,
        },
    ),
    "builtin:D": (
        "Semiconductor",
        "General Purpose Silicon Diode (1N4148)",
        {
            "id": "builtin:D",
            "name": "Diode",
            "sourceLibraryId": "arceda.library-builtin",
            "sourceVersion": "1.0.0",
            "source": "ArcEDA Built-in (Original)",
            "license": "MIT",
            "referencePrefix": "D",
            "isPowerSymbol": False,
            "powerNetName": None,
            "unitCount": 1,
            "pins": [
                _pin("1", "A", -3.81, 0.0, 0),
                _pin("2", "K", 3.81, 0.0, 180),
            ],
            "graphics": [
                _poly([(-3.81, 0.0), (-1.27, 0.0)]),
                _poly([(-1.27, -1.27), (-1.27, 1.27), (1.27, 0.0), (-1.27, -1.27)]),
                _poly([(1.27, -1.27), (1.27, 1.27)]),
                _poly([(1.27, 0.0), (3.81, 0.0)]),
            ],
            "graphicsIec": None,
            "simDefaults": {
                "deviceType": "D",
                "pinOrder": ["1", "2"],
                "defaultModelRef": "1N4148",
                "defaultParams": {"value": "1N4148"},
            },
        },
    ),
    "builtin:NPN": (
        "Semiconductor",
        "NPN Bipolar Transistor (2N2222): Pin 1=B, 2=C, 3=E -> SPICE Q C B E",
        {
            "id": "builtin:NPN",
            "name": "NPN BJT",
            "sourceLibraryId": "arceda.library-builtin",
            "sourceVersion": "1.0.0",
            "source": "ArcEDA Built-in (Original)",
            "license": "MIT",
            "referencePrefix": "Q",
            "isPowerSymbol": False,
            "powerNetName": None,
            "unitCount": 1,
            "pins": [
                _pin("1", "B", -3.81, 0.0, 0, electrical_type="input"),
                _pin("2", "C", 2.54, -3.81, 90, electrical_type="passive"),
                _pin("3", "E", 2.54, 3.81, 270, electrical_type="passive"),
            ],
            "graphics": [
                _circle(0.5, 0.0, 2.8),
                _poly([(-3.81, 0.0), (-0.635, 0.0)]),
                _poly([(-0.635, -1.905), (-0.635, 1.905)]),
                _poly([(-0.635, -0.76), (2.54, -2.54), (2.54, -3.81)]),
                _poly([(-0.635, 0.76), (2.54, 2.54), (2.54, 3.81)]),
            ],
            "graphicsIec": None,
            "simDefaults": {
                "deviceType": "Q",
                "pinOrder": ["2", "1", "3"],  # SPICE Q: C B E
                "defaultModelRef": "2N2222",
                "defaultParams": {"value": "2N2222"},
            },
        },
    ),
    "builtin:NMOS": (
        "Semiconductor",
        "N-Channel MOSFET (NMOS_STD): Pin 1=G, 2=D, 3=S -> SPICE M D G S S",
        {
            "id": "builtin:NMOS",
            "name": "NMOS Transistor",
            "sourceLibraryId": "arceda.library-builtin",
            "sourceVersion": "1.0.0",
            "source": "ArcEDA Built-in (Original)",
            "license": "MIT",
            "referencePrefix": "M",
            "isPowerSymbol": False,
            "powerNetName": None,
            "unitCount": 1,
            "pins": [
                _pin("1", "G", -3.81, 0.0, 0, electrical_type="input"),
                _pin("2", "D", 2.54, -3.81, 90, electrical_type="passive"),
                _pin("3", "S", 2.54, 3.81, 270, electrical_type="passive"),
            ],
            "graphics": [
                _poly([(-3.81, 0.0), (-1.27, 0.0)]),
                _poly([(-1.27, -1.905), (-1.27, 1.905)]),
                _poly([(-0.508, -1.905), (-0.508, 1.905)]),
                _poly([(-0.508, -1.27), (2.54, -1.27), (2.54, -3.81)]),
                _poly([(-0.508, 1.27), (2.54, 1.27), (2.54, 3.81)]),
            ],
            "graphicsIec": None,
            "simDefaults": {
                "deviceType": "M",
                "pinOrder": ["2", "1", "3", "3"],  # SPICE M: D G S B(tied to S)
                "defaultModelRef": "NMOS_STD",
                "defaultParams": {"value": "NMOS_STD"},
            },
        },
    ),
    "builtin:OPAMP": (
        "Amplifier",
        "Ideal Op-Amp Macromodel (IDEAL_OPAMP): Pin 1=IN+, 2=IN-, 3=OUT",
        {
            "id": "builtin:OPAMP",
            "name": "Ideal Op-Amp",
            "sourceLibraryId": "arceda.library-builtin",
            "sourceVersion": "1.0.0",
            "source": "ArcEDA Built-in (Original)",
            "license": "MIT",
            "referencePrefix": "U",
            "isPowerSymbol": False,
            "powerNetName": None,
            "unitCount": 1,
            "pins": [
                _pin("1", "IN+", -5.08, -2.54, 0, electrical_type="input"),
                _pin("2", "IN-", -5.08, 2.54, 0, electrical_type="input"),
                _pin("3", "OUT", 5.08, 0.0, 180, electrical_type="output"),
            ],
            "graphics": [
                _poly([(-3.81, -3.81), (-3.81, 3.81), (3.81, 0.0), (-3.81, -3.81)]),
                _poly([(-5.08, -2.54), (-3.81, -2.54)]),
                _poly([(-5.08, 2.54), (-3.81, 2.54)]),
                _poly([(3.81, 0.0), (5.08, 0.0)]),
                _text(-3.2, -2.0, "+"),
                _text(-3.2, 2.9, "-"),
            ],
            "graphicsIec": None,
            "simDefaults": {
                "deviceType": "X",
                "pinOrder": ["1", "2", "3"],
                "defaultModelRef": "IDEAL_OPAMP",
                "defaultParams": {"value": "IDEAL_OPAMP"},
            },
        },
    ),
}
