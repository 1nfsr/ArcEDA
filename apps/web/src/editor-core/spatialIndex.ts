import RBush from "rbush";
import type { Point, SchematicDocument } from "@arceda/schema";

export type IndexedElementKind = "component" | "wire" | "label" | "junction" | "directive";

export interface SpatialEntry {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  id: string;
  kind: IndexedElementKind;
}

/**
 * R-Tree (rbush) spatial index for O(log N) viewport culling, hit-testing, and marquee selection
 * supporting 5k+ schematic elements at 60 FPS.
 */
export class SchematicSpatialIndex {
  private readonly tree = new RBush<SpatialEntry>();

  rebuild(doc: SchematicDocument | null): void {
    this.tree.clear();
    if (!doc) return;
    const sheet = doc.sheets[0];
    const items: SpatialEntry[] = [];

    for (const comp of sheet.components) {
      const sym = doc.libSymbols[comp.symbol];
      let halfW = 3.81;
      let halfH = 3.81;
      if (sym && sym.pins.length > 0) {
        let maxR = 2.54;
        for (const p of sym.pins) {
          maxR = Math.max(maxR, Math.abs(p.at.x), Math.abs(p.at.y));
        }
        halfW = maxR + 0.6;
        halfH = maxR + 0.6;
      }
      items.push({
        minX: comp.at.x - halfW,
        minY: comp.at.y - halfH,
        maxX: comp.at.x + halfW,
        maxY: comp.at.y + halfH,
        id: comp.id,
        kind: "component",
      });
    }

    for (const wire of sheet.wires) {
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (const p of wire.points) {
        if (p.x < minX) minX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.x > maxX) maxX = p.x;
        if (p.y > maxY) maxY = p.y;
      }
      if (Number.isFinite(minX)) {
        items.push({
          minX: minX - 0.5,
          minY: minY - 0.5,
          maxX: maxX + 0.5,
          maxY: maxY + 0.5,
          id: wire.id,
          kind: "wire",
        });
      }
    }

    for (const lbl of sheet.labels) {
      items.push({
        minX: lbl.at.x - 1.5,
        minY: lbl.at.y - 2.0,
        maxX: lbl.at.x + Math.max(3.5, lbl.name.length * 1.1),
        maxY: lbl.at.y + 1.5,
        id: lbl.id,
        kind: "label",
      });
    }

    for (const junc of sheet.junctions) {
      items.push({
        minX: junc.at.x - 0.8,
        minY: junc.at.y - 0.8,
        maxX: junc.at.x + 0.8,
        maxY: junc.at.y + 0.8,
        id: junc.id,
        kind: "junction",
      });
    }

    for (const dir of sheet.directives) {
      items.push({
        minX: dir.at.x - 1.0,
        minY: dir.at.y - 1.5,
        maxX: dir.at.x + 12.0,
        maxY: dir.at.y + 4.0,
        id: dir.id,
        kind: "directive",
      });
    }

    this.tree.load(items);
  }

  queryPoint(pt: Point, toleranceMm = 1.5): SpatialEntry[] {
    return this.tree.search({
      minX: pt.x - toleranceMm,
      minY: pt.y - toleranceMm,
      maxX: pt.x + toleranceMm,
      maxY: pt.y + toleranceMm,
    });
  }

  queryRect(a: Point, b: Point): SpatialEntry[] {
    return this.tree.search({
      minX: Math.min(a.x, b.x),
      minY: Math.min(a.y, b.y),
      maxX: Math.max(a.x, b.x),
      maxY: Math.max(a.y, b.y),
    });
  }
}
