import { expect, it } from "vitest";
import { digitalExample, resolveSheet, pcbSource, pcbView, type Trace } from "../src/index.js";
const doc = digitalExample();
const board = pcbSource(doc, resolveSheet(doc))!;
const { initial } = board;
const { air, pads } = pcbView(board, initial);
it("rebuilds the ratsnest and anchors tracks after moving", () => {
  const traces = [air[0]!];
  const positions = initial.positions.map((p) => ({ ...p, y: p.y + 1 }));
  const view = pcbView(board, JSON.parse(JSON.stringify({ positions, traces })));
  expect(view.air).toHaveLength(air.length - 1);
  expect(view.pads[traces[0]![0]]!.y).toBe(pads[traces[0]![0]]!.y + 1);
  expect(pcbView(board, { positions, traces: air }).air).toEqual([]);
});
it("rejects cross-net, dangling, self and duplicate tracks", () => {
  const other = pads.findIndex((p) => p.group !== pads[0]!.group);
  expect(other).toBeGreaterThan(0);
  for (const traces of [[[0, other]], [[0, -1]], [[0, 0]], [air[0], air[0]]] as Trace[][])
    expect(() => pcbView(board, { ...initial, traces })).toThrow();
});
it("rejects malformed, overlapping and out-of-board placements", () => {
  for (const p of [{ x: 0, y: 1 }, { x: NaN, y: 10 }, initial.positions[1]!])
    expect(() =>
      pcbView(board, { ...initial, positions: [p, ...initial.positions.slice(1)] }),
    ).toThrow();
});

it("maps reversed pin order by number and rejects incompatible or stale packages", () => {
  const source = structuredClone(board);
  const f = source.footprints[0]!;
  f.symbol = "builtin:R";
  const pins = source.pads.filter((p) => p.part === 0);
  f.pins = [pins[0]!, { ...pins[0]! }];
  source.pads = f.pins;
  f.pins.forEach((p, i) => {
    p.pin = String(2 - i);
    p.blocked = false;
  });
  const bottom = (footprint: string) =>
    pcbView(source, {
      positions: initial.positions.map((v, i) => (i ? v : { ...v, footprint })),
      traces: [[0, 1, "B.Cu"]],
    });
  expect(bottom("R-DIN0207").air).toEqual([]);
  expect(() => bottom("R0603")).toThrow();
  const view = (footprint: string) =>
    pcbView(source, {
      ...initial,
      positions: initial.positions.map((v, i) => (i ? v : { ...v, footprint })),
    });
  for (const [id, pitch] of Object.entries({ R0603: 1.65, R0805: 1.825, "R-DIN0207": 10.16 })) {
    const [right, left] = view(id).pads;
    expect(right!.x - left!.x).toBeCloseTo(pitch, 5);
    expect(right!.land!.w).toBeLessThan(pitch);
  }
  expect(() => view("C0603")).toThrow();
  expect(() => view("unknown")).toThrow();
  f.symbol = "builtin:C";
  for (const [id, pitch] of Object.entries({ C0603: 1.55, C0805: 1.9, "C-Disc5": 5 })) {
    const [right, left] = view(id).pads;
    expect(right!.x - left!.x).toBeCloseTo(pitch, 5);
    expect(right!.land!.drill).toBe(id === "C-Disc5" ? 0.8 : 0);
  }
  f.pins[0]!.pin = "1";
  expect(() => view("C0603")).toThrow();
});

it("bridges only the assigned net and restores airwires on disconnect", () => {
  const [a, b] = air[0]!,
    v = pads.length,
    group = pads[a]!.group;
  const vias = [
    { x: 2, y: 2, group },
    { x: 5, y: 2, group },
  ];
  const traces: Trace[] = [
    [a, v],
    [v, v + 1, "B.Cu"],
    [v + 1, b, "F.Cu"],
  ];
  const view = (t: Trace[]) => pcbView(board, { ...initial, vias, traces: t });
  expect(view(traces).air).toHaveLength(air.length - 1);
  expect(view(traces.slice(1)).air).toEqual(air);
  expect(() => view([[a, v, "B.Cu"]])).toThrow();
  expect(() => view([[v, pads.findIndex((p) => p.group !== group)]])).toThrow();
  expect(() => view([[v, v + 1, "X" as "B.Cu"]])).toThrow();
  expect(() => pcbView(board, { ...initial, vias: [{ x: -1, y: 0, group }] })).toThrow();
});
