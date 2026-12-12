import { collaborationManager } from "../collaboration/collaborationManager";
import { useSettingsStore } from "../../stores/settingsStore";
import { currentWorkspace, lastLocalPointer, reportAction, reportActivity } from "./presence";
import { getSkin, safeColor, skinCssCursor } from "../cursors/cursorSkins";
import { attachOwnTrail, resolveTrail } from "../cursors/cursorTrails";

// The local side of cursor activity (issue #29): what the user is doing,
// shared with collaborators, and the small effects they see themselves.
//
// - Typing: shared (throttled) so collaborators see typing dots on the cursor
//   or a rumble on the file in their sidebar. Typing steadily for a while
//   starts a "writing streak": a shine on the field being written in, and on
//   the user's cursor for others.
// - Clicks: a small ring where you click; many fast clicks make it shake, and
//   collaborators see the cursor shake.
// - Dragging and scrolling are shared too.

const STREAK_AFTER_MS = 20_000; // writing this long without a long pause starts a streak
const STREAK_GAP_MS = 5_000; // a pause longer than this resets it
const STREAK_END_MS = 6_000; // and ends a running one
const TYPE_REPORT_MS = 1_200;
const SCROLL_REPORT_MS = 800;
const SPAM_WINDOW_MS = 900;
const SPAM_CLICKS = 5;
const DRAG_THRESHOLD_PX = 6;

function isEditable(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  if (el.isContentEditable) return true;
  if (el instanceof HTMLTextAreaElement) return !el.readOnly && !el.disabled;
  if (el instanceof HTMLInputElement) {
    const textual = ["text", "search", "url", "email", "", "password", "number"];
    return textual.includes(el.type) && !el.readOnly && !el.disabled;
  }
  return false;
}

// --- Local effects layer -----------------------------------------------------

let layer: HTMLDivElement | null = null;
function effectsLayer(): HTMLDivElement {
  if (!layer) {
    layer = document.createElement("div");
    layer.className = "fw-local-fx";
    layer.setAttribute("aria-hidden", "true");
    document.body.appendChild(layer);
  }
  return layer;
}

function burst(x: number, y: number, className: string, ms: number): void {
  const el = document.createElement("span");
  el.className = className;
  el.style.left = `${x}px`;
  el.style.top = `${y}px`;
  effectsLayer().appendChild(el);
  // A timer rather than animationend: with reduced motion there is no animation.
  setTimeout(() => el.remove(), ms);
}

// --- Writing streak -----------------------------------------------------------

let streakStart = 0;
let lastKeyAt = 0;
let streaking = false;
let streakTimer: ReturnType<typeof setTimeout> | null = null;

function setStreak(on: boolean): void {
  if (streaking === on) return;
  streaking = on;
  const show = on && useSettingsStore.getState().streakEffect;
  if (show) document.documentElement.dataset.writingStreak = "";
  else delete document.documentElement.dataset.writingStreak;
  collaborationManager.updatePresence({ streak: on });
}

function onTyped(now: number): void {
  if (now - lastKeyAt > STREAK_GAP_MS) streakStart = now;
  lastKeyAt = now;
  if (!streaking && now - streakStart >= STREAK_AFTER_MS) setStreak(true);
  if (streakTimer) clearTimeout(streakTimer);
  streakTimer = setTimeout(() => setStreak(false), STREAK_END_MS);
}

/** Whether the local user is on a writing streak (for tests and UI). */
export const isOnWritingStreak = () => streaking;

// --- Own pointer style --------------------------------------------------------

function applyOwnPointer(): void {
  const { skinOwnPointer, cursorSkin } = useSettingsStore.getState();
  const root = document.documentElement;
  if (skinOwnPointer) {
    root.style.setProperty(
      "--fw-own-cursor",
      skinCssCursor(getSkin(cursorSkin), collaborationManager.getLocalUser().color)
    );
    root.dataset.ownCursor = "";
  } else {
    root.style.removeProperty("--fw-own-cursor");
    delete root.dataset.ownCursor;
  }
}

/** Re-applies the own-pointer style, e.g. after the user's color changed. */
export const refreshOwnPointer = applyOwnPointer;

export function initActivity(): void {
  let lastTypeReport = 0;
  let lastScrollReport = 0;
  const clicks: number[] = [];
  let down: { x: number; y: number } | null = null;
  let dragging = false;

  document.addEventListener(
    "keydown",
    (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key.length !== 1 && e.key !== "Backspace" && e.key !== "Enter") return;
      if (!isEditable(e.target)) return;
      const now = performance.now();
      onTyped(now);
      if (now - lastTypeReport > TYPE_REPORT_MS) {
        lastTypeReport = now;
        reportActivity("type");
      }
    },
    true
  );

  document.addEventListener(
    "pointerdown",
    (e) => {
      if (e.pointerType === "mouse" && e.button > 2) return;
      const now = performance.now();
      while (clicks.length && now - clicks[0] > SPAM_WINDOW_MS) clicks.shift();
      clicks.push(now);
      const spam = clicks.length >= SPAM_CLICKS;
      if (useSettingsStore.getState().clickEffects) {
        burst(e.clientX, e.clientY, spam ? "fw-local-ring fw-local-spam" : "fw-local-ring", 600);
      }
      if (spam) {
        clicks.length = 0;
        // The workspace views report their own clicks with a point in their
        // coordinates; for a spam burst the last known point is close enough.
        const ws = currentWorkspace();
        if (ws) reportActivityAt(ws, "spam");
      }
      if (e.button === 0) down = { x: e.clientX, y: e.clientY };
    },
    true
  );

  document.addEventListener(
    "pointermove",
    (e) => {
      if (!down || dragging || !(e.buttons & 1)) return;
      if (Math.hypot(e.clientX - down.x, e.clientY - down.y) < DRAG_THRESHOLD_PX) return;
      dragging = true;
      collaborationManager.updatePresence({ dragging: true });
    },
    true
  );

  const endDrag = () => {
    down = null;
    if (!dragging) return;
    dragging = false;
    collaborationManager.updatePresence({ dragging: false });
  };
  document.addEventListener("pointerup", endDrag, true);
  document.addEventListener("pointercancel", endDrag, true);

  document.addEventListener(
    "wheel",
    () => {
      const now = performance.now();
      if (now - lastScrollReport < SCROLL_REPORT_MS) return;
      lastScrollReport = now;
      reportActivity("scroll");
    },
    { capture: true, passive: true }
  );

  applyOwnPointer();
  attachOwnTrail(() => {
    const { ownTrail, cursorTrail, cursorSkin } = useSettingsStore.getState();
    if (!ownTrail) return null;
    const kind = resolveTrail(cursorTrail, cursorSkin);
    return kind ? { kind, color: safeColor(collaborationManager.getLocalUser().color) } : null;
  });
  useSettingsStore.subscribe((s, prev) => {
    if (s.skinOwnPointer !== prev.skinOwnPointer || s.cursorSkin !== prev.cursorSkin) applyOwnPointer();
    if (s.cursorSkin !== prev.cursorSkin) collaborationManager.setLocalUserSkin(s.cursorSkin);
    if (s.cursorTrail !== prev.cursorTrail) collaborationManager.setLocalUserTrail(s.cursorTrail);
    if (s.typingStyle !== prev.typingStyle || s.voicePitch !== prev.voicePitch || s.voiceBank !== prev.voiceBank)
      collaborationManager.setLocalUserVoice(s.typingStyle === "voice" ? s.voicePitch : null, s.voiceBank);
    if (s.streakEffect !== prev.streakEffect && streaking) {
      if (s.streakEffect) document.documentElement.dataset.writingStreak = "";
      else delete document.documentElement.dataset.writingStreak;
    }
  });
}

/** Reports a point action at the user's last pointer position in that workspace. */
function reportActivityAt(workspace: string, kind: "spam"): void {
  const p = lastLocalPointer(workspace);
  if (p) reportAction(workspace, p, kind);
}
