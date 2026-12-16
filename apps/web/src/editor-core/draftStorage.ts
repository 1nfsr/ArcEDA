import type { SchematicDocument } from "@arceda/schema";

const DB_NAME = "arceda_local_drafts";
const STORE_NAME = "drafts";

export interface LocalDraft {
  documentId: string;
  baseRevision: number;
  updatedAt: number;
  content: SchematicDocument;
}

function openDraftDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: "documentId" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveLocalDraft(draft: LocalDraft): Promise<void> {
  const db = await openDraftDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).put(draft);
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
}

export async function loadLocalDraft(documentId: string): Promise<LocalDraft | null> {
  const db = await openDraftDb();
  if (!db) return null;
  return await new Promise<LocalDraft | null>((resolve) => {
    const tx = db.transaction(STORE_NAME, "readonly");
    const req = tx.objectStore(STORE_NAME).get(documentId);
    req.onsuccess = () => resolve((req.result as LocalDraft | undefined) ?? null);
    req.onerror = () => resolve(null);
  });
}

export async function clearLocalDraft(documentId: string): Promise<void> {
  const db = await openDraftDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).delete(documentId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
}
