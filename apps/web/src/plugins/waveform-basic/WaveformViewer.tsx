import { useEffect, useRef, useState } from "react";
import type { MeasureResultDto, SimulationJobDto, WavesResponseDto } from "../../api/client.js";

const TRACE_COLORS = [
  "#38bdf8",
  "#4ade80",
  "#fbbf24",
  "#f472b6",
  "#c084fc",
  "#fb923c",
  "#2dd4bf",
];

function formatEng(val: number, unit = ""): string {
  if (!Number.isFinite(val)) return "-";
  const abs = Math.abs(val);
  if (abs === 0) return `0 ${unit}`.trim();
  const prefixes: Array<[number, string]> = [
    [1e9, "G"],
    [1e6, "M"],
    [1e3, "k"],
    [1, ""],
    [1e-3, "m"],
    [1e-6, "μ"],
    [1e-9, "n"],
    [1e-12, "p"],
  ];
  for (const [scale, p] of prefixes) {
    if (abs >= scale) {
      return `${(val / scale).toPrecision(4)} ${p}${unit}`.trim();
    }
  }
  return `${val.toExponential(2)} ${unit}`.trim();
}

interface WaveformViewerProps {
  job: SimulationJobDto | null;
  waves: WavesResponseDto | null;
  selectedChannels: string[];
  onToggleChannel: (channel: string) => void;
  measurement: MeasureResultDto | null;
  onMeasureChannel: (channel: string) => void;
}

/**
 * Built-in `arceda.waveform-basic` frontend plugin component:
 *  - OP table summary
 *  - Time / DC multi-channel Canvas plot with dual cursors (X1/X2)
 *  - AC Native Bode Plot (log-frequency X, dB Magnitude top + Phase deg bottom)
 */
export function WaveformViewer({
  job,
  waves,
  selectedChannels,
  onToggleChannel,
  measurement,
  onMeasureChannel,
}: WaveformViewerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [cursor1Frac, setCursor1Frac] = useState<number>(0.25);
  const [cursor2Frac, setCursor2Frac] = useState<number>(0.75);
  const [activeCursor, setActiveCursor] = useState<1 | 2>(1);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !waves || waves.series.length === 0 || waves.analysisType === "op") return;

    const dpr = window.devicePixelRatio || 1;
    const width = canvas.clientWidth || 720;
    const height = canvas.clientHeight || 200;
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);

    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = "#090e1a";
    ctx.fillRect(0, 0, width, height);

    const isAc = waves.analysisType === "ac";
    const padL = 56;
    const padR = 16;
    const padT = 14;
    const padB = 24;
    const plotW = Math.max(20, width - padL - padR);
    const plotH = Math.max(20, height - padT - padB);

    const xs = waves.series[0]!.x;
    if (xs.length === 0) return;
    const xMin = xs[0]!;
    const xMax = xs[xs.length - 1]!;
    const xToPx = (x: number) => {
      if (isAc && xMin > 0 && xMax > xMin) {
        const lMin = Math.log10(xMin);
        const lMax = Math.log10(xMax);
        return padL + ((Math.log10(Math.max(x, xMin)) - lMin) / (lMax - lMin)) * plotW;
      }
      return padL + (xMax === xMin ? 0 : ((x - xMin) / (xMax - xMin)) * plotW);
    };

    const drawPane = (
      top: number,
      paneH: number,
      yGetter: (s: WavesResponseDto["series"][number]) => number[],
      yUnitLabel: string,
    ) => {
      let yMin = Infinity;
      let yMax = -Infinity;
      for (const s of waves.series) {
        for (const v of yGetter(s)) {
          if (v < yMin) yMin = v;
          if (v > yMax) yMax = v;
        }
      }
      if (!Number.isFinite(yMin) || !Number.isFinite(yMax)) return;
      if (Math.abs(yMax - yMin) < 1e-12) {
        yMin -= 1;
        yMax += 1;
      }
      const margin = (yMax - yMin) * 0.08;
      yMin -= margin;
      yMax += margin;

      // Grid lines
      ctx.strokeStyle = "#1e293b";
      ctx.lineWidth = 1;
      ctx.fillStyle = "#64748b";
      ctx.font = "10px ui-monospace, SFMono-Regular, monospace";
      for (let i = 0; i <= 4; i++) {
        const frac = i / 4;
        const y = top + paneH * frac;
        ctx.beginPath();
        ctx.moveTo(padL, y);
        ctx.lineTo(padL + plotW, y);
        ctx.stroke();
        const val = yMax - frac * (yMax - yMin);
        ctx.fillText(formatEng(val, yUnitLabel), 4, y + 3);
      }

      // Series traces
      waves.series.forEach((s, idx) => {
        const ys = yGetter(s);
        ctx.strokeStyle = TRACE_COLORS[idx % TRACE_COLORS.length]!;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        for (let i = 0; i < s.x.length && i < ys.length; i++) {
          const px = xToPx(s.x[i]!);
          const py = top + ((yMax - ys[i]!) / (yMax - yMin)) * paneH;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.stroke();
      });
    };

    if (isAc) {
      const halfH = (plotH - 12) / 2;
      drawPane(padT, halfH, (s) => s.magnitudeDb ?? [], "dB");
      drawPane(padT + halfH + 12, halfH, (s) => s.phaseDeg ?? [], "°");
    } else {
      drawPane(padT, plotH, (s) => s.y ?? [], waves.series[0]!.unit);
    }

    // X-axis ticks
    ctx.fillStyle = "#64748b";
    ctx.font = "10px ui-monospace, SFMono-Regular, monospace";
    for (let i = 0; i <= 4; i++) {
      const frac = i / 4;
      const px = padL + frac * plotW;
      const val =
        isAc && xMin > 0 && xMax > xMin
          ? 10 ** (Math.log10(xMin) + frac * (Math.log10(xMax) - Math.log10(xMin)))
          : xMin + frac * (xMax - xMin);
      ctx.fillText(formatEng(val, waves.xUnit), px - 18, height - 6);
    }

    // Dual cursors X1 / X2
    const drawCursor = (frac: number, color: string, label: string) => {
      const px = padL + frac * plotW;
      ctx.strokeStyle = color;
      ctx.setLineDash([4, 3]);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(px, padT);
      ctx.lineTo(px, padT + plotH);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = color;
      ctx.fillText(label, px + 3, padT + 10);
    };
    drawCursor(cursor1Frac, "#facc15", "X1");
    drawCursor(cursor2Frac, "#f472b6", "X2");
  }, [waves, cursor1Frac, cursor2Frac]);

  if (!job) {
    return (
      <div className="flex h-full items-center justify-center text-xs text-slate-500">
        Run a simulation (OP / DC / AC / TRAN) to inspect waveforms, or click wires on canvas to
        cross-probe.
      </div>
    );
  }

  const allCols = job.waveformMetadata?.columns ?? [];
  const xs = waves?.series[0]?.x ?? [];
  const isAc = waves?.analysisType === "ac";
  const xMin = xs[0] ?? 0;
  const xMax = xs[xs.length - 1] ?? 0;
  const fracToX = (f: number) =>
    isAc && xMin > 0 && xMax > xMin
      ? 10 ** (Math.log10(xMin) + f * (Math.log10(xMax) - Math.log10(xMin)))
      : xMin + f * (xMax - xMin);
  const x1Val = fracToX(cursor1Frac);
  const x2Val = fracToX(cursor2Frac);
  const dx = Math.abs(x2Val - x1Val);

  return (
    <div className="flex h-full flex-col gap-1.5 p-2 text-xs">
      {/* Channel chips & Cursor readout */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1">
          {allCols.map((col, idx) => {
            const active = selectedChannels.includes(col.name);
            return (
              <button
                key={col.name}
                type="button"
                onClick={() => onToggleChannel(col.name)}
                onDoubleClick={() => onMeasureChannel(col.name)}
                title="Click to toggle trace · Double-click to measure"
                className={`rounded border px-2 py-0.5 font-mono text-[11px] ${
                  active
                    ? "border-sky-500/70 bg-sky-500/15 text-slate-100"
                    : "border-slate-700 bg-slate-900 text-slate-400 hover:border-slate-500"
                }`}
              >
                <span
                  className="mr-1.5 inline-block h-2 w-2 rounded-full"
                  style={{
                    backgroundColor: active
                      ? TRACE_COLORS[selectedChannels.indexOf(col.name) % TRACE_COLORS.length]
                      : TRACE_COLORS[idx % TRACE_COLORS.length],
                    opacity: active ? 1 : 0.35,
                  }}
                />
                {col.name}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2 font-mono text-[11px] text-slate-400">
          {waves?.downsampled && (
            <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-amber-300">
              Min-Max Pyramid ({waves.totalPoints} pts)
            </span>
          )}
          {waves && waves.analysisType !== "op" && (
            <>
              <button
                type="button"
                onClick={() => setActiveCursor((c) => (c === 1 ? 2 : 1))}
                className="rounded border border-slate-700 px-1.5 py-0.5 hover:border-slate-500"
              >
                Move X{activeCursor}
              </button>
              <span>
                ΔX={formatEng(dx, waves.xUnit)}
                {waves.analysisType === "tran" && dx > 0 ? ` (${formatEng(1 / dx, "Hz")})` : ""}
              </span>
            </>
          )}
        </div>
      </div>

      {/* Body: OP summary table OR Canvas Plot */}
      {job.waveformMetadata?.analysisType === "op" ? (
        <div className="grid flex-1 grid-cols-3 gap-2 overflow-y-auto rounded border border-slate-800 bg-slate-950 p-2 font-mono text-[11px]">
          {Object.entries(job.waveformMetadata.opSummary).map(([k, v]) => (
            <div
              key={k}
              className="flex items-center justify-between rounded bg-slate-900 px-2 py-1"
            >
              <span className="text-sky-300">{k}</span>
              <span className="text-slate-100">
                {formatEng(v, k.startsWith("I(") ? "A" : "V")}
              </span>
            </div>
          ))}
        </div>
      ) : (
        <div className="relative min-h-0 flex-1 overflow-hidden rounded border border-slate-800">
          <canvas
            ref={canvasRef}
            className="h-full w-full cursor-crosshair"
            onClick={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              const padL = 56;
              const padR = 16;
              const frac = Math.max(
                0,
                Math.min(1, (e.clientX - rect.left - padL) / Math.max(1, rect.width - padL - padR)),
              );
              if (activeCursor === 1) setCursor1Frac(frac);
              else setCursor2Frac(frac);
            }}
          />
        </div>
      )}

      {/* Server-computed Feature Metrics Strip */}
      {measurement && (
        <div className="flex flex-wrap items-center gap-3 rounded bg-slate-950 px-2 py-1 font-mono text-[11px] text-emerald-300">
          <span className="font-semibold text-slate-200">{measurement.channel}:</span>
          {measurement.dcGainDb !== undefined && (
            <>
              <span>DC Gain={measurement.dcGainDb.toFixed(2)} dB</span>
              <span>Peak={measurement.peakGainDb?.toFixed(2)} dB</span>
              {measurement.bandwidth3dbHz && (
                <span>f(-3dB)={formatEng(measurement.bandwidth3dbHz, "Hz")}</span>
              )}
            </>
          )}
          {measurement.min !== undefined && (
            <>
              <span>Min={formatEng(measurement.min)}</span>
              <span>Max={formatEng(measurement.max ?? 0)}</span>
              <span>Pk-Pk={formatEng(measurement.pkPk ?? 0)}</span>
              <span>RMS={formatEng(measurement.rms ?? 0)}</span>
              {measurement.riseTime && <span>Rise={formatEng(measurement.riseTime, "s")}</span>}
              {measurement.frequencyHz && (
                <span>Freq={formatEng(measurement.frequencyHz, "Hz")}</span>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
