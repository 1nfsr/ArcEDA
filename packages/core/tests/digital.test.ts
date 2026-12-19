import { expect, it } from "vitest";
import {
  checkElectrical,
  digitalExample,
  logic,
  resolveSheet,
  simulateDigital,
} from "../src/index.js";
for (const [gate, table] of [
  ["AND", "0001"],
  ["OR", "0111"],
  ["XOR", "0110"],
  ["NAND", "1110"],
  ["NOR", "1000"],
  ["XNOR", "1001"],
  ["NOT", "1100"],
] as const) {
  it(gate, () => {
    const bits = ["0", "1"] as const;
    expect(bits.flatMap((a) => bits.map((b) => logic(gate, a, b))).join("")).toBe(table);
    expect(logic(gate, "X", "1")).toBe("X");
  });
}
it("evaluates the wired example and reports floating inputs and feedback", () => {
  const d = digitalExample();
  const run = () => simulateDigital(d, resolveSheet(d))!;
  expect(checkElectrical(d, resolveSheet(d))).toEqual([]);
  const s = d.sheets[0];
  s.components[0]!.properties.value = "1";
  expect(run().values.get("c-Q1")).toBe("1");
  const w = s.wires[0]!;
  w.points[0] = { x: 0, y: 0 };
  expect(run().values.get("c-Q1")).toBe("X");
  expect([...run().errors].join()).toContain("Floating");
  w.points[0] = { x: 45.72, y: 20.32 };
  expect([...run().errors].join()).toContain("Feedback");
  expect(run().values.get("c-Q1")).toBe("X");
});
it("rejects competing drivers", () => {
  const d = digitalExample();
  d.sheets[0].wires.push({
    id: "short",
    points: [
      { x: 20.32, y: 12.7 },
      { x: 20.32, y: 27.94 },
    ],
  });
  expect([...simulateDigital(d, resolveSheet(d))!.errors].join()).toContain("Multiple drivers");
});
