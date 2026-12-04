import { useEffect, useMemo, useState } from "react";
import {
  collaborationManager,
  type Collaborator,
  type PresenceAction,
} from "../collaboration/collaborationManager";
import { useConversationStore } from "../../stores/conversationStore";
import { useDocumentStore } from "../../stores/documentStore";
import { useLocationStore } from "../../stores/locationStore";
import { useSettingsStore } from "../../stores/settingsStore";
import { playUiSound } from "../audio/uiSounds";

// Presence: where each collaborator is (workspace), where their pointer is,
// and what they just did. All of it travels over Yjs awareness, never the doc.

/** The file the local user has open, as "conv:<id>", "doc:<id>", "loc:<id>" or null. */
export function currentWorkspace(): string | null {
  const { viewMode, activeDocumentId } = useDocumentStore.getState();
  if (viewMode === "document" && activeDocumentId) return `doc:${activeDocumentId}`;
  if (viewMode === "location") {
    const id = useLocationStore.getState().activeLocationId;
    return id ? `loc:${id}` : null;
  }
  const conv = useConversationStore.getState().activeConversationId;
  return conv ? `conv:${conv}` : null;
}

/** Keeps the shared workspace field current as the user moves between files. */
export function initPresence(): void {
  let last: string | null | undefined;
  const sync = (force = false) => {
    const ws = currentWorkspace();
    if (!force && ws === last) return;
    last = ws;
    // A cursor from the previous file must not show up in the new one.
    collaborationManager.updatePresence({ workspace: ws, cursor: null });
  };
  useDocumentStore.subscribe(() => sync());
  useLocationStore.subscribe(() => sync());
  useConversationStore.subscribe(() => sync());
  collaborationManager.onStatusChange((status) => {
    if (status === "connected") sync(true);
  });
}

// --- Local pointer ---------------------------------------------------------

let lastSent = 0;
let pending: { workspace: string; x: number; y: number } | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
/** Last local pointer per workspace, for distance-based sound. */
const localPointer = new Map<string, { x: number; y: number }>();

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

/** Shares a click so collaborators in the same workspace see a ripple. */
export function reportAction(workspace: string, point: { x: number; y: number }): void {
  if (collaborationManager.status !== "connected") return;
  const action: PresenceAction = {
    seq: ++actionSeq,
    kind: "click",
    workspace,
    x: Math.round(point.x),
    y: Math.round(point.y),
  };
  collaborationManager.updatePresence({ action });
}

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
  x: number;
  y: number;
  color: string;
}

/**
 * Turns collaborators' new click actions in this workspace into ripples (and a
 * soft sound), each removed after its animation.
 */
export function useRemoteRipples(workspace: string | null, zoom = 1): RemoteRipple[] {
  const [ripples, setRipples] = useState<RemoteRipple[]>([]);
  useEffect(() => {
    const seen = new Map<number, number>();
    for (const c of collaborationManager.collaborators) {
      if (c.action) seen.set(c.clientId, c.action.seq);
    }
    return collaborationManager.onCollaboratorsChange((all) => {
      const settings = useSettingsStore.getState();
      for (const c of all) {
        const a = c.action;
        if (!a || seen.get(c.clientId) === a.seq) continue;
        seen.set(c.clientId, a.seq);
        if (!workspace || a.workspace !== workspace) continue;
        if (settings.actionSounds) {
          playUiSound("click", { remote: true, gain: distanceGain(workspace, a, zoom) });
        }
        if (!settings.actionEffects) continue;
        const ripple = { key: `${c.clientId}:${a.seq}`, x: a.x, y: a.y, color: c.color };
        setRipples((r) => [...r, ripple]);
        setTimeout(() => setRipples((r) => r.filter((x) => x.key !== ripple.key)), 700);
      }
    });
    // zoom is read at event time through the closure; re-subscribing on zoom is fine.
  }, [workspace, zoom]);
  return ripples;
}
