import { create } from "zustand";
import { v4 as uuidv4 } from "uuid";
import type { Moodboard, MoodboardFrame, MoodboardItem, MoodboardLink, MoodboardStroke } from "@freewrite/core";
import { useProjectStore } from "./projectStore";
import { useDocumentStore } from "./documentStore";
import { collaborationManager } from "../features/collaboration/collaborationManager";
import type { DrawStyle } from "../features/drawing/drawing";

/** Moodboard tools, tldraw style: one active at a time, each with a key. */
export type MoodboardTool = "select" | "hand" | "draw" | "highlight" | "eraser" | "link" | "note" | "image" | "video" | "website";

type Part = "items" | "links" | "strokes" | "frames";
type PartValue<P extends Part> = P extends "items"
  ? MoodboardItem
  : P extends "links"
  ? MoodboardLink
  : P extends "frames"
  ? MoodboardFrame
  : MoodboardStroke;
type AnyPart = MoodboardItem | MoodboardLink | MoodboardStroke | MoodboardFrame;

interface MoodboardStoreState {
  activeMoodboardId: string | null;
  tool: MoodboardTool;
  /** Pen color and size, shared by the moodboard and the dialogue pen. */
  drawStyle: DrawStyle;
  /** Tool to return to after a one-shot tool (note, picture, video) is used. */
  setTool: (tool: MoodboardTool) => void;
  setDrawStyle: (patch: Partial<DrawStyle>) => void;

  openMoodboard: (id: string) => void;
  closeMoodboard: () => void;
  createMoodboard: (title: string, opts?: { open?: boolean }) => string;
  updateMoodboard: (id: string, patch: Partial<Pick<Moodboard, "title" | "description">>) => void;
  deleteMoodboard: (id: string) => void;

  /** Adds or replaces items, links or strokes of a board, and syncs them. */
  put: <P extends Part>(boardId: string, part: P, values: PartValue<P>[]) => void;
  /** Patches items, links or strokes by id. */
  patch: <P extends Part>(boardId: string, part: P, patches: Record<string, Partial<PartValue<P>>>) => void;
  /** Removes items (with the links touching them), links or strokes. */
  remove: (boardId: string, part: Part, ids: string[]) => void;
}

export function getMoodboard(id: string | null | undefined): Moodboard | undefined {
  if (!id) return undefined;
  return useProjectStore.getState().project?.moodboards?.find((b) => b.id === id);
}

/** One above the highest item or stroke, so new things land in front. */
export function nextZ(board: Moodboard): number {
  let z = 0;
  for (const i of board.items) z = Math.max(z, i.z);
  for (const s of board.strokes) z = Math.max(z, s.z);
  return z + 1;
}

export const DEFAULT_DRAW_STYLE: DrawStyle = { color: "black", size: 6 };

function loadDrawStyle(): DrawStyle {
  try {
    const raw = localStorage.getItem("fw_draw_style");
    if (raw) return { ...DEFAULT_DRAW_STYLE, ...JSON.parse(raw) };
  } catch {
    // ignore
  }
  return DEFAULT_DRAW_STYLE;
}

function writeParts(boardId: string, part: Part, changes: { id: string; value: AnyPart | null }[]) {
  const stamp = new Date().toISOString();
  useProjectStore.getState().setMoodboards((boards) =>
    boards.map((b) => {
      if (b.id !== boardId) return b;
      const list = ((b[part] ?? []) as { id: string }[]).slice();
      for (const { id, value } of changes) {
        const at = list.findIndex((x) => x.id === id);
        if (value === null) {
          if (at >= 0) list.splice(at, 1);
        } else if (at >= 0) list[at] = value;
        else list.push(value);
      }
      return { ...b, [part]: list, updatedAt: stamp };
    })
  );
  collaborationManager.syncMoodboardParts(boardId, part, changes);
}

export const useMoodboardStore = create<MoodboardStoreState>((set, get) => ({
  activeMoodboardId: null,
  tool: "select",
  drawStyle: loadDrawStyle(),

  setTool: (tool) => set({ tool }),
  setDrawStyle: (patch) => {
    const drawStyle = { ...get().drawStyle, ...patch };
    try {
      localStorage.setItem("fw_draw_style", JSON.stringify(drawStyle));
    } catch {
      // ignore
    }
    set({ drawStyle });
  },

  openMoodboard: (id) => {
    useDocumentStore.getState().setViewMode("moodboard");
    set({ activeMoodboardId: id, tool: "select" });
  },

  closeMoodboard: () => {
    useDocumentStore.getState().setViewMode("canvas");
    set({ activeMoodboardId: null });
  },

  createMoodboard: (title, opts = {}) => {
    const now = new Date().toISOString();
    const board: Moodboard = {
      id: uuidv4(),
      title: title.trim() || "Untitled Moodboard",
      description: "",
      items: [],
      links: [],
      strokes: [],
      frames: [],
      createdAt: now,
      updatedAt: now,
      metadata: {},
    };
    useProjectStore.getState().setMoodboards((boards) => [...boards, board]);
    collaborationManager.syncMoodboard(board);
    if (opts.open !== false) get().openMoodboard(board.id);
    return board.id;
  },

  updateMoodboard: (id, patch) => {
    useProjectStore.getState().setMoodboards((boards) =>
      boards.map((b) => (b.id === id ? { ...b, ...patch, updatedAt: new Date().toISOString() } : b))
    );
    const board = getMoodboard(id);
    if (board) collaborationManager.syncMoodboard(board);
  },

  deleteMoodboard: (id) => {
    const project = useProjectStore.getState().project;
    // Conversations showing it as their background let it go.
    for (const conv of project?.conversations ?? []) {
      if (conv.moodboardId !== id) continue;
      useProjectStore.getState().updateConversation(conv.id, { moodboardId: null });
      const updated = useProjectStore.getState().project?.conversations.find((c) => c.id === conv.id);
      if (updated) collaborationManager.syncConversation(updated);
    }
    useProjectStore.getState().setMoodboards((boards) => boards.filter((b) => b.id !== id));
    collaborationManager.removeMoodboard(id);
    if (get().activeMoodboardId === id) get().closeMoodboard();
  },

  put: (boardId, part, values) => {
    writeParts(boardId, part, values.map((v) => ({ id: v.id, value: v })));
  },

  patch: (boardId, part, patches) => {
    const board = getMoodboard(boardId);
    if (!board) return;
    const list = (board[part] ?? []) as { id: string }[];
    const changes = Object.entries(patches).flatMap(([id, p]) => {
      const cur = list.find((x) => x.id === id);
      return cur ? [{ id, value: { ...cur, ...p } as unknown as AnyPart }] : [];
    });
    if (changes.length) writeParts(boardId, part, changes);
  },

  remove: (boardId, part, ids) => {
    const board = getMoodboard(boardId);
    if (!board || !ids.length) return;
    const gone = new Set(ids);
    if (part === "items") {
      const links = board.links.filter((l) => gone.has(l.sourceId) || gone.has(l.targetId));
      if (links.length) writeParts(boardId, "links", links.map((l) => ({ id: l.id, value: null })));
    }
    writeParts(boardId, part, ids.map((id) => ({ id, value: null })));
  },
}));
