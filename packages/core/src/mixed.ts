import { logic } from "./digital.js";

// Integer microseconds keep the sampling grid exact across both TRAN runs.
export const mixedTimes = Array.from({ length: 301 }, (_, i) => i * 10);

export function sampleVoltage(x: number[], y: number[]) {
  if (
    x.length !== y.length ||
    x[0] !== 0 ||
    !(x.at(-1)! >= 0.003 - 1e-15) ||
    x.some((t, i) => !Number.isFinite(t) || (i > 0 && t <= x[i - 1]!)) ||
    y.some((v) => !Number.isFinite(v))
  )
    throw new Error("Invalid or incomplete TRAN data (0–3 ms required)");
  let i = 1;
  return mixedTimes.map((us) => {
    const t = us / 1e6;
    while (i < x.length - 1 && x[i]! < t) i++;
    return y[i - 1]! + (y[i]! - y[i - 1]!) * Math.min(1, (t - x[i - 1]!) / (x[i]! - x[i - 1]!));
  });
}

export function threshold(v: number) {
  return !Number.isFinite(v) ? "X" : v >= 0.5 ? "1" : "0";
}

export function mixedDrive(input: number[]) {
  if (input.length !== mixedTimes.length) throw new Error("Expected 301 samples");
  const adc = input.map(threshold);
  const bits = adc.map((bit) => logic("NOT", bit));
  const drive = bits.map((bit) => {
    if (bit === "X") throw new Error("Cannot drive X");
    return bit === "1" ? 3.3 : 0;
  });
  const points = [`0 ${drive[0]}`];
  drive.forEach((v, i) => {
    if (i && v !== drive[i - 1]) {
      const t = mixedTimes[i]!;
      points.push(`${t}u ${drive[i - 1]}`, `${t + 1}u ${v}`);
    }
  });
  return { adc, bits, source: `PWL(${points.join(" ")})` };
}
