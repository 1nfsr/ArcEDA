import fs from "node:fs";
import { expect, it } from "vitest";
import type { SchematicDocument } from "@arceda/schema";
import { checkElectrical, resolveSheet } from "../src/index.js";

const cases = JSON.parse(
  fs.readFileSync(
    new URL("../../../schema/tests/connectivity.golden.json", import.meta.url),
    "utf8",
  ),
).cases;
function fixture(index = 0): SchematicDocument {
  return structuredClone(cases[index].document);
}
function run(doc: SchematicDocument) {
  return checkElectrical(doc, resolveSheet(doc));
}
it("accepts named ports, connected pins and ground, reports detached pins and missing reference", () => {
  const doc = fixture();
  expect(run(doc)).toEqual([]);
  const sheet = doc.sheets[0];
  sheet.components.pop();
  sheet.labels.shift();
  expect(run(doc).map((i) => i.code)).toEqual([
    "missing_ground",
    "unconnected_pin",
    "unconnected_pin",
  ]);
  expect(run(doc)).toContainEqual(
    expect.objectContaining({ id: "c-r1", pin: "1", at: { x: 10, y: 10 } }),
  );
  sheet.labels.push({ id: "zero", name: "0", at: { x: 20, y: 17.62 }, rotation: 0 });
  expect(run(doc).map((i) => i.code)).toEqual(["unconnected_pin"]);
  doc.libSymbols["builtin:R"]!.pins[0]!.electricalType = "no_connect";
  expect(run(doc)).toEqual([]);
  sheet.components.length = 0;
  expect(run(doc)).toEqual([]);
});
it("flags conflicting outputs and power symbols but permits shared supply returns", () => {
  expect(run(fixture(3)).map((i) => i.code)).toContain("power_short");
  const doc = fixture();
  const r = doc.libSymbols["builtin:R"]!.pins[1]!;
  const c = doc.libSymbols["builtin:C"]!.pins[0]!;
  r.electricalType = c.electricalType = "output";
  expect(run(doc).map((i) => i.code)).toEqual(["output_conflict"]);
  r.electricalType = c.electricalType = "power_out";
  expect(run(doc)).toEqual([]);
});
