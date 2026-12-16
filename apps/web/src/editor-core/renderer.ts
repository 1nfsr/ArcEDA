import type { Point, SchematicDocument } from "@arceda/schema";
import { Camera, snapToGridMm } from "./camera.js";

export interface RendererPort {
  setDocument(doc: SchematicDocument | null): void;
  setCursorWorld(pt: Point | null): void;
  resize(widthPx: number, heightPx: number, dpr: number): void;
  invalidateStatic(): void;
  invalidateOverlay(): void;
  dispose(): void;
}

/**
 * Dual-layer Canvas 2D renderer (independent of React):
 *  - staticCanvas: adaptive mm grid + wires + symbols + junctions + labels
 *  - overlayCanvas: high-frequency cursor crosshair & snapped grid indicator
 */
export class DualLayerCanvasRenderer implements RendererPort {
  readonly camera: Camera;
  private readonly staticCanvas: HTMLCanvasElement;
  private readonly overlayCanvas: HTMLCanvasElement;
  private readonly staticCtx: CanvasRenderingContext2D;
  private readonly overlayCtx: CanvasRenderingContext2D;

  private doc: SchematicDocument | null = null;
  private cursorWorld: Point | null = null;
  private widthPx = 800;
  private heightPx = 600;
  private dpr = 1;
  private gridMm = 1.27;

  private staticDirty = true;
  private overlayDirty = true;
  private rafId: number | null = null;

  constructor(
    staticCanvas: HTMLCanvasElement,
    overlayCanvas: HTMLCanvasElement,
    camera = new Camera(),
  ) {
    this.camera = camera;
    this.staticCanvas = staticCanvas;
    this.overlayCanvas = overlayCanvas;
    const sCtx = staticCanvas.getContext("2d");
    const oCtx = overlayCanvas.getContext("2d");
    if (!sCtx || !oCtx) {
      throw new Error("Canvas 2D context unavailable.");
    }
    this.staticCtx = sCtx;
    this.overlayCtx = oCtx;
  }

  setDocument(doc: SchematicDocument | null): void {
    this.doc = doc;
    this.invalidateStatic();
  }

  setCursorWorld(pt: Point | null): void {
    this.cursorWorld = pt;
    this.invalidateOverlay();
  }

  resize(widthPx: number, heightPx: number, dpr: number): void {
    this.widthPx = Math.max(1, Math.floor(widthPx));
    this.heightPx = Math.max(1, Math.floor(heightPx));
    this.dpr = Math.max(1, dpr);

    for (const canvas of [this.staticCanvas, this.overlayCanvas]) {
      canvas.width = Math.floor(this.widthPx * this.dpr);
      canvas.height = Math.floor(this.heightPx * this.dpr);
      canvas.style.width = `${this.widthPx}px`;
      canvas.style.height = `${this.heightPx}px`;
    }
    this.invalidateStatic();
    this.invalidateOverlay();
  }

  invalidateStatic(): void {
    this.staticDirty = true;
    this.scheduleFrame();
  }

  invalidateOverlay(): void {
    this.overlayDirty = true;
    this.scheduleFrame();
  }

  dispose(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private scheduleFrame(): void {
    if (this.rafId !== null) return;
    this.rafId = requestAnimationFrame(() => {
      this.rafId = null;
      if (this.staticDirty) {
        this.renderStaticLayer();
        this.staticDirty = false;
      }
      if (this.overlayDirty) {
        this.renderOverlayLayer();
        this.overlayDirty = false;
      }
    });
  }

  private renderStaticLayer(): void {
    const ctx = this.staticCtx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = "#0b1120";
    ctx.fillRect(0, 0, this.widthPx, this.heightPx);

    this.drawGrid(ctx);
    if (!this.doc) return;
    const sheet = this.doc.sheets[0];

    // Wires
    ctx.strokeStyle = "#38bdf8";
    ctx.lineWidth = Math.max(1.5, 0.254 * this.camera.scale);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    for (const wire of sheet.wires) {
      if (wire.points.length < 2) continue;
      ctx.beginPath();
      const first = this.camera.worldToScreen(wire.points[0]);
      ctx.moveTo(first.x, first.y);
      for (let i = 1; i < wire.points.length; i++) {
        const sp = this.camera.worldToScreen(wire.points[i]!);
        ctx.lineTo(sp.x, sp.y);
      }
      ctx.stroke();
    }

    // Junctions
    ctx.fillStyle = "#38bdf8";
    for (const junc of sheet.junctions) {
      const sp = this.camera.worldToScreen(junc.at);
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, Math.max(3, 0.45 * this.camera.scale), 0, Math.PI * 2);
      ctx.fill();
    }

    // Components (symbol bounding box + pins + ref/value)
    for (const comp of sheet.components) {
      const sym = this.doc.libSymbols[comp.symbol];
      const center = this.camera.worldToScreen(comp.at);
      const boxHalf = 2.54 * this.camera.scale;

      ctx.strokeStyle = "#fbbf24";
      ctx.lineWidth = 1.5;
      ctx.strokeRect(center.x - boxHalf, center.y - boxHalf * 0.6, boxHalf * 2, boxHalf * 1.2);

      ctx.fillStyle = "#fde68a";
      ctx.font = "12px ui-monospace, SFMono-Regular, monospace";
      ctx.fillText(comp.ref, center.x - boxHalf, center.y - boxHalf * 0.6 - 5);
      if (comp.properties["value"]) {
        ctx.fillStyle = "#94a3b8";
        ctx.fillText(comp.properties["value"], center.x - boxHalf, center.y + boxHalf * 0.6 + 13);
      }

      if (sym) {
        ctx.fillStyle = "#f43f5e";
        for (const pin of sym.pins) {
          const px = comp.at.x + pin.at.x;
          const py = comp.at.y + pin.at.y;
          const sp = this.camera.worldToScreen({ x: px, y: py });
          ctx.beginPath();
          ctx.arc(sp.x, sp.y, 3, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // Net Labels
    ctx.font = "12px ui-monospace, SFMono-Regular, monospace";
    for (const label of sheet.labels) {
      const sp = this.camera.worldToScreen(label.at);
      ctx.fillStyle = "#4ade80";
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, 2.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillText(label.name, sp.x + 5, sp.y - 4);
    }
  }

  private drawGrid(ctx: CanvasRenderingContext2D): void {
    const rect = this.camera.getVisibleWorldRect(this.widthPx, this.heightPx);
    let step = this.gridMm;
    while (step * this.camera.scale < 10) {
      step *= 2;
    }

    const startX = Math.floor(rect.minX / step) * step;
    const startY = Math.floor(rect.minY / step) * step;

    ctx.fillStyle = "#1e293b";
    for (let x = startX; x <= rect.maxX; x += step) {
      for (let y = startY; y <= rect.maxY; y += step) {
        const sp = this.camera.worldToScreen({ x, y });
        ctx.fillRect(Math.round(sp.x), Math.round(sp.y), 1.5, 1.5);
      }
    }

    // Origin axes
    const origin = this.camera.worldToScreen({ x: 0, y: 0 });
    ctx.strokeStyle = "#334155";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(origin.x - 10, origin.y);
    ctx.lineTo(origin.x + 10, origin.y);
    ctx.moveTo(origin.x, origin.y - 10);
    ctx.lineTo(origin.x, origin.y + 10);
    ctx.stroke();
  }

  private renderOverlayLayer(): void {
    const ctx = this.overlayCtx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.widthPx, this.heightPx);

    if (!this.cursorWorld) return;
    const snapped = snapToGridMm(this.cursorWorld, this.gridMm);
    const sp = this.camera.worldToScreen(snapped);

    ctx.strokeStyle = "rgba(56, 189, 248, 0.35)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(sp.x, 0);
    ctx.lineTo(sp.x, this.heightPx);
    ctx.moveTo(0, sp.y);
    ctx.lineTo(this.widthPx, sp.y);
    ctx.stroke();

    ctx.strokeStyle = "#38bdf8";
    ctx.beginPath();
    ctx.arc(sp.x, sp.y, 4, 0, Math.PI * 2);
    ctx.stroke();
  }
}
