import type {
  DocumentCommand,
  SchematicDocument,
  SimulationConfigDocument,
  SymbolDefinition,
} from "@arceda/schema";

import type { Layout } from "@arceda/core";
export interface BoardContent extends Layout {
  kind: "pcb";
  schemaVersion: 1;
  schematicId: string;
  signature: string;
  width: number;
  height: number;
}

export interface ProjectDto {
  id: string;
  name: string;
  description: string;
  ownerId: string;
  createdAt: string;
  updatedAt: string;
}

export interface DocumentDto {
  id: string;
  projectId: string;
  kind: string;
  name: string;
  content: SchematicDocument | SimulationConfigDocument | BoardContent;
  schemaVersion: number;
  revision: number;
  ownerId: string;
  createdAt: string;
  updatedAt: string;
}

export interface PluginDto {
  id: string;
  name: string;
  version: string;
  apiVersion: string;
  kind: string[];
  status: string;
  error: string | null;
  registeredExtensions: string[];
}

export interface LibraryItemDto {
  id: string;
  libraryId: string;
  kind: string;
  category: string;
  name: string;
  description: string;
  source: string;
  license: string;
  data: SymbolDefinition;
}

export interface ExampleSummaryDto {
  id: string;
  name: string;
  description: string;
  simulationConfigCount: number;
}

export interface ValidationIssueDto {
  severity: "error" | "warning";
  code: string;
  message: string;
  ref?: string | null;
  net?: string | null;
}

export interface ValidateResultDto {
  valid: boolean;
  nets: Array<{ name: string; spiceNode: string; isGround: boolean }>;
  issues: ValidationIssueDto[];
  netlist: string;
}

export interface WaveformColumnMetaDto {
  index: number;
  slug: string;
  name: string;
  unit: string;
  kind: string;
  isComplex: boolean;
}

export interface WaveformMetadataDto {
  analysisType: string;
  engine: string;
  engineVersion: string;
  xName: string;
  xUnit: string;
  pointCount: number;
  columns: WaveformColumnMetaDto[];
  opSummary: Record<string, number>;
}

export interface SimulationJobDto {
  id: string;
  projectId: string;
  documentId: string;
  configDocId: string | null;
  engine: string;
  engineVersion: string;
  config: SimulationConfigDocument;
  status: string;
  error: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  waveformMetadata: WaveformMetadataDto | null;
}

export interface WaveSeriesDto {
  name: string;
  unit: string;
  kind: string;
  isComplex: boolean;
  x: number[];
  y?: number[];
  magnitude?: number[];
  magnitudeDb?: number[];
  phaseDeg?: number[];
}

export interface WavesResponseDto {
  analysisType: string;
  xName: string;
  xUnit: string;
  totalPoints: number;
  windowPoints?: number;
  downsampled: boolean;
  series: WaveSeriesDto[];
  opSummary: Record<string, number>;
}

export interface SimulationArtifactsDto {
  jobId: string;
  netlist: string;
  log: string;
  hints: Array<{ code: string; message: string; suggestion: string }>;
}

export interface MeasureResultDto {
  channel: string;
  analysisType: string;
  min?: number;
  max?: number;
  pkPk?: number;
  mean?: number;
  rms?: number;
  riseTime?: number | null;
  overshootPct?: number | null;
  frequencyHz?: number | null;
  dcGainDb?: number;
  peakGainDb?: number;
  peakFrequencyHz?: number;
  bandwidth3dbHz?: number | null;
  phaseAtPeakDeg?: number;
}

export interface AuthMeDto {
  authMode: string;
  authenticated: boolean;
  actorId: string | null;
  ownerId: string | null;
  scopes: string[];
}

export interface DocumentRevisionDto {
  id: string;
  documentId: string;
  revision: number;
  kind: "autosave" | "checkpoint";
  actorId: string;
  source: string;
  message: string;
  createdAt: string;
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`HTTP ${res.status}: ${text}`);
  }
  return (await res.json()) as T;
}

export const apiClient = {
  authMe: () => requestJson<AuthMeDto>("/api/v1/auth/me"),
  login: (password: string) =>
    requestJson<AuthMeDto>("/api/v1/auth/login", {
      method: "POST",
      body: JSON.stringify({ password }),
    }),
  logout: () =>
    requestJson<{ ok: boolean }>("/api/v1/auth/logout", {
      method: "POST",
    }),
  listProjects: () => requestJson<ProjectDto[]>("/api/v1/projects"),
  createProject: (name: string, description = "") =>
    requestJson<ProjectDto>("/api/v1/projects", {
      method: "POST",
      body: JSON.stringify({ name, description }),
    }),
  listDocuments: (projectId: string) =>
    requestJson<DocumentDto[]>(`/api/v1/projects/${projectId}/documents`),
  createDocument: (
    projectId: string,
    name: string,
    kind = "schematic",
    content?: DocumentDto["content"],
  ) =>
    requestJson<DocumentDto>(`/api/v1/projects/${projectId}/documents`, {
      method: "POST",
      body: JSON.stringify({ kind, name, content: content ?? null }),
    }),
  getDocument: (documentId: string) => requestJson<DocumentDto>(`/api/v1/documents/${documentId}`),
  listRevisions: (documentId: string) =>
    requestJson<DocumentRevisionDto[]>(`/api/v1/documents/${documentId}/revisions`),
  saveDocument: (
    documentId: string,
    baseRevision: number,
    content: SchematicDocument | BoardContent,
    kind: "autosave" | "checkpoint",
    message = "",
  ) =>
    requestJson<DocumentDto>(`/api/v1/documents/${documentId}`, {
      method: "PATCH",
      body: JSON.stringify({ baseRevision, content, kind, message }),
    }),
  applyCommand: (
    documentId: string,
    baseRevision: number,
    command: DocumentCommand,
    message = "Apply command",
  ) =>
    requestJson<DocumentDto>(`/api/v1/documents/${documentId}/commands`, {
      method: "POST",
      body: JSON.stringify({ baseRevision, command, kind: "checkpoint", message }),
    }),
  restoreRevision: (
    documentId: string,
    targetRevision: number,
    baseRevision: number,
    message = "Rollback via Live Watch",
  ) =>
    requestJson<DocumentDto>(
      `/api/v1/documents/${documentId}/revisions/${targetRevision}/restore`,
      {
        method: "POST",
        body: JSON.stringify({ baseRevision, message }),
      },
    ),
  getPreviewUrl: (
    documentId: string,
    format: "svg" | "png",
    theme: "light" | "dark",
    style: "ansi" | "iec",
  ) => `/api/v1/documents/${documentId}/preview?format=${format}&theme=${theme}&style=${style}`,
  importLibrary: (format: "kicad_sym" | "spice_model", libraryName: string, content: string) =>
    requestJson<{ importedCount: number; items: Array<{ id: string; name: string }> }>(
      "/api/v1/libraries/import",
      {
        method: "POST",
        body: JSON.stringify({ format, libraryName, content }),
      },
    ),
  listPlugins: () => requestJson<PluginDto[]>("/api/v1/plugins"),
  listLibraryItems: (q = "") =>
    requestJson<LibraryItemDto[]>(`/api/v1/libraries/items?q=${encodeURIComponent(q)}`),
  listExamples: () => requestJson<ExampleSummaryDto[]>("/api/v1/examples"),
  importExample: (projectId: string, exampleId: string) =>
    requestJson<{ schematic: DocumentDto; simulationConfigs: DocumentDto[] }>(
      `/api/v1/projects/${projectId}/examples/${exampleId}`,
      { method: "POST" },
    ),
  validateDocument: (documentId: string, simConfig?: SimulationConfigDocument) =>
    requestJson<ValidateResultDto>(`/api/v1/documents/${documentId}/validate`, {
      method: "POST",
      body: JSON.stringify({ simConfig: simConfig ?? null }),
    }),
  createSimulation: (documentId: string, config: SimulationConfigDocument, configDocId?: string) =>
    requestJson<SimulationJobDto>("/api/v1/simulations", {
      method: "POST",
      body: JSON.stringify({ documentId, config, configDocId: configDocId ?? null }),
    }),
  getSimulation: (jobId: string) => requestJson<SimulationJobDto>(`/api/v1/simulations/${jobId}`),
  getSimulationArtifacts: (jobId: string) =>
    requestJson<SimulationArtifactsDto>(`/api/v1/simulations/${jobId}/artifacts`),
  getSimulationWaves: (
    jobId: string,
    channels?: string[],
    xMin?: number,
    xMax?: number,
    maxPoints = 2000,
  ) => {
    const params = new URLSearchParams({ max_points: String(maxPoints) });
    if (channels && channels.length > 0) params.set("channels", channels.join(","));
    if (xMin !== undefined) params.set("x_min", String(xMin));
    if (xMax !== undefined) params.set("x_max", String(xMax));
    return requestJson<WavesResponseDto>(`/api/v1/simulations/${jobId}/waves?${params.toString()}`);
  },
  measureSimulation: (jobId: string, channel: string, xMin?: number, xMax?: number) =>
    requestJson<MeasureResultDto>(`/api/v1/simulations/${jobId}/measure`, {
      method: "POST",
      body: JSON.stringify({ channel, xMin: xMin ?? null, xMax: xMax ?? null }),
    }),
};
