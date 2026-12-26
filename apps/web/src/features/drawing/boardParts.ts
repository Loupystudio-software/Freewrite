// Edits to a moodboard, independent of where the board is kept: the open
// project (moodboardStore) or a file the welcome screen writes to (quick notes).
import type { Moodboard, MoodboardFrame, MoodboardItem, MoodboardLink, MoodboardStroke } from "@freewrite/core";

export type BoardPart = "items" | "links" | "strokes" | "frames";
export type BoardPartValue<P extends BoardPart> = P extends "items"
  ? MoodboardItem
  : P extends "links"
  ? MoodboardLink
  : P extends "frames"
  ? MoodboardFrame
  : MoodboardStroke;
export type AnyBoardPart = MoodboardItem | MoodboardLink | MoodboardStroke | MoodboardFrame;

/** One thing added or replaced (value) or removed (null). */
export interface BoardChange {
  id: string;
  value: AnyBoardPart | null;
}

export interface BoardOps {
  getBoard: (boardId: string) => Moodboard | undefined;
  /** Adds or replaces items, links, strokes or group boxes. */
  put: <P extends BoardPart>(boardId: string, part: P, values: BoardPartValue<P>[]) => void;
  /** Patches items, links, strokes or group boxes by id. */
  patch: <P extends BoardPart>(boardId: string, part: P, patches: Record<string, Partial<BoardPartValue<P>>>) => void;
  /** Removes items (with the links touching them), links, strokes or group boxes. */
  remove: (boardId: string, part: BoardPart, ids: string[]) => void;
}

export function applyBoardChanges(board: Moodboard, part: BoardPart, changes: BoardChange[], stamp = new Date().toISOString()): Moodboard {
  const list = ((board[part] ?? []) as { id: string }[]).slice();
  for (const { id, value } of changes) {
    const at = list.findIndex((x) => x.id === id);
    if (value === null) {
      if (at >= 0) list.splice(at, 1);
    } else if (at >= 0) list[at] = value;
    else list.push(value);
  }
  return { ...board, [part]: list, updatedAt: stamp };
}

/** The edit operations, given how to read a board and how to write changes to it. */
export function boardOps(
  getBoard: BoardOps["getBoard"],
  write: (boardId: string, part: BoardPart, changes: BoardChange[]) => void
): BoardOps {
  return {
    getBoard,
    put: (boardId, part, values) => write(boardId, part, values.map((v) => ({ id: v.id, value: v }))),
    patch: (boardId, part, patches) => {
      const board = getBoard(boardId);
      if (!board) return;
      const list = (board[part] ?? []) as { id: string }[];
      const changes = Object.entries(patches).flatMap(([id, p]) => {
        const cur = list.find((x) => x.id === id);
        return cur ? [{ id, value: { ...cur, ...p } as unknown as AnyBoardPart }] : [];
      });
      if (changes.length) write(boardId, part, changes);
    },
    remove: (boardId, part, ids) => {
      const board = getBoard(boardId);
      if (!board || !ids.length) return;
      const gone = new Set(ids);
      if (part === "items") {
        const links = board.links.filter((l) => gone.has(l.sourceId) || gone.has(l.targetId));
        if (links.length) write(boardId, "links", links.map((l) => ({ id: l.id, value: null })));
      }
      write(boardId, part, ids.map((id) => ({ id, value: null })));
    },
  };
}

/** Changes waiting to be saved: the newest one per part and id. */
export class PendingBoardChanges {
  private changes = new Map<string, { part: BoardPart; change: BoardChange }>();

  get size(): number {
    return this.changes.size;
  }

  add(part: BoardPart, changes: BoardChange[]): void {
    for (const change of changes) this.changes.set(`${part}:${change.id}`, { part, change });
  }

  /** Takes everything out, to save it. */
  take(): PendingBoardChanges {
    const taken = new PendingBoardChanges();
    taken.changes = this.changes;
    this.changes = new Map();
    return taken;
  }

  /** Puts changes that failed to save back, under any newer ones. */
  restore(failed: PendingBoardChanges): void {
    this.changes = new Map([...failed.changes, ...this.changes]);
  }

  /** Links whose ends are gone (removed elsewhere since the board was read) are dropped. */
  applyTo(board: Moodboard): Moodboard {
    let next = board;
    for (const { part, change } of this.changes.values()) next = applyBoardChanges(next, part, [change]);
    const items = new Set(next.items.map((i) => i.id));
    return { ...next, links: next.links.filter((l) => items.has(l.sourceId) && items.has(l.targetId)) };
  }
}
