import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { resolveConnectivity } from "@arceda/core";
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
  needsAutoTJunction,
} from "../editor-core/hitTest.js";
import { DualLayerCanvasRenderer } from "../editor-core/renderer.js";
import { WaveformViewer } from "../plugins/waveform-basic/WaveformViewer.js";

type EditorTool = "select" | "wire" | "place" | "label" | "probe";
type LeftTab = "project" | "library";
type BottomTab = "waveform" | "validation" | "log";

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
  const [schematic, setSchematic] = useState<SchematicDocument | null>(null);
  const [plugins, setPlugins] = useState<PluginDto[]>([]);
  const [libraryItems, setLibraryItems] = useState<LibraryItemDto[]>([]);
  const [libQuery, setLibQuery] = useState("");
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
  const [marqueeRect, setMarqueeRect] = useState<{ start: Point; end: Point } | null>(null);
  const [cursorMm, setCursorMm] = useState<Point>({ x: 0, y: 0 });
  const [unit, setUnit] = useState<"mm" | "mil">("mm");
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

  const bootstrapWorkspace = useCallback(async () => {
    try {
      const me = await apiClient.authMe();
      setAuthState(me);
      if (!me.authenticated) return;
      const [prjs, pls, items, exs] = await Promise.all([
        apiClient.listProjects(),
        apiClient.listPlugins(),
        apiClient.listLibraryItems(),
        apiClient.listExamples(),
      ]);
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
  }, [bootstrapWorkspace]);

  // Load project documents
  useEffect(() => {
    if (!activeProject) {
      setDocuments([]);
      setActiveDocMeta(null);
      setSchematic(null);
      return;
    }
    void (async () => {
      try {
        const docs = await apiClient.listDocuments(activeProject.id);
        setDocuments(docs);
        const firstSch = docs.find((d) => d.kind === "schematic") ?? null;
        setActiveDocMeta(firstSch);
      } catch (err) {
        appendLog(`Failed to load documents: ${String(err)}`);
      }
    })();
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
      marqueeRect,
      wireStart,
      wireHorizontalFirst: wireHorizFirst,
      placingSymbol: tool === "place" ? placingSymbol : null,
      placingRotation,
    });
  }, [selectedIds, marqueeRect, wireStart, wireHorizFirst, tool, placingSymbol, placingRotation]);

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
    async (job: SimulationJobDto, channels: string[]) => {
      if (job.status !== "succeeded") return;
      try {
        const w = await apiClient.getSimulationWaves(job.id, channels);
        setWaves(w);
        if (channels[0] && job.waveformMetadata?.analysisType !== "op") {
          const m = await apiClient.measureSimulation(job.id, channels[0]);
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

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) {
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
      if (k === "w") {
        setTool("wire");
        setWireStart(null);
      } else if (k === "v") {
        setTool("select");
      } else if (k === "l") {
        setTool("label");
      } else if (k === "p") {
        setTool("probe");
      } else if (k === "r") {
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
      } else if (k === "x" || k === "y") {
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
              axis: k,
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
    return resolveConnectivity(schematic);
  }, [schematic]);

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

  const handleImportExample = async (exampleId: string) => {
    let targetProject = activeProject;
    try {
      if (!targetProject) {
        targetProject = await apiClient.createProject("Examples");
        setProjects((prev) => [targetProject!, ...prev]);
        setActiveProject(targetProject);
      }
      const imported = await apiClient.importExample(targetProject.id, exampleId);
      setDocuments((prev) => [imported.schematic, ...imported.simulationConfigs, ...prev]);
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
    }
  };

  const handleCanvasClick = (worldPt: Point, additive = false) => {
    if (!schematic) return;
    const sheetId = schematic.sheets[0].id;
    const snapped = snapToGridMm(worldPt, 1.27);

    if (tool === "place" && placingSymbol) {
      const ref = nextRefForPrefix(schematic, placingSymbol.referencePrefix);
      const defaultVal = placingSymbol.simDefaults?.defaultParams?.["value"];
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
      const name = window.prompt("Net Label Name:", "VOUT");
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

    const hit = hitTestSchematic(schematic, worldPt);
    if (!hit) {
      if (!additive) setSelectedIds(new Set());
      return;
    }

    if (tool === "probe") {
      if (hit.kind === "wire" && hit.netName) {
        toggleWaveformChannel(`V(${hit.netName})`);
      } else if (hit.kind === "label") {
        toggleWaveformChannel(`V(${hit.name})`);
      } else if (hit.kind === "component") {
        toggleWaveformChannel(`I(${hit.ref})`);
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

  const filteredLib = useMemo(() => {
    const q = libQuery.trim().toLowerCase();
    if (!q) return libraryItems;
    return libraryItems.filter(
      (i) =>
        i.name.toLowerCase().includes(q) ||
        i.id.toLowerCase().includes(q) ||
        i.category.toLowerCase().includes(q),
    );
  }, [libraryItems, libQuery]);

  const formatCoord = (mm: number) =>
    unit === "mm" ? `${mm.toFixed(2)} mm` : `${(mm / 0.0254).toFixed(0)} mil`;

  const hintText =
    tool === "wire"
      ? "Wire Mode: Click start & end · Space: Flip 90° corner · Auto T-Junction · Esc: Cancel"
      : tool === "place"
        ? `Place ${placingSymbol?.name ?? ""}: Click to place · R: Rotate (${placingRotation}°) · Esc: Cancel`
        : tool === "probe"
          ? "Cross-Probe Mode: Click any wire/label for V(net) or component for I(ref)"
          : "V: Select · Shift+Drag: Box Select · W: Wire · L: Label · P: Probe · R/X/Y: Rotate/Mirror · Ctrl+C/V/Z/S · F5: Sim";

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
            <p className="mt-1 text-xs text-slate-400">Sign in to access this workspace.</p>
          </div>
          <label className="block text-xs">
            <span className="text-slate-300">Password</span>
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
            Sign In
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="flex h-screen w-screen flex-col bg-slate-950 text-slate-100">
      {/* Top Toolbar */}
      <header className="flex h-11 items-center justify-between border-b border-slate-800 bg-slate-900 px-3 text-xs">
        <div className="flex items-center gap-2">
          <span className="font-semibold tracking-wide text-sky-400">ArcEDA</span>
          <div className="mx-1 h-4 w-px bg-slate-700" />
          {(
            [
              ["select", "Select (V)"],
              ["wire", "Wire (W)"],
              ["label", "Label (L)"],
              ["probe", "Probe (P)"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setTool(id);
                setWireStart(null);
              }}
              className={`rounded px-2 py-1 ${
                tool === id
                  ? "bg-sky-600 text-white"
                  : "bg-slate-800 text-slate-300 hover:bg-slate-700"
              }`}
            >
              {label}
            </button>
          ))}

          <div className="mx-1 h-4 w-px bg-slate-700" />
          <button
            type="button"
            onClick={handleUndo}
            className="rounded bg-slate-800 px-2 py-1 hover:bg-slate-700"
          >
            Undo
          </button>
          <button
            type="button"
            onClick={handleRedo}
            className="rounded bg-slate-800 px-2 py-1 hover:bg-slate-700"
          >
            Redo
          </button>
          <button
            type="button"
            onClick={handleSaveCheckpoint}
            disabled={!activeDocMeta}
            className="rounded bg-slate-800 px-2 py-1 hover:bg-slate-700 disabled:opacity-40"
          >
            Checkpoint (Ctrl+S)
          </button>
          <button
            type="button"
            onClick={() => void handleRunSimulation()}
            disabled={!activeDocMeta || simRunning}
            className="rounded bg-emerald-600 px-3 py-1 font-medium text-white hover:bg-emerald-500 disabled:opacity-40"
          >
            {simRunning ? "Simulating..." : "▶ Run Sim (F5)"}
          </button>
        </div>

        <div className="flex items-center gap-3 text-slate-400">
          <span
            className={`text-[11px] ${
              syncState === "saved"
                ? "text-emerald-400"
                : syncState === "error"
                  ? "text-rose-400"
                  : "text-amber-300"
            }`}
          >
            {syncState === "saved"
              ? activeDocMeta
                ? `Saved r${activeDocMeta.revision}`
                : "Ready"
              : syncState === "saving"
                ? "Autosaving..."
                : syncState === "dirty"
                  ? "Local Draft"
                  : "Sync Error"}
          </span>
          <button
            type="button"
            onClick={() => setUnit((u) => (u === "mm" ? "mil" : "mm"))}
            className="rounded border border-slate-700 px-2 py-0.5 hover:border-slate-500"
          >
            {unit}
          </button>
          <span className="font-mono">
            {formatCoord(cursorMm.x)}, {formatCoord(cursorMm.y)}
          </span>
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
              className="rounded border border-slate-700 px-2 py-0.5 text-slate-300 hover:border-rose-500 hover:text-rose-300"
            >
              Sign Out
            </button>
          )}
        </div>
      </header>

      {/* Main 3-Column Area */}
      <div className="flex min-h-0 flex-1">
        {/* Left Sidebar: Project / Library */}
        <aside className="flex w-64 flex-col border-r border-slate-800 bg-slate-900/75 text-xs">
          <div className="flex border-b border-slate-800">
            <button
              type="button"
              onClick={() => setLeftTab("project")}
              className={`flex-1 py-2 font-medium ${
                leftTab === "project"
                  ? "border-b-2 border-sky-400 text-sky-300"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              Project & Examples
            </button>
            <button
              type="button"
              onClick={() => setLeftTab("library")}
              className={`flex-1 py-2 font-medium ${
                leftTab === "library"
                  ? "border-b-2 border-sky-400 text-sky-300"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              Library ({libraryItems.length})
            </button>
          </div>

          {leftTab === "project" ? (
            <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3">
              <div>
                <div className="mb-1 font-semibold uppercase tracking-wider text-slate-400">
                  Projects
                </div>
                <div className="mb-1.5 flex gap-1">
                  <input
                    value={newProjectName}
                    onChange={(e) => setNewProjectName(e.target.value)}
                    placeholder="New project..."
                    className="min-w-0 flex-1 rounded border border-slate-700 bg-slate-950 px-2 py-1"
                  />
                  <button
                    type="button"
                    onClick={() => void handleCreateProject()}
                    className="rounded bg-slate-800 px-2 py-1 hover:bg-slate-700"
                  >
                    +
                  </button>
                </div>
                <ul className="max-h-28 space-y-0.5 overflow-y-auto">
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
              </div>

              <div>
                <div className="mb-1 font-semibold uppercase tracking-wider text-slate-400">
                  Schematics
                </div>
                {activeProject && (
                  <div className="mb-1.5 flex gap-1">
                    <input
                      value={newDocName}
                      onChange={(e) => setNewDocName(e.target.value)}
                      placeholder="New schematic..."
                      className="min-w-0 flex-1 rounded border border-slate-700 bg-slate-950 px-2 py-1"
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
                <ul className="max-h-32 space-y-0.5 overflow-y-auto">
                  {documents
                    .filter((d) => d.kind === "schematic")
                    .map((d) => (
                      <li key={d.id}>
                        <button
                          type="button"
                          onClick={() => setActiveDocMeta(d)}
                          className={`w-full truncate rounded px-2 py-1 text-left ${
                            activeDocMeta?.id === d.id
                              ? "bg-sky-500/20 text-sky-300"
                              : "hover:bg-slate-800"
                          }`}
                        >
                          {d.name} <span className="text-slate-500">r{d.revision}</span>
                        </button>
                      </li>
                    ))}
                </ul>
              </div>

              <div className="border-t border-slate-800 pt-2">
                <div className="mb-1.5 font-semibold uppercase tracking-wider text-emerald-400">
                  Classic Examples (1-Click)
                </div>
                <ul className="space-y-1">
                  {examples.map((ex) => (
                    <li key={ex.id}>
                      <button
                        type="button"
                        onClick={() => void handleImportExample(ex.id)}
                        className="w-full rounded border border-slate-800 bg-slate-950/70 px-2 py-1.5 text-left hover:border-emerald-500/60 hover:bg-slate-800"
                      >
                        <div className="font-medium text-slate-200">{ex.name}</div>
                        <div className="line-clamp-2 text-[10px] text-slate-500">
                          {ex.description}
                        </div>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="mt-auto border-t border-slate-800 pt-2">
                <div className="mb-1 font-semibold uppercase tracking-wider text-slate-400">
                  Plugins ({plugins.length})
                </div>
                <ul className="space-y-0.5 text-[11px]">
                  {plugins.map((pl) => (
                    <li key={pl.id} className="flex justify-between font-mono">
                      <span className="truncate text-slate-300">{pl.id}</span>
                      <span
                        className={pl.status === "loaded" ? "text-emerald-400" : "text-rose-400"}
                      >
                        {pl.status}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          ) : (
            <div className="flex min-h-0 flex-1 flex-col p-3">
              <input
                value={libQuery}
                onChange={(e) => setLibQuery(e.target.value)}
                placeholder="Search symbols (R, C, NPN, OPAMP)..."
                className="mb-2 rounded border border-slate-700 bg-slate-950 px-2 py-1"
              />
              <ul className="flex-1 space-y-1 overflow-y-auto">
                {filteredLib.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setPlacingSymbol(item.data);
                        setPlacingRotation(0);
                        setTool("place");
                      }}
                      className={`w-full rounded border px-2 py-1.5 text-left ${
                        tool === "place" && placingSymbol?.id === item.id
                          ? "border-sky-500 bg-sky-500/20 text-sky-200"
                          : "border-slate-800 bg-slate-950/60 hover:border-slate-600"
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-medium text-slate-200">{item.name}</span>
                        <span className="rounded bg-slate-800 px-1 text-[10px] text-slate-400">
                          {item.category}
                        </span>
                      </div>
                      <div className="truncate font-mono text-[10px] text-slate-500">{item.id}</div>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </aside>

        {/* Center Dual-Layer Canvas */}
        <main
          ref={containerRef}
          className={`relative flex-1 overflow-hidden bg-slate-950 ${
            isPanning
              ? "cursor-grabbing"
              : spacePressed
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
              if (tool === "select") {
                if (e.shiftKey) {
                  // Shift+Drag draws a marquee selection box via rbush R-Tree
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
                const hit = schematic ? hitTestSchematic(schematic, world) : null;
                if (hit && (hit.kind === "component" || hit.kind === "label")) {
                  const dragIds = selectedIds.has(hit.id) ? [...selectedIds] : [hit.id];
                  if (!selectedIds.has(hit.id)) {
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
                    pendingShift: false,
                    draggingElementIds: dragIds,
                    dragOriginWorld: snapToGridMm(world, 1.27),
                    marqueeStartWorld: null,
                  };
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
              }
              st.lastX = e.clientX;
              st.lastY = e.clientY;
            }
            renderer.setOverlayState({ cursorWorld: world });
            setCursorMm(snapToGridMm(world, 1.27));
          }}
          onMouseUp={(e) => {
            const st = panStateRef.current;
            if (!st.active) return;
            const renderer = rendererRef.current;
            const rect = containerRef.current?.getBoundingClientRect();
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
                const first = st.draggingElementIds[0]!;
                executeCommand({
                  op: "move_elements",
                  sheetId: schematic.sheets[0].id,
                  elementIds: [first, ...st.draggingElementIds.slice(1)],
                  dx,
                  dy,
                });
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
          }}
          onMouseLeave={() => {
            panStateRef.current.active = false;
            panStateRef.current.mode = "idle";
            panStateRef.current.draggingElementIds = [];
            setMarqueeRect(null);
            setIsPanning(false);
            rendererRef.current?.setOverlayState({ cursorWorld: null });
          }}
        >
          <canvas ref={staticCanvasRef} className="absolute inset-0" />
          <canvas ref={overlayCanvasRef} className="pointer-events-none absolute inset-0" />
        </main>

        {/* Right Sidebar: Property Inspector & Simulation Config */}
        <aside className="flex w-72 flex-col gap-3 overflow-y-auto border-l border-slate-800 bg-slate-900/75 p-3 text-xs">
          {/* Selected Component Properties */}
          {selectedComp && schematic && (
            <div className="space-y-2 rounded border border-slate-800 bg-slate-950/70 p-2.5">
              <div className="font-semibold uppercase tracking-wider text-amber-300">
                Component: {selectedComp.ref}
              </div>
              <label className="block">
                <span className="text-[11px] text-slate-400">RefDes</span>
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
                  className="mt-0.5 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono"
                />
              </label>
              <label className="block">
                <span className="text-[11px] text-slate-400">Value / Expression</span>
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
                  className="mt-0.5 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono"
                />
              </label>
              {resistorMilliTrap && (
                <div className="rounded border border-amber-500/60 bg-amber-500/10 p-2 text-[11px] text-amber-200">
                  <div>SPICE 中 M 表示毫欧 (1e-3)，兆欧需写 Meg！</div>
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
                    一键改为 Meg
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
                Exclude from SPICE Simulation
              </label>
            </div>
          )}

          {/* Simulation Config Panel */}
          <div className="space-y-2 rounded border border-slate-800 bg-slate-950/70 p-2.5">
            <div className="font-semibold uppercase tracking-wider text-sky-400">
              SPICE Simulation Config
            </div>
            <div className="grid grid-cols-4 gap-1">
              {(["op", "dc", "ac", "tran"] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setAnalysisType(t)}
                  className={`rounded py-1 font-mono uppercase ${
                    analysisType === t
                      ? "bg-sky-600 text-white"
                      : "bg-slate-800 text-slate-300 hover:bg-slate-700"
                  }`}
                >
                  {t}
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
              <span className="text-[11px] text-slate-400">SPICE Directives (Escape Hatch)</span>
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
          <div className="space-y-1 text-[11px]">
            <div className="font-semibold uppercase tracking-wider text-slate-400">
              Resolved Nets ({connectivity?.nets.length ?? 0})
            </div>
            <div className="flex flex-wrap gap-1">
              {connectivity?.nets.map((n) => (
                <button
                  key={n.name}
                  type="button"
                  onClick={() => toggleWaveformChannel(`V(${n.name})`)}
                  className="rounded border border-slate-800 bg-slate-950 px-1.5 py-0.5 font-mono text-slate-300 hover:border-sky-500"
                >
                  {n.name}
                  {n.isGround ? " (0)" : ""}
                </button>
              ))}
            </div>
          </div>
        </aside>
      </div>

      {/* Bottom Multi-Tab Panel (Waveform / Validation & Netlist / Sim Log) */}
      <footer className="flex h-64 flex-col border-t border-slate-800 bg-slate-900 text-xs">
        <div className="flex items-center justify-between border-b border-slate-800 px-2">
          <div className="flex gap-1">
            {(
              [
                ["waveform", "Waveform (waveform-basic)"],
                ["validation", "Validation & Netlist"],
                ["log", "Simulation Log"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setBottomTab(id)}
                className={`px-3 py-1.5 font-medium ${
                  bottomTab === id
                    ? "border-b-2 border-sky-400 text-sky-300"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <span className="font-mono text-[10px] text-slate-500">
            {simJob ? `${simJob.id} · ${simJob.status} · ${simJob.engineVersion}` : "No active run"}
          </span>
        </div>

        <div className="min-h-0 flex-1 overflow-hidden">
          {bottomTab === "waveform" && (
            <WaveformViewer
              job={simJob}
              waves={waves}
              selectedChannels={selectedChannels}
              onToggleChannel={toggleWaveformChannel}
              measurement={measurement}
              onMeasureChannel={(ch) => {
                if (simJob) {
                  void apiClient
                    .measureSimulation(simJob.id, ch)
                    .then(setMeasurement)
                    .catch((err) => appendLog(`Measure failed: ${String(err)}`));
                }
              }}
            />
          )}

          {bottomTab === "validation" && (
            <div className="grid h-full grid-cols-2 gap-2 overflow-hidden p-2">
              <div className="overflow-y-auto rounded border border-slate-800 bg-slate-950 p-2 font-mono text-[11px]">
                <div className="mb-1 font-semibold text-slate-300">Pre-Sim Issues</div>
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
                  <div className="text-emerald-400">No topology issues reported.</div>
                )}
              </div>
              <pre className="overflow-auto rounded border border-slate-800 bg-slate-950 p-2 font-mono text-[11px] text-slate-300">
                {simArtifacts?.netlist || validation?.netlist || "* Run simulation to inspect SPICE netlist."}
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
                {simArtifacts?.log || "ngspice output log will appear here."}
              </pre>
            </div>
          )}
        </div>

        {/* Dynamic Shortcut Hint Bar */}
        <div className="flex h-6 items-center justify-between border-t border-slate-800 bg-slate-950 px-3 text-[11px] text-slate-400">
          <span>{hintText}</span>
          <span>左键空白/右键/Space/中键/双指滑动: 平移 · 滚轮/双指捏合: 缩放 · 1.27 mm Grid</span>
        </div>
      </footer>
    </div>
  );
}
