import { create } from "zustand";
import { v4 as uuidv4 } from "uuid";
import type { Conversation, Entry, Link, Note, Project } from "@freewrite/core";
import { useProjectStore } from "./projectStore";
import { useDocumentStore } from "./documentStore";
import { useSettingsStore } from "./settingsStore";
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
  deleteConversation: (id: string) => void;

  /** Adds an entry, a group or a note; returns its id. */
  addNode: (kind: NewEntryKind, position: { x: number; y: number }) => string;
  /**
   * Adds an entry linked from `sourceId` (a link dropped on empty canvas).
   * With `otherParticipant` the new entry is spoken by the other side of the
   * conversation, else by the same actor as the source.
   */
  addLinkedEntry: (sourceId: string, position: { x: number; y: number }, otherParticipant: boolean) => string;
  updateNode: (nodeId: string, patch: Partial<Entry>) => void;
  updateNote: (noteId: string, patch: Partial<Note>) => void;
  /** Removes an entry (not START) or a note, with the links to and from it. */
  removeNode: (nodeId: string) => void;
  moveNode: (nodeId: string, position: { x: number; y: number }) => void;

  /** Links two entries; `destConversationId` for an entry of another conversation. */
  addConnection: (sourceEntryId: string, destEntryId: string, destConversationId?: string | null) => void;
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
    fields: [],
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
      fields: [],
      metadata: {},
    };

    useProjectStore.getState().addConversation(newConv);
    set({ activeConversationId: id, selectedNodeId: null });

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
      const note: Note = { id: uuidv4(), position, text: "Note...", color: null };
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

  updateNode: (nodeId, patch) => {
    const { activeConversationId } = get();
    const conv = activeConv(activeConversationId);
    if (!activeConversationId || !conv) return;
    let target: Entry | null = null;
    const entries = conv.entries.map((e) => {
      if (e.id !== nodeId) return e;
      // START stays START.
      target = { ...e, ...patch, kind: e.kind === "start" ? "start" : patch.kind === "start" ? e.kind : patch.kind ?? e.kind };
      return target;
    });
    if (!target) return;
    useProjectStore.getState().updateConversation(activeConversationId, { entries });
    collaborationManager.syncEntry(activeConversationId, target);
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
    get().updateNode(nodeId, { position });
  },

  addConnection: (sourceEntryId, destEntryId, destConversationId = null) => {
    const { activeConversationId } = get();
    const conv = activeConv(activeConversationId);
    if (!activeConversationId || !conv) return;
    const destConv = destConversationId && destConversationId !== conv.id ? destConversationId : null;
    const source = conv.entries.find((e) => e.id === sourceEntryId);
    if (!source) return;
    // Nothing links into START from its own conversation, notes take no links.
    if (!destConv) {
      const dest = conv.entries.find((e) => e.id === destEntryId);
      if (!dest || dest.kind === "start") return;
    }
    const exists = conv.links.some(
      (l) => l.sourceEntryId === sourceEntryId && l.destEntryId === destEntryId && (l.destConversationId ?? null) === destConv
    );
    if (exists) return;
    const link = newLink(sourceEntryId, destEntryId, destConv);
    useProjectStore.getState().updateConversation(activeConversationId, { links: [...conv.links, link] });
    collaborationManager.syncLink(activeConversationId, link);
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
