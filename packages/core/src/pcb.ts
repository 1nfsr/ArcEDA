import type { SchematicDocument } from "@arceda/schema";
import type { resolveSheet } from "./connectivity.js";

export type Layer = "F.Cu" | "B.Cu";
export type Trace = [number, number, Layer?];
export const viaLand = { id: "via", w: 0.8, h: 0.8, drill: 0.4, pitch: 0 } as const;
export interface Layout {
  positions: { x: number; y: number; footprint?: string }[];
  traces: Trace[];
  vias?: { x: number; y: number; group: number }[];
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
    materials: parts.map((c) => ({ value: c.properties.value, excluded: !!c.excludeFromBom })),
    signature: JSON.stringify([doc.sheets[0].id, footprints, pads]),
  };
}
export type PcbSource = NonNullable<ReturnType<typeof pcbSource>>;

// KiCad 10.0.8, mm. IDs freeze pad geometry for saved boards (docs/p2-pcb.md).
const library = [
  { id: "R0603", pitch: 1.65, w: 0.8, h: 0.95, drill: 0 },
  { id: "R0805", pitch: 1.825, w: 1.025, h: 1.4, drill: 0 },
  { id: "C0603", pitch: 1.55, w: 0.9, h: 0.95, drill: 0 },
  { id: "C0805", pitch: 1.9, w: 1, h: 1.45, drill: 0 },
  { id: "R-DIN0207", pitch: 10.16, w: 1.6, h: 1.6, drill: 0.8 },
  { id: "C-Disc5", pitch: 5, w: 1.6, h: 1.6, drill: 0.8 },
] as const;

export function footprintOptions(f: PcbSource["footprints"][number]) {
  if (
    f.pins.length !== 2 ||
    f.pins.some((p) => p.blocked) ||
    !["1", "2"].every((n) => f.pins.some((p) => p.pin === n))
  )
    return [];
  return library.filter((item) => f.symbol === "builtin:" + item.id[0]);
}

// Rebuild connected groups from scratch so deleting a track restores the correct airwire.
export function pcbView(source: PcbSource, layout: Layout) {
  const { positions, traces } = layout;
  if (
    !Array.isArray(positions) ||
    positions.length !== source.footprints.length ||
    !Array.isArray(traces)
  )
    throw Error("Invalid layout");
  const selected = positions.map(({ footprint }, i) => {
    if (footprint === undefined) return;
    const item = footprintOptions(source.footprints[i]!).find((o) => o.id === footprint);
    if (!item) throw Error("Invalid footprint mapping");
    return item;
  });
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
  const terminals = source.pads.map((p) => {
    const f = source.footprints[p.part]!,
      pos = positions[p.part]!;
    const land = selected[p.part];
    return {
      ...p,
      land,
      x:
        pos.x +
        (land
          ? ((p.pin === "1" ? -1 : 1) * land.pitch) / 2
          : 5 * (f.pins.indexOf(p) - (f.pins.length - 1) / 2)),
      y: pos.y + (land ? 0 : 2),
      label: f.ref + "." + p.pin,
    };
  });
  const { vias = [] } = layout;
  if (!Array.isArray(vias)) throw Error("Invalid vias");
  const pads: (Omit<(typeof terminals)[number], "land"> & {
    land: (typeof terminals)[number]["land"] | typeof viaLand;
  })[] = [
    ...terminals,
    ...vias.map(({ x, y, group }, i) => {
      const pin = terminals.find((p) => !p.blocked && p.group === group);
      if (
        !pin ||
        !Number.isFinite(x) ||
        !Number.isFinite(y) ||
        x < 0 ||
        y < 0 ||
        x > source.width ||
        y > source.height ||
        vias.slice(0, i).some((v) => v.x === x && v.y === y)
      )
        throw Error("Invalid via");
      return { ...pin, part: -1, pin: "", label: "V" + (i + 1), x, y, land: viaLand };
    }),
  ];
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
    if (
      !Array.isArray(pair) ||
      (pair.length !== 2 && (pair.length !== 3 || !["F.Cu", "B.Cu"].includes(pair[2]!))) ||
      !pair.slice(0, 2).every(Number.isInteger)
    )
      throw Error("Invalid trace");
    const [a, b] = pair;
    if (
      !pads[a] ||
      !pads[b] ||
      (pair[2] === "B.Cu" && (!pads[a].land?.drill || !pads[b].land?.drill)) ||
      pads[a].blocked ||
      pads[b].blocked ||
      pads[a].group !== pads[b].group ||
      !join(a, b)
    )
      throw Error("Connection");
  }
  const air: Trace[] = [];
  const first = new Map<number, number>();
  terminals.forEach((p, i) => {
    if (p.blocked) return;
    const a = first.get(p.group);
    if (a === undefined) first.set(p.group, i);
    else if (join(a, i)) air.push([a, i]);
  });
  return { pads, air };
}
