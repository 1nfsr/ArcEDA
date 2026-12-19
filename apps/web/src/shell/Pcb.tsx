import { useState, useRef } from "react";
import { pcbView, type Layout, type PcbSource } from "@arceda/core";

function restore(key: string, source: PcbSource) {
  try {
    const raw = localStorage.getItem(key);
    const layout: Layout = raw === null ? source.initial : JSON.parse(raw);
    pcbView(source, layout);
    return { layout, raw };
  } catch {
    return null;
  }
}

export function Pcb({ source, id, zh }: { source: PcbSource; id: string; zh: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const key = "arceda:pcb:1:" + JSON.stringify([id, source.signature]);
  const [saved, setSaved] = useState(() => restore(key, source));
  const [part, setPart] = useState<number>();
  const [start, setStart] = useState<number>();
  const [error, setError] = useState("");
  const layout = saved?.layout ?? source.initial;
  const { pads, air } = pcbView(source, layout);
  function cancel() {
    setPart(undefined);
    setStart(undefined);
    setError("");
  }
  function commit(next: Layout) {
    if (!saved) return;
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
      const raw = JSON.stringify(next);
      localStorage.setItem(key, raw);
      setSaved({ layout: next, raw });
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
        onClick={() => {
          cancel();
          setSaved(restore(key, source));
          dialog.current?.showModal();
        }}
      >
        PCB
      </button>
      <dialog
        ref={dialog}
        className="m-auto w-[900px] rounded-xl border border-slate-600 bg-slate-900 p-5 text-sm text-slate-100 backdrop:bg-black/70"
        onKeyDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-4">
          <strong>
            PCB · F.Cu · {source.width} × {source.height} mm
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
          <button className="ml-auto" onClick={() => dialog.current?.close()}>
            {zh ? "关闭" : "Close"}
          </button>
        </div>
        <p className="my-2 text-amber-300">
          {zh
            ? "占位封装 · 仅逻辑连线，未检查交叉、间距或短路，不可制造。"
            : "Placeholder footprints · Logical connections only. No crossing, clearance or short checks. Do not fabricate."}
        </p>
        {!saved ? (
          <p role="alert">
            {zh
              ? "无法读取本地布局，已禁止覆盖。"
              : "Cannot read local layout. Overwrite disabled."}
          </p>
        ) : (
          <>
            <p>
              {zh
                ? "按文档与连接版本自动保存在本浏览器。原理图变化可能打开独立布局。"
                : "Autosaved in this browser per document and connectivity version. Schematic changes may open a separate layout."}
            </p>
            <div className="my-2 flex gap-4 text-cyan-200">
              {error ||
                (part !== undefined
                  ? source.footprints[part]!.ref +
                    (zh ? " · 点击板内空白处放置" : " · Click empty space to place")
                  : start !== undefined
                    ? pads[start]!.label +
                      " · " +
                      pads[start]!.name +
                      (zh ? " · 点击同网焊盘" : " · Choose matching pad")
                    : zh
                      ? "点击封装外框或位号移动，依次点击同网焊盘布线。"
                      : "Click a body to move it or two pads on one net to route.")}
              <button className="ml-auto" onClick={cancel}>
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
                  if (part === undefined) return;
                  const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(
                    e.currentTarget.getScreenCTM()!.inverse(),
                  );
                  commit({
                    ...layout,
                    positions: layout.positions.map((v, i) =>
                      i === part ? { x: Math.round(p.x), y: Math.round(p.y) } : v,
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
                  <text textAnchor="middle" fill="white" y="-1.5" fontSize="3">
                    {f.ref}
                  </text>
                </g>
              ))}
              {[air, layout.traces].map((lines, k) =>
                lines.map(([a, b]) => (
                  <line
                    pointerEvents="none"
                    key={k + "-" + a + "-" + b}
                    x1={pads[a]!.x}
                    y1={pads[a]!.y}
                    x2={pads[b]!.x}
                    y2={pads[b]!.y}
                    stroke={k ? "#ff7755" : "#67e8f9"}
                    strokeWidth={k ? 0.65 : 0.22}
                    strokeDasharray={k ? undefined : "1 .6"}
                  />
                )),
              )}
              {pads.map((p, i) => (
                <g
                  key={i}
                  data-net={p.group}
                  aria-label={p.label}
                  className="cursor-pointer"
                  onClick={() => {
                    if (start === undefined) {
                      cancel();
                      setStart(i);
                    } else commit({ ...layout, traces: [...layout.traces, [start, i]] });
                  }}
                >
                  <title>
                    {p.label} · {p.blocked ? "NC" : p.name}
                  </title>
                  <circle
                    cx={p.x}
                    cy={p.y}
                    r="1.9"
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
                  <text x={p.x} y={p.y + 0.7} fontSize="2" textAnchor="middle">
                    {p.pin}
                  </text>
                </g>
              ))}
            </svg>
          </>
        )}
      </dialog>
    </>
  );
}
