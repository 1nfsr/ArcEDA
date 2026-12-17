import type { DocumentRevisionDto } from "../api/client.js";
import { type Locale, MESSAGES } from "../i18n.js";

interface RevisionHistoryModalProps {
  open: boolean;
  onClose: () => void;
  currentRevision: number;
  revisions: DocumentRevisionDto[];
  onRestore: (revision: number) => void;
  locale?: Locale;
}

export function RevisionHistoryModal({
  open,
  onClose,
  currentRevision,
  revisions,
  onRestore,
  locale = "zh",
}: RevisionHistoryModalProps) {
  if (!open) return null;
  const t = MESSAGES[locale];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50"
      onClick={onClose}
    >
      <div
        data-testid="revision-history-modal"
        className="flex max-h-[75vh] w-[540px] flex-col rounded-lg border border-slate-700 bg-slate-900 p-4 text-xs text-slate-100 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-sky-400">{t.revTitle(currentRevision)}</h2>
          <button
            type="button"
            data-testid="revision-history-close"
            onClick={onClose}
            className="rounded border border-slate-700 px-2 py-0.5 text-slate-300 hover:border-slate-500"
          >
            {t.close}
          </button>
        </div>

        <ul className="flex-1 space-y-1.5 overflow-y-auto">
          {revisions.map((rev) => (
            <li
              key={rev.id}
              className="flex items-center justify-between rounded border border-slate-800 bg-slate-950 px-3 py-2"
            >
              <div className="space-y-0.5">
                <div className="flex items-center gap-2">
                  <span className="font-mono font-semibold text-sky-300">r{rev.revision}</span>
                  <span
                    className={`rounded px-1.5 py-0.5 text-[10px] uppercase ${
                      rev.kind === "checkpoint"
                        ? "bg-emerald-500/20 text-emerald-300"
                        : "bg-slate-800 text-slate-400"
                    }`}
                  >
                    {rev.kind}
                  </span>
                  <span className="rounded bg-purple-500/15 px-1.5 py-0.5 font-mono text-[10px] text-purple-300">
                    {rev.source}
                  </span>
                  <span className="text-slate-200">{rev.message || t.noMessage}</span>
                </div>
                <div className="font-mono text-[10px] text-slate-500">
                  {rev.actorId} · {new Date(rev.createdAt).toLocaleString()}
                </div>
              </div>
              {rev.revision !== currentRevision && (
                <button
                  type="button"
                  onClick={() => onRestore(rev.revision)}
                  className="rounded border border-sky-500/60 bg-sky-500/15 px-2.5 py-1 text-sky-200 hover:bg-sky-500/30"
                >
                  {t.restore}
                </button>
              )}
            </li>
          ))}
          {revisions.length === 0 && (
            <li className="py-6 text-center text-slate-500">{t.noRevisions}</li>
          )}
        </ul>
      </div>
    </div>
  );
}
