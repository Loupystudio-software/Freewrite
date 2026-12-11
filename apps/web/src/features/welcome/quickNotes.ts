// Quick notes (issue #151): one pinned project doubles as a notebook that the
// welcome screen can write in without opening it. The notes live in a GDD
// document of that project ("Quick notes", marked metadata.quickNotes), so they
// are there too when the project is opened in full.
import { create } from "zustand";
import { v4 as uuidv4 } from "uuid";
import { deserialize, serialize, type NarrativeDocument, type Project } from "@freewrite/core";
import { saveProjectFile } from "../storage/fileSystemAccess";
import { readRecent, recordProject, type RecentFile } from "./recentFiles";

const KEY = "fw_quick_notes";
const DOC_TITLE = "Quick notes";

function readKey(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

interface QuickNotesState {
  /** Recent-file key of the quick notes project, or null. */
  key: string | null;
  setKey: (key: string | null) => void;
}

export const useQuickNotes = create<QuickNotesState>((set) => ({
  key: readKey(),
  setKey: (key) => {
    try {
      if (key) localStorage.setItem(KEY, key);
      else localStorage.removeItem(KEY);
    } catch {
      /* Private mode: kept for this launch only. */
    }
    set({ key });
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
  return docs.find((d) => d.metadata?.quickNotes === true) ?? docs.find((d) => d.title === DOC_TITLE);
}

function notesSection(doc: NarrativeDocument) {
  return doc.sections.find((s) => s.type === "text") ?? null;
}

export interface LoadedNotes {
  text: string;
  projectName: string;
  /** The project as read, so the preview can name linked entities. */
  project: Project;
}

/** Reads the notes. May ask for file access, so call it from a click when canReadWithoutAsking is false. */
export async function loadQuickNotes(entry: RecentFile): Promise<LoadedNotes> {
  const { raw } = await readRecent(entry);
  const { project } = deserialize(raw);
  const doc = findNotesDoc(project);
  return { text: doc ? notesSection(doc)?.content ?? "" : "", projectName: project.project.name, project };
}

/**
 * Writes the notes back into the project file. Reads the file again first, so
 * anything else saved to it since is kept.
 */
export async function saveQuickNotes(entry: RecentFile, text: string): Promise<void> {
  const { raw, handle } = await readRecent(entry);
  const { project } = deserialize(raw);
  const now = new Date().toISOString();
  const docs = project.documents ?? [];
  const existing = findNotesDoc(project);
  let created = false;
  let next: Project;
  if (existing) {
    const section = notesSection(existing);
    const sections = section
      ? existing.sections.map((s) => (s.id === section.id ? { ...s, content: text } : s))
      : [...existing.sections, newSection(text)];
    next = {
      ...project,
      documents: docs.map((d) => (d.id === existing.id ? { ...d, sections, updatedAt: now } : d)),
    };
  } else {
    created = true;
    const doc: NarrativeDocument = {
      id: uuidv4(),
      externalId: docs.reduce((max, d) => Math.max(max, d.externalId ?? 0), 0) + 1,
      title: DOC_TITLE,
      category: "gdd",
      description: "Written from the welcome screen.",
      tags: [],
      sections: [newSection(text)],
      fields: [],
      createdAt: now,
      updatedAt: now,
      metadata: { quickNotes: true },
    };
    next = { ...project, documents: [...docs, doc] };
  }
  const content = serialize(next);
  if (handle) {
    await saveProjectFile(handle, content);
    // Only when the counts change, so the recent list doesn't jump while typing.
    if (created) await recordProject(next, entry.fileName, handle);
  } else {
    // No file handle (Firefox, Safari): the browser's copy is the notebook.
    await recordProject(next, entry.fileName, null, content);
  }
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
