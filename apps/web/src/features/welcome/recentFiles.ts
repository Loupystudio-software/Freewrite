// Recently opened or saved Freewrite files, shown on the welcome page (left)
// and, once pinned, on its right side. Kept in IndexedDB because file handles
// (File System Access API) can be stored there and reopened later.
import { create } from "zustand";
import type { Project } from "@freewrite/core";
import { useProjectStore } from "../../stores/projectStore";

const DB_NAME = "freewrite-recent";
const STORE = "files";
/** Unpinned entries kept; pinned ones are never dropped. */
const MAX_RECENT = 20;

export type RecentKind = "json" | "asset";

export interface RecentFile {
  /** Project id for Freewrite files, "asset:<file name>" for DS4U databases. */
  key: string;
  /** Project name (or the database file name). */
  name: string;
  fileName: string;
  kind: RecentKind;
  /** Lets the file reopen without a picker (Chromium, Electron). */
  handle?: FileSystemFileHandle | null;
  /** File contents, kept only when there is no handle (other browsers). */
  snapshot?: string | null;
  author?: string;
  counts?: { conversations: number; documents: number; locations: number };
  /** Last time it was opened or saved here (ms). */
  touchedAt: number;
  pinned?: boolean;
  pinnedAt?: number;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: "key" });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const req = run(t.objectStore(STORE));
    t.oncomplete = () => resolve(req ? req.result : undefined);
    t.onerror = () => reject(t.error);
  });
}

async function readAll(): Promise<RecentFile[]> {
  return ((await tx("readonly", (s) => s.getAll())) as RecentFile[] | undefined) ?? [];
}

/** Newest first. */
function sortRecent(list: RecentFile[]): RecentFile[] {
  return [...list].sort((a, b) => b.touchedAt - a.touchedAt);
}

interface RecentState {
  files: RecentFile[];
  loaded: boolean;
  refresh: () => Promise<void>;
}

export const useRecentFiles = create<RecentState>((set) => ({
  files: [],
  loaded: false,
  refresh: async () => {
    try {
      set({ files: sortRecent(await readAll()), loaded: true });
    } catch {
      set({ loaded: true }); // Private mode or no IndexedDB: the lists stay empty.
    }
  },
}));

function countsOf(project: Project): RecentFile["counts"] {
  return {
    conversations: project.conversations.length,
    documents: (project.documents?.length ?? 0) + (project.moodboards?.length ?? 0),
    locations: project.locations?.length ?? 0,
  };
}

/** Adds or refreshes an entry, keeping its pin. */
export async function recordRecent(entry: Omit<RecentFile, "touchedAt" | "pinned" | "pinnedAt">): Promise<void> {
  try {
    const all = await readAll();
    const previous = all.find((f) => f.key === entry.key);
    const next: RecentFile = {
      ...entry,
      // Without a new handle, keep the one we had (e.g. reopened from a snapshot).
      handle: entry.handle ?? previous?.handle ?? null,
      snapshot: entry.handle ? null : entry.snapshot ?? previous?.snapshot ?? null,
      touchedAt: Date.now(),
      pinned: previous?.pinned,
      pinnedAt: previous?.pinnedAt,
    };
    const stale = sortRecent(all.filter((f) => f.key !== entry.key && !f.pinned)).slice(MAX_RECENT - 1);
    await tx("readwrite", (s) => {
      s.put(next);
      for (const f of stale) s.delete(f.key);
    });
  } catch (e) {
    console.warn("Could not remember the recent file", e);
  }
  await useRecentFiles.getState().refresh();
}

export function recordProject(project: Project, fileName: string, handle: FileSystemFileHandle | null, raw?: string): Promise<void> {
  return recordRecent({
    key: project.project.id,
    name: project.project.name,
    fileName,
    kind: "json",
    handle,
    snapshot: handle ? null : raw ?? null,
    author: project.project.author,
    counts: countsOf(project),
  });
}

export async function setPinned(key: string, pinned: boolean): Promise<void> {
  const entry = useRecentFiles.getState().files.find((f) => f.key === key);
  if (!entry) return;
  await tx("readwrite", (s) => s.put({ ...entry, pinned, pinnedAt: pinned ? Date.now() : undefined }));
  await useRecentFiles.getState().refresh();
}

export async function forgetRecent(key: string): Promise<void> {
  await tx("readwrite", (s) => s.delete(key));
  await useRecentFiles.getState().refresh();
}

type PermissionHandle = FileSystemFileHandle & {
  queryPermission?: (o: { mode: "read" | "readwrite" }) => Promise<PermissionState>;
  requestPermission?: (o: { mode: "read" | "readwrite" }) => Promise<PermissionState>;
};

/**
 * Reads a recent file back. Asks the browser for access again when needed
 * (must run from a click). Falls back to the snapshot kept for browsers
 * without file handles. Throws when the file is gone or access was refused.
 */
export async function readRecent(entry: RecentFile): Promise<{ raw: string; handle: FileSystemFileHandle | null; fromSnapshot: boolean }> {
  const handle = entry.handle as PermissionHandle | null | undefined;
  if (handle) {
    const mode = entry.kind === "json" ? "readwrite" : "read";
    let state: PermissionState = "granted";
    if (handle.queryPermission) state = await handle.queryPermission({ mode });
    if (state !== "granted" && handle.requestPermission) state = await handle.requestPermission({ mode });
    if (state !== "granted") throw new Error("Access to the file was not allowed.");
    const file = await handle.getFile();
    return { raw: await file.text(), handle: entry.kind === "json" ? handle : null, fromSnapshot: false };
  }
  if (entry.snapshot) return { raw: entry.snapshot, handle: null, fromSnapshot: true };
  throw new Error("This browser can't reopen the file by itself. Open it again from the disk.");
}

let started = false;

/** Loads the list and records every save of a project that has a file. */
export function initRecentFiles(): void {
  if (started) return;
  started = true;
  void useRecentFiles.getState().refresh();
  useProjectStore.subscribe((state, prev) => {
    const { project, fileHandle } = state;
    if (!project || !fileHandle) return;
    const handleChanged = fileHandle !== prev.fileHandle;
    const saved = state.saveStatus === "saved" && state.lastSaved !== prev.lastSaved;
    if (handleChanged || saved) void recordProject(project, fileHandle.name, fileHandle);
  });
}
