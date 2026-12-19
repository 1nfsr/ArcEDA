import { useEffect, useRef, useState } from "react";
import type {
  MeasureResultDto,
  SimulationJobDto,
  WaveSeriesDto,
  WavesResponseDto,
} from "../../api/client.js";
import { type Locale, MESSAGES } from "../../i18n.js";

const TRACE_COLORS = [
  "#38bdf8",
  "#4ade80",
  "#fbbf24",
  "#f472b6",
  "#c084fc",
  "#fb923c",
  "#2dd4bf",
];

export interface PinnedTrace {
  readonly id: string;
  readonly label: string;
  readonly analysisType: string;
  readonly series: WaveSeriesDto;
}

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
  pinnedTraces: PinnedTrace[];
  onPinActiveTraces: () => void;
  onUnpinTrace: (id: string) => void;
  onZoomWindow?: (xMin?: number, xMax?: number) => void;
  isZoomed?: boolean;
  onPopOut?: () => void;
  isPopOut?: boolean;
  locale?: Locale;
}

/**
 * Built-in `arceda.waveform-basic` frontend plugin component:
 *  - OP summary table
 *  - Time / DC Overlay or Split-Pane Canvas plot + dashed Pinned A/B comparison curves
 *  - AC Native Bode Plot (log-frequency X, dB Magnitude top + Phase deg bottom)
 *  - Mouse-wheel / Drag-box viewport zoom (re-fetches high-res Min-Max pyramid slices) + Zoom Fit
 *  - Dual Cursors (X1/X2) & Dual-Screen Pop-Out support
 */
export function WaveformViewer({
  job,
  waves,
  selectedChannels,
  onToggleChannel,
  measurement,
  onMeasureChannel,
  pinnedTraces,
  onPinActiveTraces,
  onUnpinTrace,
  onZoomWindow,
  isZoomed = false,
  onPopOut,
  isPopOut = false,
  locale = "zh",
}: WaveformViewerProps) {
  const t = MESSAGES[locale];
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [cursor1Frac, setCursor1Frac] = useState<number>(0.25);
  const [cursor2Frac, setCursor2Frac] = useState<number>(0.75);
  const [activeCursor, setActiveCursor] = useState<1 | 2>(1);
  const [splitPane, setSplitPane] = useState<boolean>(false);
  const [zoomDrag, setZoomDrag] = useState<{ startFrac: number; endFrac: number } | null>(null);
  const zoomDragRef = useRef<{ active: boolean; startPx: number; startFrac: number }>({
    active: false,
    startPx: 0,
    startFrac: 0,
  });

  const matchingPinned = pinnedTraces.filter(
    (p) => !waves || p.analysisType === waves.analysisType,
  );

  // Native non-passive wheel listener for smooth waveform X-axis zoom around cursor
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !waves || waves.series.length === 0 || waves.analysisType === "op" || !onZoomWindow) {
      return;
    }
    const xs = waves.series[0]!.x;
    if (xs.length < 2) return;
    const xMin = xs[0]!;
    const xMax = xs[xs.length - 1]!;
    const isAc = waves.analysisType === "ac";

    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const padL = 56;
      const padR = 16;
      const frac = Math.max(
        0,
        Math.min(1, (e.clientX - rect.left - padL) / Math.max(1, rect.width - padL - padR)),
      );
      const factor = e.deltaY < 0 ? 0.65 : 1.45;
      if (isAc && xMin > 0 && xMax > xMin) {
        const lMin = Math.log10(xMin);
        const lMax = Math.log10(xMax);
        const center = lMin + frac * (lMax - lMin);
        const span = (lMax - lMin) * factor;
        const nMin = 10 ** (center - frac * span);
        const nMax = 10 ** (center + (1 - frac) * span);
        onZoomWindow(nMin, nMax);
      } else {
        const center = xMin + frac * (xMax - xMin);
        const span = (xMax - xMin) * factor;
        onZoomWindow(center - frac * span, center + (1 - frac) * span);
      }
    };
    canvas.addEventListener("wheel", handleWheel, { passive: false });
    return () => canvas.removeEventListener("wheel", handleWheel);
  }, [waves, onZoomWindow]);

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
    const padL = 58;
    const padR = 26;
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
      activeSeries: WaveSeriesDto[],
      pinnedForPane: PinnedTrace[],
      yGetter: (s: WaveSeriesDto) => number[],
      yUnitLabel: string,
      colorOffset = 0,
      title?: string,
    ) => {
      const allForScale = [...activeSeries, ...pinnedForPane.map((p) => p.series)];
      let yMin = Infinity;
      let yMax = -Infinity;
      for (const s of allForScale) {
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

      ctx.strokeStyle = "#1e293b";
      ctx.lineWidth = 1;
      ctx.fillStyle = "#64748b";
      ctx.font = "10px ui-monospace, SFMono-Regular, monospace";
      const ticks = paneH < 70 ? 2 : 4;
      for (let i = 0; i <= ticks; i++) {
        const frac = i / ticks;
        const y = top + paneH * frac;
        ctx.beginPath();
        ctx.moveTo(padL, y);
        ctx.lineTo(padL + plotW, y);
        ctx.stroke();
        const val = yMax - frac * (yMax - yMin);
        ctx.fillText(formatEng(val, yUnitLabel), 4, y + 3);
      }

      if (title) {
        ctx.fillStyle = TRACE_COLORS[colorOffset % TRACE_COLORS.length]!;
        ctx.fillText(title, padL + 6, top + 11);
      }

      ctx.save();
      ctx.setLineDash([5, 4]);
      ctx.globalAlpha = 0.65;
      pinnedForPane.forEach((pin, idx) => {
        const ys = yGetter(pin.series);
        ctx.strokeStyle = TRACE_COLORS[(idx + 3) % TRACE_COLORS.length]!;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        for (let i = 0; i < pin.series.x.length && i < ys.length; i++) {
          const px = xToPx(pin.series.x[i]!);
          const py = top + ((yMax - ys[i]!) / (yMax - yMin)) * paneH;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.stroke();
      });
      ctx.restore();

      activeSeries.forEach((s, idx) => {
        const ys = yGetter(s);
        ctx.strokeStyle = TRACE_COLORS[(idx + colorOffset) % TRACE_COLORS.length]!;
        ctx.lineWidth = 1.7;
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
      drawPane(padT, halfH, waves.series, matchingPinned, (s) => s.magnitudeDb ?? [], "dB");
      drawPane(
        padT + halfH + 12,
        halfH,
        waves.series,
        matchingPinned,
        (s) => s.phaseDeg ?? [],
        "°",
      );
    } else if (splitPane && waves.series.length > 1) {
      const gap = 8;
      const paneH = Math.max(24, (plotH - gap * (waves.series.length - 1)) / waves.series.length);
      waves.series.forEach((s, idx) => {
        const panePins = matchingPinned.filter((p) => p.series.name === s.name);
        drawPane(
          padT + idx * (paneH + gap),
          paneH,
          [s],
          panePins,
          (ser) => ser.y ?? [],
          s.unit,
          idx,
          s.name,
        );
      });
    } else {
      drawPane(
        padT,
        plotH,
        waves.series,
        matchingPinned,
        (s) => s.y ?? [],
        waves.series[0]!.unit,
      );
    }

    // Box-zoom overlay
    if (zoomDrag) {
      const x1 = padL + Math.min(zoomDrag.startFrac, zoomDrag.endFrac) * plotW;
      const x2 = padL + Math.max(zoomDrag.startFrac, zoomDrag.endFrac) * plotW;
      ctx.fillStyle = "rgba(56, 189, 248, 0.18)";
      ctx.fillRect(x1, padT, x2 - x1, plotH);
      ctx.strokeStyle = "#38bdf8";
      ctx.lineWidth = 1;
      ctx.strokeRect(x1, padT, x2 - x1, plotH);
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
      const label = formatEng(val, waves.xUnit);
      const textX = i === 0 ? padL : i === 4 ? padL + plotW - label.length * 6 : px - 18;
      ctx.fillText(label, textX, height - 6);
    }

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
  }, [waves, matchingPinned, splitPane, zoomDrag, cursor1Frac, cursor2Frac]);

  if (!job) {
    return (
      <div className="flex h-full items-center justify-center text-xs text-slate-500">
        {isPopOut ? t.wavePopoutWaiting : t.waveEmpty}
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
  const dx = Math.abs(fracToX(cursor2Frac) - fracToX(cursor1Frac));

  const clientXToFrac = (el: HTMLCanvasElement, clientX: number) => {
    const rect = el.getBoundingClientRect();
    const padL = 58;
    const padR = 16;
    return Math.max(0, Math.min(1, (clientX - rect.left - padL) / Math.max(1, rect.width - padL - padR)));
  };

  return (
    <div className="flex h-full flex-col gap-1.5 p-2 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1">
          {allCols.map((col, idx) => {
            const active = selectedChannels.includes(col.name);
            return (
              <button
                key={col.name}
                type="button"
                onClick={() => onToggleChannel(col.name)}
                aria-pressed={active}
                onDoubleClick={() => onMeasureChannel(col.name)}
                title={t.chipTip}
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

          {matchingPinned.map((pin) => (
            <button
              key={pin.id}
              type="button"
              onClick={() => onUnpinTrace(pin.id)}
              title={t.pinnedTip}
              className="rounded border border-dashed border-amber-500/60 bg-amber-500/10 px-2 py-0.5 font-mono text-[11px] text-amber-200 hover:bg-rose-500/20"
            >
              📌 {pin.label} ×
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5 font-mono text-[11px] text-slate-400">
          {waves && waves.analysisType !== "op" && (
            <>
              {!isAc && (
                <button
                  type="button"
                  data-testid="waveform-split-toggle"
                  onClick={() => setSplitPane((v) => !v)}
                  className={`rounded border px-1.5 py-0.5 ${
                    splitPane
                      ? "border-sky-400 bg-sky-500/20 text-sky-200"
                      : "border-slate-700 hover:border-slate-500"
                  }`}
                >
                  {splitPane ? t.splitMode : t.overlayMode}
                </button>
              )}
              {onZoomWindow && isZoomed && (
                <button
                  type="button"
                  onClick={() => onZoomWindow(undefined, undefined)}
                  className="rounded border border-emerald-500/60 bg-emerald-500/15 px-1.5 py-0.5 text-emerald-300"
                >
                  {t.zoomFit}
                </button>
              )}
              <button
                type="button"
                data-testid="waveform-pin-btn"
                onClick={onPinActiveTraces}
                className="rounded border border-slate-700 px-1.5 py-0.5 hover:border-amber-400 hover:text-amber-300"
              >
                {t.pinAb}
              </button>
              <button
                type="button"
                onClick={() => setActiveCursor((c) => (c === 1 ? 2 : 1))}
                className="rounded border border-slate-700 px-1.5 py-0.5 hover:border-slate-500"
              >
                X{activeCursor}
              </button>
              <span>
                ΔX={formatEng(dx, waves.xUnit)}
                {waves.analysisType === "tran" && dx > 0 ? ` (${formatEng(1 / dx, "Hz")})` : ""}
              </span>
            </>
          )}
          {onPopOut && !isPopOut && (
            <button
              type="button"
              onClick={onPopOut}
              className="rounded border border-slate-700 px-1.5 py-0.5 text-sky-300 hover:border-sky-400"
            >
              {t.popOut}
            </button>
          )}
        </div>
      </div>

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
            onMouseDown={(e) => {
              if (e.button !== 0) return;
              const f = clientXToFrac(e.currentTarget, e.clientX);
              zoomDragRef.current = { active: true, startPx: e.clientX, startFrac: f };
            }}
            onMouseMove={(e) => {
              if (!zoomDragRef.current.active) return;
              if (Math.abs(e.clientX - zoomDragRef.current.startPx) > 6) {
                const f = clientXToFrac(e.currentTarget, e.clientX);
                setZoomDrag({ startFrac: zoomDragRef.current.startFrac, endFrac: f });
              }
            }}
            onMouseUp={(e) => {
              if (!zoomDragRef.current.active) return;
              const startPx = zoomDragRef.current.startPx;
              const startF = zoomDragRef.current.startFrac;
              zoomDragRef.current.active = false;
              const endF = clientXToFrac(e.currentTarget, e.clientX);
              setZoomDrag(null);

              if (Math.abs(e.clientX - startPx) > 8 && onZoomWindow) {
                const lo = Math.min(startF, endF);
                const hi = Math.max(startF, endF);
                if (hi - lo > 0.01) {
                  onZoomWindow(fracToX(lo), fracToX(hi));
                }
              } else {
                if (activeCursor === 1) setCursor1Frac(endF);
                else setCursor2Frac(endF);
              }
            }}
            onMouseLeave={() => {
              zoomDragRef.current.active = false;
              setZoomDrag(null);
            }}
          />
        </div>
      )}

      {measurement && (
        <div
          data-testid="waveform-metrics"
          className="flex flex-wrap items-center gap-3 rounded bg-slate-950 px-2 py-1 font-mono text-[11px] text-emerald-300"
        >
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
