import { useSettingsStore, type GridParallax } from "../../stores/settingsStore";
import { isMotionReduced } from "../motion/motion";

/**
 * Grid parallax (issue #164): the background grid of every canvas shifts a little
 * against the local pointer, for a sense of depth. Only the grid moves, never the
 * nodes, so snapping and positions don't change. Nothing here is synced.
 *
 * The offset is written to <html> as --fw-parallax-x / --fw-parallax-y (pixels) and
 * the CSS in index.css reads it, so the canvases need no React state and nothing
 * re-renders. Pointer moves only set a target; one requestAnimationFrame loop eases
 * toward it and stops once it has settled.
 *
 * While a mouse button is held (dragging nodes, panning, drawing) the grid eases
 * back to its true place, so snapped nodes line up with it.
 */

/** Largest shift in pixels, at the edge of the window. */
const AMPLITUDE: Record<GridParallax, number> = { off: 0, subtle: 6, strong: 16 };
/** Fraction of the remaining distance covered per 16ms frame. */
const EASE = 0.14;

const root = () => document.documentElement;

let amplitude = 0;
let pointerX = 0;
let pointerY = 0;
let hasPointer = false;
let pressed = false;
let x = 0;
let y = 0;
let frame = 0;
let lastTime = 0;

function target(): [number, number] {
  if (!hasPointer || pressed || !amplitude) return [0, 0];
  const w = window.innerWidth || 1;
  const h = window.innerHeight || 1;
  const nx = Math.max(-1, Math.min(1, (pointerX / w) * 2 - 1));
  const ny = Math.max(-1, Math.min(1, (pointerY / h) * 2 - 1));
  return [-nx * amplitude, -ny * amplitude];
}

function write(): void {
  const style = root().style;
  style.setProperty("--fw-parallax-x", `${x.toFixed(2)}px`);
  style.setProperty("--fw-parallax-y", `${y.toFixed(2)}px`);
}

function step(time: number): void {
  frame = 0;
  const dt = lastTime ? Math.min(64, time - lastTime) : 16;
  lastTime = time;
  const [tx, ty] = target();
  const k = 1 - Math.pow(1 - EASE, dt / 16);
  x += (tx - x) * k;
  y += (ty - y) * k;
  if (Math.abs(tx - x) < 0.05 && Math.abs(ty - y) < 0.05) {
    x = tx;
    y = ty;
    write();
    lastTime = 0;
    return;
  }
  write();
  frame = requestAnimationFrame(step);
}

function kick(): void {
  if (!frame && amplitude) frame = requestAnimationFrame(step);
}

function onMove(e: PointerEvent): void {
  if (e.pointerType === "touch") return;
  pointerX = e.clientX;
  pointerY = e.clientY;
  hasPointer = true;
  pressed = e.buttons !== 0;
  kick();
}

function onDown(): void {
  pressed = true;
  kick();
}

function onUp(e: PointerEvent): void {
  pressed = e.buttons !== 0;
  kick();
}

function onLeave(): void {
  hasPointer = false;
  kick();
}

let listening = false;

function listen(on: boolean): void {
  if (on === listening) return;
  listening = on;
  const method = on ? "addEventListener" : "removeEventListener";
  window[method]("pointermove", onMove as EventListener, { passive: true });
  window[method]("pointerdown", onDown as EventListener, { passive: true });
  window[method]("pointerup", onUp as EventListener, { passive: true });
  window[method]("pointercancel", onUp as EventListener, { passive: true });
  document.documentElement[method]("pointerleave", onLeave as EventListener);
  window[method]("blur", onLeave);
}

/** Effective amplitude: the setting, or none under reduced motion. */
function currentAmplitude(): number {
  if (isMotionReduced()) return 0;
  return AMPLITUDE[useSettingsStore.getState().gridParallax] ?? 0;
}

function apply(): void {
  amplitude = currentAmplitude();
  root().toggleAttribute("data-grid-parallax", amplitude > 0);
  listen(amplitude > 0);
  if (!amplitude) {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    lastTime = 0;
    x = 0;
    y = 0;
    root().style.removeProperty("--fw-parallax-x");
    root().style.removeProperty("--fw-parallax-y");
    return;
  }
  kick();
}

/** Starts the grid parallax and keeps it in sync with the setting and reduced motion. */
export function initGridParallax(): void {
  apply();
  useSettingsStore.subscribe((state, prev) => {
    if (state.gridParallax !== prev.gridParallax || state.motion !== prev.motion) apply();
  });
  try {
    window.matchMedia("(prefers-reduced-motion: reduce)").addEventListener("change", apply);
  } catch {
    // Older engines: the setting still works.
  }
}
