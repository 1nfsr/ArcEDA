import { mmToUm, pointKey, pointToUm, transformPinToUm, umToMm } from "@arceda/core";
import type { AtomicCommand, DocumentCommand, Point, SchematicDocument, Wire } from "@arceda/schema";
import { buildOrthogonalWirePoints } from "./hitTest.js";

function addMm(base: number, delta: number): number {
  return umToMm(mmToUm(base) + mmToUm(delta));
}

/**
 * Frontend-only rubber-band orthogonal drag (`G` key) orchestrator.
 * Moves selected components by (dx, dy) while stretching any wires anchored to their pins
 * orthogonally, expanding into a single atomic `batch(move_elements + delete_elements + add_wire)`.
 */
export function buildRubberBandDragCommand(
  doc: SchematicDocument,
  componentIds: string[],
  dx: number,
  dy: number,
): DocumentCommand | null {
  if (componentIds.length === 0 || (mmToUm(dx) === 0 && mmToUm(dy) === 0)) {
    return null;
  }
  const sheet = doc.sheets[0];
  const sheetId = sheet.id;
  const movingSet = new Set(componentIds);

  // Map old pin coordinate key -> new pin coordinate (mm)
  const pinMoves = new Map<string, Point>();
  for (const comp of sheet.components) {
    if (!movingSet.has(comp.id)) continue;
    const sym = doc.libSymbols[comp.symbol];
    if (!sym) continue;
    for (const pin of sym.pins) {
      const oldUm = transformPinToUm(comp.at, comp.rotation, comp.mirrorX, comp.mirrorY, pin.at);
      pinMoves.set(pointKey(oldUm), {
        x: addMm(umToMm(oldUm.x), dx),
        y: addMm(umToMm(oldUm.y), dy),
      });
    }
  }

  const wiresToDelete: string[] = [];
  const replacementWires: Wire[] = [];
  const stamp = Date.now();
  let seq = 0;

  for (const wire of sheet.wires) {
    if (wire.points.length < 2) continue;
    const firstKey = pointKey(pointToUm(wire.points[0]));
    const lastKey = pointKey(pointToUm(wire.points[wire.points.length - 1]!));
    const movedFirst = pinMoves.get(firstKey);
    const movedLast = pinMoves.get(lastKey);

    if (!movedFirst && !movedLast) continue;

    wiresToDelete.push(wire.id);
    if (movedFirst && movedLast) {
      // Both ends moved together -> translate entire wire
      const pts = wire.points.map((p) => ({
        x: addMm(p.x, dx),
        y: addMm(p.y, dy),
      })) as Wire["points"];
      replacementWires.push({ id: `w-rb-${stamp}-${++seq}`, points: pts });
    } else if (movedFirst) {
      const anchor = wire.points[wire.points.length - 1]!;
      const pts = buildOrthogonalWirePoints(movedFirst, anchor, true);
      replacementWires.push({ id: `w-rb-${stamp}-${++seq}`, points: pts });
    } else if (movedLast) {
      const anchor = wire.points[0];
      const pts = buildOrthogonalWirePoints(anchor, movedLast, true);
      replacementWires.push({ id: `w-rb-${stamp}-${++seq}`, points: pts });
    }
  }

  const firstComp = componentIds[0]!;
  const commands: AtomicCommand[] = [
    {
      op: "move_elements",
      sheetId,
      elementIds: [firstComp, ...componentIds.slice(1)],
      dx,
      dy,
    },
  ];

  if (wiresToDelete.length > 0) {
    commands.push({
      op: "delete_elements",
      sheetId,
      elementIds: [wiresToDelete[0]!, ...wiresToDelete.slice(1)],
    });
  }
  for (const w of replacementWires) {
    commands.push({ op: "add_wire", sheetId, wire: w });
  }

  return commands.length === 1
    ? commands[0]!
    : { op: "batch", commands: [commands[0]!, ...commands.slice(1)] };
}
