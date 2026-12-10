// Temporary pen for read-only collaborators: strokes travel over awareness
// (like cursors), never touch the shared document, and fade after the room's
// lifetime (host setting, 30 s by default). Readers can only draw on a
// moodboard that already exists.

import { useEffect, useMemo, useState } from "react";
import { v4 as uuidv4 } from "uuid";
import {
  collaborationManager,
  type Collaborator,
  type TempInkStroke,
} from "../collaboration/collaborationManager";
import { useMyRole } from "../collaboration/roles";
import type { NewStroke } from "../../components/drawing/DrawLayer";

/** Strokes kept in awareness at once: older ones drop off early. */
const MAX_STROKES = 24;

interface Timed extends TempInkStroke {
  /** Local time the stroke was drawn or first seen (clocks differ between machines). */
  seenAt: number;
}

let localBoard: string | null = null;
let local: Timed[] = [];
const remoteSeen = new Map<string, number>();
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

const lifetimeMs = () => collaborationManager.getTempInkSeconds() * 1000;

function publish() {
  collaborationManager.updatePresence({
    ink: localBoard && local.length ? { boardId: localBoard, strokes: local.map(({ seenAt: _s, ...s }) => s) } : null,
  });
}

function prune(): boolean {
  const cutoff = Date.now() - lifetimeMs();
  const before = local.length;
  local = local.filter((s) => s.seenAt > cutoff);
  for (const [id, at] of remoteSeen) if (at <= cutoff) remoteSeen.delete(id);
  return local.length !== before;
}

setInterval(() => {
  if (prune()) {
    publish();
    notify();
  } else if (remoteSeen.size || local.length) notify();
}, 1000);

/** Adds a stroke of the local temporary pen to a board. */
export function addTempStroke(boardId: string, s: NewStroke): void {
  if (localBoard !== boardId) local = [];
  localBoard = boardId;
  local = [...local, { id: uuidv4(), points: s.points, color: s.color, size: s.size, seenAt: Date.now() }].slice(-MAX_STROKES);
  publish();
  notify();
}

export interface ShownTempStroke extends TempInkStroke {
  /** Milliseconds since it appeared, for the fade. */
  age: number;
  lifetime: number;
}

/** Temporary strokes on a board, from everyone in the room, while they last. */
export function useTempInk(boardId: string | null | undefined): ShownTempStroke[] {
  const [tick, setTick] = useState(0);
  const [others, setOthers] = useState<Collaborator[]>(() => collaborationManager.collaborators);
  useEffect(() => {
    const bump = () => setTick((t) => t + 1);
    listeners.add(bump);
    const off = collaborationManager.onCollaboratorsChange((all) => setOthers(all));
    return () => {
      listeners.delete(bump);
      off();
    };
  }, []);
  return useMemo(() => {
    if (!boardId) return [];
    const now = Date.now();
    const life = lifetimeMs();
    const out: ShownTempStroke[] = [];
    for (const c of others) {
      if (c.ink?.boardId !== boardId) continue;
      for (const s of c.ink.strokes) {
        const key = `${c.clientId}:${s.id}`;
        if (!remoteSeen.has(key)) remoteSeen.set(key, now);
        const age = now - remoteSeen.get(key)!;
        if (age < life) out.push({ ...s, age, lifetime: life });
      }
    }
    if (localBoard === boardId) {
      for (const s of local) if (now - s.seenAt < life) out.push({ ...s, age: now - s.seenAt, lifetime: life });
    }
    return out;
    // tick re-evaluates ages and expiry every second.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [boardId, others, tick]);
}

/** Read-only collaborators get the temporary pen instead of the regular one. */
/** Whether the room lets people draw on dialogues (host setting); re-renders on change. */
export function useDrawInDialogues(): boolean {
  const [on, setOn] = useState(() => collaborationManager.getDrawInDialogues());
  useEffect(() => {
    const update = () => setOn(collaborationManager.getDrawInDialogues());
    const offRoom = collaborationManager.onRoomChange(update);
    const offStatus = collaborationManager.onStatusChange(update);
    return () => {
      offRoom();
      offStatus();
    };
  }, []);
  return on;
}

export function useTempPen(): boolean {
  // Offline counts as host, so "reader" only happens in a room.
  return useMyRole() === "reader";
}
