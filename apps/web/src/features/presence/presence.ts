import { useEffect, useMemo, useState } from "react";
import {
  collaborationManager,
  type Collaborator,
  type PresenceAction,
} from "../collaboration/collaborationManager";
import { useConversationStore } from "../../stores/conversationStore";
import { useDocumentStore } from "../../stores/documentStore";
import { useLocationStore } from "../../stores/locationStore";
import { parseVoiceBank, useSettingsStore } from "../../stores/settingsStore";
import { useMoodboardStore } from "../../stores/moodboardStore";
import { useRelationshipStore } from "../../stores/relationshipStore";
import { DRAW_TICK_MS, playUiSound } from "../audio/uiSounds";
import { babble } from "../audio/typingVoice";

// Presence: where each collaborator is (workspace), where their pointer is,
// and what they just did. All of it travels over Yjs awareness, never the doc.

/** The file the local user has open, as "conv:<id>", "doc:<id>", "loc:<id>", "mood:<id>" or null. */
export function currentWorkspace(): string | null {
  const { viewMode, activeDocumentId } = useDocumentStore.getState();
  if (viewMode === "document" && activeDocumentId) return `doc:${activeDocumentId}`;
  if (viewMode === "relationships") {
    const id = useRelationshipStore.getState().activeGraphId;
    return id ? `rel:${id}` : null;
  }
  if (viewMode === "moodboard") {
    const id = useMoodboardStore.getState().activeMoodboardId;
    return id ? `mood:${id}` : null;
  }
  if (viewMode === "location") {
    const id = useLocationStore.getState().activeLocationId;
    return id ? `loc:${id}` : null;
  }
  const conv = useConversationStore.getState().activeConversationId;
  return conv ? `conv:${conv}` : null;
}

/** What the local user has selected in the current workspace (node or location element). */
function currentSelection(ws: string | null): string | null {
  if (ws?.startsWith("loc:")) return useLocationStore.getState().selectedElementId;
  if (ws?.startsWith("conv:")) return useConversationStore.getState().selectedNodeId;
  return null;
}

/** Keeps the shared workspace field current as the user moves between files. */
export function initPresence(): void {
  let last: string | null | undefined;
  let lastSel: string | null | undefined;
  const sync = (force = false) => {
    const ws = currentWorkspace();
    const sel = currentSelection(ws);
    if (!force && ws === last && sel === lastSel) return;
    const moved = force || ws !== last;
    last = ws;
    lastSel = sel;
    // A cursor from the previous file must not show up in the new one.
    collaborationManager.updatePresence(
      moved ? { workspace: ws, cursor: null, selectedNodeId: sel, field: null } : { selectedNodeId: sel }
    );
  };
  useDocumentStore.subscribe(() => sync());
  useLocationStore.subscribe(() => sync());
  useMoodboardStore.subscribe(() => sync());
  useRelationshipStore.subscribe(() => sync());
  useConversationStore.subscribe(() => sync());
  collaborationManager.onStatusChange((status) => {
    if (status === "connected") sync(true);
  });
  initFieldFocus();
}

// --- Fields being edited ---------------------------------------------------

/** The data-fw-field key of the element holding focus, if any. */
function focusedField(): string | null {
  const el = document.activeElement;
  return el instanceof HTMLElement ? el.closest<HTMLElement>("[data-fw-field]")?.dataset.fwField ?? null : null;
}

/**
 * Shares which tagged field the local user is typing in. Any element inside a
 * [data-fw-field] wrapper counts, so callers only tag the wrapper.
 */
function initFieldFocus(): void {
  let last: string | null = null;
  const sync = () => {
    const field = focusedField();
    if (field === last) return;
    last = field;
    collaborationManager.updatePresence({ field });
  };
  document.addEventListener("focusin", sync);
  // focusout fires before the next element gets focus: wait a tick so moving
  // between two fields doesn't flash an empty state to everyone else.
  document.addEventListener("focusout", () => setTimeout(sync, 0));
  collaborationManager.onStatusChange((status) => {
    if (status === "connected") {
      last = null;
      sync();
    }
  });
}

/** Who is typing in a field: one or several collaborators, names joined. */
export interface FieldEditor {
  name: string;
  color: string;
}

function fieldKey(all: Collaborator[], workspace: string | null): string {
  return JSON.stringify(
    all
      .filter((c) => workspace && c.workspace === workspace && c.field)
      .map((c) => [c.field, c.name, c.color])
      .sort()
  );
}

/**
 * Fields collaborators are editing in this workspace, by data-fw-field key.
 * Re-renders only when a field changes hands, never on cursor moves.
 */
export function useRemoteFields(workspace: string | null): Map<string, FieldEditor> {
  const [key, setKey] = useState(() => fieldKey(collaborationManager.collaborators, workspace));
  useEffect(() => {
    setKey(fieldKey(collaborationManager.collaborators, workspace));
    return collaborationManager.onCollaboratorsChange((all) => setKey(fieldKey(all, workspace)));
  }, [workspace]);
  return useMemo(() => {
    const map = new Map<string, FieldEditor>();
    for (const [id, name, color] of JSON.parse(key) as [string, string, string][]) {
      const prev = map.get(id);
      map.set(id, prev ? { color: prev.color, name: `${prev.name}, ${name}` } : { name, color });
    }
    return map;
  }, [key]);
}

// --- Local pointer ---------------------------------------------------------

let lastSent = 0;
let pending: { workspace: string; x: number; y: number } | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
/** Last local pointer per workspace, for distance-based sound. */
const localPointer = new Map<string, { x: number; y: number }>();

/** The local pointer's last position in a workspace, in its coordinates. */
export const lastLocalPointer = (workspace: string) => localPointer.get(workspace);

function flushCursor(): void {
  timer = null;
  lastSent = performance.now();
  collaborationManager.updatePresence({ cursor: pending });
}

/**
 * Shares the local pointer position, in the workspace's own coordinates (flow
 * coordinates on the canvas, world coordinates on a map), at the session rate.
 * Pass null when the pointer leaves the workspace.
 */
export function reportCursor(workspace: string, point: { x: number; y: number } | null): void {
  if (point) localPointer.set(workspace, point);
  if (collaborationManager.status !== "connected") return;
  pending = point ? { workspace, x: Math.round(point.x), y: Math.round(point.y) } : null;
  const interval = 1000 / collaborationManager.getCursorRate();
  const wait = interval - (performance.now() - lastSent);
  if (!point || wait <= 0) {
    if (timer) clearTimeout(timer);
    flushCursor();
  } else if (!timer) {
    timer = setTimeout(flushCursor, wait);
  }
}

let actionSeq = 0;

/**
 * Shares a click (or double click, right click, burst of fast clicks) so
 * collaborators in the same workspace see an effect where it happened.
 */
export function reportAction(
  workspace: string,
  point: { x: number; y: number },
  kind: PresenceAction["kind"] = "click"
): void {
  if (collaborationManager.status !== "connected") return;
  const action: PresenceAction = {
    seq: ++actionSeq,
    kind,
    workspace,
    x: Math.round(point.x),
    y: Math.round(point.y),
  };
  collaborationManager.updatePresence({ action });
}

/**
 * Shares something the user is doing in the file they have open (typing,
 * scrolling) that has no point of its own: collaborators see it on the user's
 * cursor, or as a rumble on that file in their sidebar.
 */
export function reportActivity(kind: "type" | "scroll"): void {
  const workspace = currentWorkspace();
  if (!workspace) return;
  reportAction(workspace, localPointer.get(workspace) ?? { x: 0, y: 0 }, kind);
}

/** Applies to remote actions: the collaborator and their new action. */
export type RemoteActionListener = (c: Collaborator, action: PresenceAction) => void;
const actionListeners = new Set<RemoteActionListener>();
let actionBusStarted = false;

/**
 * Calls the listener once for every new action of a collaborator. An action a
 * collaborator did before we first saw them is not replayed.
 */
export function onRemoteAction(listener: RemoteActionListener): () => void {
  if (!actionBusStarted) {
    actionBusStarted = true;
    const seen = new Map<number, number>();
    collaborationManager.onCollaboratorsChange((all) => {
      for (const c of all) {
        const a = c.action;
        const last = seen.get(c.clientId);
        if (!a) {
          if (last === undefined) seen.set(c.clientId, -1);
          continue;
        }
        if (last === a.seq) continue;
        seen.set(c.clientId, a.seq);
        if (last === undefined) continue; // first sight: baseline only
        actionListeners.forEach((l) => l(c, a));
      }
    });
  }
  actionListeners.add(listener);
  return () => actionListeners.delete(listener);
}

/** Actions with a real point, which get a ripple where they happened. */
export const POINT_ACTIONS: ReadonlySet<PresenceAction["kind"]> = new Set([
  "click",
  "dblclick",
  "context",
  "spam",
]);

/**
 * Volume factor for a remote event at `point`, from its on-screen distance to
 * the local pointer: 1 nearby, fading to 0.15 a screen away. 1 when the
 * distance setting is off or the local pointer is unknown.
 */
export function distanceGain(workspace: string, point: { x: number; y: number }, zoom = 1): number {
  if (!useSettingsStore.getState().distanceSound) return 1;
  const local = localPointer.get(workspace);
  if (!local) return 1;
  const px = Math.hypot(point.x - local.x, point.y - local.y) * zoom;
  return Math.max(0.15, 1 - px / 1200);
}

// --- Remote collaborators --------------------------------------------------

/** Collaborators currently in the given workspace. Re-renders on every presence change. */
export function useCollaboratorsIn(workspace: string | null): Collaborator[] {
  const [list, setList] = useState<Collaborator[]>(() =>
    collaborationManager.collaborators.filter((c) => workspace && c.workspace === workspace)
  );
  useEffect(() => {
    return collaborationManager.onCollaboratorsChange((all) =>
      setList(all.filter((c) => workspace && c.workspace === workspace))
    );
  }, [workspace]);
  return list;
}

/** One selection held by a collaborator. */
export interface RemoteSelection {
  id: string;
  name: string;
  color: string;
}

function selectionKey(all: Collaborator[], workspace: string | null): string {
  return JSON.stringify(
    all
      .filter((c) => workspace && c.workspace === workspace && c.selectedNodeId)
      .map((c) => [c.selectedNodeId, c.name, c.color])
      .sort()
  );
}

/**
 * What collaborators in this workspace have selected. Unlike
 * useCollaboratorsIn, this only re-renders when a selection changes, not on
 * every cursor move.
 */
export function useRemoteSelections(workspace: string | null): RemoteSelection[] {
  const [key, setKey] = useState(() => selectionKey(collaborationManager.collaborators, workspace));
  useEffect(
    () => collaborationManager.onCollaboratorsChange((all) => setKey(selectionKey(all, workspace))),
    [workspace]
  );
  return useMemo(
    () =>
      (JSON.parse(key) as [string, string, string][]).map(([id, name, color]) => ({ id, name, color })),
    [key]
  );
}

export interface RemoteRipple {
  key: string;
  /** The clicker, so the ripple can follow the cursor color display mode. */
  clientId: number;
  x: number;
  y: number;
  color: string;
  kind: PresenceAction["kind"];
}

/**
 * Turns collaborators' new click actions in this workspace into ripples (and a
 * soft sound), each removed after its animation.
 */
export function useRemoteRipples(workspace: string | null, zoom = 1): RemoteRipple[] {
  const [ripples, setRipples] = useState<RemoteRipple[]>([]);
  useEffect(() => {
    return onRemoteAction((c, a) => {
      if (!workspace || a.workspace !== workspace) return;
      const settings = useSettingsStore.getState();
      if (a.kind === "draw") {
        // A collaborator's pen is moving: a few pencil scratches until the next report.
        if (!settings.actionSounds) return;
        const gain = distanceGain(workspace, a, zoom);
        for (let i = 0; i < DRAW_PATTER_TICKS; i++) {
          setTimeout(() => playUiSound("draw", { remote: true, gain }), i * DRAW_TICK_MS + Math.random() * 20);
        }
        return;
      }
      if (!POINT_ACTIONS.has(a.kind)) return;
      if (settings.actionSounds) {
        playUiSound("click", { remote: true, gain: distanceGain(workspace, a, zoom) });
      }
      if (!settings.actionEffects) return;
      const ripple = { key: `${c.clientId}:${a.seq}`, clientId: c.clientId, x: a.x, y: a.y, color: c.color, kind: a.kind };
      setRipples((r) => [...r, ripple]);
      setTimeout(() => setRipples((r) => r.filter((x) => x.key !== ripple.key)), 900);
    });
    // zoom is read at event time through the closure; re-subscribing on zoom is fine.
  }, [workspace, zoom]);
  return ripples;
}

/** A pen stroke in progress is reported this often (see reportDrawing). */
const DRAW_REPORT_MS = 200;
/** Scratches played per remote report, DRAW_TICK_MS apart, to fill the gap until the next one. */
const DRAW_PATTER_TICKS = 3;
let lastDrawReport = 0;

/**
 * Shares that the local pen is moving at `point` (workspace coordinates), so
 * collaborators in the same file hear a pencil there. Throttled.
 */
export function reportDrawing(point: { x: number; y: number }): void {
  const workspace = currentWorkspace();
  if (!workspace) return;
  const now = performance.now();
  if (now - lastDrawReport < DRAW_REPORT_MS) return;
  lastDrawReport = now;
  reportAction(workspace, point, "draw");
}

/** Short-lived effects on a collaborator's cursor, by client id. */
export interface CursorFx {
  typing: boolean;
  shaking: boolean;
  scrolling: boolean;
}

/** What each collaborator is doing right now (typing, spam-clicking, scrolling). */
export function useCursorFx(): Map<number, CursorFx> {
  const [fx, setFx] = useState<Map<number, CursorFx>>(() => new Map());
  useEffect(() => {
    const timers = new Map<string, ReturnType<typeof setTimeout>>();
    const flag = (id: number, key: keyof CursorFx, ms: number) => {
      setFx((prev) => {
        const next = new Map(prev);
        next.set(id, { ...(next.get(id) ?? { typing: false, shaking: false, scrolling: false }), [key]: true });
        return next;
      });
      const tk = `${id}:${key}`;
      const old = timers.get(tk);
      if (old) clearTimeout(old);
      timers.set(
        tk,
        setTimeout(() => {
          timers.delete(tk);
          setFx((prev) => {
            const cur = prev.get(id);
            if (!cur) return prev;
            const next = new Map(prev);
            next.set(id, { ...cur, [key]: false });
            return next;
          });
        }, ms)
      );
    };
    const off = onRemoteAction((c, a) => {
      if (a.kind === "type") flag(c.clientId, "typing", 1800);
      else if (a.kind === "spam") flag(c.clientId, "shaking", 500);
      else if (a.kind === "scroll") flag(c.clientId, "scrolling", 700);
    });
    return () => {
      off();
      timers.forEach(clearTimeout);
    };
  }, []);
  return fx;
}

/** A sidebar item shaking because a collaborator is working in it. */
export interface Rumble {
  key: number;
  color: string;
  name: string;
}

const MAX_RUMBLES = 3;
const RUMBLE_MS = 650;
/** One file rumbles at most this often, so steady typing reads as a gentle pulse. */
const RUMBLE_GAP_MS = 1600;

/**
 * Files (by id) that a collaborator is working in while you are elsewhere,
 * for a small rumble in the sidebar. At most three at once.
 */
export function useSidebarRumbles(): Record<string, Rumble> {
  const [rumbles, setRumbles] = useState<Record<string, Rumble>>({});
  useEffect(() => {
    const lastAt = new Map<string, number>();
    let seq = 0;
    return onRemoteAction((c, a) => {
      if (!useSettingsStore.getState().sidebarRumble) return;
      if (a.workspace === currentWorkspace()) return;
      const fileId = a.workspace.slice(a.workspace.indexOf(":") + 1);
      if (!fileId) return;
      const now = performance.now();
      if (now - (lastAt.get(fileId) ?? -Infinity) < RUMBLE_GAP_MS) return;
      const key = ++seq;
      setRumbles((prev) => {
        if (!(fileId in prev) && Object.keys(prev).length >= MAX_RUMBLES) return prev;
        lastAt.set(fileId, now);
        return { ...prev, [fileId]: { key, color: c.color, name: c.name } };
      });
      setTimeout(
        () =>
          setRumbles((prev) => {
            if (prev[fileId]?.key !== key) return prev;
            const next = { ...prev };
            delete next[fileId];
            return next;
          }),
        RUMBLE_MS
      );
    });
  }, []);
  return rumbles;
}

/** A collaborator who has a file open, for its sidebar badge. */
export interface FileOccupant {
  clientId: number;
  name: string;
  color: string;
}

function occupantsKey(all: Collaborator[]): string {
  const byFile: Record<string, [number, string, string][]> = {};
  for (const c of all) {
    const ws = c.workspace;
    if (!ws) continue;
    const fileId = ws.slice(ws.indexOf(":") + 1);
    if (!fileId) continue;
    (byFile[fileId] ??= []).push([c.clientId, c.name, c.color]);
  }
  for (const list of Object.values(byFile)) list.sort((a, b) => a[0] - b[0]);
  return JSON.stringify(Object.entries(byFile).sort(([a], [b]) => a.localeCompare(b)));
}

/**
 * Who has each file open (by file id), other than you. Only re-renders when
 * someone opens or leaves a file, not on cursor moves.
 */
export function useFileOccupants(): Record<string, FileOccupant[]> {
  const [key, setKey] = useState(() => occupantsKey(collaborationManager.collaborators));
  useEffect(() => collaborationManager.onCollaboratorsChange((all) => setKey(occupantsKey(all))), []);
  return useMemo(() => {
    const out: Record<string, FileOccupant[]> = {};
    for (const [fileId, list] of JSON.parse(key) as [string, [number, string, string][]][]) {
      out[fileId] = list.map(([clientId, name, color]) => ({ clientId, name, color }));
    }
    return out;
  }, [key]);
}

/** Typing is reported about every 1.2 s, so each report plays a short patter over that span. */
const HOVER_PATTER_MS = 1100;
const HOVER_PATTER_KEYS = 5;
/** Hover typing is quieter than the collaborators' volume alone. */
const HOVER_TYPE_GAIN = 0.45;

/**
 * Faint typing sounds while your pointer rests on a sidebar file that a
 * collaborator is typing in (Settings > Collaboration > Typing on hover).
 * Returns the hover handler: call it with the file id on enter, null on leave.
 */
export function useHoverTypingSound(): (fileId: string | null) => void {
  const [hover] = useState(() => ({
    fileId: null as string | null,
    timers: [] as ReturnType<typeof setTimeout>[],
    stop() {
      this.timers.forEach(clearTimeout);
      this.timers = [];
    },
  }));
  useEffect(() => {
    const off = onRemoteAction((c, a) => {
      if (a.kind !== "type" || !hover.fileId) return;
      if (!useSettingsStore.getState().hoverTypingSound) return;
      if (a.workspace.slice(a.workspace.indexOf(":") + 1) !== hover.fileId) return;
      hover.stop();
      // Someone typing with the voice (#157) babbles in their own pitch.
      if (c.voice !== undefined) {
        babble(c.voice, HOVER_TYPE_GAIN, 5, parseVoiceBank(c.voiceBank));
        return;
      }
      // Uneven gaps, like real keystrokes.
      for (let i = 0; i < HOVER_PATTER_KEYS; i++) {
        const at = (i / HOVER_PATTER_KEYS) * HOVER_PATTER_MS + Math.random() * 120;
        hover.timers.push(
          setTimeout(() => playUiSound("type", { remote: true, gain: HOVER_TYPE_GAIN }), at)
        );
      }
    });
    return () => {
      off();
      hover.stop();
    };
  }, [hover]);
  return (fileId) => {
    if (fileId !== hover.fileId) hover.stop();
    hover.fileId = fileId;
  };
}
