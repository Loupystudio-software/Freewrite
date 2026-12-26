// Quick notes (issues #151, #180): one pinned project doubles as a notebook
// that the welcome screen can write in without opening it. They are either a
// GDD document of that project ("Quick notes", marked metadata.quickNotes) or
// one of its moodboards, so they are there too when the project is opened.
// Which of the two shows is a setting (settingsStore.quickNotesKind).
import { create } from "zustand";
import { v4 as uuidv4 } from "uuid";
import { deserialize, serialize, type Moodboard, type NarrativeDocument, type Project } from "@freewrite/core";
import { QUICK_NOTES_PIN_KEY } from "../../stores/settingsStore";
import type { PendingBoardChanges } from "../drawing/boardParts";
import { saveProjectFile } from "../storage/fileSystemAccess";
import { readRecent, recordProject, type RecentFile } from "./recentFiles";

const BOARD_KEY = "fw_quick_notes_board";
const TITLE = "Quick notes";

function readStored(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function store(key: string, value: string | null): void {
  try {
    if (value) localStorage.setItem(key, value);
    else localStorage.removeItem(key);
  } catch {
    /* Private mode: kept for this launch only. */
  }
}

interface QuickNotesState {
  /** Recent-file key of the quick notes project, or null. */
  key: string | null;
  /** The moodboard picked in that project, or null before one is. */
  boardId: string | null;
  setKey: (key: string | null) => void;
  setBoardId: (id: string | null) => void;
}

export const useQuickNotes = create<QuickNotesState>((set) => ({
  key: readStored(QUICK_NOTES_PIN_KEY),
  boardId: readStored(BOARD_KEY),
  setKey: (key) => {
    store(QUICK_NOTES_PIN_KEY, key);
    // The board belongs to the project that was pinned before.
    store(BOARD_KEY, null);
    set({ key, boardId: null });
  },
  setBoardId: (boardId) => {
    store(BOARD_KEY, boardId);
    set({ boardId });
  },
}));

type PermissionHandle = FileSystemFileHandle & {
  queryPermission?: (o: { mode: "read" | "readwrite" }) => Promise<PermissionState>;
};

/** True when the file can be read now, without a click to ask for access again. */
export async function canReadWithoutAsking(entry: RecentFile): Promise<boolean> {
  const handle = entry.handle as PermissionHandle | null | undefined;
  if (!handle) return !!entry.snapshot;
  if (!handle.queryPermission) return true;
  try {
    return (await handle.queryPermission({ mode: "readwrite" })) === "granted";
  } catch {
    return false;
  }
}

function findNotesDoc(project: Project): NarrativeDocument | undefined {
  const docs = project.documents ?? [];
  return docs.find((d) => d.metadata?.quickNotes === true) ?? docs.find((d) => d.title === TITLE);
}

function notesSection(doc: NarrativeDocument) {
  return doc.sections.find((s) => s.type === "text") ?? null;
}

export function quickNotesText(project: Project): string {
  const doc = findNotesDoc(project);
  return doc ? notesSection(doc)?.content ?? "" : "";
}

/** The picked moodboard, or the one made for quick notes; undefined when there is nothing to show yet. */
export function findQuickBoard(project: Project, boardId: string | null): Moodboard | undefined {
  const boards = project.moodboards ?? [];
  return boards.find((b) => b.id === boardId) ?? boards.find((b) => b.metadata?.quickNotes === true);
}

/** An empty moodboard for quick notes, with a name the project doesn't use yet. */
export function newQuickBoard(project: Project): Moodboard {
  const taken = new Set((project.moodboards ?? []).map((b) => b.title));
  let title = TITLE;
  for (let n = 2; taken.has(title); n++) title = `${TITLE} ${n}`;
  const now = new Date().toISOString();
  return {
    id: uuidv4(),
    title,
    description: "",
    items: [],
    links: [],
    strokes: [],
    frames: [],
    createdAt: now,
    updatedAt: now,
    metadata: { quickNotes: true },
  };
}

/** Reads the project. May ask for file access, so call it from a click when canReadWithoutAsking is false. */
export async function loadQuickNotes(entry: RecentFile): Promise<Project> {
  const { raw } = await readRecent(entry);
  return deserialize(raw).project;
}

/** Puts the notes' text into the project, making their document if needed. */
export function withQuickNotesText(project: Project, text: string): Project {
  const now = new Date().toISOString();
  const docs = project.documents ?? [];
  const existing = findNotesDoc(project);
  if (existing) {
    const section = notesSection(existing);
    const sections = section
      ? existing.sections.map((s) => (s.id === section.id ? { ...s, content: text } : s))
      : [...existing.sections, newSection(text)];
    return {
      ...project,
      documents: docs.map((d) => (d.id === existing.id ? { ...d, sections, updatedAt: now } : d)),
    };
  }
  const doc: NarrativeDocument = {
    id: uuidv4(),
    externalId: docs.reduce((max, d) => Math.max(max, d.externalId ?? 0), 0) + 1,
    title: TITLE,
    category: "gdd",
    description: "Written from the welcome screen.",
    tags: [],
    sections: [newSection(text)],
    fields: [],
    createdAt: now,
    updatedAt: now,
    metadata: { quickNotes: true },
  };
  return { ...project, documents: [...docs, doc] };
}

/** What was changed on the welcome screen since the last save. */
export interface QuickEdits {
  /** New text of the notes, or null when untouched. */
  text: string | null;
  /** Changed moodboards by id. `current` is written whole when the file doesn't have that board. */
  boards: Map<string, { changes: PendingBoardChanges; current: Moodboard }>;
}

export function applyQuickEdits(project: Project, edits: QuickEdits): Project {
  let next = edits.text === null ? project : withQuickNotesText(project, edits.text);
  for (const [id, { changes, current }] of edits.boards) {
    const boards = next.moodboards ?? [];
    next = {
      ...next,
      moodboards: boards.some((b) => b.id === id)
        ? boards.map((b) => (b.id === id ? changes.applyTo(b) : b))
        : [...boards, current],
    };
  }
  return next;
}

/**
 * Writes the edits back into the project file. Reads the file again first, so
 * anything else saved to it since is kept.
 */
export async function saveQuickNotes(entry: RecentFile, edits: QuickEdits): Promise<void> {
  const { raw, handle } = await readRecent(entry);
  const { project } = deserialize(raw);
  const next = applyQuickEdits(project, edits);
  const content = serialize(next);
  if (handle) {
    await saveProjectFile(handle, content);
    // Only when the counts change, so the recent list doesn't jump while typing.
    const files = (p: Project) => (p.documents?.length ?? 0) + (p.moodboards?.length ?? 0);
    if (files(next) !== files(project)) await recordProject(next, entry.fileName, handle);
  } else {
    // No file handle (Firefox, Safari): the browser's copy is the notebook.
    await recordProject(next, entry.fileName, null, content);
  }
}

let flusher: (() => Promise<void>) | null = null;

/** The quick notes on screen say how to save what they still hold. Returns the undo. */
export function onQuickNotesFlush(flush: () => Promise<void>): () => void {
  flusher = flush;
  return () => {
    if (flusher === flush) flusher = null;
  };
}

/** Saves pending quick notes now: before a file is read, as it may be theirs. */
export async function flushQuickNotes(): Promise<void> {
  await flusher?.();
}

function newSection(content: string) {
  return {
    id: uuidv4(),
    title: "Notes",
    level: 1,
    type: "text" as const,
    content,
    collapsed: false,
    linkedEntityIds: [],
    metadata: {},
  };
}
