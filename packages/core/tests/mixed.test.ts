import { expect, it } from "vitest";
import { mixedDrive, mixedTimes, sampleVoltage, threshold } from "../src/index.js";

it("interpolates nonuniform seconds onto a shared microsecond grid", () => {
  const samples = sampleVoltage([0, 15e-6, 0.003], [0, 1.5, 3]);
  expect(samples).toHaveLength(301);
  expect(samples[1]).toBeCloseTo(1, 10);
  expect(samples.at(-1)).toBe(3);
  expect(() => sampleVoltage([0, 0, 0.003], [0, 1, 2])).toThrow();
  expect(() => sampleVoltage([0, 0.002], [0, 1])).toThrow();
  expect(() => sampleVoltage([0, 0.003], [0, Infinity])).toThrow();
});
it("includes equality and holds the previous voltage until the sample edge", () => {
  expect([0.499999, 0.5, 0.500001, NaN].map(threshold)).toEqual(["0", "1", "1", "X"]);
  const input: number[] = mixedTimes.map((t) => (t >= 20 && t < 40 ? 0.5 : 0));
  expect(mixedDrive(input).source).toBe("PWL(0 3.3 20u 3.3 21u 0 40u 0 41u 3.3)");
  input[3] = NaN;
  expect(() => mixedDrive(input)).toThrow("Cannot drive X");
});
