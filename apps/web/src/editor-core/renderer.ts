import { pointKey, pointToUm, transformPinToUm, umToMm } from "@arceda/core";
import type {
  GraphicPrimitive,
  Point,
  RotationDeg,
  SchematicDocument,
  SymbolDefinition,
} from "@arceda/schema";
import { Camera, snapToGridMm } from "./camera.js";
import { buildOrthogonalWirePoints } from "./hitTest.js";
import { SchematicSpatialIndex } from "./spatialIndex.js";

export interface DragPreviewState {
  readonly elementIds: ReadonlySet<string>;
  readonly dx: number;
  readonly dy: number;
  readonly rubberBand: boolean;
}

export interface OverlayState {
  cursorWorld: Point | null;
  selectedIds: ReadonlySet<string>;
  highlightedIds: ReadonlySet<string>;
  dragPreview: DragPreviewState | null;
  theme: "dark" | "light";
  symbolStyle: "ansi" | "iec";
  marqueeRect: { start: Point; end: Point } | null;
  wireStart: Point | null;
  wireHorizontalFirst: boolean;
  placingSymbol: SymbolDefinition | null;
  placingRotation: RotationDeg;
}

export interface RendererPort {
  setDocument(doc: SchematicDocument | null): void;
  setOverlayState(patch: Partial<OverlayState>): void;
  resize(widthPx: number, heightPx: number, dpr: number): void;
  invalidateStatic(): void;
  invalidateOverlay(): void;
  dispose(): void;
}

function transformLocalPoint(
  origin: Point,
  rotation: RotationDeg,
  mirrorX: boolean,
  mirrorY: boolean,
  localPt: Point,
): Point {
  const um = transformPinToUm(origin, rotation, mirrorX, mirrorY, localPt);
  return { x: umToMm(um.x), y: umToMm(um.y) };
}

/**
 * Dual-layer Canvas 2D renderer (independent of React):
 *  - staticCanvas: adaptive mm grid + wires + real symbol graphics + pins + junctions + labels + directives
 *  - overlayCanvas: crosshair, snap marker, ghost placement symbol, live orthogonal wire preview
 */
export class DualLayerCanvasRenderer implements RendererPort {
  readonly camera: Camera;
  private readonly staticCanvas: HTMLCanvasElement;
  private readonly overlayCanvas: HTMLCanvasElement;
  private readonly staticCtx: CanvasRenderingContext2D;
  private readonly overlayCtx: CanvasRenderingContext2D;

  private doc: SchematicDocument | null = null;
  private readonly spatialIndex = new SchematicSpatialIndex();
  private overlay: OverlayState = {
    cursorWorld: null,
    selectedIds: new Set<string>(),
    highlightedIds: new Set<string>(),
    dragPreview: null,
    theme: "dark",
    symbolStyle: "ansi",
    marqueeRect: null,
    wireStart: null,
    wireHorizontalFirst: true,
    placingSymbol: null,
    placingRotation: 0,
  };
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
    camera = new Camera(100, 80, 12),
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
    this.spatialIndex.rebuild(doc);
    this.invalidateStatic();
  }

  getSpatialIndex(): SchematicSpatialIndex {
    return this.spatialIndex;
  }

  setOverlayState(patch: Partial<OverlayState>): void {
    const dragActivityChanged =
      patch.dragPreview !== undefined &&
      Boolean(patch.dragPreview) !== Boolean(this.overlay.dragPreview);
    const staticNeedsRedraw =
      dragActivityChanged ||
      (patch.selectedIds !== undefined && patch.selectedIds !== this.overlay.selectedIds) ||
      (patch.highlightedIds !== undefined &&
        patch.highlightedIds !== this.overlay.highlightedIds) ||
      (patch.theme !== undefined && patch.theme !== this.overlay.theme) ||
      (patch.symbolStyle !== undefined && patch.symbolStyle !== this.overlay.symbolStyle);
    this.overlay = { ...this.overlay, ...patch };
    if (staticNeedsRedraw) {
      this.invalidateStatic();
    }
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

  private drawPrimitive(
    ctx: CanvasRenderingContext2D,
    prim: GraphicPrimitive,
    origin: Point,
    rotation: RotationDeg,
    mirrorX: boolean,
    mirrorY: boolean,
    strokeColor: string,
  ): void {
    ctx.strokeStyle = strokeColor;
    ctx.fillStyle = strokeColor;
    const tx = (p: Point) =>
      this.camera.worldToScreen(transformLocalPoint(origin, rotation, mirrorX, mirrorY, p));

    switch (prim.kind) {
      case "polyline": {
        ctx.lineWidth = Math.max(1.4, (prim.strokeWidth ?? 0.254) * this.camera.scale);
        ctx.beginPath();
        const first = tx(prim.points[0]);
        ctx.moveTo(first.x, first.y);
        for (let i = 1; i < prim.points.length; i++) {
          const sp = tx(prim.points[i]!);
          ctx.lineTo(sp.x, sp.y);
        }
        if (prim.fill) ctx.fill();
        ctx.stroke();
        return;
      }
      case "rect": {
        ctx.lineWidth = Math.max(1.4, (prim.strokeWidth ?? 0.254) * this.camera.scale);
        const corners: Point[] = [
          { x: prim.x, y: prim.y },
          { x: prim.x + prim.width, y: prim.y },
          { x: prim.x + prim.width, y: prim.y + prim.height },
          { x: prim.x, y: prim.y + prim.height },
        ];
        const sCorners = corners.map(tx);
        ctx.beginPath();
        ctx.moveTo(sCorners[0]!.x, sCorners[0]!.y);
        for (let i = 1; i < sCorners.length; i++) {
          ctx.lineTo(sCorners[i]!.x, sCorners[i]!.y);
        }
        ctx.closePath();
        if (prim.fill) ctx.fill();
        ctx.stroke();
        return;
      }
      case "circle": {
        ctx.lineWidth = Math.max(1.4, (prim.strokeWidth ?? 0.254) * this.camera.scale);
        const c = tx(prim.center);
        ctx.beginPath();
        ctx.arc(c.x, c.y, prim.radius * this.camera.scale, 0, Math.PI * 2);
        if (prim.fill) ctx.fill();
        ctx.stroke();
        return;
      }
      case "arc": {
        ctx.lineWidth = Math.max(1.4, (prim.strokeWidth ?? 0.254) * this.camera.scale);
        const c = tx(prim.center);
        const radOffset = (rotation * Math.PI) / 180;
        ctx.beginPath();
        ctx.arc(
          c.x,
          c.y,
          prim.radius * this.camera.scale,
          (prim.startAngle * Math.PI) / 180 + radOffset,
          (prim.endAngle * Math.PI) / 180 + radOffset,
        );
        ctx.stroke();
        return;
      }
      case "text": {
        const sp = tx(prim.at);
        const pxSize = Math.max(9, Math.round((prim.size ?? 1.27) * this.camera.scale * 0.85));
        ctx.font = `600 ${pxSize}px ui-monospace, SFMono-Regular, monospace`;
        ctx.fillText(prim.text, sp.x, sp.y);
        return;
      }
    }
  }

  private drawSymbol(
    ctx: CanvasRenderingContext2D,
    sym: SymbolDefinition,
    origin: Point,
    rotation: RotationDeg,
    mirrorX: boolean,
    mirrorY: boolean,
    strokeColor: string,
    pinColor: string,
  ): void {
    const prims =
      this.overlay.symbolStyle === "iec" && sym.graphicsIec && sym.graphicsIec.length > 0
        ? sym.graphicsIec
        : sym.graphics;
    for (const prim of prims) {
      this.drawPrimitive(ctx, prim, origin, rotation, mirrorX, mirrorY, strokeColor);
    }
    ctx.fillStyle = pinColor;
    for (const pin of sym.pins) {
      const sp = this.camera.worldToScreen(
        transformLocalPoint(origin, rotation, mirrorX, mirrorY, pin.at),
      );
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, Math.max(2.2, 0.28 * this.camera.scale), 0, Math.PI * 2);
      ctx.fill();
    }
  }

  private renderStaticLayer(): void {
    const ctx = this.staticCtx;
    const isLight = this.overlay.theme === "light";
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = isLight ? "#f8fafc" : "#0b1120";
    ctx.fillRect(0, 0, this.widthPx, this.heightPx);

    this.drawGrid(ctx);
    if (!this.doc) return;
    const sheet = this.doc.sheets[0];

    // Viewport culling via rbush R-Tree so 5k+ schematics only draw visible items
    const viewRect = this.camera.getVisibleWorldRect(this.widthPx, this.heightPx);
    const padMm = 10;
    const visibleIds = new Set(
      this.spatialIndex
        .queryRect(
          { x: viewRect.minX - padMm, y: viewRect.minY - padMm },
          { x: viewRect.maxX + padMm, y: viewRect.maxY + padMm },
        )
        .map((e) => e.id),
    );

    // Wires
    const draggingSet = this.overlay.dragPreview?.elementIds ?? null;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    for (const wire of sheet.wires) {
      if (!visibleIds.has(wire.id) || wire.points.length < 2) continue;
      const isSelected = this.overlay.selectedIds.has(wire.id);
      const isHighlighted = this.overlay.highlightedIds.has(wire.id);
      ctx.save();
      if (draggingSet?.has(wire.id)) ctx.globalAlpha = 0.25;
      ctx.strokeStyle = isSelected
        ? "#f472b6"
        : isHighlighted
          ? "#a855f7"
          : isLight
            ? "#0284c7"
            : "#38bdf8";
      ctx.lineWidth = Math.max(isSelected || isHighlighted ? 2.8 : 1.7, 0.254 * this.camera.scale);
      ctx.beginPath();
      const first = this.camera.worldToScreen(wire.points[0]);
      ctx.moveTo(first.x, first.y);
      for (let i = 1; i < wire.points.length; i++) {
        const sp = this.camera.worldToScreen(wire.points[i]!);
        ctx.lineTo(sp.x, sp.y);
      }
      ctx.stroke();
      ctx.restore();
    }

    // Junctions
    for (const junc of sheet.junctions) {
      if (!visibleIds.has(junc.id)) continue;
      const sp = this.camera.worldToScreen(junc.at);
      ctx.save();
      if (draggingSet?.has(junc.id)) ctx.globalAlpha = 0.25;
      ctx.fillStyle = this.overlay.selectedIds.has(junc.id)
        ? "#f472b6"
        : isLight
          ? "#0284c7"
          : "#38bdf8";
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, Math.max(3.2, 0.42 * this.camera.scale), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Components
    for (const comp of sheet.components) {
      if (!visibleIds.has(comp.id)) continue;
      const sym = this.doc.libSymbols[comp.symbol];
      const isSelected = this.overlay.selectedIds.has(comp.id);
      const isHighlighted = this.overlay.highlightedIds.has(comp.id);
      ctx.save();
      if (draggingSet?.has(comp.id)) ctx.globalAlpha = 0.25;
      const stroke = isSelected
        ? "#f472b6"
        : isHighlighted
          ? "#a855f7"
          : comp.excludeFromSim
            ? "#64748b"
            : isLight
              ? "#b45309"
              : "#fbbf24";
      const pinColor = isSelected ? "#f472b6" : isLight ? "#dc2626" : "#f43f5e";

      if (sym && sym.graphics.length > 0) {
        this.drawSymbol(
          ctx,
          sym,
          comp.at,
          comp.rotation,
          comp.mirrorX,
          comp.mirrorY,
          stroke,
          pinColor,
        );
      } else {
        const center = this.camera.worldToScreen(comp.at);
        const half = 2.54 * this.camera.scale;
        ctx.strokeStyle = stroke;
        ctx.lineWidth = 1.5;
        ctx.strokeRect(center.x - half, center.y - half * 0.6, half * 2, half * 1.2);
      }

      const center = this.camera.worldToScreen(comp.at);
      if (!sym?.isPowerSymbol) {
        ctx.font = "600 11px ui-monospace, SFMono-Regular, monospace";
        ctx.fillStyle = isSelected ? "#ec4899" : isLight ? "#0f172a" : "#fde68a";
        ctx.fillText(comp.ref, center.x + 10, center.y - 12);
        const val = comp.properties["value"];
        if (val) {
          ctx.fillStyle = isLight ? "#475569" : "#94a3b8";
          ctx.fillText(val, center.x + 10, center.y + 20);
        }
      }
      ctx.restore();
    }

    // Net Labels
    ctx.font = "600 11px ui-monospace, SFMono-Regular, monospace";
    for (const label of sheet.labels) {
      if (!visibleIds.has(label.id)) continue;
      const sp = this.camera.worldToScreen(label.at);
      const isSelected = this.overlay.selectedIds.has(label.id);
      const isHighlighted = this.overlay.highlightedIds.has(label.id);
      ctx.save();
      if (draggingSet?.has(label.id)) ctx.globalAlpha = 0.25;
      ctx.fillStyle = isSelected
        ? "#f472b6"
        : isHighlighted
          ? "#a855f7"
          : isLight
            ? "#15803d"
            : "#4ade80";
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, 2.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillText(label.name, sp.x + 5, sp.y - 5);
      ctx.restore();
    }

    // SPICE Directives
    ctx.font = "11px ui-monospace, SFMono-Regular, monospace";
    for (const dir of sheet.directives) {
      if (!visibleIds.has(dir.id)) continue;
      const sp = this.camera.worldToScreen(dir.at);
      ctx.fillStyle = dir.enabled === false ? "#64748b" : isLight ? "#7e22ce" : "#c084fc";
      dir.text.split("\n").forEach((line, idx) => {
        ctx.fillText(line, sp.x, sp.y + idx * 14);
      });
    }
  }

  private drawGrid(ctx: CanvasRenderingContext2D): void {
    const isLight = this.overlay.theme === "light";
    const rect = this.camera.getVisibleWorldRect(this.widthPx, this.heightPx);
    let step = this.gridMm;
    while (step * this.camera.scale < 10) {
      step *= 2;
    }

    const startX = Math.floor(rect.minX / step) * step;
    const startY = Math.floor(rect.minY / step) * step;

    ctx.fillStyle = isLight ? "#cbd5e1" : "#1e293b";
    for (let x = startX; x <= rect.maxX; x += step) {
      for (let y = startY; y <= rect.maxY; y += step) {
        const sp = this.camera.worldToScreen({ x, y });
        ctx.fillRect(Math.round(sp.x), Math.round(sp.y), 1.5, 1.5);
      }
    }

    const origin = this.camera.worldToScreen({ x: 0, y: 0 });
    ctx.strokeStyle = isLight ? "#94a3b8" : "#334155";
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

    // Marquee selection rectangle
    if (this.overlay.marqueeRect) {
      const a = this.camera.worldToScreen(this.overlay.marqueeRect.start);
      const b = this.camera.worldToScreen(this.overlay.marqueeRect.end);
      const rx = Math.min(a.x, b.x);
      const ry = Math.min(a.y, b.y);
      const rw = Math.abs(b.x - a.x);
      const rh = Math.abs(b.y - a.y);
      ctx.fillStyle = "rgba(56, 189, 248, 0.14)";
      ctx.fillRect(rx, ry, rw, rh);
      ctx.strokeStyle = "#38bdf8";
      ctx.setLineDash([4, 3]);
      ctx.lineWidth = 1.2;
      ctx.strokeRect(rx, ry, rw, rh);
      ctx.setLineDash([]);
    }

    // Live 60 FPS Drag Preview (moving components, wires, labels, junctions + live rubber-band wires)
    if (this.overlay.dragPreview && this.doc) {
      const { elementIds, dx, dy, rubberBand } = this.overlay.dragPreview;
      const sheet = this.doc.sheets[0];
      const movedPins = new Map<string, Point>();

      ctx.save();
      ctx.globalAlpha = 0.92;

      // Live moved components
      for (const comp of sheet.components) {
        if (!elementIds.has(comp.id)) continue;
        const sym = this.doc.libSymbols[comp.symbol];
        const nextAt: Point = { x: comp.at.x + dx, y: comp.at.y + dy };
        if (sym && sym.graphics.length > 0) {
          this.drawSymbol(
            ctx,
            sym,
            nextAt,
            comp.rotation,
            comp.mirrorX,
            comp.mirrorY,
            "#38bdf8",
            "#f472b6",
          );
          if (rubberBand) {
            for (const pin of sym.pins) {
              const oldUm = transformPinToUm(
                comp.at,
                comp.rotation,
                comp.mirrorX,
                comp.mirrorY,
                pin.at,
              );
              movedPins.set(pointKey(oldUm), {
                x: umToMm(oldUm.x) + dx,
                y: umToMm(oldUm.y) + dy,
              });
            }
          }
        }
        const center = this.camera.worldToScreen(nextAt);
        if (!sym?.isPowerSymbol) {
          ctx.font = "600 11px ui-monospace, SFMono-Regular, monospace";
          ctx.fillStyle = "#38bdf8";
          ctx.fillText(comp.ref, center.x + 10, center.y - 12);
          const val = comp.properties["value"];
          if (val) {
            ctx.fillStyle = "#7dd3fc";
            ctx.fillText(val, center.x + 10, center.y + 20);
          }
        }
      }

      // Live moved wires + live orthogonal rubber-band wires
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      for (const wire of sheet.wires) {
        if (wire.points.length < 2) continue;
        if (elementIds.has(wire.id)) {
          ctx.strokeStyle = "#38bdf8";
          ctx.lineWidth = 2;
          ctx.beginPath();
          const f = this.camera.worldToScreen({
            x: wire.points[0].x + dx,
            y: wire.points[0].y + dy,
          });
          ctx.moveTo(f.x, f.y);
          for (let i = 1; i < wire.points.length; i++) {
            const p = this.camera.worldToScreen({
              x: wire.points[i]!.x + dx,
              y: wire.points[i]!.y + dy,
            });
            ctx.lineTo(p.x, p.y);
          }
          ctx.stroke();
        } else if (rubberBand && movedPins.size > 0) {
          const firstMoved = movedPins.get(pointKey(pointToUm(wire.points[0])));
          const lastMoved = movedPins.get(
            pointKey(pointToUm(wire.points[wire.points.length - 1]!)),
          );
          if (!firstMoved && !lastMoved) continue;
          const pts =
            firstMoved && lastMoved
              ? wire.points.map((p) => ({ x: p.x + dx, y: p.y + dy }))
              : firstMoved
                ? buildOrthogonalWirePoints(firstMoved, wire.points[wire.points.length - 1]!, true)
                : buildOrthogonalWirePoints(wire.points[0], lastMoved!, true);
          ctx.strokeStyle = "#38bdf8";
          ctx.setLineDash([5, 3]);
          ctx.lineWidth = 2;
          ctx.beginPath();
          const f = this.camera.worldToScreen(pts[0]!);
          ctx.moveTo(f.x, f.y);
          for (let i = 1; i < pts.length; i++) {
            const p = this.camera.worldToScreen(pts[i]!);
            ctx.lineTo(p.x, p.y);
          }
          ctx.stroke();
          ctx.setLineDash([]);
        }
      }

      // Live moved labels & junctions
      ctx.font = "600 11px ui-monospace, SFMono-Regular, monospace";
      for (const lbl of sheet.labels) {
        if (!elementIds.has(lbl.id)) continue;
        const sp = this.camera.worldToScreen({ x: lbl.at.x + dx, y: lbl.at.y + dy });
        ctx.fillStyle = "#38bdf8";
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, 2.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillText(lbl.name, sp.x + 5, sp.y - 5);
      }
      for (const junc of sheet.junctions) {
        if (!elementIds.has(junc.id)) continue;
        const sp = this.camera.worldToScreen({ x: junc.at.x + dx, y: junc.at.y + dy });
        ctx.fillStyle = "#38bdf8";
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, 3.5, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    if (!this.overlay.cursorWorld) return;
    const snapped = snapToGridMm(this.overlay.cursorWorld, this.gridMm);
    const sp = this.camera.worldToScreen(snapped);

    // Crosshair
    ctx.strokeStyle = "rgba(56, 189, 248, 0.25)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(sp.x, 0);
    ctx.lineTo(sp.x, this.heightPx);
    ctx.moveTo(0, sp.y);
    ctx.lineTo(this.widthPx, sp.y);
    ctx.stroke();

    // Orthogonal wire preview
    if (this.overlay.wireStart) {
      const pts = buildOrthogonalWirePoints(
        this.overlay.wireStart,
        snapped,
        this.overlay.wireHorizontalFirst,
      );
      ctx.strokeStyle = "#38bdf8";
      ctx.setLineDash([5, 4]);
      ctx.lineWidth = 2;
      ctx.beginPath();
      const first = this.camera.worldToScreen(pts[0]);
      ctx.moveTo(first.x, first.y);
      for (let i = 1; i < pts.length; i++) {
        const p = this.camera.worldToScreen(pts[i]!);
        ctx.lineTo(p.x, p.y);
      }
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Ghost symbol placement preview
    if (this.overlay.placingSymbol) {
      ctx.save();
      ctx.globalAlpha = 0.7;
      this.drawSymbol(
        ctx,
        this.overlay.placingSymbol,
        snapped,
        this.overlay.placingRotation,
        false,
        false,
        "#38bdf8",
        "#f43f5e",
      );
      ctx.restore();
    }

    // Snap dot
    ctx.strokeStyle = "#38bdf8";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(sp.x, sp.y, 4, 0, Math.PI * 2);
    ctx.stroke();
  }
}
