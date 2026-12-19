import { mixedTimes, mixedDrive, sampleVoltage } from "@arceda/core";
import { apiClient, type DocumentDto } from "../api/client.js";

async function tran(id: string) {
  const job = await apiClient.createSimulation(id, {
    schemaVersion: 1,
    kind: "simulation-config",
    id: "mixed-tran",
    name: "Mixed TRAN",
    targetDocumentId: id,
    engine: "arceda.spice-ngspice",
    saveAll: true,
    analysis: { type: "tran", tstep: 1e-5, tstop: 0.003 },
    probes: [],
    directives: [],
  });
  if (job.status !== "succeeded") throw new Error(job.error || job.status);
  const w = await apiClient.getSimulationWaves(job.id, ["V(VOUT)"]);
  const s = w.series[0];
  if (
    w.analysisType !== "tran" ||
    w.downsampled ||
    w.xUnit !== "s" ||
    s?.unit !== "V" ||
    s.name !== "V(VOUT)" ||
    !s.y
  )
    throw new Error("Full TRAN V(VOUT) required in seconds and volts");
  return sampleVoltage(s.x, s.y);
}

export async function runMixed(project: string, add: (docs: DocumentDto[]) => void) {
  const { schematic, simulationConfigs } = await apiClient.importExample(
    project,
    "example-rc-lowpass",
  );
  add([schematic, ...simulationConfigs]);
  const input = await tran(schematic.id);
  const { adc, bits, source } = mixedDrive(input);
  const copy = structuredClone(schematic.content);
  if (copy.kind !== "schematic") throw new Error("Expected RC schematic");
  const v = copy.sheets[0]!.components.find((c) => c.ref === "V1");
  if (!v) throw new Error("RC missing V1");
  v.properties["value"] = source;
  copy.id = crypto.randomUUID();
  copy.name = "Mixed RC · DAC";
  const load = await apiClient.createDocument(project, copy.name, "schematic", copy);
  add([load]);
  const output = await tran(load.id);
  return { input, adc, bits, output };
}

export type MixedResult = Awaited<ReturnType<typeof runMixed>>;
export function MixedWave({ result }: { result: MixedResult }) {
  const { input, adc, bits, output } = result;
  return (
    <div data-testid="mixed-wave">
      <svg width="760" height="158" className="font-mono">
        {["RC1 / V", "ADC", "NOT", "RC2 / V"].map((name, r) => {
          const values = [input, adc, bits, output][r]!;
          return (
            <g key={name} transform={`translate(0 ${r * 34})`}>
              <text x="5" y="22" fill="currentColor">
                {name}
              </text>
              <path
                stroke={r === 0 || r === 3 ? "#38bdf8" : "#34d399"}
                fill="none"
                d={values
                  .map((v, i) => {
                    const x = 100 + 2 * i,
                      y = 30 - (26 * Number(v)) / (r === 3 ? 3.3 : 1);
                    return !i ? `M${x} ${y}` : typeof v === "string" ? `H${x}V${y}` : `L${x} ${y}`;
                  })
                  .join(" ")}
              />
            </g>
          );
        })}
        {[0, 1, 2, 3].map((ms) => (
          <text key={ms} x={100 + 200 * ms} y="152" fill="currentColor">
            {ms} ms
          </text>
        ))}
      </svg>
      <table>
        <tbody>
          {mixedTimes.map((us, i) => (
            <tr key={us}>
              <td>{us} µs</td>
              <td className="px-4">{input[i]!.toFixed(4)} V</td>
              <td>
                {adc[i]} → {bits[i]}
              </td>
              <td className="px-4">{output[i]!.toFixed(4)} V</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
