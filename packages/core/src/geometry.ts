import type { Point, RotationDeg } from "@arceda/schema";

export interface PointUm {
  readonly x: number;
  readonly y: number;
}

/**
 * Convert mm to integer micrometers (1 um = 0.001 mm).
 * Uses floor(x * 1000 + 0.5) to match Python exactly on half-integer boundaries.
 */
export function mmToUm(mm: number): number {
  return Math.floor(mm * 1000 + 0.5);
}

export function umToMm(um: number): number {
  return um / 1000;
}

export function pointToUm(pt: Point): PointUm {
  return { x: mmToUm(pt.x), y: mmToUm(pt.y) };
}

export function pointKey(pt: PointUm): string {
  return `${pt.x},${pt.y}`;
}

/**
 * Transform a symbol-relative pin coordinate into sheet absolute um coordinates.
 * Order: mirrorX/mirrorY first, then clockwise rotation in Y-down space, then translate.
 */
export function transformPinToUm(
  compAt: Point,
  rotation: RotationDeg,
  mirrorX: boolean,
  mirrorY: boolean,
  pinAt: Point,
): PointUm {
  const px = mmToUm(pinAt.x);
  const py = mmToUm(pinAt.y);
  const mx = mirrorX ? -px : px;
  const my = mirrorY ? -py : py;

  let rx = mx;
  let ry = my;
  switch (rotation) {
    case 0:
      rx = mx;
      ry = my;
      break;
    case 90:
      rx = -my;
      ry = mx;
      break;
    case 180:
      rx = -mx;
      ry = -my;
      break;
    case 270:
      rx = my;
      ry = -mx;
      break;
  }

  return {
    x: mmToUm(compAt.x) + rx,
    y: mmToUm(compAt.y) + ry,
  };
}

/**
 * Exact integer test: does point P lie on closed segment AB?
 */
export function pointOnSegmentUm(p: PointUm, a: PointUm, b: PointUm): boolean {
  const cross = (p.x - a.x) * (b.y - a.y) - (p.y - a.y) * (b.x - a.x);
  if (cross !== 0) return false;
  const minX = Math.min(a.x, b.x);
  const maxX = Math.max(a.x, b.x);
  const minY = Math.min(a.y, b.y);
  const maxY = Math.max(a.y, b.y);
  return p.x >= minX && p.x <= maxX && p.y >= minY && p.y <= maxY;
}

/**
 * Exact integer test: does point P lie strictly in the interior of segment AB (not equal to A or B)?
 */
export function pointStrictlyOnSegmentUm(p: PointUm, a: PointUm, b: PointUm): boolean {
  if ((p.x === a.x && p.y === a.y) || (p.x === b.x && p.y === b.y)) {
    return false;
  }
  return pointOnSegmentUm(p, a, b);
}
