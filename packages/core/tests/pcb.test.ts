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
