import type { SchematicDocument } from "@arceda/schema";
import type { resolveSheet } from "./connectivity.js";

export type Trace = [number, number];
export interface Layout {
  positions: { x: number; y: number }[];
  traces: Trace[];
}

export function pcbSource(doc: SchematicDocument, sheet: ReturnType<typeof resolveSheet>) {
  if (doc.sheets.length !== 1 || sheet.diagnostics.some((d) => d.severity === "error")) return null;
  const parts = doc.sheets[0].components.filter((c) => !doc.libSymbols[c.symbol]?.isPowerSymbol);
  if (
    !parts.length ||
    new Set(parts.map((c) => c.id)).size !== parts.length ||
    parts.some((c) => !doc.libSymbols[c.symbol])
  )
    return null;
  const pads = sheet.nets.flatMap((net, group) =>
    net.nodes.flatMap((node) => {
      const { component, pin } = sheet.owners.get(node)!;
      const part = parts.indexOf(component);
      return part < 0
        ? []
        : [
            {
              part,
              group,
              name: net.name,
              pin: pin.number,
              blocked: pin.electricalType === "no_connect",
            },
          ];
    }),
  );
  const footprints = parts.map(({ id, ref, symbol, unit }, i) => {
    const pins = pads.filter((p) => p.part === i);
    return { id, ref, symbol, unit, pins, width: Math.max(14, 5 * pins.length + 2) };
  });
  if (
    footprints.some(
      (f) => !f.pins.length || new Set(f.pins.map((p) => p.pin)).size !== f.pins.length,
    )
  )
    return null;
  const pitch = Math.max(...footprints.map((f) => f.width)) + 10;
  const columns = Math.max(3, Math.ceil(Math.sqrt(parts.length)));
  const width = columns * pitch,
    height = Math.max(60, Math.ceil(parts.length / columns) * 20);
  const initial: Layout = {
    positions: parts.map((_, i) => ({
      x: ((i % columns) + 0.5) * pitch,
      y: 10 + 20 * Math.floor(i / columns),
    })),
    traces: [],
  };
  return {
    width,
    height,
    footprints,
    pads,
    initial,
    signature: JSON.stringify([doc.sheets[0].id, footprints, pads]),
  };
}
export type PcbSource = NonNullable<ReturnType<typeof pcbSource>>;

// Rebuild connected groups from scratch so deleting a track restores the correct airwire.
export function pcbView(source: PcbSource, layout: Layout) {
  const { positions, traces } = layout;
  if (
    !Array.isArray(positions) ||
    positions.length !== source.footprints.length ||
    !Array.isArray(traces)
  )
    throw Error("Invalid layout");
  positions.forEach(({ x, y }, i) => {
    const half = source.footprints[i]!.width / 2;
    if (
      !Number.isFinite(x) ||
      !Number.isFinite(y) ||
      x < half ||
      x > source.width - half ||
      y < 6 ||
      y > source.height - 6 ||
      positions
        .slice(0, i)
        .some(
          (p, j) =>
            Math.abs(p.x - x) < half + source.footprints[j]!.width / 2 && Math.abs(p.y - y) < 12,
        )
    )
      throw Error("Placement");
  });
  const pads = source.pads.map((p) => {
    const f = source.footprints[p.part]!,
      pos = positions[p.part]!;
    return {
      ...p,
      x: pos.x + 5 * (f.pins.indexOf(p) - (f.pins.length - 1) / 2),
      y: pos.y + 2,
      label: f.ref + "." + p.pin,
    };
  });
  const roots = pads.map((_, i) => i);
  function join(a: number, b: number) {
    const old = roots[b];
    if (old === roots[a]) return false;
    roots.forEach((r, i) => {
      if (r === old) roots[i] = roots[a]!;
    });
    return true;
  }
  for (const pair of traces) {
    if (!Array.isArray(pair) || pair.length !== 2 || !pair.every(Number.isInteger))
      throw Error("Invalid trace");
    const [a, b] = pair;
    if (
      !pads[a] ||
      !pads[b] ||
      pads[a].blocked ||
      pads[b].blocked ||
      pads[a].group !== pads[b].group ||
      !join(a, b)
    )
      throw Error("Connection");
  }
  const air: Trace[] = [];
  const first = new Map<number, number>();
  pads.forEach((p, i) => {
    if (p.blocked) return;
    const a = first.get(p.group);
    if (a === undefined) first.set(p.group, i);
    else if (join(a, i)) air.push([a, i]);
  });
  return { pads, air };
}
