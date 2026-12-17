import { useState } from "react";
import {
  resolveShortcutMap,
  SHORTCUT_ACTION_LABELS,
  type ShortcutAction,
  type ShortcutOverrides,
  type ShortcutPresetId,
} from "../editor-core/shortcuts.js";
import { type Locale, MESSAGES } from "../i18n.js";

const ACTION_LABELS_ZH: Record<ShortcutAction, string> = {
  select: "选择 / 搬移",
  drag: "橡胶筋正交拖动",
  wire: "绘制正交导线",
  netLabel: "放置网络标签",
  probe: "交叉探测",
  rotate: "顺时针旋转 90°",
  mirrorX: "水平镜像 (X)",
  mirrorY: "垂直镜像 (Y)",
};

interface KeybindingsModalProps {
  open: boolean;
  onClose: () => void;
  preset: ShortcutPresetId;
  overrides: ShortcutOverrides;
  onSave: (next: ShortcutOverrides) => void;
  locale?: Locale;
}

const ACTIONS = Object.keys(SHORTCUT_ACTION_LABELS) as ShortcutAction[];

export function KeybindingsModal({
  open,
  onClose,
  preset,
  overrides,
  onSave,
  locale = "zh",
}: KeybindingsModalProps) {
  const [capturing, setCapturing] = useState<ShortcutAction | null>(null);
  if (!open) return null;

  const t = MESSAGES[locale];
  const effective = resolveShortcutMap(preset, overrides);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50"
      onClick={onClose}
    >
      <div
        className="w-[420px] rounded-lg border border-slate-700 bg-slate-900 p-4 text-xs text-slate-100 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (!capturing) return;
          e.preventDefault();
          if (e.key === "Escape") {
            setCapturing(null);
            return;
          }
          const key = e.key.toLowerCase();
          onSave({ ...overrides, [capturing]: key });
          setCapturing(null);
        }}
      >
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-sky-400">{t.keysTitle}</h2>
          <button
            type="button"
            onClick={() => onSave({})}
            className="rounded border border-slate-700 px-2 py-0.5 text-[11px] text-slate-300 hover:border-amber-400"
          >
            {t.resetPreset}
          </button>
        </div>

        <ul className="space-y-1.5">
          {ACTIONS.map((action) => (
            <li
              key={action}
              className="flex items-center justify-between rounded border border-slate-800 bg-slate-950 px-3 py-1.5"
            >
              <span>{locale === "zh" ? ACTION_LABELS_ZH[action] : SHORTCUT_ACTION_LABELS[action]}</span>
              <button
                type="button"
                onClick={() => setCapturing(action)}
                className={`min-w-16 rounded border px-2 py-0.5 font-mono uppercase ${
                  capturing === action
                    ? "border-amber-400 bg-amber-500/20 text-amber-200"
                    : "border-slate-700 bg-slate-900 text-sky-300 hover:border-sky-500"
                }`}
              >
                {capturing === action ? t.pressKey : effective[action]}
              </button>
            </li>
          ))}
        </ul>

        <div className="mt-4 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="rounded bg-sky-600 px-3 py-1 font-medium text-white hover:bg-sky-500"
          >
            {t.done}
          </button>
        </div>
      </div>
    </div>
  );
}
