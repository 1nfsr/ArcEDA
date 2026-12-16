import { useEffect, useMemo, useRef, useState } from "react";
import { resolveConnectivity } from "@arceda/core";
import type { Point } from "@arceda/schema";
import { apiClient, type DocumentDto, type PluginDto, type ProjectDto } from "../api/client.js";
import { snapToGridMm } from "../editor-core/camera.js";
import { DualLayerCanvasRenderer } from "../editor-core/renderer.js";

export function Workbench() {
  const [projects, setProjects] = useState<ProjectDto[]>([]);
  const [activeProject, setActiveProject] = useState<ProjectDto | null>(null);
  const [documents, setDocuments] = useState<DocumentDto[]>([]);
  const [activeDoc, setActiveDoc] = useState<DocumentDto | null>(null);
  const [plugins, setPlugins] = useState<PluginDto[]>([]);
  const [cursorMm, setCursorMm] = useState<Point>({ x: 0, y: 0 });
  const [unit, setUnit] = useState<"mm" | "mil">("mm");
  const [logs, setLogs] = useState<string[]>(["ArcEDA Phase 0 Workbench initialized."]);
  const [newProjectName, setNewProjectName] = useState("");
  const [newDocName, setNewDocName] = useState("");

  const containerRef = useRef<HTMLDivElement | null>(null);
  const staticCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<DualLayerCanvasRenderer | null>(null);
  const panStateRef = useRef<{ active: boolean; lastX: number; lastY: number }>({
    active: false,
    lastX: 0,
    lastY: 0,
  });

  const appendLog = (msg: string) => {
    setLogs((prev) => [`[${new Date().toLocaleTimeString()}] ${msg}`, ...prev].slice(0, 50));
  };

  useEffect(() => {
    void (async () => {
      try {
        const [prjs, pls] = await Promise.all([apiClient.listProjects(), apiClient.listPlugins()]);
        setProjects(prjs);
        setPlugins(pls);
        if (prjs[0]) {
          setActiveProject(prjs[0]);
        }
        appendLog(`Connected to API. Loaded ${prjs.length} project(s), ${pls.length} plugin(s).`);
      } catch (err) {
        appendLog(`Backend offline or unreachable: ${String(err)}`);
      }
    })();
  }, []);

  useEffect(() => {
    if (!activeProject) {
      setDocuments([]);
      setActiveDoc(null);
      return;
    }
    void (async () => {
      try {
        const docs = await apiClient.listDocuments(activeProject.id);
        setDocuments(docs);
        setActiveDoc(docs[0] ?? null);
      } catch (err) {
        appendLog(`Failed to load documents: ${String(err)}`);
      }
    })();
  }, [activeProject]);

  useEffect(() => {
    const staticCanvas = staticCanvasRef.current;
    const overlayCanvas = overlayCanvasRef.current;
    const container = containerRef.current;
    if (!staticCanvas || !overlayCanvas || !container) return;

    const renderer = new DualLayerCanvasRenderer(staticCanvas, overlayCanvas);
    rendererRef.current = renderer;

    const updateSize = () => {
      const rect = container.getBoundingClientRect();
      renderer.resize(rect.width, rect.height, window.devicePixelRatio || 1);
    };
    updateSize();

    const observer = new ResizeObserver(updateSize);
    observer.observe(container);
    return () => {
      observer.disconnect();
      renderer.dispose();
      rendererRef.current = null;
    };
  }, []);

  useEffect(() => {
    rendererRef.current?.setDocument(activeDoc?.content ?? null);
  }, [activeDoc]);

  const connectivity = useMemo(() => {
    if (!activeDoc || activeDoc.kind !== "schematic") return null;
    return resolveConnectivity(activeDoc.content);
  }, [activeDoc]);

  const handleCreateProject = async () => {
    const name = newProjectName.trim() || `Project ${projects.length + 1}`;
    try {
      const created = await apiClient.createProject(name);
      setProjects((prev) => [created, ...prev]);
      setActiveProject(created);
      setNewProjectName("");
      appendLog(`Created project "${created.name}" (${created.id}).`);
    } catch (err) {
      appendLog(`Create project failed: ${String(err)}`);
    }
  };

  const handleCreateDocument = async () => {
    if (!activeProject) return;
    const name = newDocName.trim() || `sheet_${documents.length + 1}`;
    try {
      const created = await apiClient.createDocument(activeProject.id, name, "schematic");
      setDocuments((prev) => [created, ...prev]);
      setActiveDoc(created);
      setNewDocName("");
      appendLog(`Created schematic "${created.name}" (r${created.revision}).`);
    } catch (err) {
      appendLog(`Create document failed: ${String(err)}`);
    }
  };

  const handleAddSampleWire = async () => {
    if (!activeDoc) return;
    const wireIdx = activeDoc.content.sheets[0].wires.length + 1;
    const y = wireIdx * 5.08;
    try {
      const updated = await apiClient.applyCommand(
        activeDoc.id,
        activeDoc.revision,
        {
          op: "add_wire",
          sheetId: activeDoc.content.sheets[0].id,
          wire: {
            id: `w-${Date.now()}`,
            points: [
              { x: 5.08, y },
              { x: 25.4, y },
            ],
          },
        },
        `Add wire #${wireIdx}`,
      );
      setActiveDoc(updated);
      setDocuments((prev) => prev.map((d) => (d.id === updated.id ? updated : d)));
      appendLog(`Applied add_wire command -> r${updated.revision}.`);
    } catch (err) {
      appendLog(`Command failed: ${String(err)}`);
    }
  };

  const formatCoord = (mm: number) =>
    unit === "mm" ? `${mm.toFixed(2)} mm` : `${(mm / 0.0254).toFixed(0)} mil`;

  return (
    <div className="flex h-screen w-screen flex-col bg-slate-950 text-slate-100">
      {/* Top Toolbar */}
      <header className="flex h-11 items-center justify-between border-b border-slate-800 bg-slate-900 px-3 text-xs">
        <div className="flex items-center gap-3">
          <span className="font-semibold tracking-wide text-sky-400">ArcEDA</span>
          <span className="rounded bg-slate-800 px-2 py-0.5 text-slate-400">Phase 0 Prototype</span>
          {activeDoc && (
            <button
              type="button"
              onClick={() => void handleAddSampleWire()}
              className="rounded bg-sky-600 px-2.5 py-1 font-medium text-white hover:bg-sky-500"
            >
              + Add Wire (Command)
            </button>
          )}
        </div>
        <div className="flex items-center gap-3 text-slate-400">
          <button
            type="button"
            onClick={() => setUnit((u) => (u === "mm" ? "mil" : "mm"))}
            className="rounded border border-slate-700 px-2 py-0.5 hover:border-slate-500 hover:text-slate-200"
          >
            Unit: {unit}
          </button>
          <span className="font-mono">
            X: {formatCoord(cursorMm.x)} | Y: {formatCoord(cursorMm.y)}
          </span>
        </div>
      </header>

      {/* Main 3-column body */}
      <div className="flex min-h-0 flex-1">
        {/* Left: Projects, Documents & Plugins */}
        <aside className="flex w-64 flex-col border-r border-slate-800 bg-slate-900/70 p-3 text-xs">
          <div className="mb-2 font-semibold uppercase tracking-wider text-slate-400">Projects</div>
          <div className="mb-2 flex gap-1">
            <input
              value={newProjectName}
              onChange={(e) => setNewProjectName(e.target.value)}
              placeholder="New project..."
              className="min-w-0 flex-1 rounded border border-slate-700 bg-slate-950 px-2 py-1 text-slate-100"
            />
            <button
              type="button"
              onClick={() => void handleCreateProject()}
              className="rounded bg-slate-800 px-2 py-1 hover:bg-slate-700"
            >
              +
            </button>
          </div>
          <ul className="mb-4 max-h-36 space-y-1 overflow-y-auto">
            {projects.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  onClick={() => setActiveProject(p)}
                  className={`w-full truncate rounded px-2 py-1 text-left ${
                    activeProject?.id === p.id
                      ? "bg-sky-500/20 text-sky-300"
                      : "hover:bg-slate-800"
                  }`}
                >
                  {p.name}
                </button>
              </li>
            ))}
          </ul>

          <div className="mb-2 font-semibold uppercase tracking-wider text-slate-400">
            Documents
          </div>
          {activeProject && (
            <div className="mb-2 flex gap-1">
              <input
                value={newDocName}
                onChange={(e) => setNewDocName(e.target.value)}
                placeholder="New schematic..."
                className="min-w-0 flex-1 rounded border border-slate-700 bg-slate-950 px-2 py-1 text-slate-100"
              />
              <button
                type="button"
                onClick={() => void handleCreateDocument()}
                className="rounded bg-slate-800 px-2 py-1 hover:bg-slate-700"
              >
                +
              </button>
            </div>
          )}
          <ul className="mb-4 flex-1 space-y-1 overflow-y-auto">
            {documents.map((d) => (
              <li key={d.id}>
                <button
                  type="button"
                  onClick={() => setActiveDoc(d)}
                  className={`w-full truncate rounded px-2 py-1 text-left ${
                    activeDoc?.id === d.id ? "bg-sky-500/20 text-sky-300" : "hover:bg-slate-800"
                  }`}
                >
                  {d.name} <span className="text-slate-500">r{d.revision}</span>
                </button>
              </li>
            ))}
          </ul>

          <div className="border-t border-slate-800 pt-2">
            <div className="mb-1 font-semibold uppercase tracking-wider text-slate-400">
              Plugins ({plugins.length})
            </div>
            <ul className="space-y-1">
              {plugins.map((pl) => (
                <li key={pl.id} className="flex items-center justify-between text-[11px]">
                  <span className="truncate font-mono text-slate-300">{pl.id}</span>
                  <span
                    className={
                      pl.status === "loaded" ? "text-emerald-400" : "text-rose-400"
                    }
                  >
                    {pl.status}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </aside>

        {/* Center: Dual-layer Canvas Viewport */}
        <main
          ref={containerRef}
          className="relative flex-1 cursor-crosshair overflow-hidden bg-slate-950"
          onWheel={(e) => {
            e.preventDefault();
            const renderer = rendererRef.current;
            const rect = containerRef.current?.getBoundingClientRect();
            if (!renderer || !rect) return;
            const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
            renderer.camera.zoomAtScreen(
              { x: e.clientX - rect.left, y: e.clientY - rect.top },
              factor,
            );
            renderer.invalidateStatic();
            renderer.invalidateOverlay();
          }}
          onMouseDown={(e) => {
            if (e.button === 0 || e.button === 1) {
              panStateRef.current = { active: true, lastX: e.clientX, lastY: e.clientY };
            }
          }}
          onMouseMove={(e) => {
            const renderer = rendererRef.current;
            const rect = containerRef.current?.getBoundingClientRect();
            if (!renderer || !rect) return;
            if (panStateRef.current.active) {
              const dx = e.clientX - panStateRef.current.lastX;
              const dy = e.clientY - panStateRef.current.lastY;
              panStateRef.current.lastX = e.clientX;
              panStateRef.current.lastY = e.clientY;
              renderer.camera.panByScreen(dx, dy);
              renderer.invalidateStatic();
            }
            const world = renderer.camera.screenToWorld({
              x: e.clientX - rect.left,
              y: e.clientY - rect.top,
            });
            renderer.setCursorWorld(world);
            setCursorMm(snapToGridMm(world, 1.27));
          }}
          onMouseUp={() => {
            panStateRef.current.active = false;
          }}
          onMouseLeave={() => {
            panStateRef.current.active = false;
            rendererRef.current?.setCursorWorld(null);
          }}
        >
          <canvas ref={staticCanvasRef} className="absolute inset-0" />
          <canvas ref={overlayCanvasRef} className="pointer-events-none absolute inset-0" />
        </main>

        {/* Right: Inspector */}
        <aside className="w-64 border-l border-slate-800 bg-slate-900/70 p-3 text-xs">
          <div className="mb-2 font-semibold uppercase tracking-wider text-slate-400">
            Inspector
          </div>
          {activeDoc ? (
            <div className="space-y-2 font-mono text-[11px]">
              <div>
                <span className="text-slate-500">Doc:</span> {activeDoc.name}
              </div>
              <div>
                <span className="text-slate-500">Revision:</span> r{activeDoc.revision}
              </div>
              <div>
                <span className="text-slate-500">Wires:</span>{" "}
                {activeDoc.content.sheets[0].wires.length}
              </div>
              <div>
                <span className="text-slate-500">Components:</span>{" "}
                {activeDoc.content.sheets[0].components.length}
              </div>
              <div>
                <span className="text-slate-500">Resolved Nets:</span>{" "}
                {connectivity?.nets.length ?? 0}
              </div>
            </div>
          ) : (
            <p className="text-slate-500">Select or create a schematic document.</p>
          )}
        </aside>
      </div>

      {/* Bottom Panel & Dynamic Hint Bar */}
      <footer className="flex h-28 flex-col border-t border-slate-800 bg-slate-900 text-xs">
        <div className="flex-1 overflow-y-auto px-3 py-1.5 font-mono text-[11px] text-slate-400">
          {logs.map((line, i) => (
            <div key={i}>{line}</div>
          ))}
        </div>
        <div className="flex h-6 items-center justify-between border-t border-slate-800 bg-slate-950 px-3 text-[11px] text-slate-400">
          <span>Drag: Pan · Scroll: Zoom · Grid: 1.27 mm (50 mil)</span>
          <span>Dual-Layer Canvas 2D · Schema v1</span>
        </div>
      </footer>
    </div>
  );
}
