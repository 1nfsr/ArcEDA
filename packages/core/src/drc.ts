import type { pcbView, Trace } from "./pcb.js";

export const pcbRules = { width: 0.65, clearance: 0.2, edge: 0.5 } as const; // mm
const eps = 1e-9;
type Point = { x: number; y: number };
type Pad = ReturnType<typeof pcbView>["pads"][number];
export function padRadius(land: Pad["land"]) {
  return land ? (land.drill ? land.w / 2 : Math.min(0.25, land.w / 4)) : 1.9;
}

// A rounded pad is an axis-aligned box swept by a disk. A track is a
// segment swept by a disk. Zero-length segments also cover circular pads.
type Copper = {
  a: Point;
  b: Point;
  r: number;
  hx: number;
  hy: number;
  group: number | undefined;
  label: string;
  padIds: number[];
  track?: number;
  layer?: "F.Cu" | "B.Cu";
};
function pointDistance(p: Point, a: Point, b: Point) {
  const dx = b.x - a.x,
    dy = b.y - a.y;
  const t = Math.max(
    0,
    Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)),
  );
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}
function side(a: Point, b: Point, p: Point) {
  return (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
}
function segments(a: Point, b: Point, c: Point, d: Point) {
  if (side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0) return 0;
  return Math.min(
    pointDistance(a, c, d),
    pointDistance(b, c, d),
    pointDistance(c, a, b),
    pointDistance(d, a, b),
  );
}
function distance(u: Copper, v: Copper): number {
  if (u.track === undefined && v.track === undefined)
    return Math.hypot(
      Math.max(0, Math.abs(u.a.x - v.a.x) - u.hx - v.hx),
      Math.max(0, Math.abs(u.a.y - v.a.y) - u.hy - v.hy),
    );
  if (u.track === undefined) return distance(v, u);
  if (v.track !== undefined) return segments(u.a, u.b, v.a, v.b);
  const { x, y } = v.a;
  if ([u.a, u.b].some((p) => Math.abs(p.x - x) <= v.hx && Math.abs(p.y - y) <= v.hy)) return 0;
  const corners = [
    { x: x - v.hx, y: y - v.hy },
    { x: x + v.hx, y: y - v.hy },
    { x: x + v.hx, y: y + v.hy },
    { x: x - v.hx, y: y + v.hy },
  ];
  return Math.min(...corners.map((p, i) => segments(u.a, u.b, p, corners[(i + 1) % 4]!)));
}
export interface PcbIssue {
  kind: "short" | "clearance" | "edge" | "unknown" | "placeholder";
  label: string;
  pads: number[];
  tracks: number[];
  gap?: number;
}
export function pcbDrc(board: { width: number; height: number }, pads: Pad[], traces: Trace[]) {
  const issues: PcbIssue[] = [];
  const items: Copper[] = [];
  const placeholders = new Map<number, PcbIssue>();
  const net = (p: Pad) =>
    !p.blocked && Number.isInteger(p.group) && p.group >= 0 ? p.group : undefined;
  pads.forEach((p, i) => {
    if (!p.land) {
      let issue = placeholders.get(p.part);
      if (!issue) {
        issue = {
          kind: "placeholder",
          label: p.label.split(".").slice(0, -1).join("."),
          pads: [],
          tracks: [],
        };
        placeholders.set(p.part, issue);
        issues.push(issue);
      }
      issue.pads.push(i);
      return;
    }
    const r = padRadius(p.land);
    items.push({
      a: p,
      b: p,
      r,
      hx: p.land.w / 2 - r,
      hy: p.land.h / 2 - r,
      layer: p.land.drill ? undefined : "F.Cu",
      group: net(p),
      label: p.label,
      padIds: [i],
    });
  });
  traces.forEach(([i, j, layer = "F.Cu"], track) => {
    const a = pads[i]!,
      b = pads[j]!;
    items.push({
      a,
      b,
      r: pcbRules.width / 2,
      hx: 0,
      hy: 0,
      group: net(a) === net(b) ? net(a) : undefined,
      label: a.label + "–" + b.label,
      padIds: [i, j],
      layer,
      track,
    });
  });
  function report(kind: PcbIssue["kind"], gap: number, ...objects: Copper[]) {
    issues.push({
      kind,
      gap,
      label: objects.map((o) => o.label).join(" / "),
      pads: objects.flatMap((o) => o.padIds),
      tracks: objects.flatMap((o) => (o.track === undefined ? [] : [o.track])),
    });
  }
  items.forEach((u, i) => {
    const edge =
      Math.min(
        ...[u.a, u.b].map((p) =>
          Math.min(p.x - u.hx, board.width - p.x - u.hx, p.y - u.hy, board.height - p.y - u.hy),
        ),
      ) - u.r;
    if (edge < pcbRules.edge - eps) report("edge", edge, u);
    for (let j = 0; j < i; j++) {
      const v = items[j]!;
      if (u.layer && v.layer && u.layer !== v.layer) continue;
      if (u.group !== undefined && u.group === v.group) continue;
      const gap = distance(u, v) - u.r - v.r;
      if (gap < pcbRules.clearance - eps)
        report(
          u.group === undefined || v.group === undefined
            ? "unknown"
            : gap <= eps
              ? "short"
              : "clearance",
          Math.max(0, gap),
          u,
          v,
        );
    }
  });
  return issues;
}
