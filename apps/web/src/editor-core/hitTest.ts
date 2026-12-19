import {
  mmToUm,
  pointKey,
  pointStrictlyOnSegmentUm,
  pointToUm,
  resolveConnectivity,
  transformPinToUm,
  umToMm,
} from "@arceda/core";
import type { Point, SchematicDocument } from "@arceda/schema";

export type HitTarget =
  | { readonly kind: "component"; readonly id: string; readonly ref: string }
  | { readonly kind: "wire"; readonly id: string; readonly netName: string | null }
  | { readonly kind: "label"; readonly id: string; readonly name: string }
  | { readonly kind: "junction"; readonly id: string };

function distPointToSegmentMm(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(p.x - a.x, p.y - a.y);
  let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/**
 * Determine which net name (if any) a wire belongs to by matching its endpoints against resolved pin/label coordinates.
 */
export function resolveNetNameForPoint(doc: SchematicDocument, pt: Point): string | null {
  const sheet = doc.sheets[0];
  const conn = resolveConnectivity(doc);
  const targetKey = pointKey(pointToUm(pt));

  // Direct label match
  for (const lbl of sheet.labels) {
    if (pointKey(pointToUm(lbl.at)) === targetKey) {
      const match = conn.nets.find(
        (n) =>
          n.name.toLowerCase() === lbl.name.toLowerCase() ||
          n.aliases.some((a) => a.toLowerCase() === lbl.name.toLowerCase()),
      );
      return match ? match.name : lbl.name;
    }
  }

  // Build map of (ref, pinNumber) -> net.name
  const pinNetMap = new Map<string, string>();
  for (const net of conn.nets) {
    for (const node of net.nodes) {
      pinNetMap.set(`${node.ref}:${node.pinNumber}`, net.name);
    }
  }

  // Check if any component pin lies at targetKey
  for (const comp of sheet.components) {
    const sym = doc.libSymbols[comp.symbol];
    if (!sym) continue;
    for (const pin of sym.pins) {
      const pk = pointKey(
        transformPinToUm(comp.at, comp.rotation, comp.mirrorX, comp.mirrorY, pin.at),
      );
      if (pk === targetKey) {
        return pinNetMap.get(`${comp.ref}:${pin.number}`) ?? null;
      }
    }
  }
  return null;
}

export function resolveWireNetName(doc: SchematicDocument, wireId: string): string | null {
  const sheet = doc.sheets[0];
  const wire = sheet.wires.find((w) => w.id === wireId);
  if (!wire) return null;
  // BFS across connected wire endpoints & junctions to find any pin or label on this net
  const visitedPts = new Set<string>();
  const queue: Point[] = [...wire.points];
  for (const p of wire.points) visitedPts.add(pointKey(pointToUm(p)));

  while (queue.length > 0) {
    const cur = queue.shift()!;
    const direct = resolveNetNameForPoint(doc, cur);
    if (direct) return direct;

    const curKey = pointKey(pointToUm(cur));
    for (const other of sheet.wires) {
      const touches = other.points.some((p) => pointKey(pointToUm(p)) === curKey);
      if (!touches) continue;
      for (const p of other.points) {
        const k = pointKey(pointToUm(p));
        if (!visitedPts.has(k)) {
          visitedPts.add(k);
          queue.push(p);
        }
      }
    }
  }
  return null;
}

export function hitTestSchematic(
  doc: SchematicDocument,
  worldPt: Point,
  toleranceMm = 1.5,
): HitTarget | null {
  const sheet = doc.sheets[0];

  for (const lbl of sheet.labels) {
    if (Math.hypot(worldPt.x - lbl.at.x, worldPt.y - lbl.at.y) <= toleranceMm * 1.4) {
      return { kind: "label", id: lbl.id, name: lbl.name };
    }
  }

  for (const comp of sheet.components) {
    const dist = Math.hypot(worldPt.x - comp.at.x, worldPt.y - comp.at.y);
    if (dist <= 3.81) {
      return { kind: "component", id: comp.id, ref: comp.ref };
    }
  }

  for (const wire of sheet.wires) {
    for (let i = 0; i < wire.points.length - 1; i++) {
      const a = wire.points[i]!;
      const b = wire.points[i + 1]!;
      if (distPointToSegmentMm(worldPt, a, b) <= toleranceMm) {
        return { kind: "wire", id: wire.id, netName: resolveWireNetName(doc, wire.id) };
      }
    }
  }

  for (const junc of sheet.junctions) {
    if (Math.hypot(worldPt.x - junc.at.x, worldPt.y - junc.at.y) <= toleranceMm) {
      return { kind: "junction", id: junc.id };
    }
  }

  return null;
}

/**
 * Returns true if placing a wire endpoint at `pt` touches the strict interior of an existing wire
 * where no junction currently exists (so the editor should auto-insert a T-junction).
 */
export function needsAutoTJunction(doc: SchematicDocument, pt: Point): boolean {
  const sheet = doc.sheets[0];
  const pUm = pointToUm(pt);
  const pKey = pointKey(pUm);
  if (sheet.junctions.some((j) => pointKey(pointToUm(j.at)) === pKey)) {
    return false;
  }
  for (const wire of sheet.wires) {
    const pts = wire.points.map(pointToUm);
    for (let i = 0; i < pts.length - 1; i++) {
      if (pointStrictlyOnSegmentUm(pUm, pts[i]!, pts[i + 1]!)) {
        return true;
      }
    }
  }
  return false;
}

export function buildOrthogonalWirePoints(
  start: Point,
  end: Point,
  horizontalFirst: boolean,
): [Point, Point, ...Point[]] {
  const sx = mmToUm(start.x);
  const sy = mmToUm(start.y);
  const ex = mmToUm(end.x);
  const ey = mmToUm(end.y);

  if (sx === ex || sy === ey) {
    return [
      { x: umToMm(sx), y: umToMm(sy) },
      { x: umToMm(ex), y: umToMm(ey) },
    ];
  }
  const corner: Point = horizontalFirst
    ? { x: umToMm(ex), y: umToMm(sy) }
    : { x: umToMm(sx), y: umToMm(ey) };
  return [
    { x: umToMm(sx), y: umToMm(sy) },
    corner,
    { x: umToMm(ex), y: umToMm(ey) },
  ];
}

export function hitPin(doc: SchematicDocument, at: Point, radius: number) {
  let nearest: SchematicDocument["sheets"][0]["components"][number] | undefined;
  for (const comp of doc.sheets[0].components) {
    for (const pin of doc.libSymbols[comp.symbol]?.pins ?? []) {
      const p = transformPinToUm(comp.at, comp.rotation, comp.mirrorX, comp.mirrorY, pin.at);
      const distance = Math.hypot(umToMm(p.x) - at.x, umToMm(p.y) - at.y);
      if (distance < radius) {
        radius = distance;
        nearest = comp;
      }
    }
  }
  return nearest;
}

// Match exporter.py's instance naming and SPICE positive current convention.
export function branchProbe(doc: SchematicDocument, comp: SchematicDocument["sheets"][0]["components"][number]) {
  const sym = doc.libSymbols[comp.symbol];
  const defaults = sym?.simDefaults;
  if (!defaults || comp.excludeFromSim || sym.pins.length !== 2) return;
  const order = comp.simOverride?.pinOrder?.length ? comp.simOverride.pinOrder : defaults.pinOrder;
  const type = defaults.deviceType.toUpperCase();
  if (order.length !== 2 || type === "NONE") return;
  const ref = comp.ref.trim().replace(/[^a-zA-Z0-9_]/g, "_").toUpperCase();
  const name = ref.startsWith(type) ? ref : type + ref;
  return { channel: `I(${name})`, direction: order.join(" → ") };
}
