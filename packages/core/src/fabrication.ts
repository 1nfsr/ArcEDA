import { pcbView, type PcbSource, type Layout, type Layer } from "./pcb.js";
import { padRadius, pcbDrc, pcbRules } from "./drc.js";

type Point = { x: number; y: number };
const decimal = (n: number) => n.toFixed(6);
function gerber(name: string) {
  const apertures = new Map<string, number>();
  const body: string[] = [];
  const xy = ({ x, y }: Point) => "X" + Math.round(x * 1e6) + "Y" + Math.round(y * 1e6);
  function select(w: number, h?: number) {
    const shape = h === undefined ? "C," + decimal(w) : "R," + decimal(w) + "X" + decimal(h);
    if (!apertures.has(shape)) apertures.set(shape, 10 + apertures.size);
    body.push("D" + apertures.get(shape) + "*");
  }
  return {
    flash(p: Point, w: number, h?: number) {
      select(w, h);
      body.push(xy(p) + "D03*");
    },
    path(points: Point[], width: number) {
      select(width);
      points.forEach((p, i) => body.push(xy(p) + (i ? "D01*" : "D02*")));
    },
    finish() {
      return [
        "G04 ArcEDA PREVIEW ONLY " + name + " top view mm*",
        "%FSLAX46Y46*%",
        "%MOMM*%",
        "%LPD*%",
        ...[...apertures].map(([shape, id]) => "%ADD" + id + shape + "*%"),
        "G01*",
        ...body,
        "M02*",
        "",
      ].join("\n");
    },
  };
}

export function previewFiles(source: PcbSource, layout: Layout) {
  const { width, height, footprints, materials } = source;
  const { pads, air } = pcbView(source, layout);
  if (
    ![width, height].every((n) => n > 0 && n < 10000) ||
    !pads.length ||
    pads.some((p) => !p.land)
  )
    return { error: "mapping" } as const;
  if (air.length || pcbDrc(source, pads, layout.traces).length) return { error: "drc" } as const;
  const refs = new Set<string>();
  const rows = ["Reference,Value,Symbol,Footprint,Quantity"];
  for (const [i, f] of footprints.entries()) {
    const material = materials[i];
    const ref = f.ref.trim();
    if (!ref || ref.includes("?") || refs.has(ref.toUpperCase())) return { error: "bom" } as const;
    refs.add(ref.toUpperCase());
    if (material?.excluded) continue;
    const value = material?.value?.trim();
    if (!value || value === "?" || [value, ref].some((s) => /^[=+@-]/.test(s)))
      return { error: "bom" } as const;
    rows.push(
      [ref, value, f.symbol, layout.positions[i]!.footprint!, "1"]
        .map((s) => '"' + s.replaceAll('"', '""') + '"')
        .join(","),
    );
  }
  const point = ({ x, y }: Point) => ({ x, y: height - y });
  const holes = new Map<number, string[]>();
  const centers = new Set<string>();
  for (const pad of pads) {
    const d = pad.land!.drill;
    if (!d) continue;
    const { x, y } = point(pad);
    const hit = "X" + decimal(x) + "Y" + decimal(y);
    if (centers.has(hit)) return { error: "drc" } as const;
    centers.add(hit);
    if (!holes.has(d)) holes.set(d, []);
    holes.get(d)!.push(hit);
  }
  const tools = [...holes].map(([d, hits], i) => ({
    id: "T" + String(i + 1).padStart(2, "0"),
    d,
    hits,
  }));
  function copper(layer: Layer) {
    const g = gerber(layer);
    for (const pad of pads) {
      const land = pad.land!;
      const { w, h, drill } = land;
      const p = point(pad);
      if (drill) g.flash(p, w);
      else if (layer === "F.Cu") {
        // Union of two rectangles and four disks matches the DRC rounded rectangle.
        const r = padRadius(land);
        g.flash(p, w - 2 * r, h);
        g.flash(p, w, h - 2 * r);
        for (const dx of [-1, 1])
          for (const dy of [-1, 1])
            g.flash({ x: p.x + dx * (w / 2 - r), y: p.y + dy * (h / 2 - r) }, 2 * r);
      }
    }
    for (const [a, b, l = "F.Cu"] of layout.traces)
      if (l === layer) g.path([point(pads[a]!), point(pads[b]!)], pcbRules.width);
    return g.finish();
  }
  const edge = gerber("Profile");
  edge.path(
    [
      { x: 0, y: 0 },
      { x: width, y: 0 },
      { x: width, y: height },
      { x: 0, y: height },
      { x: 0, y: 0 },
    ],
    0.1,
  );
  return {
    files: {
      "preview-F_Cu.gtl": copper("F.Cu"),
      "preview-B_Cu.gbl": copper("B.Cu"),
      "preview-Edge_Cuts.gko": edge.finish(),
      ...(tools.length
        ? {
            "preview-PTH.drl": [
              "M48",
              "; ArcEDA PREVIEW ONLY PTH",
              "METRIC",
              ...tools.map((t) => t.id + "C" + decimal(t.d)),
              "G90",
              "%",
              "G05",
              ...tools.flatMap((t) => [t.id, ...t.hits]),
              "M30",
              "",
            ].join("\n"),
          }
        : {}),
      "preview-BOM.csv": rows.join("\r\n") + "\r\n",
    },
  };
}
