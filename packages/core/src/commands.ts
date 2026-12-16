import type {
  AtomicCommand,
  DocumentCommand,
  RotationDeg,
  SchematicDocument,
  SchematicSheet,
} from "@arceda/schema";
import { mmToUm, umToMm } from "./geometry.js";

export class CommandError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CommandError";
  }
}

function addMm(base: number, delta: number): number {
  return umToMm(mmToUm(base) + mmToUm(delta));
}

function findSheet(doc: SchematicDocument, sheetId: string): SchematicSheet {
  const sheet = doc.sheets.find((s) => s.id === sheetId);
  if (!sheet) {
    throw new CommandError(`Sheet not found: ${sheetId}`);
  }
  return sheet;
}

function collectSheetIds(sheet: SchematicSheet): Set<string> {
  const ids = new Set<string>();
  for (const c of sheet.components) ids.add(c.id);
  for (const w of sheet.wires) ids.add(w.id);
  for (const l of sheet.labels) ids.add(l.id);
  for (const j of sheet.junctions) ids.add(j.id);
  for (const d of sheet.directives) ids.add(d.id);
  return ids;
}

function applyAtomicInPlace(doc: SchematicDocument, cmd: AtomicCommand): void {
  const sheet = findSheet(doc, cmd.sheetId);

  switch (cmd.op) {
    case "place_component": {
      if (collectSheetIds(sheet).has(cmd.component.id)) {
        throw new CommandError(`Duplicate element id: ${cmd.component.id}`);
      }
      if (cmd.symbolSnapshot) {
        doc.libSymbols[cmd.component.symbol] = structuredClone(cmd.symbolSnapshot);
      } else if (!doc.libSymbols[cmd.component.symbol]) {
        throw new CommandError(`Missing symbol snapshot for: ${cmd.component.symbol}`);
      }
      sheet.components.push(structuredClone(cmd.component));
      return;
    }

    case "move_elements": {
      const targetIds = new Set(cmd.elementIds);
      const found = new Set<string>();

      for (const c of sheet.components) {
        if (targetIds.has(c.id)) {
          c.at = { x: addMm(c.at.x, cmd.dx), y: addMm(c.at.y, cmd.dy) };
          found.add(c.id);
        }
      }
      for (const w of sheet.wires) {
        if (targetIds.has(w.id)) {
          const moved = w.points.map((p) => ({
            x: addMm(p.x, cmd.dx),
            y: addMm(p.y, cmd.dy),
          }));
          w.points = moved as typeof w.points;
          found.add(w.id);
        }
      }
      for (const l of sheet.labels) {
        if (targetIds.has(l.id)) {
          l.at = { x: addMm(l.at.x, cmd.dx), y: addMm(l.at.y, cmd.dy) };
          found.add(l.id);
        }
      }
      for (const j of sheet.junctions) {
        if (targetIds.has(j.id)) {
          j.at = { x: addMm(j.at.x, cmd.dx), y: addMm(j.at.y, cmd.dy) };
          found.add(j.id);
        }
      }
      for (const d of sheet.directives) {
        if (targetIds.has(d.id)) {
          d.at = { x: addMm(d.at.x, cmd.dx), y: addMm(d.at.y, cmd.dy) };
          found.add(d.id);
        }
      }

      for (const id of targetIds) {
        if (!found.has(id)) {
          throw new CommandError(`Element not found: ${id}`);
        }
      }
      return;
    }

    case "rotate_components": {
      for (const cid of cmd.componentIds) {
        const comp = sheet.components.find((c) => c.id === cid);
        if (!comp) throw new CommandError(`Component not found: ${cid}`);
        comp.rotation = ((comp.rotation + cmd.deltaDeg) % 360) as RotationDeg;
      }
      return;
    }

    case "mirror_components": {
      for (const cid of cmd.componentIds) {
        const comp = sheet.components.find((c) => c.id === cid);
        if (!comp) throw new CommandError(`Component not found: ${cid}`);
        if (cmd.axis === "x") {
          comp.mirrorX = !comp.mirrorX;
        } else {
          comp.mirrorY = !comp.mirrorY;
        }
      }
      return;
    }

    case "delete_elements": {
      const existing = collectSheetIds(sheet);
      const targetIds = new Set(cmd.elementIds);
      for (const id of targetIds) {
        if (!existing.has(id)) {
          throw new CommandError(`Element not found: ${id}`);
        }
      }
      sheet.components = sheet.components.filter((c) => !targetIds.has(c.id));
      sheet.wires = sheet.wires.filter((w) => !targetIds.has(w.id));
      sheet.labels = sheet.labels.filter((l) => !targetIds.has(l.id));
      sheet.junctions = sheet.junctions.filter((j) => !targetIds.has(j.id));
      sheet.directives = sheet.directives.filter((d) => !targetIds.has(d.id));
      return;
    }

    case "update_component_properties": {
      const comp = sheet.components.find((c) => c.id === cmd.componentId);
      if (!comp) throw new CommandError(`Component not found: ${cmd.componentId}`);
      if (cmd.ref !== undefined && cmd.ref !== null) {
        comp.ref = cmd.ref;
      }
      if (cmd.properties !== undefined && cmd.properties !== null) {
        comp.properties = { ...comp.properties, ...cmd.properties };
      }
      if (cmd.excludeFromSim !== undefined && cmd.excludeFromSim !== null) {
        comp.excludeFromSim = cmd.excludeFromSim;
      }
      if (cmd.excludeFromBom !== undefined && cmd.excludeFromBom !== null) {
        comp.excludeFromBom = cmd.excludeFromBom;
      }
      return;
    }

    case "update_component_sim": {
      const comp = sheet.components.find((c) => c.id === cmd.componentId);
      if (!comp) throw new CommandError(`Component not found: ${cmd.componentId}`);
      comp.simOverride = cmd.simOverride ? structuredClone(cmd.simOverride) : null;
      return;
    }

    case "update_label": {
      const label = sheet.labels.find((l) => l.id === cmd.labelId);
      if (!label) throw new CommandError(`Label not found: ${cmd.labelId}`);
      if (cmd.name !== undefined && cmd.name !== null) label.name = cmd.name;
      if (cmd.at !== undefined && cmd.at !== null) label.at = { ...cmd.at };
      if (cmd.rotation !== undefined && cmd.rotation !== null) label.rotation = cmd.rotation;
      return;
    }

    case "set_directives": {
      sheet.directives = structuredClone(cmd.directives);
      return;
    }

    case "add_wire": {
      if (collectSheetIds(sheet).has(cmd.wire.id)) {
        throw new CommandError(`Duplicate element id: ${cmd.wire.id}`);
      }
      sheet.wires.push(structuredClone(cmd.wire));
      return;
    }

    case "add_junction": {
      if (collectSheetIds(sheet).has(cmd.junction.id)) {
        throw new CommandError(`Duplicate element id: ${cmd.junction.id}`);
      }
      sheet.junctions.push(structuredClone(cmd.junction));
      return;
    }

    case "add_label": {
      if (collectSheetIds(sheet).has(cmd.label.id)) {
        throw new CommandError(`Duplicate element id: ${cmd.label.id}`);
      }
      sheet.labels.push(structuredClone(cmd.label));
      return;
    }
  }
}

export function canonicalizeDocument(doc: SchematicDocument): SchematicDocument {
  const next = structuredClone(doc);
  const sortedLibSymbols: SchematicDocument["libSymbols"] = {};
  for (const key of Object.keys(next.libSymbols).sort()) {
    sortedLibSymbols[key] = next.libSymbols[key]!;
  }
  next.libSymbols = sortedLibSymbols;

  for (const sheet of next.sheets) {
    sheet.components.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    sheet.wires.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    sheet.labels.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    sheet.junctions.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    sheet.directives.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  }
  return next;
}

function sortKeysDeep(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sortKeysDeep);
  }
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(value as Record<string, unknown>).sort()) {
      out[k] = sortKeysDeep((value as Record<string, unknown>)[k]);
    }
    return out;
  }
  return value;
}

/**
 * Deterministic Git-friendly JSON serialization.
 */
export function serializeDocument(doc: SchematicDocument): string {
  const canonical = canonicalizeDocument(doc);
  return `${JSON.stringify(sortKeysDeep(canonical), null, 2)}\n`;
}

/**
 * Pure, atomic command execution. On any error inside a batch, throws CommandError
 * and leaves the input document completely untouched.
 */
export function applyCommand(doc: SchematicDocument, command: DocumentCommand): SchematicDocument {
  const draft = structuredClone(doc);
  if (command.op === "batch") {
    for (const sub of command.commands) {
      applyAtomicInPlace(draft, sub);
    }
  } else {
    applyAtomicInPlace(draft, command);
  }
  return canonicalizeDocument(draft);
}
