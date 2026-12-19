"""Original ArcEDA built-in analog symbol definitions (37 symbols, 1.27 mm grid, ANSI + IEC)."""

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


def _arc(cx: float, cy: float, r: float, start: float, end: float) -> dict[str, Any]:
    return {
        "kind": "arc",
        "center": {"x": cx, "y": cy},
        "radius": r,
        "startAngle": start,
        "endAngle": end,
        "strokeWidth": 0.254,
    }


def _text(x: float, y: float, text: str, size: float = 1.27) -> dict[str, Any]:
    return {"kind": "text", "at": {"x": x, "y": y}, "text": text, "size": size}


def _sym(
    sym_id: str,
    name: str,
    ref_prefix: str,
    pins: list[dict[str, Any]],
    graphics: list[dict[str, Any]],
    sim_defaults: dict[str, Any] | None,
    *,
    graphics_iec: list[dict[str, Any]] | None = None,
    is_power: bool = False,
    power_net: str | None = None,
) -> dict[str, Any]:
    return {
        "id": sym_id,
        "name": name,
        "sourceLibraryId": "arceda.library-builtin",
        "sourceVersion": "1.0.0",
        "source": "ArcEDA Built-in (Original)",
        "license": "MIT",
        "referencePrefix": ref_prefix,
        "isPowerSymbol": is_power,
        "powerNetName": power_net,
        "unitCount": 1,
        "pins": pins,
        "graphics": graphics,
        "graphicsIec": graphics_iec,
        "simDefaults": sim_defaults,
    }


def _power_rail_symbol(sym_id: str, label: str, upward: bool = True) -> dict[str, Any]:
    if upward:
        gfx = [
            _poly([(0.0, 0.0), (0.0, -1.905)]),
            _poly([(-1.27, -1.905), (1.27, -1.905)]),
            _text(-1.4, -2.5, label, size=1.1),
        ]
        orient = 90
    else:
        gfx = [
            _poly([(0.0, 0.0), (0.0, 1.905)]),
            _poly([(-1.27, 1.905), (1.27, 1.905)]),
            _text(-1.4, 3.2, label, size=1.1),
        ]
        orient = 270
    return _sym(
        sym_id,
        label,
        "#PWR",
        [_pin("1", label, 0.0, 0.0, orient, length=0.0, electrical_type="power_in")],
        gfx,
        None,
        is_power=True,
        power_net=label,
    )


def _vsource_symbol(
    sym_id: str, name: str, inner_gfx: list[dict[str, Any]], default_val: str
) -> dict[str, Any]:
    return _sym(
        sym_id,
        name,
        "V",
        [
            _pin("1", "+", 0.0, -5.08, 90, electrical_type="power_out"),
            _pin("2", "-", 0.0, 5.08, 270, electrical_type="power_out"),
        ],
        [
            _poly([(0.0, -5.08), (0.0, -2.54)]),
            _circle(0.0, 0.0, 2.54),
            *inner_gfx,
            _poly([(0.0, 2.54), (0.0, 5.08)]),
        ],
        {
            "deviceType": "V",
            "pinOrder": ["1", "2"],
            "defaultModelRef": None,
            "defaultParams": {"value": default_val},
        },
    )


BUILTIN_SYMBOLS: dict[str, tuple[str, str, dict[str, Any]]] = {
    # ==================== PASSIVE (6) ====================
    "builtin:R": (
        "Passive",
        "Resistor (ANSI zigzag / IEC box, identical pin coordinates)",
        _sym(
            "builtin:R",
            "Resistor",
            "R",
            [_pin("1", "~", -3.81, 0.0, 0), _pin("2", "~", 3.81, 0.0, 180)],
            [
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
            {
                "deviceType": "R",
                "pinOrder": ["1", "2"],
                "defaultModelRef": None,
                "defaultParams": {"value": "10k"},
            },
            graphics_iec=[
                _poly([(-3.81, 0.0), (-2.54, 0.0)]),
                _rect(-2.54, -0.95, 5.08, 1.9),
                _poly([(2.54, 0.0), (3.81, 0.0)]),
            ],
        ),
    ),
    "builtin:C": (
        "Passive",
        "Unpolarized Capacitor",
        _sym(
            "builtin:C",
            "Capacitor",
            "C",
            [_pin("1", "~", 0.0, -3.81, 90), _pin("2", "~", 0.0, 3.81, 270)],
            [
                _poly([(0.0, -3.81), (0.0, -0.635)]),
                _poly([(-2.0, -0.635), (2.0, -0.635)]),
                _poly([(-2.0, 0.635), (2.0, 0.635)]),
                _poly([(0.0, 0.635), (0.0, 3.81)]),
            ],
            {
                "deviceType": "C",
                "pinOrder": ["1", "2"],
                "defaultModelRef": None,
                "defaultParams": {"value": "100n"},
            },
        ),
    ),
    "builtin:CPOL": (
        "Passive",
        "Polarized Electrolytic Capacitor (Pin 1=+, Pin 2=-)",
        _sym(
            "builtin:CPOL",
            "Polarized Capacitor",
            "C",
            [_pin("1", "+", 0.0, -3.81, 90), _pin("2", "-", 0.0, 3.81, 270)],
            [
                _poly([(0.0, -3.81), (0.0, -0.635)]),
                _poly([(-2.0, -0.635), (2.0, -0.635)]),
                _arc(0.0, 2.2, 2.3, 215, 325),
                _text(1.0, -1.5, "+", size=1.1),
                _poly([(0.0, 0.635), (0.0, 3.81)]),
            ],
            {
                "deviceType": "C",
                "pinOrder": ["1", "2"],
                "defaultModelRef": None,
                "defaultParams": {"value": "10u"},
            },
            graphics_iec=[
                _poly([(0.0, -3.81), (0.0, -0.635)]),
                _rect(-2.0, -1.1, 4.0, 0.55),
                _rect(-2.0, 0.55, 4.0, 0.55, fill=True),
                _text(1.0, -1.5, "+", size=1.1),
                _poly([(0.0, 1.1), (0.0, 3.81)]),
            ],
        ),
    ),
    "builtin:L": (
        "Passive",
        "Inductor",
        _sym(
            "builtin:L",
            "Inductor",
            "L",
            [_pin("1", "~", -3.81, 0.0, 0), _pin("2", "~", 3.81, 0.0, 180)],
            [
                _poly([(-3.81, 0.0), (-2.54, 0.0)]),
                _arc(-1.905, 0.0, 0.635, 180, 360),
                _arc(-0.635, 0.0, 0.635, 180, 360),
                _arc(0.635, 0.0, 0.635, 180, 360),
                _arc(1.905, 0.0, 0.635, 180, 360),
                _poly([(2.54, 0.0), (3.81, 0.0)]),
            ],
            {
                "deviceType": "L",
                "pinOrder": ["1", "2"],
                "defaultModelRef": None,
                "defaultParams": {"value": "10m"},
            },
        ),
    ),
    "builtin:POT": (
        "Passive",
        "3-Terminal Potentiometer (Rtotal & wiper ratio 0..1)",
        _sym(
            "builtin:POT",
            "Potentiometer",
            "RV",
            [
                _pin("1", "A", 0.0, -3.81, 90),
                _pin("2", "W", 3.81, 0.0, 180),
                _pin("3", "B", 0.0, 3.81, 270),
            ],
            [
                _poly([(0.0, -3.81), (0.0, -2.54)]),
                _rect(-0.95, -2.54, 1.9, 5.08),
                _poly([(0.0, 2.54), (0.0, 3.81)]),
                _poly([(3.81, 0.0), (0.95, 0.0)]),
                _poly([(1.8, -0.5), (0.95, 0.0), (1.8, 0.5)]),
            ],
            {
                "deviceType": "X",
                "pinOrder": ["1", "2", "3"],
                "defaultModelRef": "POT_STD",
                "defaultParams": {"value": "Rtotal=10k wiper=0.5"},
            },
        ),
    ),
    "builtin:VSW": (
        "Passive",
        "Voltage-Controlled Switch (SW_STD: VT=2.5V, RON=0.1, ROFF=10Meg)",
        _sym(
            "builtin:VSW",
            "Voltage Switch",
            "S",
            [
                _pin("1", "A", -3.81, -1.27, 0),
                _pin("2", "B", 3.81, -1.27, 180),
                _pin("3", "CTRL+", -2.54, 3.81, 270, electrical_type="input"),
                _pin("4", "CTRL-", 2.54, 3.81, 270, electrical_type="input"),
            ],
            [
                _rect(-2.54, -2.54, 5.08, 5.08),
                _poly([(-3.81, -1.27), (-1.27, -1.27), (1.27, -2.1)]),
                _poly([(1.27, -1.27), (3.81, -1.27)]),
                _poly([(-2.54, 3.81), (-2.54, 2.54)]),
                _poly([(2.54, 3.81), (2.54, 2.54)]),
                _text(-1.2, 1.5, "SW", size=1.0),
            ],
            {
                "deviceType": "S",
                "pinOrder": ["1", "2", "3", "4"],
                "defaultModelRef": "SW_STD",
                "defaultParams": {"value": "SW_STD"},
            },
        ),
    ),
    "builtin:SW_SPST": (
        "Passive",
        "Generic SPST Switch / Pushbutton (Rstate=0.05 closed, 10Meg open)",
        _sym(
            "builtin:SW_SPST",
            "SPST Switch",
            "SW",
            [_pin("1", "1", -3.81, 0.0, 0), _pin("2", "2", 3.81, 0.0, 180)],
            [
                _poly([(-3.81, 0.0), (-1.905, 0.0)]),
                _circle(-1.58, 0.0, 0.32),
                _poly([(-1.27, -0.2), (1.5, -1.5)]),
                _circle(1.58, 0.0, 0.32),
                _poly([(1.905, 0.0), (3.81, 0.0)]),
            ],
            {
                "deviceType": "X",
                "pinOrder": ["1", "2"],
                "defaultModelRef": "SW_SPST_MACRO",
                "defaultParams": {"value": "Rstate=0.05"},
            },
        ),
    ),
    "builtin:FUSE": (
        "Passive",
        "Generic Protection Fuse (low series resistance default)",
        _sym(
            "builtin:FUSE",
            "Fuse",
            "F",
            [_pin("1", "1", -3.81, 0.0, 0), _pin("2", "2", 3.81, 0.0, 180)],
            [
                _poly([(-3.81, 0.0), (3.81, 0.0)]),
                _rect(-2.2, -0.85, 4.4, 1.7),
            ],
            {
                "deviceType": "X",
                "pinOrder": ["1", "2"],
                "defaultModelRef": "FUSE_STD",
                "defaultParams": {"value": "Rfuse=0.05"},
            },
        ),
    ),
    "builtin:RELAY_SPDT": (
        "Passive",
        "Generic SPDT Relay (COIL+/COIL- 5V 125ohm, COM/NO/NC contacts)",
        _sym(
            "builtin:RELAY_SPDT",
            "SPDT Relay",
            "K",
            [
                _pin("1", "COIL+", -5.08, -2.54, 0, electrical_type="input"),
                _pin("2", "COIL-", -5.08, 2.54, 0, electrical_type="input"),
                _pin("3", "COM", 5.08, 0.0, 180),
                _pin("4", "NO", 5.08, -2.54, 180),
                _pin("5", "NC", 5.08, 2.54, 180),
            ],
            [
                _rect(-3.81, -3.81, 7.62, 7.62),
                _rect(-2.8, -1.9, 1.6, 3.8),
                _poly([(-5.08, -2.54), (-2.0, -2.54), (-2.0, -1.9)]),
                _poly([(-5.08, 2.54), (-2.0, 2.54), (-2.0, 1.9)]),
                _poly([(5.08, 0.0), (2.2, 0.0), (0.6, 1.6)]),
                _poly([(5.08, -2.54), (1.2, -2.54)]),
                _poly([(5.08, 2.54), (1.2, 2.54)]),
            ],
            {
                "deviceType": "X",
                "pinOrder": ["1", "2", "3", "4", "5"],
                "defaultModelRef": "RELAY_SPDT_MACRO",
                "defaultParams": {"value": "RELAY_SPDT_MACRO"},
            },
        ),
    ),
    # ==================== SOURCES & CONTROLLED SOURCES (10) ====================
    "builtin:VDC": (
        "Source",
        "DC Voltage Source (supports combined DC/AC/TRAN expressions)",
        _vsource_symbol(
            "builtin:VDC", "DC Voltage Source", [_text(-0.5, -0.9, "+"), _text(-0.4, 1.8, "-")], "5"
        ),
    ),
    "builtin:VAC": (
        "Source",
        "AC Small-Signal Sweep Voltage Source",
        _vsource_symbol("builtin:VAC", "AC Voltage Source", [_text(-0.7, 0.5, "~")], "DC 0 AC 1"),
    ),
    "builtin:VSIN": (
        "Source",
        "Sinusoidal Transient Voltage Source",
        _vsource_symbol(
            "builtin:VSIN",
            "Sine Voltage Source",
            [_text(-1.0, 0.5, "SIN", size=1.0)],
            "SIN(0 1 1k)",
        ),
    ),
    "builtin:VPULSE": (
        "Source",
        "Pulse / Square Transient Voltage Source",
        _vsource_symbol(
            "builtin:VPULSE",
            "Pulse Voltage Source",
            [_poly([(-1.2, 0.6), (-0.4, 0.6), (-0.4, -0.6), (0.4, -0.6), (0.4, 0.6), (1.2, 0.6)])],
            "PULSE(0 5 0 1u 1u 500u 1m)",
        ),
    ),
    "builtin:VPWL": (
        "Source",
        "Piecewise-Linear Transient Voltage Source (PWL)",
        _vsource_symbol(
            "builtin:VPWL",
            "PWL Voltage Source",
            [_poly([(-1.3, 0.8), (-0.5, -0.7), (0.4, 0.2), (1.3, -0.8)])],
            "PWL(0 0 1m 5 2m 2 3m 5)",
        ),
    ),
    "builtin:IDC": (
        "Source",
        "DC Current Source",
        _sym(
            "builtin:IDC",
            "DC Current Source",
            "I",
            [
                _pin("1", "+", 0.0, -5.08, 90, electrical_type="power_out"),
                _pin("2", "-", 0.0, 5.08, 270, electrical_type="power_out"),
            ],
            [
                _poly([(0.0, -5.08), (0.0, -2.54)]),
                _circle(0.0, 0.0, 2.54),
                _poly([(0.0, -1.5), (0.0, 1.5)]),
                _poly([(-0.6, 0.7), (0.0, 1.5), (0.6, 0.7)]),
                _poly([(0.0, 2.54), (0.0, 5.08)]),
            ],
            {
                "deviceType": "I",
                "pinOrder": ["1", "2"],
                "defaultModelRef": None,
                "defaultParams": {"value": "1m"},
            },
        ),
    ),
    "builtin:VCVS": (
        "Source",
        "Voltage-Controlled Voltage Source (SPICE E: out+ out- ctrl+ ctrl- gain)",
        _sym(
            "builtin:VCVS",
            "VCVS (E)",
            "E",
            [
                _pin("1", "OUT+", 3.81, -2.54, 180, electrical_type="output"),
                _pin("2", "OUT-", 3.81, 2.54, 180, electrical_type="output"),
                _pin("3", "CTRL+", -3.81, -2.54, 0, electrical_type="input"),
                _pin("4", "CTRL-", -3.81, 2.54, 0, electrical_type="input"),
            ],
            [
                _rect(-2.54, -3.81, 5.08, 7.62),
                _poly([(0.0, -1.6), (1.6, 0.0), (0.0, 1.6), (-1.6, 0.0), (0.0, -1.6)]),
                _text(-0.4, 0.4, "E", size=1.1),
            ],
            {
                "deviceType": "E",
                "pinOrder": ["1", "2", "3", "4"],
                "defaultModelRef": None,
                "defaultParams": {"value": "10"},
            },
        ),
    ),
    "builtin:VCCS": (
        "Source",
        "Voltage-Controlled Current Source (SPICE G: out+ out- ctrl+ ctrl- gm)",
        _sym(
            "builtin:VCCS",
            "VCCS (G)",
            "G",
            [
                _pin("1", "OUT+", 3.81, -2.54, 180, electrical_type="output"),
                _pin("2", "OUT-", 3.81, 2.54, 180, electrical_type="output"),
                _pin("3", "CTRL+", -3.81, -2.54, 0, electrical_type="input"),
                _pin("4", "CTRL-", -3.81, 2.54, 0, electrical_type="input"),
            ],
            [
                _rect(-2.54, -3.81, 5.08, 7.62),
                _poly([(0.0, -1.6), (1.6, 0.0), (0.0, 1.6), (-1.6, 0.0), (0.0, -1.6)]),
                _text(-0.4, 0.4, "G", size=1.1),
            ],
            {
                "deviceType": "G",
                "pinOrder": ["1", "2", "3", "4"],
                "defaultModelRef": None,
                "defaultParams": {"value": "1m"},
            },
        ),
    ),
    "builtin:CCCS": (
        "Source",
        "Current-Controlled Current Source (SPICE F: out+ out- Vname gain)",
        _sym(
            "builtin:CCCS",
            "CCCS (F)",
            "F",
            [
                _pin("1", "OUT+", 0.0, -5.08, 90, electrical_type="output"),
                _pin("2", "OUT-", 0.0, 5.08, 270, electrical_type="output"),
            ],
            [
                _poly([(0.0, -5.08), (0.0, -2.54)]),
                _poly([(0.0, -2.54), (2.54, 0.0), (0.0, 2.54), (-2.54, 0.0), (0.0, -2.54)]),
                _text(-0.4, 0.4, "F", size=1.1),
                _poly([(0.0, 2.54), (0.0, 5.08)]),
            ],
            {
                "deviceType": "F",
                "pinOrder": ["1", "2"],
                "defaultModelRef": None,
                "defaultParams": {"value": "V1 10"},
            },
        ),
    ),
    "builtin:CCVS": (
        "Source",
        "Current-Controlled Voltage Source (SPICE H: out+ out- Vname rm)",
        _sym(
            "builtin:CCVS",
            "CCVS (H)",
            "H",
            [
                _pin("1", "OUT+", 0.0, -5.08, 90, electrical_type="output"),
                _pin("2", "OUT-", 0.0, 5.08, 270, electrical_type="output"),
            ],
            [
                _poly([(0.0, -5.08), (0.0, -2.54)]),
                _poly([(0.0, -2.54), (2.54, 0.0), (0.0, 2.54), (-2.54, 0.0), (0.0, -2.54)]),
                _text(-0.4, 0.4, "H", size=1.1),
                _poly([(0.0, 2.54), (0.0, 5.08)]),
            ],
            {
                "deviceType": "H",
                "pinOrder": ["1", "2"],
                "defaultModelRef": None,
                "defaultParams": {"value": "V1 1k"},
            },
        ),
    ),
    # ==================== POWER SYMBOLS (8) ====================
    "builtin:GND": (
        "Power",
        "Reference Ground (maps to SPICE node 0)",
        _sym(
            "builtin:GND",
            "GND",
            "#PWR",
            [_pin("1", "GND", 0.0, 0.0, 270, length=0.0, electrical_type="power_in")],
            [
                _poly([(0.0, 0.0), (0.0, 1.27)]),
                _poly([(-1.905, 1.27), (1.905, 1.27)]),
                _poly([(-1.27, 2.03), (1.27, 2.03)]),
                _poly([(-0.508, 2.79), (0.508, 2.79)]),
            ],
            None,
            is_power=True,
            power_net="GND",
        ),
    ),
    "builtin:VCC": (
        "Power",
        "Global VCC Power Rail",
        _power_rail_symbol("builtin:VCC", "VCC", True),
    ),
    "builtin:VDD": (
        "Power",
        "Global VDD Power Rail",
        _power_rail_symbol("builtin:VDD", "VDD", True),
    ),
    "builtin:VSS": (
        "Power",
        "Global VSS Negative/Return Rail",
        _power_rail_symbol("builtin:VSS", "VSS", False),
    ),
    "builtin:PWR_3V3": (
        "Power",
        "Global +3V3 Power Rail",
        _power_rail_symbol("builtin:PWR_3V3", "+3V3", True),
    ),
    "builtin:PWR_5V": (
        "Power",
        "Global +5V Power Rail",
        _power_rail_symbol("builtin:PWR_5V", "+5V", True),
    ),
    "builtin:PWR_12V": (
        "Power",
        "Global +12V Power Rail",
        _power_rail_symbol("builtin:PWR_12V", "+12V", True),
    ),
    "builtin:PWR_N12V": (
        "Power",
        "Global -12V Power Rail",
        _power_rail_symbol("builtin:PWR_N12V", "-12V", False),
    ),
    # ==================== SEMICONDUCTORS (8) ====================
    "builtin:D": (
        "Semiconductor",
        "General Purpose Silicon Diode (1N4148)",
        _sym(
            "builtin:D",
            "Diode",
            "D",
            [_pin("1", "A", -3.81, 0.0, 0), _pin("2", "K", 3.81, 0.0, 180)],
            [
                _poly([(-3.81, 0.0), (-1.27, 0.0)]),
                _poly([(-1.27, -1.27), (-1.27, 1.27), (1.27, 0.0), (-1.27, -1.27)]),
                _poly([(1.27, -1.27), (1.27, 1.27)]),
                _poly([(1.27, 0.0), (3.81, 0.0)]),
            ],
            {
                "deviceType": "D",
                "pinOrder": ["1", "2"],
                "defaultModelRef": "1N4148",
                "defaultParams": {"value": "1N4148"},
            },
        ),
    ),
    "builtin:DZ": (
        "Semiconductor",
        "5.1V Zener Voltage Reference Diode (BZX84C5V1)",
        _sym(
            "builtin:DZ",
            "Zener Diode",
            "D",
            [_pin("1", "A", -3.81, 0.0, 0), _pin("2", "K", 3.81, 0.0, 180)],
            [
                _poly([(-3.81, 0.0), (-1.27, 0.0)]),
                _poly([(-1.27, -1.27), (-1.27, 1.27), (1.27, 0.0), (-1.27, -1.27)]),
                _poly([(0.7, -1.6), (1.27, -1.27), (1.27, 1.27), (1.84, 1.6)]),
                _poly([(1.27, 0.0), (3.81, 0.0)]),
            ],
            {
                "deviceType": "D",
                "pinOrder": ["1", "2"],
                "defaultModelRef": "BZX84C5V1",
                "defaultParams": {"value": "BZX84C5V1"},
            },
        ),
    ),
    "builtin:DSCH": (
        "Semiconductor",
        "Schottky Barrier Diode (1N5819, low Vf)",
        _sym(
            "builtin:DSCH",
            "Schottky Diode",
            "D",
            [_pin("1", "A", -3.81, 0.0, 0), _pin("2", "K", 3.81, 0.0, 180)],
            [
                _poly([(-3.81, 0.0), (-1.27, 0.0)]),
                _poly([(-1.27, -1.27), (-1.27, 1.27), (1.27, 0.0), (-1.27, -1.27)]),
                _poly(
                    [(1.8, -0.9), (1.8, -1.3), (1.27, -1.3), (1.27, 1.3), (0.74, 1.3), (0.74, 0.9)]
                ),
                _poly([(1.27, 0.0), (3.81, 0.0)]),
            ],
            {
                "deviceType": "D",
                "pinOrder": ["1", "2"],
                "defaultModelRef": "1N5819",
                "defaultParams": {"value": "1N5819"},
            },
        ),
    ),
    "builtin:LED": (
        "Semiconductor",
        "Light-Emitting Diode (LED_RED, Vf ≈ 1.8V)",
        _sym(
            "builtin:LED",
            "LED",
            "D",
            [_pin("1", "A", -3.81, 0.0, 0), _pin("2", "K", 3.81, 0.0, 180)],
            [
                _poly([(-3.81, 0.0), (-1.27, 0.0)]),
                _poly([(-1.27, -1.27), (-1.27, 1.27), (1.27, 0.0), (-1.27, -1.27)]),
                _poly([(1.27, -1.27), (1.27, 1.27)]),
                _poly([(1.27, 0.0), (3.81, 0.0)]),
                _poly([(-0.4, -1.8), (0.6, -2.8)]),
                _poly([(0.5, -1.6), (1.5, -2.6)]),
            ],
            {
                "deviceType": "D",
                "pinOrder": ["1", "2"],
                "defaultModelRef": "LED_RED",
                "defaultParams": {"value": "LED_RED"},
            },
        ),
    ),
    "builtin:NPN": (
        "Semiconductor",
        "NPN Bipolar Transistor (2N2222): Pin 1=B, 2=C, 3=E -> SPICE Q C B E",
        _sym(
            "builtin:NPN",
            "NPN BJT",
            "Q",
            [
                _pin("1", "B", -3.81, 0.0, 0, electrical_type="input"),
                _pin("2", "C", 2.54, -3.81, 90),
                _pin("3", "E", 2.54, 3.81, 270),
            ],
            [
                _circle(0.5, 0.0, 2.8),
                _poly([(-3.81, 0.0), (-0.635, 0.0)]),
                _poly([(-0.635, -1.905), (-0.635, 1.905)]),
                _poly([(-0.635, -0.76), (2.54, -2.54), (2.54, -3.81)]),
                _poly([(-0.635, 0.76), (2.54, 2.54), (2.54, 3.81)]),
                _poly([(1.1, 2.2), (1.9, 2.2), (1.6, 1.4)]),
            ],
            {
                "deviceType": "Q",
                "pinOrder": ["2", "1", "3"],
                "defaultModelRef": "2N2222",
                "defaultParams": {"value": "2N2222"},
            },
        ),
    ),
    "builtin:PNP": (
        "Semiconductor",
        "PNP Bipolar Transistor (2N2907): Pin 1=B, 2=E, 3=C -> SPICE Q C B E",
        _sym(
            "builtin:PNP",
            "PNP BJT",
            "Q",
            [
                _pin("1", "B", -3.81, 0.0, 0, electrical_type="input"),
                _pin("2", "E", 2.54, -3.81, 90),
                _pin("3", "C", 2.54, 3.81, 270),
            ],
            [
                _circle(0.5, 0.0, 2.8),
                _poly([(-3.81, 0.0), (-0.635, 0.0)]),
                _poly([(-0.635, -1.905), (-0.635, 1.905)]),
                _poly([(-0.635, -0.76), (2.54, -2.54), (2.54, -3.81)]),
                _poly([(-0.635, 0.76), (2.54, 2.54), (2.54, 3.81)]),
                _poly([(0.4, -1.7), (-0.3, -1.0), (0.6, -0.9)]),
            ],
            {
                "deviceType": "Q",
                "pinOrder": ["3", "1", "2"],  # SPICE Q: C B E
                "defaultModelRef": "2N2907",
                "defaultParams": {"value": "2N2907"},
            },
        ),
    ),
    "builtin:NMOS": (
        "Semiconductor",
        "N-Channel MOSFET (NMOS_STD): Pin 1=G, 2=D, 3=S -> SPICE M D G S S",
        _sym(
            "builtin:NMOS",
            "NMOS Transistor",
            "M",
            [
                _pin("1", "G", -3.81, 0.0, 0, electrical_type="input"),
                _pin("2", "D", 2.54, -3.81, 90),
                _pin("3", "S", 2.54, 3.81, 270),
            ],
            [
                _poly([(-3.81, 0.0), (-1.27, 0.0)]),
                _poly([(-1.27, -1.905), (-1.27, 1.905)]),
                _poly([(-0.508, -1.905), (-0.508, 1.905)]),
                _poly([(-0.508, -1.27), (2.54, -1.27), (2.54, -3.81)]),
                _poly([(-0.508, 1.27), (2.54, 1.27), (2.54, 3.81)]),
            ],
            {
                "deviceType": "M",
                "pinOrder": ["2", "1", "3", "3"],
                "defaultModelRef": "NMOS_STD",
                "defaultParams": {"value": "NMOS_STD"},
            },
        ),
    ),
    "builtin:PMOS": (
        "Semiconductor",
        "P-Channel MOSFET (PMOS_STD): Pin 1=G, 2=S, 3=D -> SPICE M D G S S",
        _sym(
            "builtin:PMOS",
            "PMOS Transistor",
            "M",
            [
                _pin("1", "G", -3.81, 0.0, 0, electrical_type="input"),
                _pin("2", "S", 2.54, -3.81, 90),
                _pin("3", "D", 2.54, 3.81, 270),
            ],
            [
                _poly([(-3.81, 0.0), (-1.9, 0.0)]),
                _circle(-1.58, 0.0, 0.32),
                _poly([(-1.27, -1.905), (-1.27, 1.905)]),
                _poly([(-0.508, -1.905), (-0.508, 1.905)]),
                _poly([(-0.508, -1.27), (2.54, -1.27), (2.54, -3.81)]),
                _poly([(-0.508, 1.27), (2.54, 1.27), (2.54, 3.81)]),
            ],
            {
                "deviceType": "M",
                "pinOrder": ["3", "1", "2", "2"],  # SPICE M: D G S B(tied to S)
                "defaultModelRef": "PMOS_STD",
                "defaultParams": {"value": "PMOS_STD"},
            },
        ),
    ),
    "builtin:OPTOCOUPLER": (
        "Semiconductor",
        "Generic Optocoupler (A, K, C, E; CTR ≈ 1.0)",
        _sym(
            "builtin:OPTOCOUPLER",
            "Optocoupler",
            "U",
            [
                _pin("1", "A", -5.08, -2.54, 0, electrical_type="input"),
                _pin("2", "K", -5.08, 2.54, 0, electrical_type="input"),
                _pin("3", "C", 5.08, -2.54, 180, electrical_type="output"),
                _pin("4", "E", 5.08, 2.54, 180, electrical_type="output"),
            ],
            [
                _rect(-3.81, -3.81, 7.62, 7.62),
                _poly([(-5.08, -2.54), (-2.0, -2.54), (-2.0, -1.0)]),
                _poly([(-2.8, -1.0), (-1.2, -1.0), (-2.0, 0.8), (-2.8, -1.0)]),
                _poly([(-2.8, 0.8), (-1.2, 0.8)]),
                _poly([(-2.0, 0.8), (-2.0, 2.54), (-5.08, 2.54)]),
                _poly([(1.2, -1.5), (1.2, 1.5)]),
                _poly([(1.2, -0.6), (2.8, -2.54), (5.08, -2.54)]),
                _poly([(1.2, 0.6), (2.8, 2.54), (5.08, 2.54)]),
                _poly([(-0.6, -0.6), (0.6, -0.2)]),
                _poly([(-0.6, 0.4), (0.6, 0.8)]),
            ],
            {
                "deviceType": "X",
                "pinOrder": ["1", "2", "3", "4"],
                "defaultModelRef": "OPTO_STD",
                "defaultParams": {"value": "OPTO_STD"},
            },
        ),
    ),
    # ==================== AMPLIFIERS & ANALOG ICs (3) ====================
    "builtin:OPAMP": (
        "Amplifier",
        "3-Pin Ideal Op-Amp Macromodel (IDEAL_OPAMP): IN+, IN-, OUT",
        _sym(
            "builtin:OPAMP",
            "Ideal Op-Amp",
            "U",
            [
                _pin("1", "IN+", -5.08, -2.54, 0, electrical_type="input"),
                _pin("2", "IN-", -5.08, 2.54, 0, electrical_type="input"),
                _pin("3", "OUT", 5.08, 0.0, 180, electrical_type="output"),
            ],
            [
                _poly([(-3.81, -3.81), (-3.81, 3.81), (3.81, 0.0), (-3.81, -3.81)]),
                _poly([(-5.08, -2.54), (-3.81, -2.54)]),
                _poly([(-5.08, 2.54), (-3.81, 2.54)]),
                _poly([(3.81, 0.0), (5.08, 0.0)]),
                _text(-3.2, -2.0, "+"),
                _text(-3.2, 2.9, "-"),
            ],
            {
                "deviceType": "X",
                "pinOrder": ["1", "2", "3"],
                "defaultModelRef": "IDEAL_OPAMP",
                "defaultParams": {"value": "IDEAL_OPAMP"},
            },
        ),
    ),
    "builtin:OPAMP5": (
        "Amplifier",
        "5-Pin Rail-Limited Op-Amp (RAIL_OPAMP): IN+, IN-, V+, V-, OUT",
        _sym(
            "builtin:OPAMP5",
            "Rail Op-Amp (5-Pin)",
            "U",
            [
                _pin("1", "IN+", -5.08, -2.54, 0, electrical_type="input"),
                _pin("2", "IN-", -5.08, 2.54, 0, electrical_type="input"),
                _pin("3", "V+", 0.0, -5.08, 90, electrical_type="power_in"),
                _pin("4", "V-", 0.0, 5.08, 270, electrical_type="power_in"),
                _pin("5", "OUT", 5.08, 0.0, 180, electrical_type="output"),
            ],
            [
                _poly([(-3.81, -3.81), (-3.81, 3.81), (3.81, 0.0), (-3.81, -3.81)]),
                _poly([(-5.08, -2.54), (-3.81, -2.54)]),
                _poly([(-5.08, 2.54), (-3.81, 2.54)]),
                _poly([(0.0, -5.08), (0.0, -1.905)]),
                _poly([(0.0, 5.08), (0.0, 1.905)]),
                _poly([(3.81, 0.0), (5.08, 0.0)]),
                _text(-3.2, -2.0, "+"),
                _text(-3.2, 2.9, "-"),
            ],
            {
                "deviceType": "X",
                "pinOrder": ["1", "2", "3", "4", "5"],
                "defaultModelRef": "RAIL_OPAMP",
                "defaultParams": {"value": "RAIL_OPAMP"},
            },
        ),
    ),
    "builtin:COMPARATOR": (
        "Amplifier",
        "Generic Open-Collector Comparator (IN+, IN-, V+, V-, OUT; add pull-up)",
        _sym(
            "builtin:COMPARATOR",
            "Comparator (OC)",
            "U",
            [
                _pin("1", "IN+", -5.08, -2.54, 0, electrical_type="input"),
                _pin("2", "IN-", -5.08, 2.54, 0, electrical_type="input"),
                _pin("3", "V+", 0.0, -5.08, 90, electrical_type="power_in"),
                _pin("4", "V-", 0.0, 5.08, 270, electrical_type="power_in"),
                _pin("5", "OUT", 5.08, 0.0, 180, electrical_type="open_collector"),
            ],
            [
                _poly([(-3.81, -3.81), (-3.81, 3.81), (3.81, 0.0), (-3.81, -3.81)]),
                _poly([(-5.08, -2.54), (-3.81, -2.54)]),
                _poly([(-5.08, 2.54), (-3.81, 2.54)]),
                _poly([(0.0, -5.08), (0.0, -1.905)]),
                _poly([(0.0, 5.08), (0.0, 1.905)]),
                _poly([(3.81, 0.0), (5.08, 0.0)]),
                _text(-3.2, -2.0, "+"),
                _text(-3.2, 2.9, "-"),
                _text(-1.2, 0.4, "OC", size=0.9),
            ],
            {
                "deviceType": "X",
                "pinOrder": ["1", "2", "3", "4", "5"],
                "defaultModelRef": "COMP_OC",
                "defaultParams": {"value": "COMP_OC"},
            },
        ),
    ),
    "builtin:LDO_3V3": (
        "Amplifier",
        "Generic 3.3V Linear LDO Regulator Macromodel (IN, GND, OUT)",
        _sym(
            "builtin:LDO_3V3",
            "3.3V LDO Regulator",
            "U",
            [
                _pin("1", "IN", -5.08, 0.0, 0, electrical_type="power_in"),
                _pin("2", "GND", 0.0, 3.81, 270, electrical_type="power_in"),
                _pin("3", "OUT", 5.08, 0.0, 180, electrical_type="power_out"),
            ],
            [
                _rect(-3.81, -2.54, 7.62, 5.08),
                _poly([(-5.08, 0.0), (-3.81, 0.0)]),
                _poly([(3.81, 0.0), (5.08, 0.0)]),
                _poly([(0.0, 2.54), (0.0, 3.81)]),
                _text(-2.2, 0.4, "3V3", size=1.2),
            ],
            {
                "deviceType": "X",
                "pinOrder": ["1", "2", "3"],
                "defaultModelRef": "LDO_3V3_MACRO",
                "defaultParams": {"value": "LDO_3V3_MACRO"},
            },
        ),
    ),
    "builtin:REG7805": (
        "Amplifier",
        "5V Linear Voltage Regulator Macromodel (LM7805: IN, GND, OUT)",
        _sym(
            "builtin:REG7805",
            "LM7805 Regulator",
            "U",
            [
                _pin("1", "IN", -5.08, 0.0, 0, electrical_type="power_in"),
                _pin("2", "GND", 0.0, 3.81, 270, electrical_type="power_in"),
                _pin("3", "OUT", 5.08, 0.0, 180, electrical_type="power_out"),
            ],
            [
                _rect(-3.81, -2.54, 7.62, 5.08),
                _poly([(-5.08, 0.0), (-3.81, 0.0)]),
                _poly([(3.81, 0.0), (5.08, 0.0)]),
                _poly([(0.0, 2.54), (0.0, 3.81)]),
                _text(-2.2, 0.4, "7805", size=1.2),
            ],
            {
                "deviceType": "X",
                "pinOrder": ["1", "2", "3"],
                "defaultModelRef": "LM7805_MACRO",
                "defaultParams": {"value": "LM7805_MACRO"},
            },
        ),
    ),
    # ==================== UTILITY / MECHANICAL (2, skipped in SPICE) ====================
    "builtin:TP": (
        "Utility",
        "Test Point (single pin, skipped in SPICE netlist)",
        _sym(
            "builtin:TP",
            "Test Point",
            "TP",
            [_pin("1", "TP", 0.0, 0.0, 270, length=0.0)],
            [
                _poly([(0.0, 0.0), (0.0, -1.905)]),
                _circle(0.0, -2.54, 0.635),
            ],
            {"deviceType": "NONE", "pinOrder": [], "defaultModelRef": None, "defaultParams": {}},
        ),
    ),
    "builtin:CONN_2P": (
        "Utility",
        "2-Pin Header Connector (skipped in SPICE netlist)",
        _sym(
            "builtin:CONN_2P",
            "2-Pin Header",
            "J",
            [
                _pin("1", "1", -3.81, -1.27, 0),
                _pin("2", "2", -3.81, 1.27, 0),
            ],
            [
                _rect(-2.54, -2.54, 3.81, 5.08),
                _poly([(-3.81, -1.27), (-1.27, -1.27)]),
                _poly([(-3.81, 1.27), (-1.27, 1.27)]),
                _circle(-0.635, -1.27, 0.35),
                _circle(-0.635, 1.27, 0.35),
            ],
            {"deviceType": "NONE", "pinOrder": [], "defaultModelRef": None, "defaultParams": {}},
        ),
    ),
    "builtin:CONN_3P": (
        "Utility",
        "3-Pin Generic Header Connector (skipped in SPICE netlist)",
        _sym(
            "builtin:CONN_3P",
            "3-Pin Header",
            "J",
            [
                _pin("1", "1", -3.81, -2.54, 0),
                _pin("2", "2", -3.81, 0.0, 0),
                _pin("3", "3", -3.81, 2.54, 0),
            ],
            [
                _rect(-2.54, -3.81, 3.81, 7.62),
                _poly([(-3.81, -2.54), (-1.27, -2.54)]),
                _poly([(-3.81, 0.0), (-1.27, 0.0)]),
                _poly([(-3.81, 2.54), (-1.27, 2.54)]),
                _circle(-0.635, -2.54, 0.35),
                _circle(-0.635, 0.0, 0.35),
                _circle(-0.635, 2.54, 0.35),
            ],
            {"deviceType": "NONE", "pinOrder": [], "defaultModelRef": None, "defaultParams": {}},
        ),
    ),
    "builtin:CONN_4P": (
        "Utility",
        "4-Pin Generic Header Connector (skipped in SPICE netlist)",
        _sym(
            "builtin:CONN_4P",
            "4-Pin Header",
            "J",
            [
                _pin("1", "1", -3.81, -3.81, 0),
                _pin("2", "2", -3.81, -1.27, 0),
                _pin("3", "3", -3.81, 1.27, 0),
                _pin("4", "4", -3.81, 3.81, 0),
            ],
            [
                _rect(-2.54, -5.08, 3.81, 10.16),
                _poly([(-3.81, -3.81), (-1.27, -3.81)]),
                _poly([(-3.81, -1.27), (-1.27, -1.27)]),
                _poly([(-3.81, 1.27), (-1.27, 1.27)]),
                _poly([(-3.81, 3.81), (-1.27, 3.81)]),
                _circle(-0.635, -3.81, 0.35),
                _circle(-0.635, -1.27, 0.35),
                _circle(-0.635, 1.27, 0.35),
                _circle(-0.635, 3.81, 0.35),
            ],
            {"deviceType": "NONE", "pinOrder": [], "defaultModelRef": None, "defaultParams": {}},
        ),
    ),
}
