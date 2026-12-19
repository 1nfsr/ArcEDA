import { it, expect } from "vitest";
import { previewFiles, type Layout, type PcbSource } from "../src/index.js";
function sample() {
  const pads = [0, 1, 1, 2].map((group, i) => ({
    group,
    name: String(group),
    part: Math.floor(i / 2),
    pin: String((i % 2) + 1),
    blocked: false,
  }));
  const layout: Layout = {
    positions: [
      { x: 10, y: 10, footprint: "R0603" },
      { x: 35, y: 10, footprint: "C-Disc5" },
    ],
    vias: [{ x: 20, y: 15, group: 1 }],
    traces: [
      [1, 4],
      [4, 2, "B.Cu"],
    ],
  };
  const source: PcbSource = {
    width: 50,
    height: 30,
    signature: "sample",
    pads,
    initial: layout,
    footprints: ["R", "C"].map((c, i) => ({
      id: c,
      ref: c + "1",
      symbol: "builtin:" + c,
      unit: 1,
      width: 14,
      pins: pads.slice(i * 2, i * 2 + 2),
    })),
    materials: ['1k, "A"', "100n"].map((value) => ({ value, excluded: false })),
  };
  return { source, layout };
}
it("aligns top, bottom, profile and PTH in mm", () => {
  const { source, layout } = sample();
  const f = previewFiles(source, layout).files!;
  expect(f["preview-F_Cu.gtl"]).toContain("X10825000Y20000000D02*\nX20000000Y15000000D01*");
  expect(f["preview-B_Cu.gbl"]).toContain("X20000000Y15000000D02*\nX32500000Y20000000D01*");
  expect(f["preview-B_Cu.gbl"]).not.toContain("ADD10R");
  expect(f["preview-Edge_Cuts.gko"]).toContain("X50000000Y30000000D01*");
  expect(f["preview-PTH.drl"]).toContain("T02C0.400000");
  expect(f["preview-BOM.csv"]).toContain('"R1","1k, ""A"""');
  source.materials[1]!.excluded = true;
  expect(previewFiles(source, layout).files!["preview-BOM.csv"]).not.toContain("C1");
});
it("blocks placeholders, missing values, duplicate refs, open nets and DRC errors", () => {
  const { source, layout } = sample();
  expect(previewFiles(source, { ...layout, traces: [] }).error).toBe("drc");
  layout.vias![0]!.y = 0;
  expect(previewFiles(source, layout).error).toBe("drc");
  layout.vias![0]!.y = 15;
  source.materials[0]!.value = "";
  expect(previewFiles(source, layout).error).toBe("bom");
  source.materials[0]!.value = "1k";
  source.footprints[1]!.ref = "R1";
  expect(previewFiles(source, layout).error).toBe("bom");
  delete layout.positions[0]!.footprint;
  expect(previewFiles(source, layout).error).toBe("mapping");
});
