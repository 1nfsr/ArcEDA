"""Pure-Python headless vector SVG schematic renderer (<20ms, zero browser dependencies).

Serves both high-resolution SVG export and MCP `render_schematic_preview` visual self-checks.
"""

from __future__ import annotations

import html
import math
from typing import Any, Literal

from .geometry import transform_pin_to_um, um_to_mm

SvgTheme = Literal["light", "dark"]
SymbolStyle = Literal["ansi", "iec"]

_THEMES: dict[SvgTheme, dict[str, str]] = {
    "light": {
        "bg": "#ffffff",
        "grid": "#e2e8f0",
        "wire": "#0284c7",
        "junction": "#0284c7",
        "symbol": "#b45309",
        "pin": "#dc2626",
        "ref": "#0f172a",
        "val": "#475569",
        "label": "#15803d",
        "directive": "#7e22ce",
        "axis": "#94a3b8",
    },
    "dark": {
        "bg": "#0b1120",
        "grid": "#1e293b",
        "wire": "#38bdf8",
        "junction": "#38bdf8",
        "symbol": "#fbbf24",
        "pin": "#f43f5e",
        "ref": "#fde68a",
        "val": "#94a3b8",
        "label": "#4ade80",
        "directive": "#c084fc",
        "axis": "#475569",
    },
}


def _tx(
    origin: dict[str, Any],
    rotation: int,
    mirror_x: bool,
    mirror_y: bool,
    local_pt: dict[str, Any],
) -> tuple[float, float]:
    um = transform_pin_to_um(origin, rotation, mirror_x, mirror_y, local_pt)
    return um_to_mm(um.x), um_to_mm(um.y)


def _compute_bounds(doc: dict[str, Any]) -> tuple[float, float, float, float]:
    sheet = doc["sheets"][0]
    xs: list[float] = []
    ys: list[float] = []

    for w in sheet.get("wires", []):
        for p in w.get("points", []):
            xs.append(float(p["x"]))
            ys.append(float(p["y"]))
    for c in sheet.get("components", []):
        cx, cy = float(c["at"]["x"]), float(c["at"]["y"])
        xs.extend([cx - 6.0, cx + 6.0])
        ys.extend([cy - 6.0, cy + 6.0])
    for bucket in ("labels", "junctions", "directives"):
        for item in sheet.get(bucket, []):
            xs.append(float(item["at"]["x"]))
            ys.append(float(item["at"]["y"]))

    if not xs or not ys:
        return (0.0, 0.0, 60.0, 40.0)
    pad = 8.0
    return (min(xs) - pad, min(ys) - pad, max(xs) + pad, max(ys) + pad)


def render_schematic_svg(
    doc: dict[str, Any],
    theme: SvgTheme = "light",
    style: SymbolStyle = "ansi",
    show_grid: bool = True,
    scale_px_per_mm: float = 10.0,
) -> str:
    """Render a schematic JSON document to a standalone vector SVG string."""
    palette = _THEMES[theme]
    sheet = doc["sheets"][0]
    lib_symbols: dict[str, Any] = doc.get("libSymbols", {})

    min_x, min_y, max_x, max_y = _compute_bounds(doc)
    width_mm = max(20.0, max_x - min_x)
    height_mm = max(20.0, max_y - min_y)
    width_px = int(round(width_mm * scale_px_per_mm))
    height_px = int(round(height_mm * scale_px_per_mm))

    out: list[str] = [
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{width_px}" height="{height_px}" '
        f'viewBox="{min_x:.3f} {min_y:.3f} {width_mm:.3f} {height_mm:.3f}">',
        f'  <rect x="{min_x:.3f}" y="{min_y:.3f}" width="{width_mm:.3f}" '
        f'height="{height_mm:.3f}" fill="{palette["bg"]}"/>',
    ]

    if show_grid:
        step = 2.54
        gx = math.floor(min_x / step) * step
        gy = math.floor(min_y / step) * step
        out.append(f'  <g stroke="{palette["grid"]}" stroke-width="0.08">')
        x_cur = gx
        while x_cur <= max_x:
            out.append(
                f'    <line x1="{x_cur:.3f}" y1="{min_y:.3f}" x2="{x_cur:.3f}" y2="{max_y:.3f}"/>'
            )
            x_cur += step
        y_cur = gy
        while y_cur <= max_y:
            out.append(
                f'    <line x1="{min_x:.3f}" y1="{y_cur:.3f}" x2="{max_x:.3f}" y2="{y_cur:.3f}"/>'
            )
            y_cur += step
        out.append("  </g>")

    # Wires
    out.append(
        f'  <g fill="none" stroke="{palette["wire"]}" stroke-width="0.30" '
        'stroke-linecap="round" stroke-linejoin="round">'
    )
    for wire in sheet.get("wires", []):
        pts = wire.get("points", [])
        if len(pts) < 2:
            continue
        pts_str = " ".join(f"{float(p['x']):.3f},{float(p['y']):.3f}" for p in pts)
        out.append(f'    <polyline points="{pts_str}"/>')
    out.append("  </g>")

    # Junctions
    out.append(f'  <g fill="{palette["junction"]}">')
    for junc in sheet.get("junctions", []):
        jx, jy = float(junc["at"]["x"]), float(junc["at"]["y"])
        out.append(f'    <circle cx="{jx:.3f}" cy="{jy:.3f}" r="0.45"/>')
    out.append("  </g>")

    # Components
    out.append('  <g font-family="ui-monospace, Menlo, Consolas, monospace">')
    for comp in sheet.get("components", []):
        sym = lib_symbols.get(comp["symbol"])
        origin = comp["at"]
        rot = int(comp.get("rotation", 0))
        mx = bool(comp.get("mirrorX", False))
        my = bool(comp.get("mirrorY", False))
        stroke = palette["axis"] if comp.get("excludeFromSim") else palette["symbol"]

        if sym:
            prims = (
                sym.get("graphicsIec")
                if (style == "iec" and sym.get("graphicsIec"))
                else sym.get("graphics", [])
            )
            for prim in prims:
                kind = prim["kind"]
                sw = float(prim.get("strokeWidth", 0.254))
                fill = stroke if prim.get("fill") else "none"
                if kind == "polyline":
                    pts_str = " ".join(
                        f"{x:.3f},{y:.3f}"
                        for x, y in (_tx(origin, rot, mx, my, p) for p in prim["points"])
                    )
                    out.append(
                        f'    <polyline points="{pts_str}" fill="{fill}" '
                        f'stroke="{stroke}" stroke-width="{sw:.3f}" '
                        'stroke-linecap="round" stroke-linejoin="round"/>'
                    )
                elif kind == "rect":
                    rx, ry = float(prim["x"]), float(prim["y"])
                    rw, rh = float(prim["width"]), float(prim["height"])
                    corners = [
                        _tx(origin, rot, mx, my, {"x": rx, "y": ry}),
                        _tx(origin, rot, mx, my, {"x": rx + rw, "y": ry}),
                        _tx(origin, rot, mx, my, {"x": rx + rw, "y": ry + rh}),
                        _tx(origin, rot, mx, my, {"x": rx, "y": ry + rh}),
                    ]
                    pts_str = " ".join(f"{x:.3f},{y:.3f}" for x, y in corners)
                    out.append(
                        f'    <polygon points="{pts_str}" fill="{fill}" '
                        f'stroke="{stroke}" stroke-width="{sw:.3f}"/>'
                    )
                elif kind == "circle":
                    cx, cy = _tx(origin, rot, mx, my, prim["center"])
                    r = float(prim["radius"])
                    out.append(
                        f'    <circle cx="{cx:.3f}" cy="{cy:.3f}" r="{r:.3f}" '
                        f'fill="{fill}" stroke="{stroke}" stroke-width="{sw:.3f}"/>'
                    )
                elif kind == "arc":
                    cx, cy = _tx(origin, rot, mx, my, prim["center"])
                    r = float(prim["radius"])
                    a1 = math.radians(float(prim["startAngle"]) + rot)
                    a2 = math.radians(float(prim["endAngle"]) + rot)
                    x1, y1 = cx + r * math.cos(a1), cy + r * math.sin(a1)
                    x2, y2 = cx + r * math.cos(a2), cy + r * math.sin(a2)
                    large = (
                        1 if abs(float(prim["endAngle"]) - float(prim["startAngle"])) > 180 else 0
                    )
                    out.append(
                        f'    <path d="M {x1:.3f} {y1:.3f} A {r:.3f} {r:.3f} 0 {large} 1 '
                        f'{x2:.3f} {y2:.3f}" fill="none" stroke="{stroke}" '
                        f'stroke-width="{sw:.3f}"/>'
                    )
                elif kind == "text":
                    tx_x, tx_y = _tx(origin, rot, mx, my, prim["at"])
                    sz = float(prim.get("size", 1.27))
                    escaped = html.escape(str(prim["text"]))
                    out.append(
                        f'    <text x="{tx_x:.3f}" y="{tx_y:.3f}" fill="{stroke}" '
                        f'font-size="{sz:.3f}">{escaped}</text>'
                    )

            for pin in sym.get("pins", []):
                px, py = _tx(origin, rot, mx, my, pin["at"])
                out.append(
                    f'    <circle cx="{px:.3f}" cy="{py:.3f}" r="0.32" fill="{palette["pin"]}"/>'
                )

        if not (sym and sym.get("isPowerSymbol")):
            cx, cy = float(origin["x"]), float(origin["y"])
            ref_txt = html.escape(str(comp["ref"]))
            out.append(
                f'    <text x="{cx + 1.5:.3f}" y="{cy - 1.5:.3f}" '
                f'fill="{palette["ref"]}" font-size="1.5" font-weight="600">{ref_txt}</text>'
            )
            val = comp.get("properties", {}).get("value")
            if val:
                val_txt = html.escape(str(val))
                out.append(
                    f'    <text x="{cx + 1.5:.3f}" y="{cy + 2.8:.3f}" '
                    f'fill="{palette["val"]}" font-size="1.25">{val_txt}</text>'
                )
    out.append("  </g>")

    # Net labels
    out.append('  <g font-family="ui-monospace, Menlo, Consolas, monospace">')
    for lbl in sheet.get("labels", []):
        lx, ly = float(lbl["at"]["x"]), float(lbl["at"]["y"])
        name_txt = html.escape(str(lbl["name"]))
        out.append(f'    <circle cx="{lx:.3f}" cy="{ly:.3f}" r="0.32" fill="{palette["label"]}"/>')
        out.append(
            f'    <text x="{lx + 0.8:.3f}" y="{ly - 0.6:.3f}" '
            f'fill="{palette["label"]}" font-size="1.4" font-weight="600">{name_txt}</text>'
        )
    # Directives
    for dir_item in sheet.get("directives", []):
        dx, dy = float(dir_item["at"]["x"]), float(dir_item["at"]["y"])
        for idx, line in enumerate(str(dir_item.get("text", "")).splitlines()):
            out.append(
                f'    <text x="{dx:.3f}" y="{dy + idx * 1.8:.3f}" '
                f'fill="{palette["directive"]}" font-size="1.25">{html.escape(line)}</text>'
            )
    out.append("  </g>")
    out.append("</svg>\n")
    return "\n".join(out)


def render_schematic_png(
    doc: dict[str, Any],
    theme: SvgTheme = "light",
    style: SymbolStyle = "ansi",
    show_grid: bool = True,
    scale_px_per_mm: float = 12.0,
) -> bytes:
    """Render schematic SVG to PNG bytes headlessly using resvg."""
    import resvg_py

    svg_str = render_schematic_svg(
        doc,
        theme=theme,
        style=style,
        show_grid=show_grid,
        scale_px_per_mm=scale_px_per_mm,
    )
    png_bytes: bytes = resvg_py.svg_to_bytes(svg_str)
    return png_bytes
