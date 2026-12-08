// Time spent in a session with each collaborator, for the welcome page's
// "Past collaborators" ranking. Local only (localStorage), never shared.
import { useSyncExternalStore } from "react";
import { collaborationManager, type Collaborator } from "../collaboration/collaborationManager";

const KEY = "fw_collaborator_time";
const TICK_MS = 10_000;

export interface PastCollaborator {
  /** Stable user id when known, else "name:<lowercased name>". */
  key: string;
  name: string;
  color: string;
  skin?: string;
  /** Seconds spent in the same room. */
  seconds: number;
  lastSeen: number;
}

type Table = Record<string, PastCollaborator>;

function load(): Table {
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) || "{}");
    return parsed && typeof parsed === "object" ? (parsed as Table) : {};
  } catch {
    return {};
  }
}

let table: Table = load();
const listeners = new Set<() => void>();
let ranking: PastCollaborator[] = rank(table);

function rank(t: Table): PastCollaborator[] {
  return Object.values(t)
    .filter((c) => c && typeof c.seconds === "number" && c.seconds > 0)
    .sort((a, b) => b.seconds - a.seconds || b.lastSeen - a.lastSeen);
}

function save(): void {
  ranking = rank(table);
  try {
    localStorage.setItem(KEY, JSON.stringify(table));
  } catch {
    // Storage full or blocked: the ranking still works for this run.
  }
  listeners.forEach((l) => l());
}

export function collaboratorKey(c: Pick<Collaborator, "userId" | "name">): string {
  return c.userId ? c.userId : `name:${c.name.trim().toLowerCase()}`;
}

/** Adds `seconds` to everyone in `present` (pure, for tests). */
export function addTime(t: Table, present: Collaborator[], seconds: number, now: number): Table {
  const next = { ...t };
  const seen = new Set<string>();
  for (const c of present) {
    const key = collaboratorKey(c);
    if (seen.has(key)) continue; // Same person in two tabs counts once.
    seen.add(key);
    const prev = next[key];
    next[key] = {
      key,
      name: c.name,
      color: c.color,
      skin: c.skin ?? prev?.skin,
      seconds: (prev?.seconds ?? 0) + seconds,
      lastSeen: now,
    };
  }
  return next;
}

let started = false;

/** Starts counting while a session has other people in it. */
export function initCollaboratorTime(): void {
  if (started) return;
  started = true;
  const self = collaborationManager.getLocalUser().id;
  let present: Collaborator[] = [];
  let since = Date.now();
  const flush = () => {
    const now = Date.now();
    const seconds = Math.round((now - since) / 1000);
    since = now;
    if (present.length && seconds > 0) {
      table = addTime(table, present, seconds, now);
      save();
    }
  };
  collaborationManager.onCollaboratorsChange((collabs) => {
    flush();
    present = collabs.filter((c) => c.userId !== self);
  });
  window.setInterval(flush, TICK_MS);
  window.addEventListener("pagehide", flush);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Everyone ranked by time together, most first. */
export function usePastCollaborators(): PastCollaborator[] {
  return useSyncExternalStore(subscribe, () => ranking);
}

export function forgetCollaborator(key: string): void {
  delete table[key];
  table = { ...table };
  save();
}

/** "3 h 20 min", "45 min", "under a minute". */
export function formatDuration(seconds: number): string {
  if (seconds < 60) return "under a minute";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours < 24) return rest ? `${hours} h ${rest} min` : `${hours} h`;
  const days = Math.floor(hours / 24);
  return `${days} d ${hours % 24} h`;
}
