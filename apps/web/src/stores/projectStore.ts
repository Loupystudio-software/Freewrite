import { create } from "zustand";
import {
  createEmptyProject,
  serialize,
  deserialize,
  validateProject,
  pruneUnusedPictures,
  type PictureFiles,
  type Project,
  type Conversation,
  type Variable,
  type Actor,
  type Item,
  type NarrativeDocument,
  type Location,
  type Moodboard,
  type RelationshipGraph,
  type RelationshipStyle,
  type ValidationResult,
  withoutReferencesTo,
} from "@freewrite/core";
import {
  saveProjectFile,
  saveProjectFileAs,
  downloadProjectFile,
  hasFSA,
} from "../features/storage/fileSystemAccess";
import { cacheProject } from "../features/storage/indexedDbCache";

export type SaveStatus = "saved" | "saving" | "unsaved" | "failed" | "none";

interface ProjectState {
  project: Project | null;
  /** Goes up each time another project takes the place of the open one. */
  loadId: number;
  isDirty: boolean;
  saveStatus: SaveStatus;
  lastSaved: Date | null;
  fileHandle: FileSystemFileHandle | null;
  validationResult: ValidationResult | null;
  migrationWarnings: string[];

  createProject: (name: string, author?: string) => void;
  loadProject: (raw: string) => void;
  /** Opens a project that was never saved as a Freewrite file (an import): unsaved, without a file. */
  openUnsaved: (project: Project) => void;
  updateProjectMeta: (patch: Partial<Project["project"]>) => void;
  addConversation: (conversation: Conversation) => void;
  updateConversation: (id: string, patch: Partial<Conversation>) => void;
  removeConversation: (id: string) => void;
  addVariable: (variable: Variable) => void;
  updateVariable: (id: string, patch: Partial<Variable>) => void;
  removeVariable: (id: string) => void;
  /** Custom Lua functions and enabled third-party Lua packs. */
  updateLuaSettings: (patch: Partial<Project["lua"]>) => void;
  /** Third-party sequencer packs, custom sequencer commands and shortcuts. */
  updateSequencerSettings: (patch: Partial<Project["sequencer"]>) => void;
  /** Custom fields offered where fields are added. */
  updateFieldPresets: (presets: Project["fieldPresets"]) => void;
  /** Languages the project is translated into (issue #194). */
  updateLocalization: (patch: Partial<Project["localization"]>) => void;
  addActor: (actor: Actor) => void;
  updateActor: (id: string, patch: Partial<Actor>) => void;
  /** Also clears what pointed at the actor, in the files `canChange` allows. */
  removeActor: (id: string, canChange?: (fileId: string) => boolean) => void;
  /** Stores a picture for an actor in the project (see core assets/actorPictures). */
  setPictureFile: (key: string, file: PictureFiles[string]) => void;
  /** Drops stored pictures no actor uses any more. */
  pruneActorPictures: () => void;
  addItem: (item: Item) => void;
  updateItem: (id: string, patch: Partial<Item>) => void;
  removeItem: (id: string) => void;
  addDocument: (doc: NarrativeDocument) => void;
  updateDocument: (id: string, patch: Partial<NarrativeDocument>) => void;
  removeDocument: (id: string) => void;
  addLocation: (location: Location) => void;
  updateLocation: (id: string, patch: Partial<Location>) => void;
  /** Also clears what pointed at the location, in the files `canChange` allows. */
  removeLocation: (id: string, canChange?: (fileId: string) => boolean) => void;
  /**
   * Replaces the moodboard list. Moodboards play no part in validation, so
   * this skips it: drawing calls it on every stroke.
   */
  setMoodboards: (update: (boards: Moodboard[]) => Moodboard[]) => void;
  /** Replaces the saved relationship graphs (no validation, like moodboards). */
  setRelationshipGraphs: (update: (graphs: RelationshipGraph[]) => RelationshipGraph[]) => void;
  /** Replaces the relationship styles (synced with the project globals). */
  setRelationshipStyles: (update: (styles: RelationshipStyle[]) => RelationshipStyle[]) => void;
  markDirty: () => void;
  saveToHandle: () => Promise<void>;
  saveAs: () => Promise<void>;
  downloadProject: () => void;
  setFileHandle: (handle: FileSystemFileHandle) => void;
  /** Validates the project now (and drops a validation waiting for a pause in editing). */
  revalidate: () => void;
  /** Validates the project once editing pauses; used for every edit, local or remote. */
  scheduleRevalidate: () => void;
}

/**
 * Validation walks the whole project, which costs tens of milliseconds on big
 * DS4U databases, so edits don't run it on every keystroke: it waits until
 * editing pauses. Only the status bar's issue list reads the result.
 */
/** A blank project name would give a file called just ".json". */
const projectFileName = (project: Project) => `${project.project.name.trim() || "Untitled Project"}.json`;

const VALIDATE_DELAY_MS = 300;
let validateTimer: ReturnType<typeof setTimeout> | null = null;
function cancelValidation(): void {
  if (validateTimer) clearTimeout(validateTimer);
  validateTimer = null;
}
function scheduleValidation(): void {
  cancelValidation();
  validateTimer = setTimeout(() => {
    validateTimer = null;
    useProjectStore.getState().revalidate();
  }, VALIDATE_DELAY_MS);
}

let lastSave: Promise<void> = Promise.resolve();
/** One save at a time, so an older one can't finish last and overwrite a newer one. */
function queueSave(asNewFile: boolean): Promise<void> {
  const run = lastSave.then(() => save(asNewFile));
  lastSave = run.catch(() => {});
  return run;
}

async function save(asNewFile: boolean): Promise<void> {
  const { getState: get, setState: set } = useProjectStore;
  const { project, loadId, fileHandle, saveStatus: before } = get();
  if (!project) return;
  set({ saveStatus: "saving" });
  // What the user did while the file was being written must not be marked as saved.
  const settle = (status: SaveStatus) => {
    const now = get();
    if (now.loadId !== loadId || !now.project) return;
    if (now.project === project) set({ saveStatus: status });
    else set({ saveStatus: "unsaved", isDirty: true });
  };
  try {
    const content = serialize(project);
    let handle = asNewFile ? null : fileHandle;
    if (handle) {
      await saveProjectFile(handle, content);
    } else if (hasFSA()) {
      handle = await saveProjectFileAs(content, projectFileName(project));
      if (!handle) {
        settle(before === "saving" ? "unsaved" : before); // The picker was closed.
        return;
      }
    } else {
      // Firefox and Safari can't write to a file: a download is their save.
      downloadProjectFile(content, projectFileName(project));
    }
    cacheProject(project.project.id, content).catch(console.error);
    const now = get();
    // Another project was opened or this one closed meanwhile: its state isn't ours to change.
    if (now.loadId !== loadId || !now.project) return;
    const upToDate = now.project === project;
    set({
      fileHandle: handle ?? now.fileHandle,
      lastSaved: new Date(),
      isDirty: !upToDate,
      saveStatus: upToDate ? "saved" : "unsaved",
    });
  } catch (e) {
    if (get().loadId === loadId && get().project) set({ saveStatus: "failed" });
    throw e;
  }
}

export const useProjectStore = create<ProjectState>((set, get) => ({
  project: null,
  loadId: 0,
  isDirty: false,
  saveStatus: "none",
  lastSaved: null,
  fileHandle: null,
  validationResult: null,
  migrationWarnings: [],

  createProject: (name, author = "") => {
    const project = createEmptyProject(name, author);
    cancelValidation();
    const validationResult = validateProject(project);
    const content = serialize(project);
    cacheProject(project.project.id, content).catch(console.error);
    set({
      project,
      loadId: get().loadId + 1,
      isDirty: false,
      saveStatus: "unsaved",
      lastSaved: null,
      fileHandle: null,
      validationResult,
      migrationWarnings: [],
    });
  },

  loadProject: (raw) => {
    try {
      const { project, migrationWarnings } = deserialize(raw);
      cancelValidation();
      const validationResult = validateProject(project);
      set({
        project,
        loadId: get().loadId + 1,
        isDirty: false,
        saveStatus: "saved",
        lastSaved: new Date(),
        fileHandle: null,
        validationResult,
        migrationWarnings,
      });
    } catch (e) {
      set({ saveStatus: "failed" });
      throw e;
    }
  },

  openUnsaved: (project) => {
    cancelValidation();
    set({
      project,
      loadId: get().loadId + 1,
      isDirty: true,
      saveStatus: "unsaved",
      lastSaved: null,
      fileHandle: null,
      validationResult: validateProject(project),
      migrationWarnings: [],
    });
  },

  updateProjectMeta: (patch) => {
    const { project } = get();
    if (!project) return;
    const updated: Project = {
      ...project,
      project: { ...project.project, ...patch },
    };
    set({ project: updated, isDirty: true, saveStatus: "unsaved" });
    scheduleValidation();
  },

  addConversation: (conversation) => {
    const { project } = get();
    if (!project) return;
    const updated: Project = {
      ...project,
      conversations: [...project.conversations, conversation],
    };
    set({ project: updated, isDirty: true, saveStatus: "unsaved" });
    scheduleValidation();
  },

  updateConversation: (id, patch) => {
    const { project } = get();
    if (!project) return;
    const updated: Project = {
      ...project,
      conversations: project.conversations.map((c) =>
        c.id === id ? { ...c, ...patch } : c
      ),
    };
    set({ project: updated, isDirty: true, saveStatus: "unsaved" });
    scheduleValidation();
  },

  removeConversation: (id) => {
    const { project } = get();
    if (!project) return;
    const updated: Project = {
      ...project,
      conversations: project.conversations.filter((c) => c.id !== id),
    };
    set({ project: updated, isDirty: true, saveStatus: "unsaved" });
    scheduleValidation();
  },

  addVariable: (variable) => {
    const { project } = get();
    if (!project) return;
    const updated: Project = {
      ...project,
      variables: [...project.variables, variable],
    };
    set({ project: updated, isDirty: true, saveStatus: "unsaved" });
    scheduleValidation();
  },

  updateLuaSettings: (patch) => {
    const { project } = get();
    if (!project) return;
    const current = project.lua ?? { customFunctions: [], enabledPacks: [] };
    const updated: Project = { ...project, lua: { ...current, ...patch } };
    set({ project: updated, isDirty: true, saveStatus: "unsaved" });
  },

  updateSequencerSettings: (patch) => {
    const { project } = get();
    if (!project) return;
    const current = project.sequencer ?? { enabledPacks: [], customCommands: [], shortcuts: [] };
    const updated: Project = { ...project, sequencer: { ...current, ...patch } };
    set({ project: updated, isDirty: true, saveStatus: "unsaved" });
  },

  updateFieldPresets: (fieldPresets) => {
    const { project } = get();
    if (project) set({ project: { ...project, fieldPresets }, isDirty: true, saveStatus: "unsaved" });
  },

  updateLocalization: (patch) => {
    const { project } = get();
    if (!project) return;
    const current = project.localization ?? { mainLanguage: "", languages: [] };
    set({ project: { ...project, localization: { ...current, ...patch } }, isDirty: true, saveStatus: "unsaved" });
  },

  updateVariable: (id, patch) => {
    const { project } = get();
    if (!project) return;
    const updated: Project = {
      ...project,
      variables: project.variables.map((v) =>
        v.id === id ? { ...v, ...patch } : v
      ),
    };
    set({ project: updated, isDirty: true, saveStatus: "unsaved" });
    scheduleValidation();
  },

  removeVariable: (id) => {
    const { project } = get();
    if (!project) return;
    const updated: Project = {
      ...project,
      variables: project.variables.filter((v) => v.id !== id),
    };
    set({ project: updated, isDirty: true, saveStatus: "unsaved" });
    scheduleValidation();
  },

  addActor: (actor) => {
    const { project } = get();
    if (!project) return;
    const updated: Project = {
      ...project,
      actors: [...project.actors, actor],
    };
    set({ project: updated, isDirty: true, saveStatus: "unsaved" });
    scheduleValidation();
  },

  updateActor: (id, patch) => {
    const { project } = get();
    if (!project) return;
    const updated: Project = {
      ...project,
      actors: project.actors.map((a) => (a.id === id ? { ...a, ...patch } : a)),
    };
    set({ project: updated, isDirty: true, saveStatus: "unsaved" });
    scheduleValidation();
  },

  removeActor: (id, canChange) => {
    const { project } = get();
    if (!project) return;
    const cleaned = withoutReferencesTo(project, "actor", id, canChange);
    const updated: Project = { ...cleaned, actors: cleaned.actors.filter((a) => a.id !== id) };
    updated.pictureFiles = pruneUnusedPictures(project.pictureFiles ?? {}, updated.actors);
    set({ project: updated, isDirty: true, saveStatus: "unsaved" });
    scheduleValidation();
  },

  setPictureFile: (key, file) => {
    const { project } = get();
    if (!project || !key) return;
    const pictureFiles = pruneUnusedPictures({ ...project.pictureFiles, [key]: file }, project.actors);
    set({ project: { ...project, pictureFiles }, isDirty: true, saveStatus: "unsaved" });
  },

  pruneActorPictures: () => {
    const { project } = get();
    if (!project) return;
    const pictureFiles = pruneUnusedPictures(project.pictureFiles ?? {}, project.actors);
    if (pictureFiles === project.pictureFiles) return;
    set({ project: { ...project, pictureFiles }, isDirty: true, saveStatus: "unsaved" });
  },

  addItem: (item) => {
    const { project } = get();
    if (!project) return;
    const updated: Project = {
      ...project,
      items: [...(project.items || []), item],
    };
    set({ project: updated, isDirty: true, saveStatus: "unsaved" });
    scheduleValidation();
  },

  updateItem: (id, patch) => {
    const { project } = get();
    if (!project) return;
    const updated: Project = {
      ...project,
      items: (project.items || []).map((it) =>
        it.id === id ? { ...it, ...patch } : it
      ),
    };
    set({ project: updated, isDirty: true, saveStatus: "unsaved" });
    scheduleValidation();
  },

  removeItem: (id) => {
    const { project } = get();
    if (!project) return;
    const updated: Project = {
      ...project,
      items: (project.items || []).filter((it) => it.id !== id),
    };
    set({ project: updated, isDirty: true, saveStatus: "unsaved" });
    scheduleValidation();
  },

  addDocument: (doc) => {
    const { project } = get();
    if (!project) return;
    const updated: Project = {
      ...project,
      documents: [...(project.documents || []), doc],
    };
    set({ project: updated, isDirty: true, saveStatus: "unsaved" });
    scheduleValidation();
  },

  updateDocument: (id, patch) => {
    const { project } = get();
    if (!project) return;
    const updated: Project = {
      ...project,
      documents: (project.documents || []).map((d) =>
        d.id === id ? { ...d, ...patch, updatedAt: new Date().toISOString() } : d
      ),
    };
    set({ project: updated, isDirty: true, saveStatus: "unsaved" });
    scheduleValidation();
  },

  removeDocument: (id) => {
    const { project } = get();
    if (!project) return;
    const updated: Project = {
      ...project,
      documents: (project.documents || []).filter((d) => d.id !== id),
    };
    set({ project: updated, isDirty: true, saveStatus: "unsaved" });
    scheduleValidation();
  },

  addLocation: (location) => {
    const { project } = get();
    if (!project) return;
    const updated: Project = {
      ...project,
      locations: [...(project.locations || []), location],
    };
    set({ project: updated, isDirty: true, saveStatus: "unsaved" });
    scheduleValidation();
  },

  updateLocation: (id, patch) => {
    const { project } = get();
    if (!project) return;
    const updated: Project = {
      ...project,
      locations: (project.locations || []).map((loc) =>
        loc.id === id ? { ...loc, ...patch } : loc
      ),
    };
    set({ project: updated, isDirty: true, saveStatus: "unsaved" });
    scheduleValidation();
  },

  removeLocation: (id, canChange) => {
    const { project } = get();
    if (!project) return;
    const cleaned = withoutReferencesTo(project, "location", id, canChange);
    const updated: Project = { ...cleaned, locations: cleaned.locations.filter((loc) => loc.id !== id) };
    set({ project: updated, isDirty: true, saveStatus: "unsaved" });
    scheduleValidation();
  },

  setMoodboards: (update) => {
    const { project } = get();
    if (!project) return;
    set({
      project: { ...project, moodboards: update(project.moodboards ?? []) },
      isDirty: true,
      saveStatus: "unsaved",
    });
  },

  setRelationshipGraphs: (update) => {
    const { project } = get();
    if (!project) return;
    set({
      project: { ...project, relationshipGraphs: update(project.relationshipGraphs ?? []) },
      isDirty: true,
      saveStatus: "unsaved",
    });
  },

  setRelationshipStyles: (update) => {
    const { project } = get();
    if (!project) return;
    set({
      project: { ...project, relationshipStyles: update(project.relationshipStyles ?? []) },
      isDirty: true,
      saveStatus: "unsaved",
    });
  },

  markDirty: () => set({ isDirty: true, saveStatus: "unsaved" }),

  saveToHandle: () => queueSave(false),

  saveAs: () => queueSave(true),

  downloadProject: () => {
    const { project } = get();
    if (!project) return;
    const content = serialize(project);
    downloadProjectFile(content, projectFileName(project));
  },

  setFileHandle: (handle) => set({ fileHandle: handle }),

  revalidate: () => {
    cancelValidation();
    const { project } = get();
    if (!project) return;
    set({ validationResult: validateProject(project) });
  },

  scheduleRevalidate: () => scheduleValidation(),
}));
