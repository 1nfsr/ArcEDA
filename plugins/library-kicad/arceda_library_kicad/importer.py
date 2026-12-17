"""KiCad `.kicad_sym` parser (with Y-axis negation) and SPICE `.model`/`.subckt` parser."""

from __future__ import annotations

import re
from typing import Any

from .sexpr import SExpr, parse_sexpr

MAX_IMPORT_BYTES = 10 * 1024 * 1024  # 10 MB hard limit per phase1-spec

_ELECTRICAL_TYPE_MAP: dict[str, str] = {
    "input": "input",
    "output": "output",
    "bidirectional": "bidirectional",
    "tri_state": "tri_state",
    "passive": "passive",
    "power_in": "power_in",
    "power_out": "power_out",
    "open_collector": "open_collector",
    "open_emitter": "open_emitter",
    "unspecified": "unspecified",
    "no_connect": "no_connect",
    "free": "unspecified",
}


def _flip_y(y: float) -> float:
    """Normalize KiCad Y-up symbol coordinate to ArcEDA Y-down coordinate."""
    val = -round(y, 4)
    return 0.0 if val == 0.0 else val


def _flip_kicad_angle(deg: float) -> int:
    """Convert KiCad Y-up pin angle to ArcEDA Y-down clockwise angle in {0, 90, 180, 270}."""
    norm = int(round(deg)) % 360
    mapping = {0: 0, 90: 270, 180: 180, 270: 90}
    return mapping.get(norm, 0)


def _find_child(node: list[SExpr], tag: str) -> list[SExpr] | None:
    for item in node[1:]:
        if isinstance(item, list) and item and item[0] == tag:
            return item
    return None


def _parse_graphics_and_pins(
    sym_node: list[SExpr],
    unit_num: int,
    pins_out: list[dict[str, Any]],
    graphics_out: list[dict[str, Any]],
) -> None:
    for item in sym_node[1:]:
        if not isinstance(item, list) or not item:
            continue
        tag = item[0]
        if tag == "polyline":
            pts_node = _find_child(item, "pts")
            if pts_node:
                pts: list[dict[str, float]] = []
                for p in pts_node[1:]:
                    if isinstance(p, list) and len(p) >= 3 and p[0] == "xy":
                        pts.append(
                            {"x": round(float(str(p[1])), 4), "y": _flip_y(float(str(p[2])))}
                        )
                if len(pts) >= 2:
                    graphics_out.append(
                        {"kind": "polyline", "points": pts, "strokeWidth": 0.254, "fill": False}
                    )
        elif tag == "rectangle":
            start = _find_child(item, "start")
            end = _find_child(item, "end")
            if start and end and len(start) >= 3 and len(end) >= 3:
                x1, y1 = float(str(start[1])), _flip_y(float(str(start[2])))
                x2, y2 = float(str(end[1])), _flip_y(float(str(end[2])))
                graphics_out.append(
                    {
                        "kind": "rect",
                        "x": round(min(x1, x2), 4),
                        "y": round(min(y1, y2), 4),
                        "width": round(abs(x2 - x1), 4),
                        "height": round(abs(y2 - y1), 4),
                        "strokeWidth": 0.254,
                        "fill": False,
                    }
                )
        elif tag == "circle":
            center = _find_child(item, "center")
            radius = _find_child(item, "radius")
            if center and radius and len(center) >= 3 and len(radius) >= 2:
                graphics_out.append(
                    {
                        "kind": "circle",
                        "center": {
                            "x": round(float(str(center[1])), 4),
                            "y": _flip_y(float(str(center[2]))),
                        },
                        "radius": round(float(str(radius[1])), 4),
                        "strokeWidth": 0.254,
                        "fill": False,
                    }
                )
        elif tag == "pin":
            elec_raw = str(item[1]) if len(item) >= 2 else "unspecified"
            elec = _ELECTRICAL_TYPE_MAP.get(elec_raw, "unspecified")
            at_node = _find_child(item, "at")
            len_node = _find_child(item, "length")
            name_node = _find_child(item, "name")
            num_node = _find_child(item, "number")
            if at_node and len(at_node) >= 3:
                px = round(float(str(at_node[1])), 4)
                py = _flip_y(float(str(at_node[2])))
                orient = _flip_kicad_angle(float(str(at_node[3]))) if len(at_node) >= 4 else 0
                pin_len = (
                    round(float(str(len_node[1])), 4) if (len_node and len(len_node) >= 2) else 2.54
                )
                pin_name = str(name_node[1]) if (name_node and len(name_node) >= 2) else "~"
                pin_num = (
                    str(num_node[1])
                    if (num_node and len(num_node) >= 2)
                    else str(len(pins_out) + 1)
                )
                pins_out.append(
                    {
                        "number": pin_num,
                        "name": pin_name,
                        "at": {"x": px, "y": py},
                        "orientation": orient,
                        "length": pin_len,
                        "electricalType": elec,
                        "unit": unit_num,
                    }
                )


def parse_kicad_sym_library(
    content: str,
    library_name: str = "KiCad",
    source: str = "KiCad .kicad_sym import",
    license_name: str = "CC-BY-SA-4.0",
    default_sim_binding: dict[str, Any] | None = None,
) -> list[dict[str, Any]]:
    """Parse a `.kicad_sym` file into ArcEDA SymbolDefinition dicts (Y-axis normalized)."""
    if len(content.encode("utf-8")) > MAX_IMPORT_BYTES:
        raise ValueError("KiCad symbol library exceeds 10MB import limit.")

    roots = parse_sexpr(content)
    if (
        not roots
        or not isinstance(roots[0], list)
        or not roots[0]
        or roots[0][0] != "kicad_symbol_lib"
    ):
        raise ValueError("Invalid .kicad_sym file: missing (kicad_symbol_lib ...) root.")

    lib_root = roots[0]
    symbols: list[dict[str, Any]] = []

    for child in lib_root[1:]:
        if not isinstance(child, list) or len(child) < 2 or child[0] != "symbol":
            continue
        sym_name = str(child[1])
        ref_prefix = "U"
        is_power = False
        for prop in child[2:]:
            if isinstance(prop, list) and len(prop) >= 3 and prop[0] == "property":
                if str(prop[1]) == "Reference":
                    ref_prefix = str(prop[2]) or "U"
            elif isinstance(prop, list) and prop and prop[0] == "power":
                is_power = True

        pins: list[dict[str, Any]] = []
        graphics: list[dict[str, Any]] = []
        unit_count = 1

        _parse_graphics_and_pins(child, 1, pins, graphics)
        for sub in child[2:]:
            if isinstance(sub, list) and len(sub) >= 2 and sub[0] == "symbol":
                sub_name = str(sub[1])
                m = re.search(r"_(\d+)_(\d+)$", sub_name)
                unit_idx = max(1, int(m.group(1))) if m else 1
                unit_count = max(unit_count, unit_idx)
                _parse_graphics_and_pins(sub, unit_idx, pins, graphics)

        sim_defaults = default_sim_binding
        if (
            sim_defaults is None
            and not is_power
            and ref_prefix in ("R", "C", "L")
            and len(pins) == 2
        ):
            sim_defaults = {
                "deviceType": ref_prefix,
                "pinOrder": [pins[0]["number"], pins[1]["number"]],
                "defaultModelRef": None,
                "defaultParams": {"value": "1k" if ref_prefix == "R" else "100n"},
            }

        symbols.append(
            {
                "kind": "symbol",
                "id": f"kicad:{library_name}:{sym_name}",
                "name": sym_name,
                "category": f"KiCad/{library_name}",
                "sourceLibraryId": f"kicad:{library_name}",
                "sourceVersion": "1.0.0",
                "source": source,
                "license": license_name,
                "referencePrefix": ref_prefix,
                "isPowerSymbol": is_power,
                "powerNetName": sym_name if is_power else None,
                "unitCount": unit_count,
                "pins": pins,
                "graphics": graphics,
                "graphicsIec": None,
                "simDefaults": sim_defaults,
            }
        )

    return symbols


_MODEL_RE = re.compile(r"^\s*\.model\s+([A-Za-z0-9_.\-]+)\s+", re.IGNORECASE)
_SUBCKT_RE = re.compile(r"^\s*\.subckt\s+([A-Za-z0-9_.\-]+)\b", re.IGNORECASE)
_ENDS_RE = re.compile(r"^\s*\.ends\b", re.IGNORECASE)


def parse_spice_models(content: str) -> list[dict[str, Any]]:
    """Extract `.model` and `.subckt ... .ends` blocks from an uploaded SPICE model file."""
    if len(content.encode("utf-8")) > MAX_IMPORT_BYTES:
        raise ValueError("SPICE model file exceeds 10MB import limit.")

    results: list[dict[str, Any]] = []
    lines = content.splitlines()
    i = 0
    while i < len(lines):
        line = lines[i]
        m_sub = _SUBCKT_RE.match(line)
        if m_sub:
            name = m_sub.group(1)
            block = [line]
            i += 1
            while i < len(lines):
                block.append(lines[i])
                if _ENDS_RE.match(lines[i]):
                    i += 1
                    break
                i += 1
            results.append(
                {
                    "kind": "model",
                    "id": f"spice:subckt:{name}",
                    "name": name,
                    "modelType": "subckt",
                    "spiceText": "\n".join(block),
                }
            )
            continue

        m_mod = _MODEL_RE.match(line)
        if m_mod:
            name = m_mod.group(1)
            block = [line]
            i += 1
            while i < len(lines) and lines[i].lstrip().startswith("+"):
                block.append(lines[i])
                i += 1
            results.append(
                {
                    "kind": "model",
                    "id": f"spice:model:{name}",
                    "name": name,
                    "modelType": "model",
                    "spiceText": "\n".join(block),
                }
            )
            continue
        i += 1

    if not results:
        raise ValueError("No .model or .subckt definitions found in uploaded SPICE text.")
    return results
