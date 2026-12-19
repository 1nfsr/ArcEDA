import type { SchematicDocument, SymbolDefinition } from "@arceda/schema";
import type { resolveSheet } from "./connectivity.js";

export const gates = ["IN", "AND", "OR", "XOR", "NOT", "NAND", "NOR", "XNOR", "OUT"] as const;
type Gate = (typeof gates)[number];
type Level = "0" | "1" | "X";
export function gateOf(symbol: string) {
  return gates.find((g) => symbol === "digital:" + g);
}
export function digitalSymbol(g: Gate): SymbolDefinition {
  const inputs = g === "IN" ? 0 : g === "NOT" || g === "OUT" ? 1 : 2;
  const pins: SymbolDefinition["pins"] = [];
  for (let i = 0; i < inputs; i++)
    pins.push({
      number: String(i + 1),
      name: i ? "B" : "A",
      at: { x: -5.08, y: inputs === 1 ? 0 : i ? 2.54 : -2.54 },
      orientation: 0,
      length: 1.27,
      electricalType: "input",
    });
  if (g !== "OUT")
    pins.push({
      number: "3",
      name: "Y",
      at: { x: 5.08, y: 0 },
      orientation: 180,
      length: 1.27,
      electricalType: "output",
    });
  return {
    id: "digital:" + g,
    name: g,
    sourceVersion: "1.0.0",
    referencePrefix: g === "IN" ? "D" : g === "OUT" ? "Q" : "U",
    pins,
    graphics: [{ kind: "rect", x: -3.81, y: -3.81, width: 7.62, height: 7.62 }],
  };
}
export function digitalExample(): SchematicDocument {
  const libSymbols: SchematicDocument["libSymbols"] = {};
  function part(g: Gate, ref: string, x: number, y: number) {
    const sym = digitalSymbol(g);
    libSymbols[sym.id] = sym;
    return {
      id: "c-" + ref,
      ref,
      symbol: sym.id,
      at: { x, y },
      unit: 1,
      rotation: 0 as const,
      mirrorX: false,
      mirrorY: false,
      properties: { value: g === "IN" ? "0" : g },
    };
  }
  return {
    schemaVersion: 1,
    id: crypto.randomUUID(),
    kind: "schematic",
    units: "mm",
    name: "Digital XOR",
    libSymbols,
    sheets: [
      {
        id: "sheet-1",
        name: "Logic",
        labels: [],
        junctions: [],
        directives: [],
        components: [
          part("IN", "D1", 15.24, 12.7),
          part("IN", "D2", 15.24, 27.94),
          part("XOR", "U1", 40.64, 20.32),
          part("OUT", "Q1", 66.04, 20.32),
        ],
        wires: [
          {
            id: "w1",
            points: [
              { x: 20.32, y: 12.7 },
              { x: 27.94, y: 12.7 },
              { x: 27.94, y: 17.78 },
              { x: 35.56, y: 17.78 },
            ],
          },
          {
            id: "w2",
            points: [
              { x: 20.32, y: 27.94 },
              { x: 27.94, y: 27.94 },
              { x: 27.94, y: 22.86 },
              { x: 35.56, y: 22.86 },
            ],
          },
          {
            id: "w3",
            points: [
              { x: 45.72, y: 20.32 },
              { x: 60.96, y: 20.32 },
            ],
          },
        ],
      },
    ],
  };
}
export function logic(g: Gate, a: Level, b: Level = "X"): Level {
  if (g === "OUT") return a;
  if (a === "X") return "X";
  if (g === "NOT") return a === "1" ? "0" : "1";
  if (b === "X") return "X";
  const high = g.endsWith("AND")
    ? a === "1" && b === "1"
    : g === "XOR" || g === "XNOR"
      ? a !== b
      : a === "1" || b === "1";
  return high !== (g === "NAND" || g === "NOR" || g === "XNOR") ? "1" : "0";
}
export function simulateDigital(doc: SchematicDocument, sheet: ReturnType<typeof resolveSheet>) {
  const parts = doc.sheets[0].components.filter((c) => !c.excludeFromSim);
  if (!parts.some((c) => gateOf(c.symbol))) return null;
  const errors = new Set<string>();
  const values = new Map<string, Level>();
  if (parts.some((c) => !gateOf(c.symbol)))
    return { values, errors: new Set(["不支持混合电路 / Mixed circuit"]) };
  const deps = new Map<string, string[]>();
  for (const net of sheet.nets) {
    const pins = net.nodes
      .map((n) => sheet.owners.get(n)!)
      .filter((p) => !p.component.excludeFromSim);
    const drivers = pins.filter((p) => p.pin.electricalType === "output");
    if (drivers.length > 1) errors.add(net.name + " 多驱动 / Multiple drivers");
    for (const { component: c, pin } of pins) {
      if (pin.electricalType !== "input") continue;
      if (!drivers.length) errors.add(c.ref + "." + pin.number + " 悬空 / Floating");
      const list = deps.get(c.id) ?? [];
      list.push(drivers.length === 1 ? drivers[0]!.component.id : "");
      deps.set(c.id, list);
    }
  }
  // Only evaluate a gate when all its drivers have settled.
  const pending = new Set(parts);
  while (pending.size) {
    const size = pending.size;
    for (const c of pending) {
      const sources = deps.get(c.id) ?? [];
      if (sources.some((id) => id && !values.has(id))) continue;
      const [a, b] = sources.map((id) => values.get(id) ?? "X");
      const g = gateOf(c.symbol)!;
      const v = c.properties["value"];
      if (g === "IN" && v !== "1" && v !== "0") errors.add(c.ref + " 输入无效 / Invalid input");
      values.set(c.id, g === "IN" ? (v === "0" || v === "1" ? v : "X") : logic(g, a ?? "X", b));
      pending.delete(c);
    }
    if (size === pending.size) {
      errors.add("反馈环路 / Feedback: " + [...pending].map((c) => c.ref).join(", "));
      for (const c of pending) values.set(c.id, "X");
      break;
    }
  }
  return { values, errors };
}
