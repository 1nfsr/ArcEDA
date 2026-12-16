import type { DocumentCommand, SchematicDocument } from "@arceda/schema";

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
  content: SchematicDocument;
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
  listProjects: () => requestJson<ProjectDto[]>("/api/v1/projects"),
  createProject: (name: string, description = "") =>
    requestJson<ProjectDto>("/api/v1/projects", {
      method: "POST",
      body: JSON.stringify({ name, description }),
    }),
  listDocuments: (projectId: string) =>
    requestJson<DocumentDto[]>(`/api/v1/projects/${projectId}/documents`),
  createDocument: (projectId: string, name: string, kind = "schematic") =>
    requestJson<DocumentDto>(`/api/v1/projects/${projectId}/documents`, {
      method: "POST",
      body: JSON.stringify({ kind, name }),
    }),
  getDocument: (documentId: string) => requestJson<DocumentDto>(`/api/v1/documents/${documentId}`),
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
  listPlugins: () => requestJson<PluginDto[]>("/api/v1/plugins"),
};
