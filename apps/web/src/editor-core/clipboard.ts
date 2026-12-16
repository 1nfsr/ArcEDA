import { mmToUm, umToMm } from "@arceda/core";
import type {
  AtomicCommand,
  ComponentInstance,
  DocumentCommand,
  Junction,
  NetLabel,
  SchematicDocument,
  SymbolDefinition,
  Wire,
} from "@arceda/schema";

export interface ClipboardPayload {
  components: ComponentInstance[];
  wires: Wire[];
  labels: NetLabel[];
  junctions: Junction[];
  symbols: Record<string, SymbolDefinition>;
}

function addMm(base: number, delta: number): number {
  return umToMm(mmToUm(base) + mmToUm(delta));
}

function allocNextRef(usedUpper: Set<string>, existingRef: string, fallbackPrefix: string): string {
  const m = existingRef.match(/^([A-Za-z#]+)(\d+)$/);
  const prefix = m ? m[1]! : fallbackPrefix;
  let idx = m ? Number(m[2]!) + 1 : 1;
  while (usedUpper.has(`${prefix}${idx}`.toUpperCase())) {
    idx += 1;
  }
  const next = `${prefix}${idx}`;
  usedUpper.add(next.toUpperCase());
  return next;
}

export function extractClipboardPayload(
  doc: SchematicDocument,
  selectedIds: ReadonlySet<string>,
): ClipboardPayload | null {
  if (selectedIds.size === 0) return null;
  const sheet = doc.sheets[0];
  const components = sheet.components
    .filter((c) => selectedIds.has(c.id))
    .map((c) => structuredClone(c));
  const wires = sheet.wires.filter((w) => selectedIds.has(w.id)).map((w) => structuredClone(w));
  const labels = sheet.labels.filter((l) => selectedIds.has(l.id)).map((l) => structuredClone(l));
  const junctions = sheet.junctions
    .filter((j) => selectedIds.has(j.id))
    .map((j) => structuredClone(j));

  if (components.length + wires.length + labels.length + junctions.length === 0) {
    return null;
  }

  const symbols: Record<string, SymbolDefinition> = {};
  for (const c of components) {
    const sym = doc.libSymbols[c.symbol];
    if (sym) symbols[c.symbol] = structuredClone(sym);
  }
  return { components, wires, labels, junctions, symbols };
}

export function buildPasteCommand(
  doc: SchematicDocument,
  payload: ClipboardPayload,
  offsetMm = 2.54,
): { command: DocumentCommand; newIds: string[] } | null {
  const sheet = doc.sheets[0];
  const sheetId = sheet.id;
  const usedUpper = new Set(sheet.components.map((c) => c.ref.toUpperCase()));
  const stamp = Date.now();
  let seq = 0;
  const nextId = (prefix: string) => `${prefix}-${stamp}-${++seq}`;

  const commands: AtomicCommand[] = [];
  const newIds: string[] = [];

  for (const comp of payload.components) {
    const id = nextId("c");
    const sym = payload.symbols[comp.symbol] ?? doc.libSymbols[comp.symbol];
    const ref = allocNextRef(usedUpper, comp.ref, sym?.referencePrefix ?? "U");
    newIds.push(id);
    commands.push({
      op: "place_component",
      sheetId,
      symbolSnapshot: sym ?? null,
      component: {
        ...structuredClone(comp),
        id,
        ref,
        at: { x: addMm(comp.at.x, offsetMm), y: addMm(comp.at.y, offsetMm) },
      },
    });
  }

  for (const wire of payload.wires) {
    const id = nextId("w");
    newIds.push(id);
    const movedPts = wire.points.map((p) => ({
      x: addMm(p.x, offsetMm),
      y: addMm(p.y, offsetMm),
    })) as Wire["points"];
    commands.push({
      op: "add_wire",
      sheetId,
      wire: { id, points: movedPts },
    });
  }

  for (const label of payload.labels) {
    const id = nextId("l");
    newIds.push(id);
    commands.push({
      op: "add_label",
      sheetId,
      label: {
        ...structuredClone(label),
        id,
        at: { x: addMm(label.at.x, offsetMm), y: addMm(label.at.y, offsetMm) },
      },
    });
  }

  for (const junc of payload.junctions) {
    const id = nextId("j");
    newIds.push(id);
    commands.push({
      op: "add_junction",
      sheetId,
      junction: {
        id,
        at: { x: addMm(junc.at.x, offsetMm), y: addMm(junc.at.y, offsetMm) },
      },
    });
  }

  if (commands.length === 0) return null;
  const first = commands[0]!;
  const command: DocumentCommand =
    commands.length === 1 ? first : { op: "batch", commands: [first, ...commands.slice(1)] };
  return { command, newIds };
}
