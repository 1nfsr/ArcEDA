import { gateOf } from "./digital.js";
import type { SchematicDocument } from "@arceda/schema";
import type { PinOwner, resolveSheet } from "./connectivity.js";
import { umToMm } from "./geometry.js";

type Sheet = ReturnType<typeof resolveSheet>;

type Code = "missing_ground" | "unconnected_pin" | "power_short" | "output_conflict";

function issue(code: Code, { component, pin, pt }: PinOwner, detail: string) {
  return {
    code,
    detail,
    id: component.id,
    at: { x: umToMm(pt.x), y: umToMm(pt.y) },
    ref: component.ref,
    pin: pin.number,
  };
}

export function checkElectrical(doc: SchematicDocument, sheet: Sheet) {
  const issues: ReturnType<typeof issue>[] = [];
  let first: PinOwner | undefined;
  let grounded = false;
  for (const net of sheet.nets) {
    const pins = net.nodes.map((node) => sheet.owners.get(node)!);
    const active = pins.filter(
      ({ component, pin }) =>
        !component.excludeFromSim &&
        !doc.libSymbols[component.symbol]?.isPowerSymbol &&
        pin.electricalType !== "no_connect",
    );
    const anchor = active[0];
    if (anchor) {
      first ??= active.find(p => !gateOf(p.component.symbol));
      grounded ||= net.isGround;
      if (sheet.anonymous.has(net) && pins.length === 1) {
        issues.push(issue("unconnected_pin", anchor, net.name));
      }
    }
    const rails = new Set(
      pins.flatMap(({ component }) => {
        const sym = doc.libSymbols[component.symbol];
        const name = sym?.isPowerSymbol && sym.powerNetName?.trim().toUpperCase();
        return name ? [name === "0" ? "GND" : name] : [];
      }),
    );
    if (rails.size > 1) issues.push(issue("power_short", pins[0]!, [...rails].join(" / ")));

    // Analog sources often mark both terminals as outputs. Only compare
    // single-output devices, never power_out, open collector or tri-state.
    const drivers = active.filter(
      ({ component, pin }) =>
        pin.electricalType === "output" &&
        doc.libSymbols[component.symbol]!.pins.filter(
          (p) => (p.unit ?? 1) === component.unit && p.electricalType === "output",
        ).length === 1,
    );
    if (drivers.length > 1) {
      issues.push(
        issue("output_conflict", drivers[0]!, drivers.map((d) => d.component.ref).join(", ")),
      );
    }
  }
  if (first && !grounded) issues.unshift(issue("missing_ground", first, "GND / 0"));
  return issues;
}
