import { useState, useRef } from "react";
import {
  previewFiles,
  pcbRules,
  pcbDrc,
  padRadius,
  footprintOptions,
  pcbView,
  type Layout,
  type Layer,
  type PcbSource,
} from "@arceda/core";

import { apiClient, type BoardContent } from "../api/client.js";

interface Props {
  source: PcbSource;
  id: string;
  project: string;
  revision: number;
  ready: boolean;
  zh: boolean;
}

export function Pcb({ source, id, project, revision, ready, zh }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const legacyKey = "arceda:pcb:1:" + JSON.stringify([id, source.signature]);
  const key = "arceda:pcb:2:" + JSON.stringify([project, id, source.signature]);
  const [saved, setSaved] = useState<{ layout: Layout; raw: string | null; base: number }>();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [legacy, setLegacy] = useState<string | null>(null);
  const [backup, setBackup] = useState<string | null>(null);
  const [changed, setChanged] = useState(false);
  const boardId = "pcb_" + id;
  async function openBoard() {
    cancel();
    setBusy(true);
    setNotice("");
    setSaved(undefined);
    setBackup(null);
    setChanged(false);
    dialog.current?.showModal();
    try {
      const remote = await apiClient.getDocument(boardId).catch((err: unknown) => {
        if (String(err).startsWith("Error: HTTP 404:")) return null;
        throw err;
      });
      const base = remote?.revision ?? 0;
      let layout = source.initial;
      if (remote) {
        const data = remote.content;
        if (
          remote.projectId !== project ||
          remote.kind !== "pcb" ||
          data.kind !== "pcb" ||
          data.schematicId !== id ||
          data.schemaVersion !== 1
        )
          throw Error();
        if (data.signature !== source.signature) {
          setChanged(true);
        } else {
          if (data.width !== source.width || data.height !== source.height) throw Error();
          pcbView(source, data);
          layout = { positions: data.positions, traces: data.traces, vias: data.vias ?? [] };
        }
      }
      setLegacy(localStorage.getItem(legacyKey));
      const raw = localStorage.getItem(key);
      if (raw !== null) {
        setBackup(raw);
        const draft = JSON.parse(raw);
        pcbView(source, draft.layout);
        if (draft.base === base) {
          layout = draft.layout;
          setBackup(null);
        } else {
          setNotice(
            zh
              ? "版本冲突，显示项目版本。旧草稿保留，请下载后再编辑。"
              : "Conflict. Showing project version. Download the older draft before editing.",
          );
        }
      }
      setSaved({ layout, raw, base });
    } catch {
      setNotice(
        zh ? "读取项目或草稿失败，禁止覆盖。" : "Cannot read project or draft. Overwrite disabled.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function saveBoard() {
    if (!saved || busy || !ready) return;
    setBusy(true);
    setNotice("");
    try {
      const current = await apiClient.getDocument(id);
      if (current.projectId !== project || current.revision !== revision) {
        setNotice(
          zh
            ? "原理图版本已变化，请刷新。草稿保留。"
            : "Schematic changed. Refresh. Draft retained.",
        );
        return;
      }
      const data: BoardContent = {
        kind: "pcb",
        schemaVersion: 1,
        schematicId: id,
        signature: source.signature,
        width: source.width,
        height: source.height,
        positions: layout.positions,
        traces: layout.traces,
        vias: layout.vias ?? [],
      };
      const result = saved.base
        ? await apiClient.saveDocument(boardId, saved.base, data, "checkpoint", "PCB")
        : await apiClient.createDocument(project, "PCB", "pcb", data);
      if (localStorage.getItem(key) === saved.raw) localStorage.removeItem(key);
      setSaved({ layout, base: result.revision, raw: null });
      setChanged(false);
      setNotice(zh ? "项目已保存" : "Saved to project");
    } catch (err) {
      setNotice(
        String(err).includes("HTTP 409:")
          ? zh
            ? "版本冲突，草稿保留。请关闭重开查看项目版本。"
            : "Conflict. Draft retained. Reopen for project version."
          : zh
            ? "保存失败，草稿保留，请重试。"
            : "Save failed. Draft retained. Retry.",
      );
    } finally {
      setBusy(false);
    }
  }
  const [layer, setLayer] = useState<Layer>("F.Cu");
  const [solo, setSolo] = useState(false);
  const [part, setPart] = useState<number>();
  const [start, setStart] = useState<number>();
  const [error, setError] = useState("");
  const layout = saved?.layout ?? source.initial;
  const { pads, air } = pcbView(source, layout);
  const issues = pcbDrc(source, pads, layout.traces);
  const [showFiles, setShowFiles] = useState(false);
  const output =
    showFiles && saved && ready && !busy && !backup && !changed
      ? previewFiles(source, layout)
      : null;
  const [focus, setFocus] = useState<number>();
  const active = focus === undefined ? undefined : issues[focus];
  function cancel() {
    setFocus(undefined);
    setPart(undefined);
    setStart(undefined);
    setError("");
  }
  function commit(next: Layout) {
    if (!saved || busy || backup) return;
    cancel();
    try {
      pcbView(source, next);
    } catch {
      setError(
        zh
          ? "未修改。请检查板框、封装重叠，或选择同网且尚未连通的两个焊盘。"
          : "No change. Check bounds, overlap or choose two unconnected pads on one net.",
      );
      return;
    }
    try {
      if (localStorage.getItem(key) !== saved.raw) throw Error();
      const raw = JSON.stringify({ base: saved.base, layout: next });
      localStorage.setItem(key, raw);
      setNotice("");
      setSaved({ ...saved, layout: next, raw });
      return true;
    } catch {
      setError(
        zh
          ? "未应用更改。存储失败或其他窗口已修改，请重新打开。"
          : "Change rejected. Storage failed or another window edited this board. Reopen.",
      );
    }
  }
  return (
    <>
      <button
        data-pcb-document={id}
        className="rounded bg-teal-800 px-3 py-1 text-white"
        disabled={busy}
        onClick={() => void openBoard()}
      >
        PCB
      </button>
      <dialog
        ref={dialog}
        onCancel={(e) => {
          if (busy) e.preventDefault();
        }}
        className="m-auto w-[900px] rounded-xl border border-slate-600 bg-slate-900 p-5 text-sm text-slate-100 backdrop:bg-black/70"
        onKeyDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-4">
          <strong>
            PCB · {layer} · {source.width} × {source.height} mm
          </strong>
          <span data-testid="pcb-count">
            {zh ? "飞线" : "Airwires"} {air.length} · {zh ? "走线" : "Tracks"}{" "}
            {layout.traces.length}
          </span>
          <button
            disabled={!layout.traces.length}
            onClick={() => commit({ ...layout, traces: layout.traces.slice(0, -1) })}
          >
            {zh ? "撤回末条走线" : "Undo last track"}
          </button>
          <button disabled={busy} className="ml-auto" onClick={() => dialog.current?.close()}>
            {zh ? "关闭" : "Close"}
          </button>
        </div>
        <p className="my-2 text-amber-300">
          {zh
            ? "白框为预留区，点击位号选择封装 · 仅基础几何预检，不可制造。"
            : "Click reference for footprint · Basic geometry checks only. Do not fabricate."}
        </p>
        {busy && <p>{zh ? "同步中…" : "Syncing…"}</p>}
        {notice && <p role="alert">{notice}</p>}
        {backup && (
          <a
            download="pcb-draft.json"
            href={"data:application/json;charset=utf-8," + encodeURIComponent(backup)}
          >
            {zh ? "下载旧草稿" : "Download draft"}
          </a>
        )}
        {saved && (
          <fieldset disabled={busy} style={{ pointerEvents: busy ? "none" : "auto" }}>
            <details className="my-2 text-xs" onToggle={(e) => setShowFiles(e.currentTarget.open)}>
              <summary className="cursor-pointer">
                {zh
                  ? "下载当前布局预览 · Gerber / Excellon / BOM"
                  : "Download current layout preview · Gerber / Excellon / BOM"}
              </summary>
              <p>
                {zh
                  ? "仅供核对，非投产文件。mm，左下原点，向右向上，顶视，底铜不镜像。仅基础 DRC，无阻焊、丝印。"
                  : "Review only. mm, lower left, right/up, top view, bottom unmirrored. Basic DRC only. No mask or silk."}
              </p>
              {!output ? (
                zh ? (
                  "请先同步并解决版本变化"
                ) : (
                  "Sync and resolve version changes first"
                )
              ) : output.error ? (
                {
                  mapping: zh
                    ? "请为全部器件选择真实封装，不支持占位"
                    : "Map all footprints first. No placeholders.",
                  drc: zh
                    ? "请清除飞线、重孔与 DRC 问题"
                    : "Resolve airwires, duplicate drills and DRC issues",
                  bom: zh
                    ? "请检查位号、重复项、数值及公式前缀"
                    : "Check references, duplicates, values and formula prefixes",
                }[output.error]
              ) : (
                <>
                  {Object.entries(output.files).map(([name, data]) => (
                    <button
                      key={name}
                      type="button"
                      className="mr-3 underline"
                      onClick={() => {
                        const a = document.createElement("a");
                        a.download = name;
                        a.href = URL.createObjectURL(
                          new Blob([data], {
                            type: name.endsWith(".csv")
                              ? "text/csv;charset=utf-8"
                              : "application/octet-stream",
                          }),
                        );
                        a.click();
                        setTimeout(() => URL.revokeObjectURL(a.href), 30000);
                      }}
                    >
                      {name}
                    </button>
                  ))}
                  {!output.files["preview-PTH.drl"] && (zh ? "无钻孔" : "No holes")}
                </>
              )}
            </details>
            {changed && (
              <p role="alert">
                {zh
                  ? "网络或封装已变化，旧板未套用。保存将创建新检查点，旧板保留在历史中。"
                  : "Connectivity or footprints changed. Saving starts a new board and keeps prior checkpoints."}
              </p>
            )}
            <div className="flex gap-4 text-teal-200">
              <span>
                PCB r{saved.base} ·{" "}
                {saved.raw && !backup
                  ? zh
                    ? "本地草稿未上传"
                    : "Local edits pending"
                  : saved.base && !changed
                    ? zh
                      ? "项目版本"
                      : "Project version"
                    : zh
                      ? "新板未保存"
                      : "New board"}
              </span>
              {!ready && <span>{zh ? "请先保存原理图" : "Save schematic first"}</span>}
              <button disabled={!ready || !!backup} onClick={() => void saveBoard()}>
                {zh ? "保存 PCB 到项目" : "Save PCB to project"}
              </button>
              {backup && (
                <button
                  onClick={() => {
                    if (
                      window.confirm(
                        zh
                          ? "确认已备份并放弃冲突草稿？"
                          : "Discard conflicting draft after backup?",
                      ) &&
                      localStorage.getItem(key) === backup
                    ) {
                      localStorage.removeItem(key);
                      void openBoard();
                    }
                  }}
                >
                  {zh ? "放弃冲突草稿" : "Discard conflicting draft"}
                </button>
              )}
              {legacy && !backup && (
                <button
                  onClick={() => {
                    try {
                      if (
                        !saved.raw ||
                        window.confirm(zh ? "替换当前草稿？" : "Replace current draft?")
                      )
                        commit(JSON.parse(legacy));
                    } catch {
                      setError(zh ? "旧草图损坏，已保留" : "Invalid legacy draft retained");
                    }
                  }}
                >
                  {zh ? "导入旧本地草图（保留原件）" : "Import legacy draft (keep original)"}
                </button>
              )}
            </div>
            <div className="flex gap-4">
              {(["F.Cu", "B.Cu"] as const).map((l) => (
                <button
                  key={l}
                  aria-pressed={layer === l}
                  style={{ color: l === "F.Cu" ? "#ff9977" : "#80bfff" }}
                  onClick={() => {
                    cancel();
                    setLayer(l);
                  }}
                >
                  {l}
                </button>
              ))}
              <label>
                <input type="checkbox" checked={solo} onChange={(e) => setSolo(e.target.checked)} />
                {zh ? "仅当前铜层" : "Active copper only"}
              </label>
              {zh ? "过孔" : "Vias"} {layout.vias?.length ?? 0}
              <button
                disabled={
                  !layout.vias?.length ||
                  layout.traces.some(([a, b]) => a === pads.length - 1 || b === pads.length - 1)
                }
                onClick={() => commit({ ...layout, vias: layout.vias!.slice(0, -1) })}
              >
                {zh ? "删除末个孤立过孔" : "Remove last unused via"}
              </button>
            </div>
            {part !== undefined && (
              <label>
                {source.footprints[part]!.ref} · {zh ? "封装预览" : "Footprint preview"}
                <select
                  className="bg-slate-800"
                  data-testid="package"
                  value={layout.positions[part]!.footprint ?? ""}
                  onChange={(e) => {
                    const footprint = e.target.value;
                    commit({
                      ...layout,
                      positions: layout.positions.map((v, i) =>
                        i !== part ? v : footprint ? { ...v, footprint } : { x: v.x, y: v.y },
                      ),
                    });
                    setPart(part);
                  }}
                >
                  <option value="">{zh ? "占位" : "Placeholder"}</option>
                  {footprintOptions(source.footprints[part]!).map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.id} · {o.drill ? "THT Ø" + o.drill : "SMD"} · P{o.pitch} · {o.w}×{o.h} mm
                    </option>
                  ))}
                </select>
                {pads
                  .filter((p) => p.part === part)
                  .map((p) => (
                    <span key={p.pin}>
                      {" "}
                      · {p.label} → {p.pin} ({p.name})
                    </span>
                  ))}
              </label>
            )}
            <div className="my-2 flex gap-4 text-cyan-200">
              {error ||
                (part !== undefined
                  ? source.footprints[part]!.ref +
                    (zh ? " · 点击板内空白处放置" : " · Click empty space to place")
                  : start !== undefined
                    ? pads[start]!.label +
                      " · " +
                      pads[start]!.name +
                      (zh
                        ? " · 点击同网焊盘，或点空白处放过孔换层"
                        : " · Choose matching pad or click blank board for via and layer change")
                    : zh
                      ? "点击封装外框或位号移动，依次点击同网焊盘，或点空白处放过孔换层布线。"
                      : "Click a body to move it or two pads on one net to route.")}
              <button disabled={busy} className="ml-auto" onClick={cancel}>
                {zh ? "取消选择" : "Deselect"}
              </button>
            </div>
            <svg
              className="w-full max-h-[60vh]"
              viewBox={`-1 -1 ${source.width + 2} ${source.height + 2}`}
            >
              <rect
                data-testid="outline"
                width={source.width}
                height={source.height}
                fill="#083831"
                stroke="#eab964"
                strokeWidth=".35"
                onClick={(e) => {
                  const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(
                    e.currentTarget.getScreenCTM()!.inverse(),
                  );
                  if (start !== undefined) {
                    const i = pads.length;
                    if (
                      commit({
                        ...layout,
                        vias: [
                          ...(layout.vias ?? []),
                          { x: p.x, y: p.y, group: pads[start]!.group },
                        ],
                        traces: [...layout.traces, [start, i, layer]],
                      })
                    ) {
                      setLayer(layer === "F.Cu" ? "B.Cu" : "F.Cu");
                      setStart(i);
                    }
                    return;
                  }
                  if (part === undefined) return;
                  commit({
                    ...layout,
                    positions: layout.positions.map((v, i) =>
                      i === part ? { ...v, x: Math.round(p.x), y: Math.round(p.y) } : v,
                    ),
                  });
                }}
              />
              {source.footprints.map((f, i) => (
                <g
                  key={f.id}
                  data-testid="footprint"
                  className="cursor-pointer"
                  transform={`translate(${layout.positions[i]!.x} ${layout.positions[i]!.y})`}
                  onClick={() => {
                    cancel();
                    setPart(i);
                  }}
                >
                  <rect
                    x={-f.width / 2}
                    y="-5.5"
                    width={f.width}
                    height="11"
                    fill={part === i ? "#0e7490" : "#104941"}
                    stroke="white"
                    strokeWidth=".15"
                  />
                  <text
                    textAnchor="middle"
                    fill="white"
                    y={layout.positions[i]!.footprint ? -2 : -1.5}
                    fontSize="2.5"
                  >
                    {f.ref}
                  </text>
                  <text textAnchor="middle" fill="white" x="0" y="4.8" fontSize="1.3">
                    {layout.positions[i]!.footprint ?? (zh ? "占位" : "Placeholder")}
                  </text>
                </g>
              ))}
              {[air, layout.traces].map((lines, k) =>
                lines.map(([a, b, l = "F.Cu"], index) =>
                  k && solo && l !== layer ? null : (
                    <line
                      data-layer={k ? l : undefined}
                      opacity={k && l !== layer ? 0.55 : 1}
                      pointerEvents="none"
                      key={k + "-" + a + "-" + b}
                      x1={pads[a]!.x}
                      y1={pads[a]!.y}
                      x2={pads[b]!.x}
                      y2={pads[b]!.y}
                      stroke={
                        k && active?.tracks.includes(index)
                          ? "#ff3088"
                          : k
                            ? l === "F.Cu"
                              ? "#ff7755"
                              : "#529aff"
                            : "#67e8f9"
                      }
                      strokeLinecap={k ? "round" : undefined}
                      strokeWidth={k ? pcbRules.width : 0.22}
                      strokeDasharray={k ? undefined : "1 .6"}
                    />
                  ),
                ),
              )}
              {pads.map((p, i) =>
                solo && layer === "B.Cu" && !p.land?.drill ? null : (
                  <g
                    key={i}
                    data-net={p.group}
                    aria-label={p.label}
                    className="cursor-pointer"
                    onClick={() => {
                      if (layer === "B.Cu" && !p.land?.drill) {
                        setError(
                          zh ? "底层仅连接通孔或过孔" : "Bottom requires through-hole or via",
                        );
                        return;
                      }
                      if (start === undefined) {
                        cancel();
                        setStart(i);
                      } else commit({ ...layout, traces: [...layout.traces, [start, i, layer]] });
                    }}
                  >
                    <title>
                      {p.label} · {p.blocked ? "NC" : p.name}
                    </title>
                    <rect
                      x={p.x - (p.land?.w ?? 3.8) / 2}
                      y={p.y - (p.land?.h ?? 3.8) / 2}
                      width={p.land?.w ?? 3.8}
                      height={p.land?.h ?? 3.8}
                      rx={padRadius(p.land)}

                      fill={
                        p.blocked
                          ? "gray"
                          : start === i
                            ? "white"
                            : start !== undefined && pads[start]!.group === p.group
                              ? "cyan"
                              : "#f5bf63"
                      }
                    />
                    {!!p.land?.drill && (
                      <circle cx={p.x} cy={p.y} r={p.land.drill / 2} fill="#104941" />
                    )}
                    <text
                      x={p.x}
                      y={p.y + (p.land ? 2 : 0.7)}
                      fill={p.land ? "white" : "black"}
                      fontSize={p.land ? 1.2 : 2}
                      textAnchor="middle"
                    >
                      {p.pin}
                    </text>
                  </g>
                ),
              )}
              {active &&
                Array.from(new Set(active.pads)).map((i) => (
                  <circle
                    key={i}
                    data-testid="drc-marker"
                    pointerEvents="none"
                    cx={pads[i]!.x}
                    cy={pads[i]!.y}
                    r="2.3"
                    stroke="#ff3088"
                    strokeWidth=".36"
                    fill="none"
                  />
                ))}
            </svg>
            <div className="text-xs">
              DRC ({issues.length}) ·{" "}
              {zh ? "线宽 / 净距 / 板边，非制造验收" : "Width / clearance / edge, preview only"} ·{" "}
              {pcbRules.width} / {pcbRules.clearance} / {pcbRules.edge} mm
              <div className="max-h-24 overflow-auto">
                {issues.map((issue, i) => (
                  <button
                    key={i}
                    type="button"
                    data-testid="drc-issue"
                    aria-pressed={focus === i}
                    className="block hover:underline"
                    onClick={() => {
                      cancel();
                      setSolo(false);
                      setFocus(i);
                    }}
                  >
                    {zh
                      ? {
                          short: "异网短路",
                          clearance: "净距不足",
                          edge: "板边违规",
                          unknown: "网络未知，需复核",
                          placeholder: "占位，未检查焊盘",
                        }[issue.kind]
                      : issue.kind}{" "}
                    · {issue.label} {issue.gap !== undefined && issue.gap.toFixed(4) + " mm"}
                  </button>
                ))}
              </div>
            </div>
          </fieldset>
        )}
      </dialog>
    </>
  );
}
