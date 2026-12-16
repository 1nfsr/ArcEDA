"""Fixed-point micrometer (1 um = 0.001 mm) geometry primitives."""

from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Any


@dataclass(frozen=True, slots=True)
class PointUm:
    x: int
    y: int


def mm_to_um(mm: float) -> int:
    """Convert mm to integer micrometers matching TS Math.floor(mm * 1000 + 0.5)."""
    return math.floor(mm * 1000 + 0.5)


def um_to_mm(um: int) -> float:
    return um / 1000.0


def point_to_um(pt: dict[str, Any]) -> PointUm:
    return PointUm(x=mm_to_um(float(pt["x"])), y=mm_to_um(float(pt["y"])))


def point_key(pt: PointUm) -> str:
    return f"{pt.x},{pt.y}"


def transform_pin_to_um(
    comp_at: dict[str, Any],
    rotation: int,
    mirror_x: bool,
    mirror_y: bool,
    pin_at: dict[str, Any],
) -> PointUm:
    """Mirror first, then rotate clockwise in Y-down space, then translate."""
    px = mm_to_um(float(pin_at["x"]))
    py = mm_to_um(float(pin_at["y"]))
    mx = -px if mirror_x else px
    my = -py if mirror_y else py

    if rotation == 0:
        rx, ry = mx, my
    elif rotation == 90:
        rx, ry = -my, mx
    elif rotation == 180:
        rx, ry = -mx, -my
    elif rotation == 270:
        rx, ry = my, -mx
    else:
        raise ValueError(f"Unsupported rotation angle: {rotation}")

    return PointUm(
        x=mm_to_um(float(comp_at["x"])) + rx,
        y=mm_to_um(float(comp_at["y"])) + ry,
    )


def point_on_segment_um(p: PointUm, a: PointUm, b: PointUm) -> bool:
    """Exact integer collinearity and bounding-box check for closed segment AB."""
    cross = (p.x - a.x) * (b.y - a.y) - (p.y - a.y) * (b.x - a.x)
    if cross != 0:
        return False
    return min(a.x, b.x) <= p.x <= max(a.x, b.x) and min(a.y, b.y) <= p.y <= max(a.y, b.y)


def point_strictly_on_segment_um(p: PointUm, a: PointUm, b: PointUm) -> bool:
    """Exact integer test: P lies strictly inside segment AB (not at endpoints)."""
    if (p.x == a.x and p.y == a.y) or (p.x == b.x and p.y == b.y):
        return False
    return point_on_segment_um(p, a, b)
