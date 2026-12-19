import { useEffect, useState } from "react";
import type { MeasureResultDto, SimulationJobDto, WavesResponseDto } from "../api/client.js";
import { loadLocale, MESSAGES } from "../i18n.js";
import { type PinnedTrace, WaveformViewer } from "../plugins/waveform-basic/WaveformViewer.js";

export interface WaveformSyncMessage {
  type: "sync" | "toggle_channel" | "request_sync";
  job?: SimulationJobDto | null;
  waves?: WavesResponseDto | null;
  selectedChannels?: string[];
  measurement?: MeasureResultDto | null;
  pinnedTraces?: PinnedTrace[];
  channel?: string;
}

export const WAVEFORM_CHANNEL_NAME = "arceda-waveform-sync";

export function PopoutWaveformWindow() {
  const [job, setJob] = useState<SimulationJobDto | null>(null);
  const [waves, setWaves] = useState<WavesResponseDto | null>(null);
  const [selectedChannels, setSelectedChannels] = useState<string[]>([]);
  const [measurement, setMeasurement] = useState<MeasureResultDto | null>(null);
  const [pinnedTraces, setPinnedTraces] = useState<PinnedTrace[]>([]);

  useEffect(() => {
    const bc = new BroadcastChannel(
      new URLSearchParams(location.search).get("channel") ?? WAVEFORM_CHANNEL_NAME,
    );
    bc.onmessage = (ev: MessageEvent<WaveformSyncMessage>) => {
      if (ev.data.type === "sync") {
        setJob(ev.data.job ?? null);
        setWaves(ev.data.waves ?? null);
        setSelectedChannels(ev.data.selectedChannels ?? []);
        setMeasurement(ev.data.measurement ?? null);
        setPinnedTraces(ev.data.pinnedTraces ?? []);
      }
    };
    bc.postMessage({ type: "request_sync" } satisfies WaveformSyncMessage);
    return () => bc.close();
  }, []);

  const relayToggle = (ch: string) => {
    const bc = new BroadcastChannel(
      new URLSearchParams(location.search).get("channel") ?? WAVEFORM_CHANNEL_NAME,
    );
    bc.postMessage({ type: "toggle_channel", channel: ch } satisfies WaveformSyncMessage);
    bc.close();
  };

  const locale = loadLocale();
  const t = MESSAGES[locale];

  return (
    <div className="flex h-screen w-screen flex-col bg-slate-950 text-slate-100">
      <header className="flex h-9 items-center justify-between border-b border-slate-800 bg-slate-900 px-3 text-xs">
        <span className="font-semibold text-sky-400">{t.wavePopoutTitle}</span>
        <span className="font-mono text-[11px] text-slate-400">
          {job ? `${job.id} · ${job.engineVersion}` : t.waveSyncedVia}
        </span>
      </header>
      <div className="min-h-0 flex-1">
        <WaveformViewer
          job={job}
          waves={waves}
          selectedChannels={selectedChannels}
          onToggleChannel={relayToggle}
          measurement={measurement}
          onMeasureChannel={relayToggle}
          pinnedTraces={pinnedTraces}
          onPinActiveTraces={() => undefined}
          onUnpinTrace={() => undefined}
          locale={locale}
          isPopOut
        />
      </div>
    </div>
  );
}
