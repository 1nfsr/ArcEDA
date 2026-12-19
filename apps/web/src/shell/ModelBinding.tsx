import { useState } from "react";
import type { LibraryItemDto } from "../api/client.js";

export function ModelBinding({
  items,
  pins,
  initial,
  zh,
  save,
}: {
  items: LibraryItemDto[];
  pins: { number: string; name?: string | null }[];
  initial?: { modelRef?: string | null; pinOrder?: string[] | null } | null;
  zh: boolean;
  save: (binding: { modelRef: string; pinOrder: string[] } | null) => void;
}) {
  const [name, setName] = useState(initial?.modelRef ?? "");
  const [order, setOrder] = useState(initial?.pinOrder ?? []);
  const models = items.filter((item) => item.kind === "model");
  const matches = models.filter((item) => item.name === name);
  const terminals = (matches[0]?.data as { terminals?: string[] } | undefined)?.terminals ?? [];
  const valid =
    matches.length === 1 &&
    terminals.length > 0 &&
    order.length === terminals.length &&
    new Set(order).size === order.length &&
    order.every((n) => pins.some((p) => p.number === n));
  return (
    <fieldset className="space-y-1 border-t border-slate-700 pt-2">
      <legend>{zh ? "SPICE 模型与引脚" : "SPICE model and pins"}</legend>
      <select
        className="w-full bg-slate-900"
        aria-label="SPICE model"
        value={name}
        onChange={(e) => {
          setName(e.target.value);
          setOrder([]);
        }}
      >
        <option value="">{zh ? "符号默认值" : "Symbol defaults"}</option>
        {name && !matches.length && <option>{name}</option>}
        {models.map((m) => (
          <option key={m.id}>{m.name}</option>
        ))}
      </select>
      {terminals.map((t, i) => (
        <label key={i} className="flex justify-between">
          {i + 1}. {t} →
          <select
            className="bg-slate-900"
            aria-label={`SPICE pin ${i + 1}`}
            value={order[i] ?? ""}
            onChange={(e) =>
              setOrder(terminals.map((_, j) => (j === i ? e.target.value : (order[j] ?? ""))))
            }
          >
            <option value="">—</option>
            {pins.map((p) => (
              <option key={p.number} value={p.number}>
                {p.number} {p.name}
              </option>
            ))}
          </select>
        </label>
      ))}
      {name && !valid && (
        <div role="alert" className="text-amber-300">
          {!terminals.length || matches.length !== 1
            ? zh
              ? "模型缺失、重名或不支持"
              : "Missing, ambiguous or unsupported model"
            : zh
              ? "请为每个端子选择不同的引脚"
              : "Choose a distinct pin for each terminal"}
        </div>
      )}
      <button
        type="button"
        className="rounded bg-sky-800 px-2 py-1 disabled:opacity-40"
        disabled={name ? !valid : !initial}
        onClick={() => save(name ? { modelRef: name, pinOrder: order } : null)}
      >
        {zh ? "应用绑定" : "Apply binding"}
      </button>
    </fieldset>
  );
}
