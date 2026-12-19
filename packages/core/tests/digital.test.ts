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

it("samples only rising edges and propagates unknown data", () => {
  const doc = digitalExample(true);
  const sheet = resolveSheet(doc);
  expect(checkElectrical(doc, sheet)).toEqual([]);
  let frame = simulateDigital(doc, sheet)!;
  const step = () => (frame = simulateDigital(doc, sheet, frame)!).values.get("c-Q1");
  const input = doc.sheets[0].components[0]!;
  expect(frame.values.get("c-Q1")).toBe("0");
  input.properties.value = "1";
  expect(step()).toBe("1");
  input.properties.value = "0";
  expect(step()).toBe("1");
  expect(step()).toBe("0");
  input.properties.value = "invalid";
  expect(step()).toBe("0");
  expect(step()).toBe("X");
});

it("updates cascaded registers simultaneously", () => {
  const doc = digitalExample(true);
  const s = doc.sheets[0];
  s.components[0]!.properties.value = "1";
  s.components.push({ ...s.components[2]!, id: "second", ref: "U2", at: { x: 66.04, y: 38.1 } });
  s.wires.push(
    {
      id: "data",
      points: [
        { x: 45.72, y: 20.32 },
        { x: 45.72, y: 35.56 },
        { x: 60.96, y: 35.56 },
      ],
    },
    {
      id: "clock",
      points: [
        { x: 20.32, y: 27.94 },
        { x: 20.32, y: 40.64 },
        { x: 60.96, y: 40.64 },
      ],
    },
  );
  const sheet = resolveSheet(doc);
  let frame = simulateDigital(doc, sheet)!;
  for (const expected of ["0", "0", "1"]) {
    frame = simulateDigital(doc, sheet, frame)!;
    expect([...frame.errors]).toEqual([]);
    expect(frame.values.get("second")).toBe(expected);
  }
});

it("breaks feedback at Q", () => {
  const doc = digitalExample(true);
  const s = doc.sheets[0];
  s.components.shift();
  s.wires[0]!.points = [
    { x: 45.72, y: 20.32 },
    { x: 45.72, y: 12.7 },
    ...s.wires[0]!.points.slice(1),
  ];
  const sheet = resolveSheet(doc);
  const frame = simulateDigital(doc, sheet, simulateDigital(doc, sheet)!)!;
  expect([...frame.errors]).toEqual([]);
  expect(frame.values.get("c-Q1")).toBe("0");
});
