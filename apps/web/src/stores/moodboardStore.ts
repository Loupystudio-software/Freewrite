import { create } from "zustand";
import { v4 as uuidv4 } from "uuid";
import type { Moodboard } from "@freewrite/core";
import { useProjectStore } from "./projectStore";
import { useDocumentStore } from "./documentStore";
import { collaborationManager } from "../features/collaboration/collaborationManager";
import type { DrawStyle } from "../features/drawing/drawing";
import { applyBoardChanges, boardOps, type BoardChange, type BoardOps, type BoardPart } from "../features/drawing/boardParts";

/** Moodboard tools, tldraw style: one active at a time, each with a key. */
export type MoodboardTool = "select" | "hand" | "draw" | "highlight" | "eraser" | "link" | "note" | "image" | "video" | "website";

interface MoodboardStoreState extends Pick<BoardOps, "put" | "patch" | "remove"> {
  activeMoodboardId: string | null;
  tool: MoodboardTool;
  /** Pen color and size, shared by the moodboard and the dialogue pen. */
  drawStyle: DrawStyle;
  /** Tool to return to after a one-shot tool (note, picture, video) is used. */
  setTool: (tool: MoodboardTool) => void;
  setDrawStyle: (patch: Partial<DrawStyle>) => void;

  openMoodboard: (id: string) => void;
  /** Item or group box the open board should select and center on (search). */
  focusItemId: string | null;
  focusItem: (boardId: string, itemId: string) => void;
  clearFocusItem: () => void;
  closeMoodboard: () => void;
  createMoodboard: (title: string, opts?: { open?: boolean }) => string;
  updateMoodboard: (id: string, patch: Partial<Pick<Moodboard, "title" | "description">>) => void;
  deleteMoodboard: (id: string) => void;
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

/** Writes changes to a board of the open project, and syncs them. */
function writeParts(boardId: string, part: BoardPart, changes: BoardChange[]) {
  const stamp = new Date().toISOString();
  useProjectStore.getState().setMoodboards((boards) =>
    boards.map((b) => (b.id === boardId ? applyBoardChanges(b, part, changes, stamp) : b))
  );
  collaborationManager.syncMoodboardParts(boardId, part, changes);
}

/** Edits to boards of the open project. */
export const projectBoardOps: BoardOps = boardOps(getMoodboard, writeParts);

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

  focusItemId: null,
  focusItem: (boardId, itemId) => {
    get().openMoodboard(boardId);
    set({ focusItemId: itemId });
  },
  clearFocusItem: () => set({ focusItemId: null }),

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

  put: projectBoardOps.put,
  patch: projectBoardOps.patch,
  remove: projectBoardOps.remove,
}));
