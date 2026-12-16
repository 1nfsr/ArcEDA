import { mmToUm, umToMm } from "@arceda/core";
import type { Point } from "@arceda/schema";

export interface ScreenPoint {
  readonly x: number;
  readonly y: number;
}

export interface ViewportRectMm {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

/**
 * Pure 2D camera mapping schematic coordinates (mm, Y-down) to CSS pixels.
 * Completely independent of React.
 */
export class Camera {
  /** World origin offset in CSS pixels. */
  offsetX: number;
  offsetY: number;
  /** Pixels per millimeter. */
  scale: number;

  static readonly MIN_SCALE = 2;
  static readonly MAX_SCALE = 120;

  constructor(offsetX = 120, offsetY = 120, scale = 12) {
    this.offsetX = offsetX;
    this.offsetY = offsetY;
    this.scale = scale;
  }

  worldToScreen(pt: Point): ScreenPoint {
    return {
      x: pt.x * this.scale + this.offsetX,
      y: pt.y * this.scale + this.offsetY,
    };
  }

  screenToWorld(pt: ScreenPoint): Point {
    return {
      x: (pt.x - this.offsetX) / this.scale,
      y: (pt.y - this.offsetY) / this.scale,
    };
  }

  panByScreen(dxPx: number, dyPx: number): void {
    this.offsetX += dxPx;
    this.offsetY += dyPx;
  }

  zoomAtScreen(screenPt: ScreenPoint, factor: number): void {
    const before = this.screenToWorld(screenPt);
    const nextScale = Math.min(Camera.MAX_SCALE, Math.max(Camera.MIN_SCALE, this.scale * factor));
    this.scale = nextScale;
    this.offsetX = screenPt.x - before.x * this.scale;
    this.offsetY = screenPt.y - before.y * this.scale;
  }

  getVisibleWorldRect(widthPx: number, heightPx: number): ViewportRectMm {
    const tl = this.screenToWorld({ x: 0, y: 0 });
    const br = this.screenToWorld({ x: widthPx, y: heightPx });
    return { minX: tl.x, minY: tl.y, maxX: br.x, maxY: br.y };
  }
}

/**
 * Snap a world coordinate in mm to an integer multiple of gridMm using 1 um integer math.
 */
export function snapToGridMm(pt: Point, gridMm = 1.27): Point {
  const stepUm = Math.max(1, mmToUm(gridMm));
  const sx = Math.round(mmToUm(pt.x) / stepUm) * stepUm;
  const sy = Math.round(mmToUm(pt.y) / stepUm) * stepUm;
  return { x: umToMm(sx), y: umToMm(sy) };
}
