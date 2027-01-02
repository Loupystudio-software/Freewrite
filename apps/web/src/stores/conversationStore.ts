import { newRecordFields } from "../features/fields/fieldPresets";
import { create } from "zustand";
import { v4 as uuidv4 } from "uuid";
import { duplicateConversationParts, isAutoLaidOut, type Conversation, type Entry, type Frame, type Link, type Note, type Project } from "@freewrite/core";
import { useProjectStore } from "./projectStore";
import { useDocumentStore } from "./documentStore";
import { useSettingsStore } from "./settingsStore";
import { jumpNodeId, savedJumpPosition, withJumpPosition } from "../features/canvas/jumpStubs";
import { collaborationManager } from "../features/collaboration/collaborationManager";

/** What the toolbar and context menu can add to a conversation. */
export type NewEntryKind = "entry" | "player" | "group" | "note";

interface ConversationStoreState {
  activeConversationId: string | null;
  /** Selected entry or note. */
  selectedNodeId: string | null;
  /** Link selected on the canvas, edited in the inspector. */
  selectedConnectionId: string | null;
  /** Node the canvas should scroll to once it is rendered (e.g. from the warning list). */
  focusNodeId: string | null;

  openConversation: (id: string) => void;
  closeConversation: () => void;
  setSelectedNodeId: (id: string | null) => void;
  setSelectedConnectionId: (id: string | null) => void;
  /** Open a conversation, select one of its nodes and ask the canvas to center on it. */
  focusNode: (conversationId: string, nodeId: string) => void;
  clearFocusNode: () => void;

  createConversation: (title: string) => string;
  renameConversation: (id: string, title: string) => void;
  /** Changes a conversation's details (title, description, actors, location...) and syncs them. */
  updateConversationDetails: (id: string, patch: Partial<Conversation>) => void;
  deleteConversation: (id: string) => void;

  /** Adds an entry, a group or a note; returns its id. */
  addNode: (kind: NewEntryKind, position: { x: number; y: number }) => string;
  /**
   * Adds an entry linked from `sourceId` (a link dropped on empty canvas).
   * With `otherParticipant` the new entry is spoken by the other side of the
   * conversation, else by the same actor as the source.
   */
  addLinkedEntry: (sourceId: string, position: { x: number; y: number }, otherParticipant: boolean) => string;
  /**
   * Copies entries, notes and node groups of the open conversation, with the
   * links between them and the links into other conversations in `linkIds`.
   * Returns the ids of the copies and selects a single one.
   */
  duplicateNodes: (ids: ReadonlySet<string>, offset: { x: number; y: number }, linkIds?: ReadonlySet<string>) => string[];
  updateNode: (nodeId: string, patch: Partial<Entry>) => void;
  /** Same, for an entry of any conversation. */
  updateEntry: (conversationId: string, entryId: string, patch: Partial<Entry>) => void;
  updateNote: (noteId: string, patch: Partial<Note>) => void;
  /** Removes an entry (not START), a note or a node group (not the nodes in it), with the links to and from it. */
  removeNode: (nodeId: string) => void;
  moveNode: (nodeId: string, position: { x: number; y: number }) => void;
  /** Moves several canvas items at once (a node group and what it holds), conversation links included. */
  moveNodes: (positions: Record<string, { x: number; y: number }>) => void;
  /**
   * Re-centers auto-laid-out entries (from an import) on the grid once their
   * size is known. They still count as not moved, so exports keep the
   * positions the file had.
   */
  settleAutoLayout: (positions: Record<string, { x: number; y: number }>) => void;

  /** Adds a node group (canvas box, never exported); returns its id. */
  addFrame: (rect: { x: number; y: number; width: number; height: number }, title?: string) => string;
  updateFrame: (frameId: string, patch: Partial<Frame>) => void;

  /**
   * Links two entries; `destConversationId` for an entry of another
   * conversation, whose canvas node goes to `position` when given. Returns the
   * link's id, or null when nothing was added.
   */
  addConnection: (
    sourceEntryId: string,
    destEntryId: string,
    destConversationId?: string | null,
    position?: { x: number; y: number }
  ) => string | null;
  removeConnection: (connectionId: string) => void;
  updateConnection: (connectionId: string, patch: Partial<Link>) => void;
}

const isPlayerActor = (project: Project | null, id: string | null | undefined) =>
  !!id && !!project?.actors.find((a) => a.id === id)?.isPlayer;

/** The conversation's NPC and player participants. */
export function participantsOf(conv: Conversation, project: Project | null): { npc: string | null; player: string | null } {
  const ids = [conv.actorId, conv.conversantId].filter((x): x is string => !!x);
  return {
    npc: ids.find((id) => !isPlayerActor(project, id)) ?? project?.actors.find((a) => !a.isPlayer)?.id ?? null,
    player: ids.find((id) => isPlayerActor(project, id)) ?? project?.actors.find((a) => a.isPlayer)?.id ?? null,
  };
}

/** Next DS4U entry ID in a conversation (START is 0). */
function nextExternalId(conv: Conversation): number {
  return conv.entries.reduce((max, e) => Math.max(max, e.externalId ?? 0), 0) + 1;
}

export function newEntry(partial: Partial<Entry> & Pick<Entry, "position">): Entry {
  return {
    id: uuidv4(),
    externalId: null,
    kind: "entry",
    actorId: null,
    conversantId: null,
    menuText: "",
    dialogueText: "",
    sequence: "",
    conditions: "",
    script: "",
    falseConditionAction: "Block",
    description: "",
    fields: !partial.kind || partial.kind === "entry" ? newRecordFields("entry") : [],
    metadata: {},
    ...partial,
  };
}

function newLink(sourceEntryId: string, destEntryId: string, destConversationId: string | null = null): Link {
  return { id: uuidv4(), sourceEntryId, destConversationId, destEntryId, priority: "Normal", metadata: {} };
}

function activeConv(id: string | null): Conversation | undefined {
  return id ? useProjectStore.getState().project?.conversations.find((c) => c.id === id) : undefined;
}

/** Sends one conversation's current metadata to collaborators. */
function syncConversationById(id: string): void {
  const conv = useProjectStore.getState().project?.conversations.find((c) => c.id === id);
  if (conv) collaborationManager.syncConversation(conv);
}

export const useConversationStore = create<ConversationStoreState>((set, get) => ({
  activeConversationId: null,
  selectedNodeId: null,
  selectedConnectionId: null,
  focusNodeId: null,

  openConversation: (id) => {
    set({ activeConversationId: id, selectedNodeId: null, selectedConnectionId: null });
    useDocumentStore.getState().setViewMode("canvas");
    collaborationManager.updatePresence({
      activeConversationId: id,
      selectedNodeId: null,
    });
  },

  closeConversation: () => {
    set({ activeConversationId: null, selectedNodeId: null, selectedConnectionId: null });
    collaborationManager.updatePresence({
      activeConversationId: null,
      selectedNodeId: null,
    });
  },

  setSelectedNodeId: (id) => {
    set({ selectedNodeId: id, selectedConnectionId: null });
    const { activeConversationId } = get();
    collaborationManager.updatePresence({
      activeConversationId,
      selectedNodeId: id,
    });
  },

  focusNode: (conversationId, nodeId) => {
    if (get().activeConversationId !== conversationId) {
      get().openConversation(conversationId);
    } else {
      useDocumentStore.getState().setViewMode("canvas");
    }
    get().setSelectedNodeId(nodeId);
    set({ focusNodeId: nodeId });
  },

  clearFocusNode: () => set({ focusNodeId: null }),

  createConversation: (title) => {
    const id = uuidv4();
    const project = useProjectStore.getState().project;
    const playerActor = project?.actors.find((a) => a.isPlayer) ?? null;
    const npcActor = project?.actors.find((a) => !a.isPlayer) ?? null;

    const start = newEntry({ kind: "start", externalId: 0, position: { x: 100, y: 180 } });
    const first = newEntry({
      externalId: 1,
      actorId: npcActor?.id ?? null,
      dialogueText: "Hello! Edit this dialogue...",
      position: { x: 380, y: 180 },
    });

    const newConv: Conversation = {
      id,
      title: title.trim() || "New Conversation",
      description: "",
      actorId: playerActor?.id ?? null,
      conversantId: npcActor?.id ?? null,
      entries: [start, first],
      links: [newLink(start.id, first.id)],
      notes: [],
      frames: [],
      fields: newRecordFields("conversation"),
      metadata: {},
    };

    useProjectStore.getState().addConversation(newConv);
    set({ activeConversationId: id, selectedNodeId: null });
    // A new conversation opens even from a document, location or moodboard.
    useDocumentStore.getState().setViewMode("canvas");

    collaborationManager.syncConversation(newConv);
    collaborationManager.updatePresence({
      activeConversationId: id,
      selectedNodeId: null,
    });

    return id;
  },

  renameConversation: (id, title) => {
    useProjectStore.getState().updateConversation(id, { title });
    syncConversationById(id);
  },

  updateConversationDetails: (id, patch) => {
    useProjectStore.getState().updateConversation(id, patch);
    syncConversationById(id);
  },

  deleteConversation: (id) => {
    const { activeConversationId } = get();
    // Links from other conversations into this one go with it.
    const project = useProjectStore.getState().project;
    for (const other of project?.conversations ?? []) {
      const dangling = other.links.filter((l) => l.destConversationId === id);
      if (other.id === id || dangling.length === 0) continue;
      useProjectStore.getState().updateConversation(other.id, { links: other.links.filter((l) => l.destConversationId !== id) });
      for (const l of dangling) collaborationManager.removeLink(other.id, l.id);
    }
    useProjectStore.getState().removeConversation(id);
    if (activeConversationId === id) {
      set({ activeConversationId: null, selectedNodeId: null });
      collaborationManager.updatePresence({
        activeConversationId: null,
        selectedNodeId: null,
      });
    }
    collaborationManager.removeConversation(id);
  },

  addNode: (kind, position) => {
    const { activeConversationId } = get();
    const conv = activeConv(activeConversationId);
    if (!activeConversationId || !conv) return "";
    const project = useProjectStore.getState().project;

    if (kind === "note") {
      const note: Note = { id: uuidv4(), position, title: "", text: "Note...", color: null };
      useProjectStore.getState().updateConversation(activeConversationId, { notes: [...conv.notes, note] });
      set({ selectedNodeId: note.id, selectedConnectionId: null });
      collaborationManager.syncNote(activeConversationId, note);
      collaborationManager.updatePresence({ activeConversationId, selectedNodeId: note.id });
      return note.id;
    }

    const { npc, player } = participantsOf(conv, project);
    const entry = newEntry({
      kind: kind === "group" ? "group" : "entry",
      externalId: nextExternalId(conv),
      actorId: kind === "player" ? player : kind === "entry" ? npc : null,
      dialogueText: kind === "group" ? "" : kind === "player" ? "Response..." : "Enter dialogue here...",
      position,
    });
    useProjectStore.getState().updateConversation(activeConversationId, { entries: [...conv.entries, entry] });
    set({ selectedNodeId: entry.id, selectedConnectionId: null });
    collaborationManager.syncEntry(activeConversationId, entry);
    collaborationManager.updatePresence({ activeConversationId, selectedNodeId: entry.id });
    return entry.id;
  },

  addLinkedEntry: (sourceId, position, otherParticipant) => {
    const { activeConversationId } = get();
    const conv = activeConv(activeConversationId);
    const source = conv?.entries.find((e) => e.id === sourceId);
    if (!activeConversationId || !conv || !source) return "";
    const project = useProjectStore.getState().project;
    const { npc, player } = participantsOf(conv, project);

    let actorId: string | null;
    if (source.kind === "start") {
      // The first line is usually the NPC's.
      actorId = otherParticipant ? player : npc;
    } else {
      // Group entries speak for nobody; use the conversation's NPC as "same".
      const sourceActor = source.kind === "group" ? npc : source.actorId ?? conv.actorId;
      const other = sourceActor === conv.actorId ? conv.conversantId : conv.actorId;
      actorId = otherParticipant ? other : sourceActor;
    }
    const player_ = isPlayerActor(project, actorId);
    const entry = newEntry({
      externalId: nextExternalId(conv),
      actorId,
      dialogueText: player_ ? "Response..." : "Enter dialogue here...",
      position,
    });
    const link = newLink(source.id, entry.id);
    useProjectStore.getState().updateConversation(activeConversationId, {
      entries: [...conv.entries, entry],
      links: [...conv.links, link],
    });
    set({ selectedNodeId: entry.id, selectedConnectionId: null });
    collaborationManager.syncEntry(activeConversationId, entry);
    collaborationManager.syncLink(activeConversationId, link);
    collaborationManager.updatePresence({ activeConversationId, selectedNodeId: entry.id });
    return entry.id;
  },

  duplicateNodes: (ids, offset, linkIds) => {
    const { activeConversationId } = get();
    const conv = activeConv(activeConversationId);
    if (!activeConversationId || !conv) return [];
    const { entries, links, notes, frames } = duplicateConversationParts(conv, ids, offset, linkIds);
    const copies = [...entries, ...notes, ...frames].map((x) => x.id);
    if (!copies.length) return [];
    useProjectStore.getState().updateConversation(activeConversationId, {
      entries: [...conv.entries, ...entries],
      links: [...conv.links, ...links],
      notes: [...conv.notes, ...notes],
      frames: [...(conv.frames ?? []), ...frames],
    });
    get().setSelectedNodeId(copies.length === 1 ? copies[0] : null);
    for (const e of entries) collaborationManager.syncEntry(activeConversationId, e);
    for (const l of links) collaborationManager.syncLink(activeConversationId, l);
    for (const n of notes) collaborationManager.syncNote(activeConversationId, n);
    for (const f of frames) collaborationManager.syncFrame(activeConversationId, f);
    return copies;
  },

  updateNode: (nodeId, patch) => {
    const { activeConversationId, updateEntry } = get();
    if (activeConversationId) updateEntry(activeConversationId, nodeId, patch);
  },

  updateEntry: (conversationId, nodeId, patch) => {
    const conv = activeConv(conversationId);
    if (!conv) return;
    let target: Entry | null = null;
    const entries = conv.entries.map((e) => {
      if (e.id !== nodeId) return e;
      // START stays START.
      target = { ...e, ...patch, kind: e.kind === "start" ? "start" : patch.kind === "start" ? e.kind : patch.kind ?? e.kind };
      return target;
    });
    if (!target) return;
    useProjectStore.getState().updateConversation(conversationId, { entries });
    collaborationManager.syncEntry(conversationId, target);
  },

  updateNote: (noteId, patch) => {
    const { activeConversationId } = get();
    const conv = activeConv(activeConversationId);
    if (!activeConversationId || !conv) return;
    let target: Note | null = null;
    const notes = conv.notes.map((n) => (n.id === noteId ? (target = { ...n, ...patch }) : n));
    if (!target) return;
    useProjectStore.getState().updateConversation(activeConversationId, { notes });
    collaborationManager.syncNote(activeConversationId, target);
  },

  removeNode: (nodeId) => {
    const { activeConversationId, selectedNodeId } = get();
    const conv = activeConv(activeConversationId);
    if (!activeConversationId || !conv) return;

    if (conv.notes.some((n) => n.id === nodeId)) {
      useProjectStore.getState().updateConversation(activeConversationId, { notes: conv.notes.filter((n) => n.id !== nodeId) });
      collaborationManager.removeNote(activeConversationId, nodeId);
    } else if ((conv.frames ?? []).some((f) => f.id === nodeId)) {
      // Only the box goes: the nodes it held stay where they are.
      useProjectStore.getState().updateConversation(activeConversationId, {
        frames: (conv.frames ?? []).filter((f) => f.id !== nodeId),
      });
      collaborationManager.removeFrame(activeConversationId, nodeId);
    } else {
      const entry = conv.entries.find((e) => e.id === nodeId);
      if (!entry || entry.kind === "start") return;
      const gone = conv.links.filter(
        (l) => l.sourceEntryId === nodeId || (l.destEntryId === nodeId && (l.destConversationId ?? conv.id) === conv.id)
      );
      useProjectStore.getState().updateConversation(activeConversationId, {
        entries: conv.entries.filter((e) => e.id !== nodeId),
        links: conv.links.filter((l) => !gone.includes(l)),
      });
      collaborationManager.removeEntry(activeConversationId, nodeId);
      for (const l of gone) collaborationManager.removeLink(activeConversationId, l.id);
      // Links from other conversations into this entry.
      for (const other of useProjectStore.getState().project?.conversations ?? []) {
        if (other.id === conv.id) continue;
        const dangling = other.links.filter((l) => l.destConversationId === conv.id && l.destEntryId === nodeId);
        if (!dangling.length) continue;
        useProjectStore.getState().updateConversation(other.id, { links: other.links.filter((l) => !dangling.includes(l)) });
        for (const l of dangling) collaborationManager.removeLink(other.id, l.id);
      }
    }

    if (selectedNodeId === nodeId) {
      set({ selectedNodeId: null });
      collaborationManager.updatePresence({ activeConversationId, selectedNodeId: null });
    }
  },

  moveNode: (nodeId, position) => {
    const { activeConversationId } = get();
    const conv = activeConv(activeConversationId);
    if (!activeConversationId || !conv) return;
    if (conv.notes.some((n) => n.id === nodeId)) {
      get().updateNote(nodeId, { position });
      return;
    }
    if ((conv.frames ?? []).some((f) => f.id === nodeId)) {
      get().updateFrame(nodeId, { position });
      return;
    }
    get().updateNode(nodeId, { position });
  },

  moveNodes: (positions) => {
    const { activeConversationId } = get();
    const conv = activeConv(activeConversationId);
    if (!activeConversationId || !conv) return;
    const moved = <T extends { id: string; position: { x: number; y: number } }>(list: T[], changed: T[]) =>
      list.map((item) => {
        const position = positions[item.id];
        if (!position || (position.x === item.position.x && position.y === item.position.y)) return item;
        const next = { ...item, position };
        changed.push(next);
        return next;
      });
    const changedEntries: Entry[] = [];
    const changedNotes: Note[] = [];
    const changedFrames: Frame[] = [];
    const entries = moved(conv.entries, changedEntries);
    const notes = moved(conv.notes, changedNotes);
    const frames = moved(conv.frames ?? [], changedFrames);
    const changedLinks: Link[] = [];
    const links = conv.links.map((l) => {
      const position = positions[jumpNodeId(l.id)];
      const saved = savedJumpPosition(l);
      if (!position || (saved && saved.x === position.x && saved.y === position.y)) return l;
      const next = withJumpPosition(l, position);
      changedLinks.push(next);
      return next;
    });
    if (!changedEntries.length && !changedNotes.length && !changedFrames.length && !changedLinks.length) return;
    useProjectStore.getState().updateConversation(activeConversationId, { entries, notes, frames, links });
    for (const e of changedEntries) collaborationManager.syncEntry(activeConversationId, e);
    for (const n of changedNotes) collaborationManager.syncNote(activeConversationId, n);
    for (const f of changedFrames) collaborationManager.syncFrame(activeConversationId, f);
    for (const l of changedLinks) collaborationManager.syncLink(activeConversationId, l);
  },

  settleAutoLayout: (positions) => {
    const { activeConversationId } = get();
    const conv = activeConv(activeConversationId);
    if (!activeConversationId || !conv) return;
    const changed: Entry[] = [];
    const entries = conv.entries.map((e) => {
      const position = positions[e.id];
      if (!position || !isAutoLaidOut(e) || (position.x === e.position.x && position.y === e.position.y)) return e;
      const next = { ...e, position, metadata: { ...e.metadata, autoLayout: { ...position } } };
      changed.push(next);
      return next;
    });
    if (!changed.length) return;
    useProjectStore.getState().updateConversation(activeConversationId, { entries });
    for (const e of changed) collaborationManager.syncEntry(activeConversationId, e);
  },

  addFrame: (rect, title = "Group") => {
    const { activeConversationId } = get();
    const conv = activeConv(activeConversationId);
    if (!activeConversationId || !conv) return "";
    const frame: Frame = {
      id: uuidv4(),
      title,
      color: null,
      position: { x: Math.round(rect.x), y: Math.round(rect.y) },
      size: { width: Math.max(1, Math.round(rect.width)), height: Math.max(1, Math.round(rect.height)) },
    };
    useProjectStore.getState().updateConversation(activeConversationId, { frames: [...(conv.frames ?? []), frame] });
    set({ selectedNodeId: frame.id, selectedConnectionId: null });
    collaborationManager.syncFrame(activeConversationId, frame);
    collaborationManager.updatePresence({ activeConversationId, selectedNodeId: frame.id });
    return frame.id;
  },

  updateFrame: (frameId, patch) => {
    const { activeConversationId } = get();
    const conv = activeConv(activeConversationId);
    if (!activeConversationId || !conv) return;
    let target: Frame | null = null;
    const frames = (conv.frames ?? []).map((f) => (f.id === frameId ? (target = { ...f, ...patch }) : f));
    if (!target) return;
    useProjectStore.getState().updateConversation(activeConversationId, { frames });
    collaborationManager.syncFrame(activeConversationId, target);
  },

  addConnection: (sourceEntryId, destEntryId, destConversationId = null, position) => {
    const { activeConversationId } = get();
    const conv = activeConv(activeConversationId);
    if (!activeConversationId || !conv) return null;
    const destConv = destConversationId && destConversationId !== conv.id ? destConversationId : null;
    const source = conv.entries.find((e) => e.id === sourceEntryId);
    if (!source) return null;
    // Nothing links into START from its own conversation, notes take no links.
    if (!destConv) {
      const dest = conv.entries.find((e) => e.id === destEntryId);
      if (!dest || dest.kind === "start") return null;
    }
    const exists = conv.links.some(
      (l) => l.sourceEntryId === sourceEntryId && l.destEntryId === destEntryId && (l.destConversationId ?? null) === destConv
    );
    if (exists) return null;
    const added = newLink(sourceEntryId, destEntryId, destConv);
    const link = destConv && position ? withJumpPosition(added, position) : added;
    useProjectStore.getState().updateConversation(activeConversationId, { links: [...conv.links, link] });
    collaborationManager.syncLink(activeConversationId, link);
    return link.id;
  },

  setSelectedConnectionId: (id) => {
    set({ selectedConnectionId: id, selectedNodeId: null });
    const { activeConversationId } = get();
    collaborationManager.updatePresence({ activeConversationId, selectedNodeId: null });
  },

  updateConnection: (connectionId, patch) => {
    const { activeConversationId } = get();
    const conv = activeConv(activeConversationId);
    const existing = conv?.links.find((l) => l.id === connectionId);
    if (!activeConversationId || !conv || !existing) return;
    const updated: Link = { ...existing, ...patch };
    if (updated.destConversationId === conv.id) updated.destConversationId = null;
    useProjectStore.getState().updateConversation(activeConversationId, {
      links: conv.links.map((l) => (l.id === connectionId ? updated : l)),
    });
    collaborationManager.syncLink(activeConversationId, updated);
  },

  removeConnection: (connectionId) => {
    const { activeConversationId } = get();
    const conv = activeConv(activeConversationId);
    if (!activeConversationId || !conv) return;
    useProjectStore.getState().updateConversation(activeConversationId, {
      links: conv.links.filter((l) => l.id !== connectionId),
    });
    collaborationManager.removeLink(activeConversationId, connectionId);
  },
}));

/** Whether Shift on a link dropped on empty canvas means "other participant" (default) or "same actor". */
export function dropUsesOtherParticipant(shiftKey: boolean): boolean {
  const inverted = useSettingsStore.getState().shiftDragSameActor;
  return inverted ? !shiftKey : shiftKey;
}
