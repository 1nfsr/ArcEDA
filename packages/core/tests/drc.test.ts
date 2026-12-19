import { expect, it } from "vitest";
import { viaLand, pcbDrc, type pcbView, type Trace } from "../src/index.js";

type Pad = ReturnType<typeof pcbView>["pads"][number];
const circle = { id: "C-Disc5", pitch: 5, w: 1.6, h: 1.6, drill: 0.8 } as const;
const smd = { id: "R0603", pitch: 1.65, w: 0.8, h: 0.95, drill: 0 } as const;
function pad(x: number, y: number, group = 0, land: Pad["land"] = circle): Pad {
  return { x, y, group, land, part: 0, pin: "1", label: "R1.1", name: "N", blocked: false };
}
const check = (pads: Pad[], traces: Trace[] = []) =>
  pcbDrc({ width: 30, height: 30 }, pads, traces).map((i) => i.kind);
it("uses round copper and group identity even when names match", () => {
  expect(check([pad(5, 5), pad(6.6, 5, 1)])).toEqual(["short"]);
  expect(check([pad(5, 5), pad(6.799, 5, 1)])).toEqual(["clearance"]);
  expect(check([pad(5, 5), pad(6.8, 5, 1)])).toEqual([]);
  expect(check([pad(5, 5), pad(6.3, 6.3, 1)])).toEqual([]);
  expect(check([pad(5, 5), pad(5, 5)])).toEqual([]);
  expect(check([pad(5, 5, -1), pad(5, 5, -1)])).toEqual(["unknown"]);
  expect(check([{ ...pad(5, 5), land: undefined }, pad(5, 5, 1)])).toEqual(["placeholder"]);
});
it("checks rounded corners and segment interiors", () => {
  expect(check([pad(5, 5, 0, smd), pad(5.8, 5.95, 1, smd)])).toEqual(["clearance"]);
  const line = [pad(3, 5), pad(20, 5)];
  for (const [y, result] of [
    [5.8, ["short"]],
    [5.999, ["clearance"]],
    [6, []],
  ] as const)
    expect(check([...line, pad(10, y, 1, smd)], [[0, 1]])).toEqual(result);
});
it("checks crossings, width, and the exact parallel clearance", () => {
  const lines: Trace[] = [
    [0, 1],
    [2, 3],
  ];
  const first = [pad(3, 5), pad(20, 5)];
  expect(check([...first, pad(10, 2, 1), pad(10, 10, 1)], lines)).toEqual(["short"]);
  expect(check([...first, pad(10, 2), pad(10, 10)], lines)).toEqual([]);
  for (const [y, result] of [
    [5.65, ["short"]],
    [5.849, ["clearance"]],
    [5.85, []],
  ] as const)
    expect(
      pcbDrc({ width: 30, height: 30 }, [...first, pad(7, y, 1, smd), pad(15, y, 1, smd)], lines)
        .filter((i) => i.tracks.length === 2)
        .map((i) => i.kind),
    ).toEqual(result);
});
it("checks the full outline and round caps against board edges", () => {
  expect(check([pad(1.3, 5), pad(29.1, 5, 1, smd)])).toEqual([]);
  expect(check([pad(1.299, 5), pad(29.101, 5, 1, smd)])).toEqual(["edge", "edge"]);
  const route = (y: number) =>
    check(
      [3, 7].map((x) => ({ ...pad(x, y), land: undefined })),
      [[0, 1]],
    );
  expect(route(0.825)).toEqual(["placeholder"]);
  expect(route(0.824)).toEqual(["placeholder", "edge"]);
});

it("separates layers except drilled copper and checks via edges", () => {
  const cross = [pad(3, 10), pad(17, 10), pad(10, 3, 1), pad(10, 17, 1)];
  expect(
    check(cross, [
      [0, 1],
      [2, 3],
    ]),
  ).toEqual(["short"]);
  expect(
    check(cross, [
      [0, 1],
      [2, 3, "B.Cu"],
    ]),
  ).toEqual([]);
  const bottom = (land: Pad["land"], x = 10) =>
    check([...cross.slice(2), pad(x, 10, 0, land)], [[0, 1, "B.Cu"]]);
  expect(bottom(smd)).toEqual([]);
  expect(bottom(circle)).toEqual(["short"]);
  expect(bottom(viaLand)).toEqual(["short"]);
  expect(bottom(viaLand, 10.9)).toEqual(["clearance"]);
  expect(check([pad(0.89, 5, 0, viaLand)])).toEqual(["edge"]);
  expect(check([pad(0.9, 5, 0, viaLand)])).toEqual([]);
});
