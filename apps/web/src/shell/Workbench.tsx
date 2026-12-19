import {runMixed,MixedWave,type MixedResult} from "./Mixed.js";
import { ModelBinding } from "./ModelBinding.js";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Pcb } from "./Pcb.js";
import { type DigitalFrame, pcbSource, digitalExample, digitalSymbol, gates, gateOf, simulateDigital, checkElectrical, resolveSheet } from "@arceda/core";
import type {
  AnalysisConfig,
  DocumentCommand,
  Point,
  RotationDeg,
  SchematicDocument,
  SimulationConfigDocument,
  SymbolDefinition,
} from "@arceda/schema";
import {
  apiClient,
  type AuthMeDto,
  type DocumentDto,
  type DocumentRevisionDto,
  type ExampleSummaryDto,
  type LibraryItemDto,
  type MeasureResultDto,
  type PluginDto,
  type ProjectDto,
  type SimulationArtifactsDto,
  type SimulationJobDto,
  type ValidateResultDto,
  type WavesResponseDto,
} from "../api/client.js";
import { snapToGridMm } from "../editor-core/camera.js";
import {
  buildPasteCommand,
  type ClipboardPayload,
  extractClipboardPayload,
} from "../editor-core/clipboard.js";
import { clearLocalDraft, loadLocalDraft, saveLocalDraft } from "../editor-core/draftStorage.js";
import { DocumentHistory } from "../editor-core/history.js";
import {
  buildOrthogonalWirePoints,
  hitTestSchematic,
  branchProbe,
  hitPin,
  resolveWireNetName,
  needsAutoTJunction,
} from "../editor-core/hitTest.js";
import { DualLayerCanvasRenderer } from "../editor-core/renderer.js";
import { buildRubberBandDragCommand } from "../editor-core/rubberBand.js";
import {
  loadShortcutOverrides,
  resolveShortcutMap,
  saveShortcutOverrides,
  SHORTCUT_PRESETS,
  type ShortcutOverrides,
  type ShortcutPresetId,
} from "../editor-core/shortcuts.js";
import {
  loadLocale,
  type Locale,
  localizeCategory,
  localizeExample,
  localizeSymbolDesc,
  localizeSymbolName,
  MESSAGES,
  saveLocale,
} from "../i18n.js";
import { type PinnedTrace, WaveformViewer } from "../plugins/waveform-basic/WaveformViewer.js";
import { CommandPalette, type PaletteCommand } from "./CommandPalette.js";
import {
  IconDownload,
  IconDrag,
  IconHistory,
  IconLabel,
  IconLogo,
  IconPlay,
  IconProbe,
  IconRedo,
  IconRotate,
  IconSearch,
  IconSelect,
  IconSliders,
  IconTrash,
  IconUndo,
  IconWire,
} from "./Icons.js";
import { KeybindingsModal } from "./KeybindingsModal.js";
import { WAVEFORM_CHANNEL_NAME, type WaveformSyncMessage } from "./PopoutWaveformWindow.js";
import { RevisionHistoryModal } from "./RevisionHistoryModal.js";

type EditorTool = "select" | "drag" | "wire" | "place" | "label" | "probe";
type LeftTab = "project" | "library";
type BottomTab = "mixed" | "digital" | "erc" | "waveform" | "validation" | "log" | "mcp";

interface McpLiveEvent {
  id: string;
  time: string;
  documentId: string;
  revision: number;
  previousRevision: number;
  message: string;
  affectedCount: number;
}

const RESISTOR_MILLI_RE = /^\s*\d+(?:\.\d+)?\s*[mM]\s*(?:ohm|Ω)?\s*$/;

function isSchematicDoc(doc: DocumentDto | null): doc is DocumentDto & { content: SchematicDocument } {
  return doc !== null && doc.kind === "schematic";
}

function nextRefForPrefix(doc: SchematicDocument, prefix: string): string {
  const used = new Set(doc.sheets[0].components.map((c) => c.ref.toUpperCase()));
  let idx = 1;
  while (used.has(`${prefix}${idx}`.toUpperCase())) {
    idx += 1;
  }
  return `${prefix}${idx}`;
}

export function Workbench() {
  const [projects, setProjects] = useState<ProjectDto[]>([]);
  const [activeProject, setActiveProject] = useState<ProjectDto | null>(null);
  const [documents, setDocuments] = useState<DocumentDto[]>([]);
  const [activeDocMeta, setActiveDocMeta] = useState<DocumentDto | null>(null);
  const [hydratedId, setHydratedId] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [schematic, setSchematic] = useState<SchematicDocument | null>(null);
  const [plugins, setPlugins] = useState<PluginDto[]>([]);
  const [libraryItems, setLibraryItems] = useState<LibraryItemDto[]>([]);
  const [libQuery, setLibQuery] = useState("");
  const [libCategory, setLibCategory] = useState<string>("all");
  const [pluginsExpanded, setPluginsExpanded] = useState(false);
  const [examples, setExamples] = useState<ExampleSummaryDto[]>([]);

  const [authState, setAuthState] = useState<AuthMeDto | null>(null);
  const [loginPassword, setLoginPassword] = useState("");
  const [loginError, setLoginError] = useState<string | null>(null);

  const [leftTab, setLeftTab] = useState<LeftTab>("project");
  const [bottomTab, setBottomTab] = useState<BottomTab>("waveform");
  const [tool, setTool] = useState<EditorTool>("select");
  const [placingSymbol, setPlacingSymbol] = useState<SymbolDefinition | null>(null);
  const [placingRotation, setPlacingRotation] = useState<RotationDeg>(0);
  const [wireStart, setWireStart] = useState<Point | null>(null);
  const [wireHorizFirst, setWireHorizFirst] = useState(true);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [highlightedIds, setHighlightedIds] = useState<Set<string>>(() => new Set());
  const [marqueeRect, setMarqueeRect] = useState<{ start: Point; end: Point } | null>(null);
  const [cursorMm, setCursorMm] = useState<Point>({ x: 0, y: 0 });
  const [unit, setUnit] = useState<"mm" | "mil">("mm");
  const [locale, setLocale] = useState<Locale>(() => loadLocale());
  const t = MESSAGES[locale];
  const [theme, setTheme] = useState<"dark" | "light">("dark");
  const [symbolStyle, setSymbolStyle] = useState<"ansi" | "iec">("ansi");
  const [shortcutPreset, setShortcutPreset] = useState<ShortcutPresetId>("modern");
  const [shortcutOverrides, setShortcutOverrides] = useState<ShortcutOverrides>(() =>
    loadShortcutOverrides(),
  );
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [keybindingsOpen, setKeybindingsOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [settingsMenuOpen, setSettingsMenuOpen] = useState(false);
  const [bottomHeight, setBottomHeight] = useState(250);
  const [bottomCollapsed, setBottomCollapsed] = useState(false);
  const [revisions, setRevisions] = useState<DocumentRevisionDto[]>([]);
  const [activeSimConfigId, setActiveSimConfigId] = useState<string>("");
  const [waveZoom, setWaveZoom] = useState<{ xMin?: number; xMax?: number }>({});
  const [pinnedTraces, setPinnedTraces] = useState<PinnedTrace[]>([]);
  const [mcpEvents, setMcpEvents] = useState<McpLiveEvent[]>([]);
  const [syncState, setSyncState] = useState<"saved" | "dirty" | "saving" | "error">("saved");

  // Simulation state
  const [analysisType, setAnalysisType] = useState<"op" | "dc" | "ac" | "tran">("ac");
  const [acFstart, setAcFstart] = useState("10");
  const [acFstop, setAcFstop] = useState("100000");
  const [acPoints, setAcPoints] = useState("40");
  const [tranTstep, setTranTstep] = useState("1e-5");
  const [tranTstop, setTranTstop] = useState("3e-3");
  const [dcSource, setDcSource] = useState("V1");
  const [dcStart, setDcStart] = useState("0");
  const [dcStop, setDcStop] = useState("5");
  const [dcStep, setDcStep] = useState("0.25");
  const [directivesText, setDirectivesText] = useState("");

  const [validation, setValidation] = useState<ValidateResultDto | null>(null);
  const [simJob, setSimJob] = useState<SimulationJobDto | null>(null);
  const [simArtifacts, setSimArtifacts] = useState<SimulationArtifactsDto | null>(null);
  const [waves, setWaves] = useState<WavesResponseDto | null>(null);
  const [selectedChannels, setSelectedChannels] = useState<string[]>([]);
  const [measurement, setMeasurement] = useState<MeasureResultDto | null>(null);
  const [simRunning, setSimRunning] = useState(false);

  const [logs, setLogs] = useState<string[]>(["ArcEDA Phase 1a Workbench ready."]);
  const [newProjectName, setNewProjectName] = useState("");
  const [newDocName, setNewDocName] = useState("");

  const historyRef = useRef(new DocumentHistory());
  const clipboardRef = useRef<ClipboardPayload | null>(null);
  const autosaveTimerRef = useRef<number | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const staticCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<DualLayerCanvasRenderer | null>(null);
  const [spacePressed, setSpacePressed] = useState(false);
  const [isPanning, setIsPanning] = useState(false);
  const [isDraggingElements, setIsDraggingElements] = useState(false);
  const [hoverInteractive, setHoverInteractive] = useState(false);
  const panStateRef = useRef<{
    active: boolean;
    mode: "pan" | "drag_elements" | "marquee" | "idle";
    button: number;
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
    moved: boolean;
    pendingClickWorld: Point | null;
    pendingShift: boolean;
    draggingElementIds: string[];
    dragOriginWorld: Point | null;
    marqueeStartWorld: Point | null;
  }>({
    active: false,
    mode: "idle",
    button: -1,
    startX: 0,
    startY: 0,
    lastX: 0,
    lastY: 0,
    moved: false,
    pendingClickWorld: null,
    pendingShift: false,
    draggingElementIds: [],
    dragOriginWorld: null,
    marqueeStartWorld: null,
  });

  const appendLog = useCallback((msg: string) => {
    setLogs((prev) => [`[${new Date().toLocaleTimeString()}] ${msg}`, ...prev].slice(0, 80));
  }, []);

  const bootstrapGeneration = useRef(0);
  const [workspaceReady, setWorkspaceReady] = useState(false);
  const bootstrapWorkspace = useCallback(async () => {
    const generation = ++bootstrapGeneration.current;
    try {
      const me = await apiClient.authMe();
      if (generation !== bootstrapGeneration.current) return;
      setAuthState(me);
      if (!me.authenticated) return;
      const [prjs, pls, items, exs] = await Promise.all([
        apiClient.listProjects(),
        apiClient.listPlugins(),
        apiClient.listLibraryItems(),
        apiClient.listExamples(),
      ]);
      if (generation !== bootstrapGeneration.current) return;
      setWorkspaceReady(true);
      setProjects(prjs);
      setPlugins(pls);
      setLibraryItems(items);
      setExamples(exs);
      if (prjs[0]) {
        setActiveProject(prjs[0]);
      }
      appendLog(
        `Connected (${me.authMode}). ${prjs.length} project(s), ${items.length} symbol(s), ${exs.length} example(s).`,
      );
    } catch (err) {
      appendLog(`Backend offline or unreachable: ${String(err)}`);
    }
  }, [appendLog]);

  // Initial load: auth check, projects, plugins, library items, built-in examples
  useEffect(() => {
    void bootstrapWorkspace();
    return () => { bootstrapGeneration.current++; };
  }, [bootstrapWorkspace]);

  const followProject = useRef<string | null>(null);
  const projectsRef = useRef(projects);
  projectsRef.current = projects;
  // Load project documents
  useEffect(() => {
    if (!activeProject) {
      setDocuments([]);
      setActiveDocMeta(null);
      setSchematic(null);
      return;
    }
    let cancelled = false;
    const following = followProject.current === activeProject.id;
    followProject.current = null;
    void (async () => {
      try {
        const docs = await apiClient.listDocuments(activeProject.id);
        if (cancelled || (following && syncStateRef.current !== "saved")) return;
        // A user may import or select a document while this snapshot is in flight.
        // Keep new documents and newer revisions, including MCP updates.
        setDocuments(prev => {
          const merged = new Map(prev.filter(d => d.projectId === activeProject.id).map(d => [d.id, d]));
          for (const doc of docs) {
            const current = merged.get(doc.id);
            if (!current || current.revision < doc.revision) merged.set(doc.id, doc);
          }
          return [...merged.values()];
        });
        const firstSch = docs.find(d => d.kind === "schematic") ?? null;
        setActiveDocMeta(current => current?.projectId === activeProject.id ? current : firstSch);
      } catch (err) {
        appendLog(`Failed to load documents: ${String(err)}`);
      }
    })();
    return () => { cancelled = true; };
  }, [activeProject, appendLog]);

  // Hydrate active schematic + check IndexedDB local draft recovery
  useEffect(() => {
    if (!isSchematicDoc(activeDocMeta)) {
      setSchematic(null);
      historyRef.current.reset(null);
      setSelectedIds(new Set());
      return;
    }
    let cancelled = false;
    void (async () => {
      const serverDoc = activeDocMeta.content;
      const draft = await loadLocalDraft(activeDocMeta.id);
      if (cancelled) return;
      const initial =
        draft && draft.baseRevision === activeDocMeta.revision ? draft.content : serverDoc;
      historyRef.current.reset(initial);
      setHydratedId(activeDocMeta.id);
      setSchematic(initial);
      setSelectedIds(new Set());
      setDirectivesText(initial.sheets[0].directives.map((d) => d.text).join("\n"));
      setSyncState(draft && draft.baseRevision === activeDocMeta.revision ? "dirty" : "saved");
    })();
    return () => {
      cancelled = true;
    };
  }, [activeDocMeta?.id]);

  // Initialize Dual-Layer Canvas renderer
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

    const onWheelNative = (e: WheelEvent) => {
      e.preventDefault();
      const rect = container.getBoundingClientRect();
      // Trackpad 2-finger pan when horizontal delta or Shift is present; otherwise zoom at cursor
      if (!e.ctrlKey && !e.metaKey && (Math.abs(e.deltaX) > 0 || e.shiftKey)) {
        renderer.camera.panByScreen(-e.deltaX, -e.deltaY);
      } else {
        const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
        renderer.camera.zoomAtScreen(
          { x: e.clientX - rect.left, y: e.clientY - rect.top },
          factor,
        );
      }
      renderer.invalidateStatic();
      renderer.invalidateOverlay();
    };
    container.addEventListener("wheel", onWheelNative, { passive: false });

    return () => {
      container.removeEventListener("wheel", onWheelNative);
      observer.disconnect();
      renderer.dispose();
      rendererRef.current = null;
    };
  }, []);

  useEffect(() => {
    rendererRef.current?.setDocument(schematic);
  }, [schematic]);

  useEffect(() => {
    rendererRef.current?.setOverlayState({
      selectedIds,
      highlightedIds,
      theme,
      symbolStyle,
      marqueeRect,
      wireStart,
      wireHorizontalFirst: wireHorizFirst,
      placingSymbol: tool === "place" ? placingSymbol : null,
      placingRotation,
    });
  }, [
    selectedIds,
    highlightedIds,
    theme,
    symbolStyle,
    marqueeRect,
    wireStart,
    wireHorizFirst,
    tool,
    placingSymbol,
    placingRotation,
  ]);

  // Global WebSocket MCP Live Watch listener (auto-follows new projects, canvas edits, and simulations)
  const activeDocIdRef = useRef<string | null>(null);
  const syncStateRef = useRef(syncState);
  activeDocIdRef.current = activeDocMeta?.id ?? null;
  syncStateRef.current = syncState;

  useEffect(() => {
    if (!authState?.authenticated) return;
    const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
    let ws: WebSocket;
    let retry: number | undefined;
    let generation = 0;
    function connect() {
      ws = new WebSocket(`${proto}//${window.location.host}/ws/events?project_id=*`);

      ws.onclose = (event) => {
        if (event.code !== 1008) retry = window.setTimeout(connect, 1500);
      };
      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(String(ev.data)) as {
            event?: string;
            projectId?: string;
            schematicId?: string;
            name?: string;
            documentId?: string;
            jobId?: string;
            status?: string;
            revision?: number;
            previousRevision?: number;
            source?: string;
            affectedIds?: string[];
            message?: string;
          };

          if (msg.event === "project.created" && msg.source === "mcp" && msg.projectId) {
            void apiClient.listProjects().then((prjs) => {
              setProjects(prjs);
              const created = prjs.find((p) => p.id === msg.projectId);
              if (created && syncStateRef.current === "saved") {
                followProject.current = created.id;
                setActiveProject(created);
              }
            });
            appendLog(`MCP Live Watch: 创建项目 "${msg.name ?? msg.projectId}"`);
            return;
          }

          const restored = msg.event === "document.restored" && msg.documentId === activeDocIdRef.current;
          if (msg.documentId && (restored || (msg.event === "document.updated" && msg.source === "mcp"))) {
            const item: McpLiveEvent = {
              id: `${Date.now()}-${Math.random()}`,
              time: new Date().toLocaleTimeString(),
              documentId: msg.documentId,
              revision: msg.revision ?? 0,
              previousRevision: msg.previousRevision ?? 1,
              message: msg.message ?? "MCP update",
              affectedCount: msg.affectedIds?.length ?? 0,
            };
            if (!restored) {
              setMcpEvents((prev) => [item, ...prev].slice(0, 50));
              appendLog(`MCP Live Watch: ${item.message} (r${item.previousRevision} → r${item.revision}).`);

            }
            const request = ++generation;
            if (syncStateRef.current === "saved") {
              void apiClient.getDocument(msg.documentId).then((fresh) => {
                if (request !== generation || syncStateRef.current !== "saved" || fresh.revision < item.revision) return;
                if (restored && fresh.id !== activeDocIdRef.current) return;
                const project = projectsRef.current.find(p => p.id === fresh.projectId);
                if (project) {
                  setActiveProject(prev => prev?.id === project.id ? prev : project);
                }
                setActiveDocMeta(fresh);
                setDocuments((prev) =>
                  prev.some((d) => d.id === fresh.id)
                    ? prev.map((d) => (d.id === fresh.id ? fresh : d))
                    : [fresh, ...prev],
                );
                if (fresh.kind === "schematic") {
                  const sch = fresh.content as SchematicDocument;
                  setDirectivesText(sch.sheets[0].directives.map(d => d.text).join("\n"));
                  historyRef.current.reset(sch);
                  setSchematic(sch);
                }
                setSyncState("saved");
                if (msg.affectedIds && msg.affectedIds.length > 0) {
                  setHighlightedIds(new Set(msg.affectedIds));
                  window.setTimeout(() => setHighlightedIds(new Set()), 2500);
                }
              }).catch(err => appendLog(String(err)));
            }
            return;
          }

          if (
            msg.event === "simulation.finished" &&
            msg.source === "mcp" &&
            msg.jobId &&
            msg.status === "succeeded"
          ) {
            void (async () => {
              try {
                const [job, arts] = await Promise.all([
                  apiClient.getSimulation(msg.jobId!),
                  apiClient.getSimulationArtifacts(msg.jobId!),
                ]);
                setSimJob(job);
                setSimArtifacts(arts);
                const cols = job.waveformMetadata?.columns.map((c) => c.name) ?? [];
                const initialChans = cols.filter((c) => c.startsWith("V(")).slice(0, 2);
                setSelectedChannels(initialChans);
                setWaveZoom({});
                setBottomTab("waveform");
                setBottomCollapsed(false);
                const w = await apiClient.getSimulationWaves(job.id, initialChans);
                setWaves(w);
                if (initialChans[0] && job.waveformMetadata?.analysisType !== "op") {
                  const m = await apiClient.measureSimulation(job.id, initialChans[0]);
                  setMeasurement(m);
                } else {
                  setMeasurement(null);
                }
                appendLog(`MCP Live Watch: 仿真完成 (${job.id})，已自动更新波形。`);
              } catch {
                // ignore fetch race
              }
            })();
          }
        } catch {
          // Ignore non-JSON heartbeat frames
        }
      };

    }
    connect();
    return () => {
      window.clearTimeout(retry);
      ws.onclose = null;
      ws.close();
    };
  }, [authState?.authenticated, appendLog]);

  // Three-layer persistence: Layer 1 (IndexedDB instant) + Layer 2 (2.5s debounced autosave)
  const persistContent = useCallback(
    async (
      docMeta: DocumentDto,
      nextContent: SchematicDocument,
      kind: "autosave" | "checkpoint",
      message = "",
    ) => {
      setSyncState("saving");
      try {
        const updated = await apiClient.saveDocument(
          docMeta.id,
          docMeta.revision,
          nextContent,
          kind,
          message,
        );
        setActiveDocMeta(updated);
        setDocuments((prev) => prev.map((d) => (d.id === updated.id ? updated : d)));
        await clearLocalDraft(docMeta.id);
        setSyncState("saved");
        if (kind === "checkpoint") {
          appendLog(`Saved checkpoint r${updated.revision}.`);
        }
      } catch (err) {
        setSyncState("error");
        appendLog(`Save failed: ${String(err)}`);
      }
    },
    [appendLog],
  );

  const commitLocalChange = useCallback(
    (nextContent: SchematicDocument) => {
      setSchematic(nextContent);
      setSyncState("dirty");
      if (!activeDocMeta) return;
      void saveLocalDraft({
        documentId: activeDocMeta.id,
        baseRevision: activeDocMeta.revision,
        updatedAt: Date.now(),
        content: nextContent,
      });
      if (autosaveTimerRef.current !== null) {
        window.clearTimeout(autosaveTimerRef.current);
      }
      const metaSnapshot = activeDocMeta;
      autosaveTimerRef.current = window.setTimeout(() => {
        void persistContent(metaSnapshot, nextContent, "autosave", "Autosave");
      }, 2500);
    },
    [activeDocMeta, persistContent],
  );

  const executeCommand = useCallback(
    (cmd: DocumentCommand) => {
      try {
        const next = historyRef.current.execute(cmd);
        commitLocalChange(next);
      } catch (err) {
        appendLog(`Command error: ${String(err)}`);
      }
    },
    [commitLocalChange, appendLog],
  );

  const handleUndo = useCallback(() => {
    const prev = historyRef.current.undo();
    if (prev) commitLocalChange(prev);
  }, [commitLocalChange]);

  const handleRedo = useCallback(() => {
    const next = historyRef.current.redo();
    if (next) commitLocalChange(next);
  }, [commitLocalChange]);

  const handleSaveCheckpoint = useCallback(() => {
    if (!activeDocMeta || !schematic) return;
    if (autosaveTimerRef.current !== null) {
      window.clearTimeout(autosaveTimerRef.current);
      autosaveTimerRef.current = null;
    }
    void persistContent(activeDocMeta, schematic, "checkpoint", "Manual checkpoint");
  }, [activeDocMeta, schematic, persistContent]);

  const buildCurrentSimConfig = useCallback((): SimulationConfigDocument => {
    let analysis: AnalysisConfig;
    if (analysisType === "op") {
      analysis = { type: "op" };
    } else if (analysisType === "dc") {
      analysis = {
        type: "dc",
        source: dcSource.trim() || "V1",
        start: Number(dcStart) || 0,
        stop: Number(dcStop) || 5,
        step: Number(dcStep) || 0.25,
      };
    } else if (analysisType === "ac") {
      analysis = {
        type: "ac",
        variation: "dec",
        points: Math.max(5, Number(acPoints) || 40),
        fstart: Math.max(1e-3, Number(acFstart) || 10),
        fstop: Math.max(1, Number(acFstop) || 100000),
      };
    } else {
      analysis = {
        type: "tran",
        tstep: Math.max(1e-12, Number(tranTstep) || 1e-5),
        tstop: Math.max(1e-9, Number(tranTstop) || 3e-3),
      };
    }
    return {
      schemaVersion: 1,
      kind: "simulation-config",
      id: "active-sim-config",
      name: `${analysisType.toUpperCase()} Analysis`,
      targetDocumentId: activeDocMeta?.id ?? "unknown",
      engine: "arceda.spice-ngspice",
      saveAll: true,
      analysis,
      probes: [],
      directives: directivesText
        .split("\n")
        .map((l) => l.trim())
        .filter(Boolean),
    };
  }, [
    analysisType,
    acFstart,
    acFstop,
    acPoints,
    tranTstep,
    tranTstop,
    dcSource,
    dcStart,
    dcStop,
    dcStep,
    directivesText,
    activeDocMeta?.id,
  ]);

  const fetchWavesAndMeasure = useCallback(
    async (
      job: SimulationJobDto,
      channels: string[],
      xMin?: number,
      xMax?: number,
    ) => {
      if (job.status !== "succeeded") return;
      try {
        const w = await apiClient.getSimulationWaves(job.id, channels, xMin, xMax);
        setWaves(w);
        if (channels[0] && job.waveformMetadata?.analysisType !== "op") {
          const m = await apiClient.measureSimulation(job.id, channels[0], xMin, xMax);
          setMeasurement(m);
        } else {
          setMeasurement(null);
        }
      } catch (err) {
        appendLog(`Waveform query failed: ${String(err)}`);
      }
    },
    [appendLog],
  );

  const handleRunSimulation = useCallback(
    async (overrideConfig?: SimulationConfigDocument) => {
      if (!activeDocMeta || !schematic) return;
      if (schematic.sheets[0].components.some(c => !c.excludeFromSim && gateOf(c.symbol))) {
        setBottomTab("digital");
        setBottomCollapsed(false);
        return;
      }
      setSimRunning(true);
      try {
        // Ensure latest canvas edits are flushed to server before running ngspice
        let docMeta = activeDocMeta;
        if (syncState === "dirty") {
          if (autosaveTimerRef.current !== null) {
            window.clearTimeout(autosaveTimerRef.current);
            autosaveTimerRef.current = null;
          }
          docMeta = await apiClient.saveDocument(
            docMeta.id,
            docMeta.revision,
            schematic,
            "autosave",
            "Pre-simulation sync",
          );
          setActiveDocMeta(docMeta);
          setDocuments((prev) => prev.map((d) => (d.id === docMeta.id ? docMeta : d)));
          setSyncState("saved");
        }

        const cfg = overrideConfig ?? buildCurrentSimConfig();
        const val = await apiClient.validateDocument(docMeta.id, cfg);
        setValidation(val);
        if (!val.valid) {
          setBottomTab("validation");
          appendLog("Pre-simulation validation failed. Check Validation tab.");
          return;
        }

        const job = await apiClient.createSimulation(docMeta.id, cfg);
        setSimJob(job);
        const arts = await apiClient.getSimulationArtifacts(job.id);
        setSimArtifacts(arts);

        if (job.status !== "succeeded") {
          setBottomTab("log");
          appendLog(`Simulation failed: ${job.error ?? "unknown error"}`);
          return;
        }

        const allCols = job.waveformMetadata?.columns.map((c) => c.name) ?? [];
        const probeDefaults = cfg.probes
          .map((p) =>
            p.kind === "node_voltage"
              ? `V(${p.net.toUpperCase()})`
              : p.kind === "branch_current"
                ? `I(${p.ref.toUpperCase()})`
                : "",
          )
          .filter((name) => allCols.includes(name));
        const initialChans =
          probeDefaults.length > 0
            ? probeDefaults
            : allCols.filter((c) => c.startsWith("V(")).slice(0, 2);

        setSelectedChannels(initialChans);
        setWaveZoom({});
        setBottomTab("waveform");
        await fetchWavesAndMeasure(job, initialChans);
        appendLog(
          `Simulation succeeded (${job.engineVersion}, ${job.waveformMetadata?.pointCount ?? 0} pts). Click any wire/component to cross-probe.`,
        );
      } catch (err) {
        appendLog(`Simulation error: ${String(err)}`);
        setBottomTab("log");
      } finally {
        setSimRunning(false);
      }
    },
    [
      activeDocMeta,
      schematic,
      syncState,
      buildCurrentSimConfig,
      fetchWavesAndMeasure,
      appendLog,
    ],
  );

  // Bidirectional Cross-Probing: toggle V(net) or I(ref) directly from schematic clicks
  const [probeInfo, setProbeInfo] = useState("");
  useEffect(() => setProbeInfo(""), [simJob, schematic]);

  const locateChannel = (channel: string) => {
    if (!schematic || simJob?.documentId !== activeDocMeta?.id) return;
    const sheet = schematic.sheets[0];
    const ids = new Set<string>();
    let target: Point | undefined;
    let info = channel;
    if (channel.startsWith("I(")) {
      for (const comp of sheet.components) {
        const branch = branchProbe(schematic, comp);
        if (branch?.channel !== channel) continue;
        ids.add(comp.id);
        target = comp.at;
        info += ` [A] · ${branch.direction}`;
      }
    } else {
      const matches = (name: string | null) =>
        name && `V(${name.replace(/[^a-zA-Z0-9_$]/g, "_").toUpperCase()})` === channel;
      for (const wire of sheet.wires) {
        if (!matches(resolveWireNetName(schematic, wire.id))) continue;
        ids.add(wire.id);
        target ??= wire.points[0];
      }
      for (const label of sheet.labels) {
        if (!matches(label.name)) continue;
        ids.add(label.id);
        target ??= label.at;
      }
    }
    setSelectedIds(ids);
    const camera = rendererRef.current?.camera;
    const rect = containerRef.current?.getBoundingClientRect();
    if (camera && rect && target) {
      camera.offsetX = rect.width / 2 - target.x * camera.scale;
      camera.offsetY = rect.height / 2 - target.y * camera.scale;
      rendererRef.current?.invalidateStatic();
      rendererRef.current?.invalidateOverlay();
    }
    setProbeInfo(target ? info : locale === "zh" ? "未找到对应元件或网络" : "No matching component or net");
  };

  const toggleWaveformChannel = useCallback(
    (channel: string) => {
      if (!simJob || simJob.status !== "succeeded") return;
      const available = simJob.waveformMetadata?.columns.map((c) => c.name) ?? [];
      const matched = available.find((c) => c.toLowerCase() === channel.toLowerCase());
      if (!matched) {
        appendLog(`Channel ${channel} not present in current simulation result.`);
        return;
      }
      setSelectedChannels((prev) => {
        const next = prev.includes(matched)
          ? prev.filter((c) => c !== matched)
          : [...prev, matched];
        void fetchWavesAndMeasure(simJob, next);
        return next;
      });
      setBottomTab("waveform");
    },
    [simJob, fetchWavesAndMeasure, appendLog],
  );

  const [waveChannel] = useState(() => WAVEFORM_CHANNEL_NAME + crypto.getRandomValues(new Uint32Array(4)).join("-"));
  // Dual-screen BroadcastChannel waveform sync
  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return;
    const bc = new BroadcastChannel(waveChannel);
    bc.postMessage({
      type: "sync",
      job: simJob,
      waves,
      selectedChannels,
      measurement,
      pinnedTraces,
    } satisfies WaveformSyncMessage);
    bc.onmessage = (ev: MessageEvent<WaveformSyncMessage>) => {
      if (ev.data.type === "toggle_channel" && ev.data.channel) {
        locateChannel(ev.data.channel);
        toggleWaveformChannel(ev.data.channel);
      }
      if (ev.data.type === "request_sync") {
        bc.postMessage({
          type: "sync",
          job: simJob,
          waves,
          selectedChannels,
          measurement,
          pinnedTraces,
        } satisfies WaveformSyncMessage);
      }
    };
    return () => bc.close();
  }, [simJob, waves, selectedChannels, measurement, pinnedTraces]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) {
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((v) => !v);
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        handleSaveCheckpoint();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "c") {
        if (schematic && selectedIds.size > 0) {
          e.preventDefault();
          const payload = extractClipboardPayload(schematic, selectedIds);
          if (payload) {
            clipboardRef.current = payload;
            appendLog(`Copied ${selectedIds.size} element(s).`);
          }
        }
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "v") {
        if (schematic && clipboardRef.current) {
          e.preventDefault();
          const pasted = buildPasteCommand(schematic, clipboardRef.current, 2.54);
          if (pasted) {
            executeCommand(pasted.command);
            setSelectedIds(new Set(pasted.newIds));
            appendLog(`Pasted ${pasted.newIds.length} element(s).`);
          }
        }
        return;
      }
      if (e.key === "F5") {
        e.preventDefault();
        void handleRunSimulation();
        return;
      }
      if (e.key === "Escape") {
        setTool("select");
        setWireStart(null);
        setPlacingSymbol(null);
        setSelectedIds(new Set());
        return;
      }
      if (e.key === " ") {
        e.preventDefault();
        if (tool === "wire") {
          setWireHorizFirst((v) => !v);
        } else {
          setSpacePressed(true);
        }
        return;
      }
      const k = e.key.toLowerCase();
      const map = resolveShortcutMap(shortcutPreset, shortcutOverrides);
      if (k === map.wire) {
        e.preventDefault();
        setTool("wire");
        setWireStart(null);
      } else if (k === map.select) {
        setTool("select");
      } else if (k === map.drag) {
        e.preventDefault();
        setTool("drag");
      } else if (k === map.netLabel) {
        e.preventDefault();
        setTool("label");
      } else if (k === map.probe) {
        setTool("probe");
      } else if (k === map.rotate) {
        if (tool === "place") {
          setPlacingRotation((r) => (((r + 90) % 360) as RotationDeg));
        } else if (schematic && selectedIds.size > 0) {
          const compIds = schematic.sheets[0].components
            .filter((c) => selectedIds.has(c.id))
            .map((c) => c.id);
          if (compIds.length > 0) {
            const first = compIds[0]!;
            executeCommand({
              op: "rotate_components",
              sheetId: schematic.sheets[0].id,
              componentIds: [first, ...compIds.slice(1)],
              deltaDeg: 90,
            });
          }
        }
      } else if (k === map.mirrorX || k === map.mirrorY) {
        if (schematic && selectedIds.size > 0) {
          const compIds = schematic.sheets[0].components
            .filter((c) => selectedIds.has(c.id))
            .map((c) => c.id);
          if (compIds.length > 0) {
            const first = compIds[0]!;
            executeCommand({
              op: "mirror_components",
              sheetId: schematic.sheets[0].id,
              componentIds: [first, ...compIds.slice(1)],
              axis: k === map.mirrorX ? "x" : "y",
            });
          }
        }
      } else if (e.key === "Delete" || e.key === "Backspace") {
        if (schematic && selectedIds.size > 0) {
          const ids = [...selectedIds];
          const first = ids[0]!;
          executeCommand({
            op: "delete_elements",
            sheetId: schematic.sheets[0].id,
            elementIds: [first, ...ids.slice(1)],
          });
          setSelectedIds(new Set());
        }
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === " ") {
        setSpacePressed(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [
    tool,
    shortcutPreset,
    shortcutOverrides,
    selectedIds,
    schematic,
    executeCommand,
    handleSaveCheckpoint,
    handleUndo,
    handleRedo,
    handleRunSimulation,
    appendLog,
  ]);

  const connectivity = useMemo(() => {
    if (!schematic) return null;
    return resolveSheet(schematic);
  }, [schematic]);

  const board = useMemo(() => schematic && connectivity && pcbSource(schematic, connectivity), [schematic, connectivity]);
  const timed = schematic?.sheets[0].components.some(c => !c.excludeFromSim && ["CLK","DFF"].includes(gateOf(c.symbol) ?? ""));
  const topology = useMemo(() => timed && schematic && JSON.stringify([
    activeDocMeta?.id, schematic.sheets[0].components.map(c => [c.id,c.symbol,c.excludeFromSim]),
    connectivity?.nets.map(n => n.nodes)
  ]), [timed, schematic, activeDocMeta?.id, connectivity]);
  const [trace, setTrace] = useState<DigitalFrame[]>([]);
  useEffect(() => setTrace([]), [topology]);
  const digital = useMemo(() => schematic && connectivity && simulateDigital(schematic, connectivity, trace.at(-1), false), [schematic, connectivity, trace]);


  const checks = useMemo(() => schematic && connectivity
    ? checkElectrical(schematic, connectivity) : [], [schematic, connectivity]);

  const selectedComp = useMemo(() => {
    if (!schematic || selectedIds.size !== 1) return null;
    const onlyId = [...selectedIds][0]!;
    return schematic.sheets[0].components.find((c) => c.id === onlyId) ?? null;
  }, [schematic, selectedIds]);

  const selectedCompIsResistor =
    selectedComp !== null &&
    schematic?.libSymbols[selectedComp.symbol]?.simDefaults?.deviceType === "R";
  const resistorMilliTrap =
    selectedCompIsResistor && RESISTOR_MILLI_RE.test(selectedComp.properties["value"] ?? "");

  const handleCreateProject = async () => {
    const name = newProjectName.trim() || `Project ${projects.length + 1}`;
    try {
      const created = await apiClient.createProject(name);
      setProjects((prev) => [created, ...prev]);
      setActiveProject(created);
      setNewProjectName("");
      appendLog(`Created project "${created.name}".`);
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
      setActiveDocMeta(created);
      setNewDocName("");
      appendLog(`Created schematic "${created.name}".`);
    } catch (err) {
      appendLog(`Create document failed: ${String(err)}`);
    }
  };

  const [mixed,setMixed]=useState<{project:string; value:MixedResult|string}>();
  const handleImportExample = async (exampleId: string) => {
    if (importing) return;
    setImporting(true);
    let targetProject = activeProject;
    try {
      if (!targetProject) {
        targetProject = await apiClient.createProject("Examples");
        setProjects((prev) => [targetProject!, ...prev]);
        setActiveProject(targetProject);
      }
      if (exampleId === "mixed") {
        const project=targetProject.id;
        setBottomTab("mixed");
        setBottomCollapsed(false);
        setMixed({project,value:"TRAN…"});
        try {
          const value=await runMixed(project,docs=>setDocuments(prev=>
            prev.some(d=>d.projectId!==project)?prev:[...docs,...prev.filter(d=>!docs.some(n=>n.id===d.id))]));
          setMixed({project,value});
        } catch(error){
          setMixed({project,value:String(error)});
        }
        return;
      }
      if (exampleId === "digital-xor" || exampleId === "digital-dff") {
        const doc = digitalExample(exampleId === "digital-dff");
        const created = await apiClient.createDocument(targetProject.id, doc.name, "schematic", doc);
        setDocuments(prev => [created, ...prev.filter(d => d.id !== created.id)]);
        setActiveDocMeta(created);
        setBottomTab("digital");
        setBottomCollapsed(false);
        return;
      }
      const imported = await apiClient.importExample(targetProject.id, exampleId);
      const added = [imported.schematic, ...imported.simulationConfigs];
      setDocuments(prev => [...added, ...prev.filter(d => !added.some(item => item.id === d.id))]);
      setActiveDocMeta(imported.schematic);

      // Sync UI analysis controls to the example's first simulation config
      const firstCfg = imported.simulationConfigs[0]?.content as SimulationConfigDocument | undefined;
      if (firstCfg?.analysis) {
        setAnalysisType(firstCfg.analysis.type);
        if (firstCfg.analysis.type === "ac") {
          setAcFstart(String(firstCfg.analysis.fstart));
          setAcFstop(String(firstCfg.analysis.fstop));
          setAcPoints(String(firstCfg.analysis.points));
        } else if (firstCfg.analysis.type === "tran") {
          setTranTstep(String(firstCfg.analysis.tstep));
          setTranTstop(String(firstCfg.analysis.tstop));
        }
      }
      appendLog(`Imported example "${imported.schematic.name}". Click Run Simulation [F5]!`);
    } catch (err) {
      appendLog(`Import example failed: ${String(err)}`);
    } finally {
      setImporting(false);
    }
  };

  const handleCanvasClick = (worldPt: Point, additive = false) => {
    if (!schematic) return;
    const sheetId = schematic.sheets[0].id;
    const snapped = snapToGridMm(worldPt, 1.27);

    if (tool === "place" && placingSymbol) {
      const ref = nextRefForPrefix(schematic, placingSymbol.referencePrefix);
      const gate = gateOf(placingSymbol.id);
      const defaultVal = gate ? (gate === "IN" ? "0" : gate) : placingSymbol.simDefaults?.defaultParams?.["value"];
      executeCommand({
        op: "place_component",
        sheetId,
        symbolSnapshot: placingSymbol,
        component: {
          id: `c-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          symbol: placingSymbol.id,
          unit: 1,
          ref,
          at: snapped,
          rotation: placingRotation,
          mirrorX: false,
          mirrorY: false,
          properties: defaultVal ? { value: defaultVal } : {},
          excludeFromSim: false,
          excludeFromBom: false,
          simOverride: null,
        },
      });
      return;
    }

    if (tool === "wire") {
      if (!wireStart) {
        setWireStart(snapped);
        return;
      }
      if (wireStart.x === snapped.x && wireStart.y === snapped.y) {
        setWireStart(null);
        return;
      }
      const pts = buildOrthogonalWirePoints(wireStart, snapped, wireHorizFirst);
      const addWireCmd: Extract<DocumentCommand, { op: "add_wire" }> = {
        op: "add_wire",
        sheetId,
        wire: { id: `w-${Date.now()}`, points: pts },
      };
      const extraJunctions: Array<Extract<DocumentCommand, { op: "add_junction" }>> = [];
      if (needsAutoTJunction(schematic, wireStart)) {
        extraJunctions.push({
          op: "add_junction",
          sheetId,
          junction: { id: `j-${Date.now()}-s`, at: wireStart },
        });
      }
      if (needsAutoTJunction(schematic, snapped)) {
        extraJunctions.push({
          op: "add_junction",
          sheetId,
          junction: { id: `j-${Date.now()}-e`, at: snapped },
        });
      }
      executeCommand(
        extraJunctions.length === 0
          ? addWireCmd
          : { op: "batch", commands: [addWireCmd, ...extraJunctions] },
      );
      setWireStart(null);
      return;
    }

    if (tool === "label") {
      const name = window.prompt(t.promptNetLabel, "VOUT");
      if (name && name.trim()) {
        executeCommand({
          op: "add_label",
          sheetId,
          label: {
            id: `l-${Date.now()}`,
            name: name.trim(),
            at: snapped,
            rotation: 0,
          },
        });
      }
      return;
    }

    const probing = tool === "probe" || (tool === "select" && !additive && simJob?.status === "succeeded");
    const pinOwner = probing ? hitPin(schematic, worldPt, 7 / (rendererRef.current?.camera.scale ?? 12)) : undefined;
    const hit = hitTestSchematic(schematic, worldPt);
    const owner = pinOwner ?? (tool === "probe" && hit?.kind === "component"
      ? schematic.sheets[0].components.find(c => c.id === hit.id) : undefined);
    if (owner) {
      setSelectedIds(new Set([owner.id]));
      const branch = branchProbe(schematic, owner);
      const column = simJob?.waveformMetadata?.columns.find(c => c.name === branch?.channel && c.unit === "A");
      if (!branch || !column || simJob?.status !== "succeeded" || simJob.documentId !== activeDocMeta?.id) {
        setProbeInfo(owner.ref + (locale === "zh" ? " · 支路电流不可用" : " · Branch current unavailable"));
        return;
      }
      setProbeInfo(`${column.name} [A] · ${branch.direction}`);
      setBottomTab("waveform");
      if (!selectedChannels.includes(column.name)) toggleWaveformChannel(column.name);
      return;
    }
    setProbeInfo("");
    if (!hit) {
      if (!additive) setSelectedIds(new Set());
      return;
    }

    if (tool === "probe") {
      if (hit.kind === "wire" && hit.netName) {
        toggleWaveformChannel(`V(${hit.netName})`);
      } else if (hit.kind === "label") {
        toggleWaveformChannel(`V(${hit.name})`);

      }
      return;
    }

    setSelectedIds((prev) => {
      if (!additive) return new Set([hit.id]);
      const next = new Set(prev);
      if (next.has(hit.id)) next.delete(hit.id);
      else next.add(hit.id);
      return next;
    });
    // Convenience cross-probing: if a succeeded simulation is open and user clicks a wire/label, toggle trace!
    if (simJob?.status === "succeeded") {
      if (hit.kind === "wire" && hit.netName) {
        toggleWaveformChannel(`V(${hit.netName})`);
      } else if (hit.kind === "label") {
        toggleWaveformChannel(`V(${hit.name})`);
      }
    }
  };

  const libCategories = useMemo(() => {
    const cats = new Set<string>();
    for (const item of libraryItems) cats.add(item.category);
    return ["all", ...Array.from(cats)];
  }, [libraryItems]);

  const filteredLib = useMemo(() => {
    const q = libQuery.trim().toLowerCase();
    return libraryItems.filter((i) => {
      if (i.kind !== "symbol") return false;
      if (libCategory !== "all" && i.category !== libCategory) return false;
      if (!q) return true;
      const zhName = localizeSymbolName(i.id, i.name, "zh").toLowerCase();
      const zhCat = localizeCategory(i.category, "zh").toLowerCase();
      return (
        i.name.toLowerCase().includes(q) ||
        zhName.includes(q) ||
        i.id.toLowerCase().includes(q) ||
        i.category.toLowerCase().includes(q) ||
        zhCat.includes(q)
      );
    });
  }, [libraryItems, libQuery, libCategory]);

  const formatCoord = (mm: number) =>
    unit === "mm" ? `${mm.toFixed(2)} mm` : `${(mm / 0.0254).toFixed(0)} mil`;

  const savedSimConfigs = useMemo(() => {
    if (!activeDocMeta) return [];
    return documents.filter((d) => {
      if (d.kind !== "simulation-config") return false;
      const cfg = d.content as SimulationConfigDocument;
      return cfg.targetDocumentId === activeDocMeta.id;
    });
  }, [documents, activeDocMeta]);

  const applySimConfigToForm = useCallback((cfgDoc: DocumentDto) => {
    const cfg = cfgDoc.content as SimulationConfigDocument;
    setActiveSimConfigId(cfgDoc.id);
    setAnalysisType(cfg.analysis.type);
    if (cfg.analysis.type === "ac") {
      setAcFstart(String(cfg.analysis.fstart));
      setAcFstop(String(cfg.analysis.fstop));
      setAcPoints(String(cfg.analysis.points));
    } else if (cfg.analysis.type === "tran") {
      setTranTstep(String(cfg.analysis.tstep));
      setTranTstop(String(cfg.analysis.tstop));
    } else if (cfg.analysis.type === "dc") {
      setDcSource(cfg.analysis.source);
      setDcStart(String(cfg.analysis.start));
      setDcStop(String(cfg.analysis.stop));
      setDcStep(String(cfg.analysis.step));
    }
    if (cfg.directives && cfg.directives.length > 0) {
      setDirectivesText(cfg.directives.join("\n"));
    }
  }, []);

  const handleSaveNewSimConfig = async () => {
    if (!activeProject || !activeDocMeta) return;
    const name = window.prompt(t.promptSimConfigName, `${analysisType.toUpperCase()} Preset`);
    if (!name || !name.trim()) return;
    try {
      const cfg = { ...buildCurrentSimConfig(), name: name.trim() };
      const created = await apiClient.createDocument(
        activeProject.id,
        name.trim(),
        "simulation-config",
        cfg,
      );
      setDocuments((prev) => [created, ...prev]);
      setActiveSimConfigId(created.id);
      appendLog(`Saved simulation config "${created.name}".`);
    } catch (err) {
      appendLog(`Save sim config failed: ${String(err)}`);
    }
  };

  const handleDownloadCir = async () => {
    if (!activeDocMeta) return;
    try {
      const val = await apiClient.validateDocument(activeDocMeta.id, buildCurrentSimConfig());
      setValidation(val);
      const blob = new Blob([val.netlist], { type: "text/plain;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${activeDocMeta.name.replace(/\s+/g, "_")}.cir`;
      a.click();
      URL.revokeObjectURL(url);
      appendLog(`Exported SPICE netlist (${a.download}).`);
    } catch (err) {
      appendLog(`Export .cir failed: ${String(err)}`);
    }
  };

  const handleOpenHistory = async () => {
    if (!activeDocMeta) return;
    try {
      const revs = await apiClient.listRevisions(activeDocMeta.id);
      setRevisions(revs);
      setHistoryOpen(true);
    } catch (err) {
      appendLog(`Load revision history failed: ${String(err)}`);
    }
  };

  const handlePinActiveTraces = () => {
    if (!waves || !simJob) return;
    const tag = simJob.id.slice(-4);
    const additions: PinnedTrace[] = waves.series.map((s) => ({
      id: `${simJob.id}-${s.name}-${Date.now()}`,
      label: `${s.name} #${tag}`,
      analysisType: waves.analysisType,
      series: structuredClone(s),
    }));
    setPinnedTraces((prev) => [...prev, ...additions].slice(-6));
    appendLog(`Pinned ${additions.length} historical curve(s) for A/B comparison.`);
  };

  const handleImportFile = async (format: "kicad_sym" | "spice_model") => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = format === "kicad_sym" ? ".kicad_sym" : ".lib,.mod,.cir,.sp,.txt";
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        const libName = file.name.replace(/\.[^.]+$/, "");
        const res = await apiClient.importLibrary(format, libName, text);
        const items = await apiClient.listLibraryItems();
        setLibraryItems(items);
        appendLog(`Imported ${res.importedCount} ${format} item(s) from "${file.name}".`);
      } catch (err) {
        appendLog(`Import failed: ${String(err)}`);
      }
    };
    input.click();
  };

  const handleRollbackMcp = async (docId: string, targetRevision: number) => {
    if (!activeDocMeta || activeDocMeta.id !== docId) return;
    try {
      const restored = await apiClient.restoreRevision(
        docId,
        targetRevision,
        activeDocMeta.revision,
        `Rollback MCP change to r${targetRevision}`,
      );
      setActiveDocMeta(restored);
      if (restored.kind === "schematic") {
        const sch = restored.content as SchematicDocument;
        historyRef.current.reset(sch);
        setSchematic(sch);
      }
      setSyncState("saved");
      appendLog(`Rolled back schematic to revision r${targetRevision} (now r${restored.revision}).`);
    } catch (err) {
      appendLog(`Rollback failed: ${String(err)}`);
    }
  };

  const paletteCommands: PaletteCommand[] = useMemo(
    () => [
      { id: "tool-select", title: t.toolSelect, shortcut: "V", category: "Tool", run: () => setTool("select") },
      { id: "tool-drag", title: t.toolDrag, shortcut: "G", category: "Tool", run: () => setTool("drag") },
      { id: "tool-wire", title: t.toolWire, shortcut: "W", category: "Tool", run: () => setTool("wire") },
      { id: "tool-label", title: t.toolLabel, shortcut: "L", category: "Tool", run: () => setTool("label") },
      { id: "tool-probe", title: t.toolProbe, shortcut: "P", category: "Tool", run: () => setTool("probe") },
      { id: "sim-run", title: t.runSim, shortcut: "F5", category: "Sim", run: () => void handleRunSimulation() },
      { id: "save-cp", title: t.save, shortcut: "Ctrl+S", category: "File", run: handleSaveCheckpoint },
      { id: "rev-history", title: t.history, category: "File", run: () => void handleOpenHistory() },
      { id: "export-cir", title: "SPICE (.cir)", category: "Export", run: () => void handleDownloadCir() },
      { id: "custom-keys", title: t.keysTitle, category: "Settings", run: () => setKeybindingsOpen(true) },
      {
        id: "toggle-locale",
        title: locale === "zh" ? "切换语言：English (EN)" : "Switch Language: 简体中文",
        category: "View",
        run: () => {
          const next: Locale = locale === "zh" ? "en" : "zh";
          setLocale(next);
          saveLocale(next);
        },
      },
      { id: "toggle-theme", title: theme === "dark" ? "亮色主题 / Light Theme" : "深色主题 / Dark Theme", category: "View", run: () => setTheme((cur) => (cur === "dark" ? "light" : "dark")) },
      { id: "toggle-style", title: `ANSI / IEC (${symbolStyle.toUpperCase()})`, category: "View", run: () => setSymbolStyle((s) => (s === "ansi" ? "iec" : "ansi")) },
      { id: "import-kicad", title: t.importKicad, category: "Library", run: () => void handleImportFile("kicad_sym") },
      { id: "import-spice", title: t.importSpice, category: "Library", run: () => void handleImportFile("spice_model") },
      { id: "popout-wave", title: t.popOut, category: "View", run: () => window.open(`?popout=waveform&channel=${waveChannel}`, waveChannel, "width=1100,height=640") },
      ...examples.map((ex) => {
        const loc = localizeExample(ex, locale);
        return {
          id: `ex-${ex.id}`,
          title: loc.name,
          category: locale === "zh" ? "示例" : "Example",
          run: () => void handleImportExample(ex.id),
        };
      }),
    ],
    [t, locale, theme, symbolStyle, examples, handleRunSimulation, handleSaveCheckpoint],
  );

  const hintText =
    tool === "wire"
      ? t.hintWire
      : tool === "drag"
        ? t.hintDrag
        : tool === "place"
          ? t.hintPlace(placingSymbol?.name ?? "", placingRotation)
          : tool === "probe"
            ? t.hintProbe
            : t.hintDefault;

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    try {
      await apiClient.login(loginPassword);
      setLoginPassword("");
      await bootstrapWorkspace();
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : "Login failed");
    }
  };

  if (authState && authState.authMode === "single_user" && !authState.authenticated) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-slate-950 text-slate-100">
        <form
          onSubmit={(e) => void handleLoginSubmit(e)}
          className="w-80 space-y-4 rounded-lg border border-slate-800 bg-slate-900 p-6 shadow-xl"
        >
          <div>
            <h1 className="text-base font-semibold text-sky-400">ArcEDA</h1>
            <p className="mt-1 text-xs text-slate-400">{t.signInPrompt}</p>
          </div>
          <label className="block text-xs">
            <span className="text-slate-300">{t.password}</span>
            <input
              type="password"
              autoFocus
              value={loginPassword}
              onChange={(e) => setLoginPassword(e.target.value)}
              className="mt-1 w-full rounded border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
            />
          </label>
          {loginError && <div className="text-xs text-rose-400">{loginError}</div>}
          <button
            type="submit"
            className="w-full rounded bg-sky-600 py-2 text-sm font-medium text-white hover:bg-sky-500"
          >
            {t.signIn}
          </button>
        </form>
      </div>
    );
  }

  const startResizeBottom = (startEvent: React.MouseEvent) => {
    startEvent.preventDefault();
    const startY = startEvent.clientY;
    const initialH = bottomHeight;
    const onMove = (ev: MouseEvent) => {
      const next = Math.max(140, Math.min(540, initialH + (startY - ev.clientY)));
      setBottomHeight(next);
      setBottomCollapsed(false);
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const handleZoomStep = (factor: number) => {
    const renderer = rendererRef.current;
    const rect = containerRef.current?.getBoundingClientRect();
    if (!renderer || !rect) return;
    renderer.camera.zoomAtScreen({ x: rect.width / 2, y: rect.height / 2 }, factor);
    renderer.invalidateStatic();
    renderer.invalidateOverlay();
  };

  const handleZoomReset = () => {
    const renderer = rendererRef.current;
    if (!renderer) return;
    renderer.camera.offsetX = 100;
    renderer.camera.offsetY = 80;
    renderer.camera.scale = 12;
    renderer.invalidateStatic();
    renderer.invalidateOverlay();
  };

  return (
    <div
      className={`flex h-screen w-screen flex-col bg-[#0d1322] text-slate-100 ${
        theme === "light" ? "arceda-theme-light" : ""
      }`}
    >
      {/* Top Application Header (clean 3-zone bar, zero crowding) */}
      <header className="eda-surface-bar z-20 flex h-12 shrink-0 items-center justify-between border-b border-slate-800/90 bg-[#111827] px-3 text-xs shadow-sm">
        {/* Zone 1: Brand + Active Breadcrumb + Live Save Status */}
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex items-center gap-2">
            <IconLogo className="h-6 w-6 shrink-0 shadow-sm" />
            <span className="text-sm font-semibold tracking-tight text-slate-100">ArcEDA</span>
          </div>
          {activeProject && (
            <div className="hidden items-center gap-1.5 rounded-md border border-slate-800 bg-slate-950/60 px-2.5 py-1 text-[11px] sm:flex">
              <span className="max-w-28 truncate text-slate-400">{activeProject.name}</span>
              <span className="text-slate-600">/</span>
              <span className="max-w-44 truncate font-medium text-slate-200">
                {activeDocMeta ? activeDocMeta.name : t.schematics}
              </span>
              <span
                className={`ml-1 inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-medium ${
                  syncState === "saved"
                    ? "bg-emerald-500/15 text-emerald-400"
                    : syncState === "error"
                      ? "bg-rose-500/15 text-rose-400"
                      : "bg-amber-500/15 text-amber-300"
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    syncState === "saved"
                      ? "bg-emerald-400"
                      : syncState === "error"
                        ? "bg-rose-400"
                        : "bg-amber-300"
                  }`}
                />
                {syncState === "saved"
                  ? activeDocMeta
                    ? t.savedRev(activeDocMeta.revision)
                    : t.ready
                  : syncState === "saving"
                    ? t.autosaving
                    : syncState === "dirty"
                      ? t.localDraft
                      : t.syncError}
              </span>
            </div>
          )}
        </div>

        {/* Zone 2: Command Search + Primary Run Sim CTA + Compact File/Export Actions */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            data-testid="palette-btn"
            onClick={() => setPaletteOpen(true)}
            className="flex items-center gap-2 rounded-md border border-slate-700/80 bg-slate-950/70 px-2.5 py-1 text-slate-400 transition hover:border-sky-500/70 hover:text-slate-200"
          >
            <IconSearch className="h-3.5 w-3.5" />
            <span className="hidden md:inline">{locale === "zh" ? "命令面板" : "Commands"}</span>
            <kbd className="rounded bg-slate-800 px-1 py-0.5 font-mono text-[10px] text-slate-300">
              ⌘K
            </kbd>
          </button>

          <button
            type="button"
            data-testid="run-sim-btn"
            onClick={() => void handleRunSimulation()}
            disabled={!activeDocMeta || simRunning}
            className="flex items-center gap-1.5 rounded-md bg-gradient-to-r from-emerald-600 to-teal-600 px-3.5 py-1.5 font-medium text-white shadow-sm shadow-emerald-950/50 transition hover:from-emerald-500 hover:to-teal-500 disabled:opacity-40"
          >
            <IconPlay className="h-3 w-3" />
            <span>{simRunning ? t.simulating : t.runSim}</span>
          </button>

          <div className="mx-0.5 h-4 w-px bg-slate-800" />

          <button
            type="button"
            onClick={handleSaveCheckpoint}
            disabled={!activeDocMeta}
            className="rounded-md border border-slate-800 bg-slate-800/80 px-2.5 py-1 text-slate-200 transition hover:border-slate-600 hover:bg-slate-700 disabled:opacity-40"
          >
            {t.save}
          </button>
          {board && activeDocMeta && activeProject?.id === activeDocMeta.projectId && !importing && hydratedId === activeDocMeta.id ? (
            <Pcb key={JSON.stringify([activeDocMeta.id, board.signature])} source={board} project={activeDocMeta.projectId} revision={activeDocMeta.revision} ready={syncState === "saved"} id={activeDocMeta.id} zh={locale === "zh"} />
          ) : <button disabled title={locale === "zh" ? "需要单页原理图、有效引脚及无电源短路" : "Requires one sheet, valid pins and no power shorts"}>PCB</button>}

          <button
            type="button"
            data-testid="history-btn"
            onClick={() => void handleOpenHistory()}
            disabled={!activeDocMeta}
            title={t.history}
            className="flex items-center gap-1 rounded-md border border-slate-800 bg-slate-800/80 px-2 py-1 text-slate-200 transition hover:border-slate-600 hover:bg-slate-700 disabled:opacity-40"
          >
            <IconHistory className="h-3.5 w-3.5" />
            <span className="hidden lg:inline">{t.history}</span>
          </button>

          {activeDocMeta && (
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setExportMenuOpen((v) => !v);
                  setSettingsMenuOpen(false);
                }}
                className="flex items-center gap-1 rounded-md border border-slate-800 bg-slate-800/80 px-2 py-1 text-slate-200 transition hover:border-slate-600 hover:bg-slate-700"
              >
                <IconDownload className="h-3.5 w-3.5" />
                <span className="hidden lg:inline">{locale === "zh" ? "导出" : "Export"}</span>
              </button>
              {exportMenuOpen && (
                <div
                  className="eda-surface-card absolute right-0 top-9 z-40 w-44 rounded-lg border border-slate-700 bg-slate-900 p-1 shadow-xl"
                  onMouseLeave={() => setExportMenuOpen(false)}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setExportMenuOpen(false);
                      void handleDownloadCir();
                    }}
                    className="flex w-full items-center justify-between rounded px-2.5 py-1.5 text-left hover:bg-sky-500/15"
                  >
                    <span>SPICE {locale === "zh" ? "网表" : "Netlist"}</span>
                    <span className="font-mono text-[10px] text-slate-400">.cir</span>
                  </button>
                  <a
                    href={apiClient.getPreviewUrl(activeDocMeta.id, "svg", theme, symbolStyle)}
                    target="_blank"
                    rel="noreferrer"
                    onClick={() => setExportMenuOpen(false)}
                    className="flex w-full items-center justify-between rounded px-2.5 py-1.5 hover:bg-sky-500/15"
                  >
                    <span>{locale === "zh" ? "矢量原理图" : "Vector Schematic"}</span>
                    <span className="font-mono text-[10px] text-slate-400">.svg</span>
                  </a>
                  <a
                    href={apiClient.getPreviewUrl(activeDocMeta.id, "png", theme, symbolStyle)}
                    target="_blank"
                    rel="noreferrer"
                    onClick={() => setExportMenuOpen(false)}
                    className="flex w-full items-center justify-between rounded px-2.5 py-1.5 hover:bg-sky-500/15"
                  >
                    <span>{locale === "zh" ? "高清位图" : "Raster Image"}</span>
                    <span className="font-mono text-[10px] text-slate-400">.png</span>
                  </a>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Zone 3: Segmented Preferences & Settings Popover */}
        <div className="flex items-center gap-1.5 text-slate-300">
          <div className="flex overflow-hidden rounded-md border border-slate-700/80 bg-slate-950/60 text-[11px]">
            <button
              type="button"
              onClick={() => setSymbolStyle((s) => (s === "ansi" ? "iec" : "ansi"))}
              title="ANSI / IEC"
              className="border-r border-slate-800 px-2 py-1 font-mono uppercase transition hover:bg-slate-800"
            >
              {symbolStyle}
            </button>
            <button
              type="button"
              onClick={() => setUnit((u) => (u === "mm" ? "mil" : "mm"))}
              title="mm / mil"
              className="border-r border-slate-800 px-2 py-1 font-mono transition hover:bg-slate-800"
            >
              {unit}
            </button>
            <button
              type="button"
              data-testid="locale-toggle"
              onClick={() => {
                const next: Locale = locale === "zh" ? "en" : "zh";
                setLocale(next);
                saveLocale(next);
              }}
              className="border-r border-slate-800 px-2 py-1 font-medium transition hover:bg-slate-800"
            >
              {locale === "zh" ? "中" : "EN"}
            </button>
            <button
              type="button"
              data-testid="theme-toggle"
              onClick={() => setTheme((cur) => (cur === "dark" ? "light" : "dark"))}
              title={theme === "dark" ? "Switch to Light Theme" : "Switch to Dark Theme"}
              className="px-2 py-1 transition hover:bg-slate-800"
            >
              {theme === "dark" ? "☾" : "☀"}
            </button>
          </div>

          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setSettingsMenuOpen((v) => !v);
                setExportMenuOpen(false);
              }}
              title={t.keysTitle}
              className="rounded-md border border-slate-700/80 bg-slate-950/60 p-1.5 text-slate-300 transition hover:border-sky-500/70 hover:text-sky-300"
            >
              <IconSliders className="h-3.5 w-3.5" />
            </button>
            {settingsMenuOpen && (
              <div
                className="eda-surface-card absolute right-0 top-9 z-40 w-56 space-y-2.5 rounded-lg border border-slate-700 bg-slate-900 p-3 shadow-xl"
                onMouseLeave={() => setSettingsMenuOpen(false)}
              >
                <div>
                  <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    {locale === "zh" ? "快捷键预设" : "Shortcut Preset"}
                  </div>
                  <select
                    aria-label="Shortcut preset"
                    value={shortcutPreset}
                    onChange={(e) => setShortcutPreset(e.target.value as ShortcutPresetId)}
                    className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs"
                  >
                    {(Object.keys(SHORTCUT_PRESETS) as ShortcutPresetId[]).map((pid) => (
                      <option key={pid} value={pid}>
                        {SHORTCUT_PRESETS[pid].label}
                      </option>
                    ))}
                  </select>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSettingsMenuOpen(false);
                    setKeybindingsOpen(true);
                  }}
                  className="w-full rounded border border-slate-700 bg-slate-800 py-1.5 text-center text-xs font-medium hover:border-sky-500"
                >
                  {t.keysTitle}
                </button>
              </div>
            )}
          </div>

          {authState?.authMode === "single_user" && authState.authenticated && (
            <button
              type="button"
              onClick={() =>
                void apiClient.logout().then(() =>
                  setAuthState({
                    authMode: "single_user",
                    authenticated: false,
                    actorId: null,
                    ownerId: null,
                    scopes: [],
                  }),
                )
              }
              className="rounded-md border border-slate-700 px-2 py-1 text-[11px] text-slate-300 hover:border-rose-500 hover:text-rose-300"
            >
              {t.signOut}
            </button>
          )}
        </div>
      </header>

      {/* Main Workspace: Vertical EDA Tool Rail + Left Panel + Canvas + Right Inspector */}
      <div className="flex min-h-0 flex-1">
        {/* Vertical EDA Tool Rail (KiCad / Altium / Figma style) */}
        <nav className="eda-surface-bar flex w-11 shrink-0 flex-col items-center gap-1 border-r border-slate-800/90 bg-[#0f1626] py-2">
          {(
            [
              ["select", t.toolSelect, <IconSelect key="s" />],
              ["drag", t.toolDrag, <IconDrag key="d" />],
              ["wire", t.toolWire, <IconWire key="w" />],
              ["label", t.toolLabel, <IconLabel key="l" />],
              ["probe", t.toolProbe, <IconProbe key="p" />],
            ] as const
          ).map(([id, title, icon]) => (
            <button
              key={id}
              type="button"
              title={title}
              onClick={() => {
                setTool(id);
                setWireStart(null);
              }}
              className={`relative flex h-8 w-8 items-center justify-center rounded-md transition ${
                tool === id
                  ? "bg-sky-500/20 text-sky-400 ring-1 ring-sky-500/50"
                  : "text-slate-400 hover:bg-slate-800 hover:text-slate-100"
              }`}
            >
              {tool === id && (
                <span className="absolute -left-1.5 h-4 w-0.5 rounded-r bg-sky-400" />
              )}
              {icon}
            </button>
          ))}

          <div className="my-1.5 h-px w-6 bg-slate-800" />

          <button
            type="button"
            title={`${t.undo} (Ctrl+Z)`}
            onClick={handleUndo}
            className="flex h-8 w-8 items-center justify-center rounded-md text-slate-400 transition hover:bg-slate-800 hover:text-slate-100"
          >
            <IconUndo />
          </button>
          <button
            type="button"
            title={`${t.redo} (Ctrl+Shift+Z)`}
            onClick={handleRedo}
            className="flex h-8 w-8 items-center justify-center rounded-md text-slate-400 transition hover:bg-slate-800 hover:text-slate-100"
          >
            <IconRedo />
          </button>
          <button
            type="button"
            title={locale === "zh" ? "旋转 90° (R)" : "Rotate 90° (R)"}
            onClick={() => {
              if (tool === "place") {
                setPlacingRotation((r) => (((r + 90) % 360) as RotationDeg));
              } else if (schematic && selectedIds.size > 0) {
                const compIds = schematic.sheets[0].components
                  .filter((c) => selectedIds.has(c.id))
                  .map((c) => c.id);
                if (compIds.length > 0) {
                  executeCommand({
                    op: "rotate_components",
                    sheetId: schematic.sheets[0].id,
                    componentIds: [compIds[0]!, ...compIds.slice(1)],
                    deltaDeg: 90,
                  });
                }
              }
            }}
            className="flex h-8 w-8 items-center justify-center rounded-md text-slate-400 transition hover:bg-slate-800 hover:text-slate-100"
          >
            <IconRotate />
          </button>
          <button
            type="button"
            title={locale === "zh" ? "删除所选 (Del)" : "Delete Selected (Del)"}
            onClick={() => {
              if (schematic && selectedIds.size > 0) {
                const ids = [...selectedIds];
                executeCommand({
                  op: "delete_elements",
                  sheetId: schematic.sheets[0].id,
                  elementIds: [ids[0]!, ...ids.slice(1)],
                });
                setSelectedIds(new Set());
              }
            }}
            className="flex h-8 w-8 items-center justify-center rounded-md text-slate-400 transition hover:bg-rose-500/20 hover:text-rose-400"
          >
            <IconTrash />
          </button>
        </nav>

        {/* Left Sidebar: Project / Library */}
        <aside className="eda-surface-panel flex w-64 shrink-0 flex-col border-r border-slate-800/90 bg-[#111827]/95 text-xs">
          <div className="p-2 pb-0">
            <div className="grid grid-cols-2 rounded-lg border border-slate-800 bg-slate-950/70 p-0.5">
              <button
                type="button"
                onClick={() => setLeftTab("project")}
                className={`rounded-md py-1.5 font-medium transition ${
                  leftTab === "project"
                    ? "bg-sky-600/25 text-sky-300 shadow-xs"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                {t.tabProject}
              </button>
              <button
                type="button"
                onClick={() => setLeftTab("library")}
                className={`rounded-md py-1.5 font-medium transition ${
                  leftTab === "library"
                    ? "bg-sky-600/25 text-sky-300 shadow-xs"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                {t.tabLibrary(libraryItems.length)}
              </button>
            </div>
          </div>

          {leftTab === "project" ? (
            <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-2.5">
              {/* Projects & Schematics card */}
              <div className="eda-surface-card space-y-3 rounded-lg border border-slate-800/90 bg-slate-950/60 p-2.5">
                <div>
                  <div className="mb-1.5 flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    <span>{t.projects}</span>
                    <span className="rounded bg-slate-800/80 px-1.5 py-0.5 font-mono text-[10px]">
                      {projects.length}
                    </span>
                  </div>
                  <div className="mb-1.5 flex gap-1">
                    <input
                      value={newProjectName}
                      onChange={(e) => setNewProjectName(e.target.value)}
                      placeholder={t.newProjectPlaceholder}
                      className="min-w-0 flex-1 rounded-md border border-slate-700/80 bg-slate-900 px-2 py-1 text-[11px] outline-none focus:border-sky-500"
                    />
                    <button
                      type="button"
                      onClick={() => void handleCreateProject()}
                      className="rounded-md bg-slate-800 px-2 py-1 font-medium text-slate-200 transition hover:bg-sky-600 hover:text-white"
                    >
                      +
                    </button>
                  </div>
                  <ul className="max-h-24 space-y-0.5 overflow-y-auto">
                    {projects.map((p) => (
                      <li key={p.id}>
                        <button
                          type="button"
                          onClick={() => setActiveProject(p)}
                          className={`flex w-full items-center justify-between rounded-md px-2 py-1 text-left transition ${
                            activeProject?.id === p.id
                              ? "bg-sky-500/20 font-medium text-sky-300"
                              : "text-slate-300 hover:bg-slate-800/80"
                          }`}
                        >
                          <span className="truncate">{p.name}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="border-t border-slate-800/80 pt-2.5">
                  <div className="mb-1.5 flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    <span>{t.schematics}</span>
                    <span className="rounded bg-slate-800/80 px-1.5 py-0.5 font-mono text-[10px]">
                      {documents.filter((d) => d.kind === "schematic").length}
                    </span>
                  </div>
                  {activeProject && (
                    <div className="mb-1.5 flex gap-1">
                      <input
                        value={newDocName}
                        onChange={(e) => setNewDocName(e.target.value)}
                        placeholder={t.newSchematicPlaceholder}
                        className="min-w-0 flex-1 rounded-md border border-slate-700/80 bg-slate-900 px-2 py-1 text-[11px] outline-none focus:border-sky-500"
                      />
                      <button
                        type="button"
                        onClick={() => void handleCreateDocument()}
                        className="rounded-md bg-slate-800 px-2 py-1 font-medium text-slate-200 transition hover:bg-sky-600 hover:text-white"
                      >
                        +
                      </button>
                    </div>
                  )}
                  <ul className="max-h-28 space-y-0.5 overflow-y-auto">
                    {documents
                      .filter((d) => d.kind === "schematic")
                      .map((d) => (
                        <li key={d.id}>
                          <button
                            type="button"
                            data-schematic={d.id}
                            onClick={() => setActiveDocMeta(d)}
                            className={`flex w-full items-center justify-between rounded-md px-2 py-1 text-left transition ${
                              activeDocMeta?.id === d.id
                                ? "bg-sky-500/20 font-medium text-sky-300"
                                : "text-slate-300 hover:bg-slate-800/80"
                            }`}
                          >
                            <span className="truncate">{d.name}</span>
                            <span className="ml-1 shrink-0 font-mono text-[10px] text-slate-500">
                              r{d.revision}
                            </span>
                          </button>
                        </li>
                      ))}
                  </ul>
                </div>
              </div>

              {/* Classic Examples Cards */}
              <div>
                <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-emerald-400">
                  {t.classicExamples}
                </div>
                <ul className="space-y-1.5">
                  <li><button disabled={!workspaceReady} data-example-id="digital-xor" className="eda-surface-card w-full rounded-lg border border-slate-800 p-2 text-left text-emerald-400" onClick={() => void handleImportExample("digital-xor")}>
                    {locale === "zh" ? "数字仿真 · 异或门" : "Digital simulation · XOR"}
                  </button></li>
                  <li><button disabled={!workspaceReady} data-example-id="digital-dff" className="eda-surface-card w-full rounded-lg border border-slate-800 p-2 text-left text-emerald-400" onClick={() => void handleImportExample("digital-dff")}>
                    {locale === "zh" ? "数字仿真 · D 触发器" : "Digital simulation · DFF"}
                  </button></li>
                  {examples.map((ex) => {
                    const loc = localizeExample(ex, locale);
                    return (
                      <li key={ex.id}>
                        <button
                          type="button"
                          data-example-id={ex.id}
                          onClick={() => void handleImportExample(ex.id)}
                          className="eda-surface-card group w-full rounded-lg border border-slate-800/90 bg-slate-950/60 p-2 text-left transition hover:border-emerald-500/60 hover:bg-slate-800/70"
                        >
                          <div className="flex items-start justify-between gap-1.5">
                            <span className="font-medium leading-snug text-slate-200 group-hover:text-emerald-300">
                              {loc.name}
                            </span>
                            <span className="shrink-0 rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[9px] font-medium text-emerald-400">
                              {loc.tag}
                            </span>
                          </div>
                          <div className="mt-1 line-clamp-2 text-[10px] leading-relaxed text-slate-400">
                            {loc.description}
                          </div>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>

              {/* Collapsible Plugins Drawer */}
              <div className="mt-auto border-t border-slate-800/80 pt-2">
                <button
                  type="button"
                  onClick={() => setPluginsExpanded((v) => !v)}
                  className="flex w-full items-center justify-between py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400 hover:text-slate-200"
                >
                  <span>{t.plugins(plugins.length)}</span>
                  <span>{pluginsExpanded ? "▾" : "▸"}</span>
                </button>
                {pluginsExpanded && (
                  <ul className="mt-1 space-y-1 text-[11px]">
                    {plugins.map((pl) => (
                      <li
                        key={pl.id}
                        className="flex items-center justify-between rounded bg-slate-950/50 px-2 py-1 font-mono text-[10px]"
                      >
                        <span className="truncate text-slate-300">{pl.id}</span>
                        <span
                          className={
                            pl.status === "loaded"
                              ? "h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400"
                              : "h-1.5 w-1.5 shrink-0 rounded-full bg-rose-400"
                          }
                          title={pl.status}
                        />
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          ) : (
            <div className="flex min-h-0 flex-1 flex-col gap-2 p-2.5">
              {/* Library Import Actions */}
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => void handleImportFile("kicad_sym")}
                  className="rounded-md border border-slate-700/80 bg-slate-800/80 py-1.5 text-[11px] font-medium transition hover:border-sky-500 hover:text-sky-300"
                >
                  {t.importKicad}
                </button>
                <button
                  type="button"
                  onClick={() => void handleImportFile("spice_model")}
                  className="rounded-md border border-slate-700/80 bg-slate-800/80 py-1.5 text-[11px] font-medium transition hover:border-sky-500 hover:text-sky-300"
                >
                  {t.importSpice}
                </button>
              </div>

              {/* Search Input */}
              <div className="relative">
                <IconSearch className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-500" />
                <input
                  value={libQuery}
                  onChange={(e) => setLibQuery(e.target.value)}
                  placeholder={t.searchSymbols}
                  className="w-full rounded-md border border-slate-700/80 bg-slate-950 py-1.5 pl-8 pr-2 text-[11px] outline-none focus:border-sky-500"
                />
              </div>

              {/* Category Filter Pills (Localized ZH / EN) */}
              <div className="flex flex-wrap gap-1">
                {libCategories.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setLibCategory(cat)}
                    className={`rounded-full px-2 py-0.5 text-[10px] font-medium transition ${
                      libCategory === cat
                        ? "bg-sky-600 text-white"
                        : "bg-slate-800/80 text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    {cat === "all"
                      ? locale === "zh"
                        ? "全部"
                        : "All"
                      : localizeCategory(cat, locale)}
                  </button>
                ))}
              </div>

              {/* Localized Symbol Cards */}
              <ul className="flex-1 space-y-1.5 overflow-y-auto pr-0.5">
                {filteredLib.map((item) => {
                  const symName = localizeSymbolName(item.id, item.name, locale);
                  const symDesc = localizeSymbolDesc(item.id, item.description, locale);
                  const catName = localizeCategory(item.category, locale);
                  const active = tool === "place" && placingSymbol?.id === item.id;
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => {
                          setPlacingSymbol(item.data);
                          setPlacingRotation(0);
                          setTool("place");
                        }}
                        className={`eda-surface-card w-full rounded-lg border p-2 text-left transition ${
                          active
                            ? "border-sky-500 bg-sky-500/20 text-sky-200 ring-1 ring-sky-500/40"
                            : "border-slate-800/90 bg-slate-950/60 hover:border-sky-500/50"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="truncate font-medium text-slate-100">{symName}</span>
                          <span className="shrink-0 rounded bg-slate-800/90 px-1.5 py-0.5 text-[9px] text-slate-400">
                            {catName}
                          </span>
                        </div>
                        <div className="mt-0.5 line-clamp-1 text-[10px] text-slate-400">
                          {symDesc}
                        </div>
                        <div className="mt-0.5 flex items-center justify-between font-mono text-[9px] text-slate-500">
                          <span className="truncate">{item.id}</span>
                          <span>{item.data.referencePrefix}</span>
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </aside>

        {/* Center Dual-Layer Canvas */}
        <main
          ref={containerRef}
          className={`relative flex-1 overflow-hidden bg-slate-950 ${
            isPanning || isDraggingElements
              ? "cursor-grabbing"
              : spacePressed || (hoverInteractive && (tool === "select" || tool === "drag"))
                ? "cursor-grab"
                : tool === "drag"
                  ? "cursor-grab"
                  : tool === "select"
                    ? "cursor-default"
                    : "cursor-crosshair"
          }`}
          onContextMenu={(e) => e.preventDefault()}
          onMouseDown={(e) => {
            const renderer = rendererRef.current;
            const rect = containerRef.current?.getBoundingClientRect();
            if (!renderer || !rect) return;
            const world = renderer.camera.screenToWorld({
              x: e.clientX - rect.left,
              y: e.clientY - rect.top,
            });

            // Middle-click, Right-click, Alt+Left, or Space+Left always pan the canvas
            if (e.button === 1 || e.button === 2 || (e.button === 0 && (e.altKey || spacePressed))) {
              panStateRef.current = {
                active: true,
                mode: "pan",
                button: e.button,
                startX: e.clientX,
                startY: e.clientY,
                lastX: e.clientX,
                lastY: e.clientY,
                moved: false,
                pendingClickWorld: null,
                pendingShift: false,
                draggingElementIds: [],
                dragOriginWorld: null,
                marqueeStartWorld: null,
              };
              setIsPanning(true);
              return;
            }

            if (e.button === 0) {
              if (tool === "select" || tool === "drag") {
                const hit = schematic ? hitTestSchematic(schematic, world) : null;

                // Shift+Drag on a component/selected item drags live; Shift+Drag on empty space draws marquee box
                if (tool === "select" && e.shiftKey && !hit) {
                  panStateRef.current = {
                    active: true,
                    mode: "marquee",
                    button: 0,
                    startX: e.clientX,
                    startY: e.clientY,
                    lastX: e.clientX,
                    lastY: e.clientY,
                    moved: false,
                    pendingClickWorld: world,
                    pendingShift: true,
                    draggingElementIds: [],
                    dragOriginWorld: null,
                    marqueeStartWorld: world,
                  };
                  setMarqueeRect({ start: world, end: world });
                  return;
                }

                if (hit && (hit.kind === "component" || hit.kind === "label" || hit.kind === "wire")) {
                  const dragIds = selectedIds.has(hit.id) ? [...selectedIds] : [hit.id];
                  if (!selectedIds.has(hit.id) && !e.shiftKey) {
                    setSelectedIds(new Set([hit.id]));
                  }
                  panStateRef.current = {
                    active: true,
                    mode: "drag_elements",
                    button: 0,
                    startX: e.clientX,
                    startY: e.clientY,
                    lastX: e.clientX,
                    lastY: e.clientY,
                    moved: false,
                    pendingClickWorld: world,
                    pendingShift: e.shiftKey,
                    draggingElementIds: dragIds,
                    dragOriginWorld: snapToGridMm(world, 1.27),
                    marqueeStartWorld: null,
                  };
                  setIsDraggingElements(true);
                } else {
                  // Left-drag on empty canvas pans smoothly; plain click triggers hit/deselect
                  panStateRef.current = {
                    active: true,
                    mode: "pan",
                    button: 0,
                    startX: e.clientX,
                    startY: e.clientY,
                    lastX: e.clientX,
                    lastY: e.clientY,
                    moved: false,
                    pendingClickWorld: world,
                    pendingShift: false,
                    draggingElementIds: [],
                    dragOriginWorld: null,
                    marqueeStartWorld: null,
                  };
                }
              } else {
                handleCanvasClick(world);
              }
            }
          }}
          onMouseMove={(e) => {
            const renderer = rendererRef.current;
            const rect = containerRef.current?.getBoundingClientRect();
            if (!renderer || !rect) return;
            const world = renderer.camera.screenToWorld({
              x: e.clientX - rect.left,
              y: e.clientY - rect.top,
            });
            const st = panStateRef.current;
            if (st.active) {
              const totalDist = Math.hypot(e.clientX - st.startX, e.clientY - st.startY);
              if (totalDist > 3) {
                st.moved = true;
              }
              if (st.mode === "pan" && (st.button !== 0 || st.moved)) {
                const dx = e.clientX - st.lastX;
                const dy = e.clientY - st.lastY;
                renderer.camera.panByScreen(dx, dy);
                renderer.invalidateStatic();
                if (!isPanning) setIsPanning(true);
              } else if (st.mode === "marquee" && st.marqueeStartWorld) {
                setMarqueeRect({ start: st.marqueeStartWorld, end: world });
              } else if (
                st.mode === "drag_elements" &&
                st.dragOriginWorld &&
                st.draggingElementIds.length > 0 &&
                st.moved
              ) {
                // Live 60 FPS visual preview while dragging components/wires/labels
                const snappedNow = snapToGridMm(world, 1.27);
                const dx = snappedNow.x - st.dragOriginWorld.x;
                const dy = snappedNow.y - st.dragOriginWorld.y;
                renderer.setOverlayState({
                  dragPreview: {
                    elementIds: new Set(st.draggingElementIds),
                    dx,
                    dy,
                    rubberBand: tool === "drag" || e.shiftKey,
                  },
                });
              }
              st.lastX = e.clientX;
              st.lastY = e.clientY;
            } else if ((tool === "select" || tool === "drag") && schematic) {
              const hovered = hitTestSchematic(schematic, world);
              const isElem = Boolean(
                hovered && (hovered.kind === "component" || hovered.kind === "label"),
              );
              if (isElem !== hoverInteractive) setHoverInteractive(isElem);
            }
            renderer.setOverlayState({ cursorWorld: world });
            setCursorMm(snapToGridMm(world, 1.27));
          }}
          onMouseUp={(e) => {
            const st = panStateRef.current;
            if (!st.active) return;
            const renderer = rendererRef.current;
            const rect = containerRef.current?.getBoundingClientRect();
            renderer?.setOverlayState({ dragPreview: null });
            if (
              st.mode === "marquee" &&
              st.marqueeStartWorld &&
              st.moved &&
              renderer &&
              rect
            ) {
              const endWorld = renderer.camera.screenToWorld({
                x: e.clientX - rect.left,
                y: e.clientY - rect.top,
              });
              const hits = renderer.getSpatialIndex().queryRect(st.marqueeStartWorld, endWorld);
              setSelectedIds(new Set(hits.map((h) => h.id)));
            } else if (
              st.mode === "drag_elements" &&
              st.draggingElementIds.length > 0 &&
              st.dragOriginWorld &&
              st.moved &&
              renderer &&
              rect &&
              schematic
            ) {
              const endWorld = snapToGridMm(
                renderer.camera.screenToWorld({
                  x: e.clientX - rect.left,
                  y: e.clientY - rect.top,
                }),
                1.27,
              );
              const dx = endWorld.x - st.dragOriginWorld.x;
              const dy = endWorld.y - st.dragOriginWorld.y;
              if (Math.abs(dx) > 1e-6 || Math.abs(dy) > 1e-6) {
                if (tool === "drag" || e.shiftKey) {
                  const rbCmd = buildRubberBandDragCommand(
                    schematic,
                    st.draggingElementIds,
                    dx,
                    dy,
                  );
                  if (rbCmd) executeCommand(rbCmd);
                } else {
                  const first = st.draggingElementIds[0]!;
                  executeCommand({
                    op: "move_elements",
                    sheetId: schematic.sheets[0].id,
                    elementIds: [first, ...st.draggingElementIds.slice(1)],
                    dx,
                    dy,
                  });
                }
              }
            } else if (!st.moved && st.pendingClickWorld) {
              handleCanvasClick(st.pendingClickWorld, st.pendingShift);
            }
            st.active = false;
            st.mode = "idle";
            st.draggingElementIds = [];
            st.pendingClickWorld = null;
            st.marqueeStartWorld = null;
            setMarqueeRect(null);
            setIsPanning(false);
            setIsDraggingElements(false);
          }}
          onMouseLeave={() => {
            panStateRef.current.active = false;
            panStateRef.current.mode = "idle";
            panStateRef.current.draggingElementIds = [];
            setMarqueeRect(null);
            setIsPanning(false);
            setIsDraggingElements(false);
            setHoverInteractive(false);
            rendererRef.current?.setOverlayState({ cursorWorld: null, dragPreview: null });
          }}
        >
          <canvas ref={staticCanvasRef} className="absolute inset-0" />
          <canvas ref={overlayCanvasRef} className="pointer-events-none absolute inset-0" />

          {probeInfo && <output data-testid="probe-info" className="pointer-events-none absolute bottom-3 left-3 rounded bg-slate-900 px-2 py-1 text-xs text-white">{probeInfo}</output>}

          {/* Empty-State Quick Onboarding Card */}
          {!activeDocMeta && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6">
              <div className="eda-surface-hud pointer-events-auto max-w-md rounded-xl border border-slate-700/70 bg-slate-900/85 p-6 text-center shadow-2xl backdrop-blur-md">
                <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center">
                  <IconLogo className="h-10 w-10" />
                </div>
                <h2 className="text-base font-semibold text-slate-100">
                  {locale === "zh" ? "欢迎使用 ArcEDA 在线电路工作台" : "Welcome to ArcEDA Workbench"}
                </h2>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
                  {locale === "zh"
                    ? "从左侧新建原理图，或一键导入经典模拟电路并按 F5 运行实时 ngspice 仿真。"
                    : "Create a schematic on the left or load a built-in example circuit and press F5 to simulate."}
                </p>
                {examples[0] && (
                  <button
                    type="button"
                    onClick={() => void handleImportExample(examples[0]!.id)}
                    className="mt-4 rounded-md bg-sky-600 px-4 py-2 text-xs font-medium text-white shadow hover:bg-sky-500"
                  >
                    {locale === "zh"
                      ? `一键体验：${localizeExample(examples[0]!, locale).name}`
                      : `Quick Start: ${examples[0]!.name}`}
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Floating Glass Coordinate & Zoom HUD */}
          <div className="eda-surface-hud pointer-events-auto absolute bottom-3 right-3 flex items-center gap-2 rounded-lg border border-slate-700/70 bg-slate-900/80 px-2.5 py-1 text-[11px] text-slate-300 shadow-lg backdrop-blur-md">
            <span className="font-mono text-slate-300">
              X {formatCoord(cursorMm.x)} · Y {formatCoord(cursorMm.y)}
            </span>
            <div className="h-3.5 w-px bg-slate-700" />
            <div className="flex items-center gap-0.5 font-mono">
              <button
                type="button"
                onClick={() => handleZoomStep(1 / 1.2)}
                className="rounded px-1.5 py-0.5 hover:bg-slate-800"
                title="Zoom Out"
              >
                −
              </button>
              <button
                type="button"
                onClick={handleZoomReset}
                className="rounded px-1.5 py-0.5 text-[10px] text-sky-400 hover:bg-slate-800"
                title="Reset View"
              >
                Fit
              </button>
              <button
                type="button"
                onClick={() => handleZoomStep(1.2)}
                className="rounded px-1.5 py-0.5 hover:bg-slate-800"
                title="Zoom In"
              >
                +
              </button>
            </div>
          </div>
        </main>

        {/* Right Sidebar: Property Inspector & Simulation Config */}
        <aside className="eda-surface-panel flex w-72 shrink-0 flex-col gap-3 overflow-y-auto border-l border-slate-800/90 bg-[#111827]/95 p-2.5 text-xs">
          {/* Context Inspector: Selected Component OR Schematic Overview Stats */}
          {selectedComp && schematic ? (
            <div className="eda-surface-card space-y-2.5 rounded-lg border border-amber-500/30 bg-slate-950/70 p-2.5">
              <div className="flex items-center justify-between">
                <div className="font-semibold text-amber-300">
                  {t.componentTitle(selectedComp.ref)}
                </div>
                <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-400">
                  {localizeSymbolName(
                    selectedComp.symbol,
                    schematic.libSymbols[selectedComp.symbol]?.name ?? selectedComp.symbol,
                    locale,
                  )}
                </span>
              </div>
              <ModelBinding key={selectedComp.id + JSON.stringify(selectedComp.simOverride)}
                items={libraryItems} pins={schematic.libSymbols[selectedComp.symbol]?.pins ?? []}
                zh={locale === "zh"} initial={selectedComp.simOverride}
                save={binding => executeCommand({
                  op: "update_component_sim", sheetId: schematic.sheets[0].id,
                  componentId: selectedComp.id,
                  simOverride: binding ? {...selectedComp.simOverride, ...binding} : null,
                })} />
              <div className="grid grid-cols-4 gap-1 text-[10px]">
                <button
                  type="button"
                  onClick={() =>
                    executeCommand({
                      op: "rotate_components",
                      sheetId: schematic.sheets[0].id,
                      componentIds: [selectedComp.id],
                      deltaDeg: 90,
                    })
                  }
                  className="rounded border border-slate-700 bg-slate-800/80 py-1 hover:border-sky-500"
                >
                  {locale === "zh" ? "旋转" : "Rot"}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    executeCommand({
                      op: "mirror_components",
                      sheetId: schematic.sheets[0].id,
                      componentIds: [selectedComp.id],
                      axis: "x",
                    })
                  }
                  className="rounded border border-slate-700 bg-slate-800/80 py-1 hover:border-sky-500"
                >
                  {locale === "zh" ? "镜像X" : "Flip X"}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    executeCommand({
                      op: "mirror_components",
                      sheetId: schematic.sheets[0].id,
                      componentIds: [selectedComp.id],
                      axis: "y",
                    })
                  }
                  className="rounded border border-slate-700 bg-slate-800/80 py-1 hover:border-sky-500"
                >
                  {locale === "zh" ? "镜像Y" : "Flip Y"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    executeCommand({
                      op: "delete_elements",
                      sheetId: schematic.sheets[0].id,
                      elementIds: [selectedComp.id],
                    });
                    setSelectedIds(new Set());
                  }}
                  className="rounded border border-rose-500/40 bg-rose-500/15 py-1 text-rose-300 hover:bg-rose-500/25"
                >
                  {locale === "zh" ? "删除" : "Del"}
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <label className="block">
                  <span className="text-[10px] text-slate-400">{t.refDes}</span>
                  <input
                    value={selectedComp.ref}
                    onChange={(e) =>
                      executeCommand({
                        op: "update_component_properties",
                        sheetId: schematic.sheets[0].id,
                        componentId: selectedComp.id,
                        ref: e.target.value,
                      })
                    }
                    className="mt-0.5 w-full rounded-md border border-slate-700 bg-slate-900 px-2 py-1 font-mono outline-none focus:border-sky-500"
                  />
                </label>
                <label className="block">
                  <span className="text-[10px] text-slate-400">{t.valueExpr}</span>
                  <input
                    value={selectedComp.properties["value"] ?? ""}
                    onChange={(e) =>
                      executeCommand({
                        op: "update_component_properties",
                        sheetId: schematic.sheets[0].id,
                        componentId: selectedComp.id,
                        properties: { value: e.target.value },
                      })
                    }
                    className="mt-0.5 w-full rounded-md border border-slate-700 bg-slate-900 px-2 py-1 font-mono outline-none focus:border-sky-500"
                  />
                </label>
              </div>
              {resistorMilliTrap && (
                <div className="rounded border border-amber-500/60 bg-amber-500/10 p-2 text-[11px] text-amber-200">
                  <div>{t.milliWarning}</div>
                  <button
                    type="button"
                    onClick={() => {
                      const fixed = (selectedComp.properties["value"] ?? "").replace(/[mM]/, "Meg");
                      executeCommand({
                        op: "update_component_properties",
                        sheetId: schematic.sheets[0].id,
                        componentId: selectedComp.id,
                        properties: { value: fixed },
                      });
                    }}
                    className="mt-1 rounded bg-amber-500/30 px-2 py-0.5 font-medium hover:bg-amber-500/40"
                  >
                    {t.fixToMeg}
                  </button>
                </div>
              )}
              <label className="flex items-center gap-2 text-[11px] text-slate-300">
                <input
                  type="checkbox"
                  checked={Boolean(selectedComp.excludeFromSim)}
                  onChange={(e) =>
                    executeCommand({
                      op: "update_component_properties",
                      sheetId: schematic.sheets[0].id,
                      componentId: selectedComp.id,
                      excludeFromSim: e.target.checked,
                    })
                  }
                />
                {t.excludeFromSim}
              </label>
            </div>
          ) : schematic ? (
            <div className="eda-surface-card rounded-lg border border-slate-800/90 bg-slate-950/60 p-2.5">
              <div className="mb-2 flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                <span>{locale === "zh" ? "原理图概览" : "Schematic Overview"}</span>
                <span
                  className={
                    connectivity?.diagnostics.length
                      ? "text-amber-400"
                      : "text-emerald-400"
                  }
                >
                  {connectivity?.diagnostics.length
                    ? `⚠ ${connectivity.diagnostics.length}`
                    : locale === "zh"
                      ? "✓ 拓扑正常"
                      : "✓ Clean"}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-1.5 text-center">
                <div className="rounded-md border border-slate-800/80 bg-slate-900/70 py-1.5">
                  <div className="font-mono text-sm font-semibold text-slate-100">
                    {schematic.sheets[0].components.length}
                  </div>
                  <div className="text-[10px] text-slate-400">
                    {locale === "zh" ? "元件" : "Parts"}
                  </div>
                </div>
                <div className="rounded-md border border-slate-800/80 bg-slate-900/70 py-1.5">
                  <div className="font-mono text-sm font-semibold text-slate-100">
                    {schematic.sheets[0].wires.length}
                  </div>
                  <div className="text-[10px] text-slate-400">
                    {locale === "zh" ? "导线" : "Wires"}
                  </div>
                </div>
                <div className="rounded-md border border-slate-800/80 bg-slate-900/70 py-1.5">
                  <div className="font-mono text-sm font-semibold text-sky-400">
                    {connectivity?.nets.length ?? 0}
                  </div>
                  <div className="text-[10px] text-slate-400">Net</div>
                </div>
              </div>
            </div>
          ) : null}

          {/* Simulation Config Panel */}
          <div className="space-y-2 rounded border border-slate-800 bg-slate-950/70 p-2.5">
            <div className="flex items-center justify-between">
              <div className="font-semibold uppercase tracking-wider text-sky-400">
                {t.simConfigTitle}
              </div>
              <button
                type="button"
                onClick={() => void handleSaveNewSimConfig()}
                disabled={!activeDocMeta}
                className="rounded border border-slate-700 px-1.5 py-0.5 text-[10px] hover:border-sky-500 disabled:opacity-40"
              >
                {t.saveConfig}
              </button>
            </div>
            {savedSimConfigs.length > 0 && (
              <select
                aria-label="Saved simulation config"
                value={activeSimConfigId}
                onChange={(e) => {
                  const found = savedSimConfigs.find((d) => d.id === e.target.value);
                  if (found) applySimConfigToForm(found);
                }}
                className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px]"
              >
                <option value="">{t.selectSavedConfig(savedSimConfigs.length)}</option>
                {savedSimConfigs.map((cfg) => (
                  <option key={cfg.id} value={cfg.id}>
                    {cfg.name}
                  </option>
                ))}
              </select>
            )}
            <div className="grid grid-cols-4 gap-1">
              {(["op", "dc", "ac", "tran"] as const).map((atype) => (
                <button
                  key={atype}
                  type="button"
                  onClick={() => setAnalysisType(atype)}
                  className={`rounded py-1 font-mono uppercase ${
                    analysisType === atype
                      ? "bg-sky-600 text-white"
                      : "bg-slate-800 text-slate-300 hover:bg-slate-700"
                  }`}
                >
                  {atype}
                </button>
              ))}
            </div>

            {analysisType === "ac" && (
              <div className="grid grid-cols-3 gap-1.5 font-mono text-[11px]">
                <label>
                  <span className="text-slate-400">fstart</span>
                  <input
                    value={acFstart}
                    onChange={(e) => setAcFstart(e.target.value)}
                    className="w-full rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5"
                  />
                </label>
                <label>
                  <span className="text-slate-400">fstop</span>
                  <input
                    value={acFstop}
                    onChange={(e) => setAcFstop(e.target.value)}
                    className="w-full rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5"
                  />
                </label>
                <label>
                  <span className="text-slate-400">pts/dec</span>
                  <input
                    value={acPoints}
                    onChange={(e) => setAcPoints(e.target.value)}
                    className="w-full rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5"
                  />
                </label>
              </div>
            )}

            {analysisType === "tran" && (
              <div className="grid grid-cols-2 gap-1.5 font-mono text-[11px]">
                <label>
                  <span className="text-slate-400">tstep (s)</span>
                  <input
                    value={tranTstep}
                    onChange={(e) => setTranTstep(e.target.value)}
                    className="w-full rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5"
                  />
                </label>
                <label>
                  <span className="text-slate-400">tstop (s)</span>
                  <input
                    value={tranTstop}
                    onChange={(e) => setTranTstop(e.target.value)}
                    className="w-full rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5"
                  />
                </label>
              </div>
            )}

            {analysisType === "dc" && (
              <div className="grid grid-cols-2 gap-1.5 font-mono text-[11px]">
                <label>
                  <span className="text-slate-400">source</span>
                  <input
                    value={dcSource}
                    onChange={(e) => setDcSource(e.target.value)}
                    className="w-full rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5"
                  />
                </label>
                <label>
                  <span className="text-slate-400">step</span>
                  <input
                    value={dcStep}
                    onChange={(e) => setDcStep(e.target.value)}
                    className="w-full rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5"
                  />
                </label>
                <label>
                  <span className="text-slate-400">start</span>
                  <input
                    value={dcStart}
                    onChange={(e) => setDcStart(e.target.value)}
                    className="w-full rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5"
                  />
                </label>
                <label>
                  <span className="text-slate-400">stop</span>
                  <input
                    value={dcStop}
                    onChange={(e) => setDcStop(e.target.value)}
                    className="w-full rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5"
                  />
                </label>
              </div>
            )}

            <label className="block">
              <span className="text-[11px] text-slate-400">{t.spiceDirectives}</span>
              <textarea
                rows={3}
                value={directivesText}
                onChange={(e) => setDirectivesText(e.target.value)}
                placeholder=".param Rload=10k&#10;.options reltol=1e-4"
                className="mt-0.5 w-full rounded border border-slate-700 bg-slate-900 p-1.5 font-mono text-[11px]"
              />
            </label>
          </div>

          {/* Live Resolved Nets */}
          <div className="eda-surface-card space-y-2 rounded-lg border border-slate-800/90 bg-slate-950/60 p-2.5 text-[11px]">
            <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              <span>{t.resolvedNets(connectivity?.nets.length ?? 0)}</span>
              <span className="font-normal normal-case text-slate-500">
                {locale === "zh" ? "点击探测" : "Click to probe"}
              </span>
            </div>
            <ul className="space-y-1">
              {connectivity?.nets.map((n) => (
                <li key={n.name}>
                  <button
                    type="button"
                    onClick={() => toggleWaveformChannel(`V(${n.name})`)}
                    className="flex w-full items-center justify-between rounded-md border border-slate-800/80 bg-slate-900/70 px-2 py-1 font-mono text-slate-200 transition hover:border-sky-500/70 hover:text-sky-300"
                  >
                    <span className="flex items-center gap-1.5 truncate">
                      <span
                        className={`h-2 w-2 rounded-full ${
                          n.isGround ? "bg-emerald-400" : "bg-sky-400"
                        }`}
                      />
                      {n.name}
                      {n.isGround ? " (0)" : ""}
                    </span>
                    <span className="text-[10px] text-slate-500">{n.nodes.length} pin</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </aside>
      </div>

      {/* Resizable & Collapsible Bottom Dock */}
      <footer
        style={{ height: bottomCollapsed ? 38 : bottomHeight }}
        className="eda-surface-bar relative flex shrink-0 flex-col border-t border-slate-800/90 bg-[#111827] text-xs"
      >
        {/* Drag Resize Handle */}
        <div
          onMouseDown={startResizeBottom}
          title={locale === "zh" ? "拖拽调整底栏高度" : "Drag to resize bottom panel"}
          className="absolute -top-1 left-0 right-0 z-10 h-2 cursor-ns-resize transition hover:bg-sky-500/40"
        />

        <div className="flex h-9 shrink-0 items-center justify-between border-b border-slate-800/80 px-2.5">
          <div className="flex gap-1">
            {(
              [
                ["waveform", t.tabWaveform],
                ["mixed", locale === "zh" ? "混合信号" : "Mixed"],
                ["digital", locale === "zh" ? "数字仿真" : "Digital"],
                ["erc", `ERC · ${locale === "zh" ? "电气检查" : "Electrical check"} (${checks.length})`],
                ["validation", t.tabValidation],
                ["log", t.tabLog],
                ["mcp", t.tabMcp(mcpEvents.length)],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setBottomTab(id);
                  setBottomCollapsed(false);
                }}
                className={`rounded-t px-3 py-1.5 font-medium transition ${
                  bottomTab === id && !bottomCollapsed
                    ? "border-b-2 border-sky-400 text-sky-300"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2">
            <span className="font-mono text-[10px] text-slate-500">
              {simJob ? `${simJob.id} · ${simJob.status} · ${simJob.engineVersion}` : t.noActiveRun}
            </span>
            <button
              type="button"
              onClick={() => setBottomCollapsed((c) => !c)}
              className="rounded border border-slate-700 px-1.5 py-0.5 text-[10px] text-slate-400 hover:border-slate-500 hover:text-slate-200"
            >
              {bottomCollapsed ? "▲" : "▼"}
            </button>
          </div>
        </div>

        {!bottomCollapsed && (
          <div className="min-h-0 flex-1 overflow-hidden">
          {bottomTab === "mixed" && <div className="h-full overflow-auto p-2 text-xs">
            <button data-example-id="mixed" disabled={importing || !workspaceReady} className="rounded bg-sky-700 p-1 text-white" onClick={()=>void handleImportExample("mixed")}>{locale==="zh"?"新建并运行 RC 前馈示例":"Create and run RC demo"}</button>
            <span> RC1 ≥ 0.5 V → 1 · NOT · 0/3.3 V → RC2 · Δt 10 µs · {locale==="zh"?"仅固定示例，禁止反馈，X 中止":"Fixed demo only, no feedback, X aborts"}</span>
            {mixed && mixed.project===activeProject?.id && (typeof mixed.value==="string"?<div>{mixed.value}</div>:<MixedWave result={mixed.value}/>)}
          </div>}
          {bottomTab === "digital" && (
            <div data-testid="digital" className="h-full overflow-auto p-3 text-xs">
              {schematic && <div className="mb-3 flex flex-wrap items-center gap-2">
                {locale === "zh" ? "放置元件" : "Place"}
                {gates.map(g => <button key={g} className="rounded border border-slate-700 px-2 py-1" onClick={() => {
                  setPlacingSymbol(digitalSymbol(g));
                  setPlacingRotation(0);
                  setTool("place");
                }}>{g}</button>)}
              </div>}
              {!digital && (locale === "zh" ? "打开异或门示例或在空白图中放置数字元件" : "Open Digital XOR or place digital parts on a blank sheet")}
              {timed && digital && schematic && connectivity && <div className="mb-2 flex items-center gap-3">
                <button className="rounded bg-sky-700 px-2 py-1 text-white" data-testid="digital-step" onClick={() => {
                  const next = simulateDigital(schematic, connectivity, digital)!;
                  setTrace([...trace.slice(0,-1), digital, next].slice(-24));
                }}>{locale === "zh" ? "步进" : "Step"} +1 ns</button>
                <button data-testid="digital-reset" onClick={() => setTrace([])}>{locale === "zh" ? "复位" : "Reset"}</button>
                <strong>t = {digital.ns} ns</strong>
                <span>{locale === "zh" ? "初始 CLK、Q 为 0 · 周期 2 ns · ↑ 采样 · X 未知" : "Initial CLK, Q = 0 · Period 2 ns · ↑ sample · X unknown"}</span>
              </div>}
              {digital && schematic && <div className="flex flex-wrap gap-3">
                {schematic.sheets[0].components.filter(c => !c.excludeFromSim).map(c => {
                  const level = digital.values.get(c.id) ?? "X";
                  return gateOf(c.symbol) === "IN" ?
                    <button key={c.id} className="rounded bg-sky-700 px-3 py-1 text-white" onClick={() => executeCommand({
                      op: "update_component_properties", sheetId: schematic.sheets[0].id, componentId: c.id,
                      properties: { value: level === "1" ? "0" : "1" },
                    })}>{c.ref} · {level}</button> :
                    <output key={c.id} className="p-1 font-mono text-emerald-400">{c.ref} {gateOf(c.symbol)} = {level}</output>;
                })}
              </div>}
              {timed && digital && schematic && <DigitalWave frames={[...trace.slice(0,-1), digital]} parts={schematic.sheets[0].components.filter(c => !c.excludeFromSim)} />}
              {digital && [...digital.errors].map(error => <div className="mt-2 text-amber-400" key={error}>{error}</div>)}
            </div>
          )}
          {bottomTab === "waveform" && (
            <WaveformViewer
              job={simJob}
              waves={waves}
              selectedChannels={selectedChannels}
              onToggleChannel={(name) => { locateChannel(name); toggleWaveformChannel(name); }}
              measurement={measurement}
              onMeasureChannel={(ch) => {
                if (simJob) {
                  void apiClient
                    .measureSimulation(simJob.id, ch)
                    .then(setMeasurement)
                    .catch((err) => appendLog(`Measure failed: ${String(err)}`));
                }
              }}
              pinnedTraces={pinnedTraces}
              onPinActiveTraces={handlePinActiveTraces}
              onUnpinTrace={(id) => setPinnedTraces((prev) => prev.filter((p) => p.id !== id))}
              isZoomed={waveZoom.xMin !== undefined || waveZoom.xMax !== undefined}
              onZoomWindow={(xMin, xMax) => {
                setWaveZoom({ xMin, xMax });
                if (simJob) {
                  void fetchWavesAndMeasure(simJob, selectedChannels, xMin, xMax);
                }
              }}
              onPopOut={() =>
                window.open(`?popout=waveform&channel=${waveChannel}`, waveChannel, "width=1100,height=640")
              }
              locale={locale}
            />
          )}

          {bottomTab === "erc" && (
            <div className="h-full overflow-y-auto p-3" data-testid="erc-report">
              {!schematic ? (locale === "zh" ? "请打开原理图" : "Open a schematic") :
                !checks.length ? t.noIssues : checks.map((item, i) => (
                <button key={i} type="button" className="block w-full rounded p-2 text-left text-amber-400 hover:bg-slate-800"
                  onClick={() => {
                    setTool("select");
                    setPlacingSymbol(null);
                    setWireStart(null);
                    setSelectedIds(new Set([item.id]));
                    const renderer = rendererRef.current;
                    const rect = containerRef.current?.getBoundingClientRect();
                    if (renderer && rect) {
                      const camera = renderer.camera;
                      camera.offsetX = rect.width / 2 - item.at.x * camera.scale;
                      camera.offsetY = rect.height / 2 - item.at.y * camera.scale;
                      renderer.invalidateStatic();
                      renderer.invalidateOverlay();
                    }
                  }}>
                  ⚠ {locale === "zh" ? ({
                    missing_ground: "缺少参考地",
                    unconnected_pin: "引脚未连接",
                    power_short: "电源网络短接",
                    output_conflict: "可能存在输出冲突",
                  })[item.code] : item.code.replaceAll("_", " ")} · {item.detail} → {item.ref}.{item.pin}
                </button>
              ))}
            </div>
          )}
          {bottomTab === "validation" && (
            <div className="grid h-full grid-cols-2 gap-2 overflow-hidden p-2">
              <div className="overflow-y-auto rounded border border-slate-800 bg-slate-950 p-2 font-mono text-[11px]">
                <div className="mb-1 font-semibold text-slate-300">{t.preSimIssues}</div>
                {validation?.issues.length ? (
                  validation.issues.map((iss, i) => (
                    <div
                      key={i}
                      className={iss.severity === "error" ? "text-rose-400" : "text-amber-300"}
                    >
                      [{iss.severity.toUpperCase()} · {iss.code}] {iss.message}
                    </div>
                  ))
                ) : (
                  <div className="text-emerald-400">{t.noIssues}</div>
                )}
              </div>
              <pre className="overflow-auto rounded border border-slate-800 bg-slate-950 p-2 font-mono text-[11px] text-slate-300">
                {simArtifacts?.netlist || validation?.netlist || t.netlistPlaceholder}
              </pre>
            </div>
          )}

          {bottomTab === "log" && (
            <div className="grid h-full grid-cols-2 gap-2 overflow-hidden p-2">
              <div className="overflow-y-auto rounded border border-slate-800 bg-slate-950 p-2 font-mono text-[11px] text-slate-400">
                {simArtifacts?.hints.map((h, i) => (
                  <div key={i} className="mb-2 rounded border border-rose-500/40 bg-rose-500/10 p-1.5 text-rose-200">
                    <div className="font-semibold">[{h.code}] {h.message}</div>
                    <div className="text-slate-300">{h.suggestion}</div>
                  </div>
                ))}
                {logs.map((line, i) => (
                  <div key={i}>{line}</div>
                ))}
              </div>
              <pre className="overflow-auto rounded border border-slate-800 bg-slate-950 p-2 font-mono text-[11px] text-slate-400">
                {simArtifacts?.log || t.logPlaceholder}
              </pre>
            </div>
          )}
          {bottomTab === "mcp" && (
            <div className="h-full overflow-y-auto p-2 font-mono text-[11px]">
              {mcpEvents.length === 0 ? (
                <div className="flex h-full items-center justify-center text-slate-500">
                  {t.mcpWaiting}
                </div>
              ) : (
                <ul className="space-y-1.5">
                  {mcpEvents.map((ev) => (
                    <li
                      key={ev.id}
                      className="flex items-center justify-between rounded border border-purple-500/30 bg-purple-500/10 px-3 py-1.5"
                    >
                      <div>
                        <span className="text-slate-400">[{ev.time}]</span>{" "}
                        <span className="font-semibold text-purple-300">{ev.message}</span>{" "}
                        <span className="text-slate-400">
                          (r{ev.previousRevision} → r{ev.revision}, {t.itemsCount(ev.affectedCount)})
                        </span>
                      </div>
                      <button
                        type="button"
                        disabled={syncState !== "saved" || activeDocMeta?.id !== ev.documentId || activeDocMeta.revision !== ev.revision}
                        onClick={() => void handleRollbackMcp(ev.documentId, ev.previousRevision)}
                        className="rounded border border-rose-500/60 bg-rose-500/20 px-2 py-0.5 text-rose-200 hover:bg-rose-500/30"
                      >
                        {t.rollbackTo(ev.previousRevision)}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
          </div>
        )}

        {/* Dynamic Shortcut Hint Bar */}
        {!bottomCollapsed && (
          <div className="eda-surface-bar flex h-6 shrink-0 items-center justify-between border-t border-slate-800/80 bg-[#0b101d] px-3 text-[11px] text-slate-400">
            <span className="truncate">{hintText}</span>
            <span className="hidden shrink-0 xl:inline">{t.hintPanZoom}</span>
          </div>
        )}
      </footer>

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        commands={paletteCommands}
        locale={locale}
      />

      <KeybindingsModal
        open={keybindingsOpen}
        onClose={() => setKeybindingsOpen(false)}
        preset={shortcutPreset}
        overrides={shortcutOverrides}
        onSave={(next) => {
          setShortcutOverrides(next);
          saveShortcutOverrides(next);
        }}
        locale={locale}
      />

      <RevisionHistoryModal
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
        currentRevision={activeDocMeta?.revision ?? 1}
        revisions={revisions}
        onRestore={(rev) => {
          if (activeDocMeta) {
            void handleRollbackMcp(activeDocMeta.id, rev).then(() => setHistoryOpen(false));
          }
        }}
        locale={locale}
      />
    </div>
  );
}

function DigitalWave({ frames, parts }: { frames: DigitalFrame[]; parts: {id:string;ref:string}[] }) {
  return <svg data-testid="digital-wave" className="mt-2 font-mono" width={90+frames.length*44} height={22+parts.length*24}>
    <text x={0} y={13} fill="currentColor">ns</text>
    {frames.map((f,i) => <text key={f.ns} x={90+i*44} y={13} fill="currentColor">{f.ns}</text>)}
    {parts.map((c,row) => <g key={c.id} transform={`translate(0 ${20+row*24})`}>
      <text y={14} fill="currentColor">{c.ref}</text>
      {frames.map((f,i) => {
        const value = f.values.get(c.id) ?? "X";
        const prev = frames[i-1]?.values.get(c.id);
        const y = value === "1" ? 2 : 17;
        return value === "X" ? <text key={f.ns} x={90+i*44} y={14} fill="#f59e0b">X</text> :
          <path key={f.ns} stroke="#10b981" strokeWidth={2} fill="none" d={`M${90+i*44} ${prev && prev !== "X" && prev !== value ? 19-y : y} V${y} h44`}/>;
      })}
    </g>)}
  </svg>;
}
