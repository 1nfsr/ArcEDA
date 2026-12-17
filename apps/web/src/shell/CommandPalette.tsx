import { useMemo, useState } from "react";
import { type Locale, MESSAGES } from "../i18n.js";

export interface PaletteCommand {
  id: string;
  title: string;
  shortcut?: string;
  category: string;
  run: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  commands: PaletteCommand[];
  locale?: Locale;
}

export function CommandPalette({ open, onClose, commands, locale = "zh" }: CommandPaletteProps) {
  const [query, setQuery] = useState("");
  const t = MESSAGES[locale];

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return commands;
    return commands.filter(
      (c) =>
        c.title.toLowerCase().includes(q) ||
        c.category.toLowerCase().includes(q) ||
        (c.shortcut?.toLowerCase().includes(q) ?? false),
    );
  }, [commands, query]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 pt-20"
      onClick={onClose}
    >
      <div
        className="w-[480px] overflow-hidden rounded-lg border border-slate-700 bg-slate-900 text-slate-100 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <input
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") onClose();
            if (e.key === "Enter" && filtered[0]) {
              filtered[0].run();
              setQuery("");
              onClose();
            }
          }}
          placeholder={t.palettePlaceholder}
          className="w-full border-b border-slate-800 bg-slate-950 px-4 py-3 text-sm text-slate-100 outline-none"
        />
        <ul className="max-h-72 overflow-y-auto py-1 text-xs">
          {filtered.map((cmd) => (
            <li key={cmd.id}>
              <button
                type="button"
                onClick={() => {
                  cmd.run();
                  setQuery("");
                  onClose();
                }}
                className="flex w-full items-center justify-between px-4 py-2 text-left hover:bg-sky-600/25"
              >
                <div>
                  <span className="mr-2 rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-400">
                    {cmd.category}
                  </span>
                  <span>{cmd.title}</span>
                </div>
                {cmd.shortcut && (
                  <kbd className="rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
                    {cmd.shortcut}
                  </kbd>
                )}
              </button>
            </li>
          ))}
          {filtered.length === 0 && (
            <li className="px-4 py-4 text-center text-slate-500">{t.paletteEmpty}</li>
          )}
        </ul>
      </div>
    </div>
  );
}
