// When an embedded website may be paused (#185). Pure geometry and rules, so it
// is tested by scripts/test-embed-idle.cjs; useEmbedSleep.ts does the rest.

export interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** How long a page stays live after it was last used. */
export const IDLE_MS = 8000;
/** How long a page has to draw itself after loading or waking before its picture is taken. */
export const SETTLE_MS = 1500;
/** Pages that never report being loaded count as loaded after this long. */
export const LOAD_LIMIT_MS = 30000;
/** Smaller than this on screen, a page can't be read. */
export const READABLE = { width: 180, height: 110 };
/** A picture is taken again once shown this much larger than it was taken. */
const MAX_ENLARGE = 1.25;
/** Slack for rounding, in screen pixels. */
const SLACK = 6;

/** The part two rectangles share, or null when they don't meet. */
export function intersect(a: Rect, b: Rect): Rect | null {
  const left = Math.max(a.left, b.left);
  const top = Math.max(a.top, b.top);
  const width = Math.min(a.left + a.width, b.left + b.width) - left;
  const height = Math.min(a.top + a.height, b.top + b.height) - top;
  return width > 0 && height > 0 ? { left, top, width, height } : null;
}

/** `part` in fractions of `whole`, so it stays valid while the canvas pans and zooms. */
export function fractionOf(part: Rect, whole: Rect): Rect {
  return {
    left: (part.left - whole.left) / whole.width,
    top: (part.top - whole.top) / whole.height,
    width: part.width / whole.width,
    height: part.height / whole.height,
  };
}

export function isReadable(box: Rect): boolean {
  return box.width >= READABLE.width && box.height >= READABLE.height;
}

/** The same place, give or take rounding. Both are fractions of `box`. */
export function sameSpot(a: Rect, b: Rect, box: Rect): boolean {
  return (
    Math.abs(a.left - b.left) * box.width <= SLACK &&
    Math.abs(a.top - b.top) * box.height <= SLACK &&
    Math.abs(a.width - b.width) * box.width <= SLACK &&
    Math.abs(a.height - b.height) * box.height <= SLACK
  );
}

/**
 * Whether a picture still stands in for the page: it holds everything now
 * visible, and isn't blown up into a blur. `area` is in fractions of the box,
 * `takenWidth` the box's width on screen when it was taken.
 */
export function pictureFits(area: Rect, takenWidth: number, box: Rect, visible: Rect | null): boolean {
  if (!visible) return true;
  if (box.width > takenWidth * MAX_ENLARGE) return false;
  const now = fractionOf(visible, box);
  const dx = SLACK / box.width;
  const dy = SLACK / box.height;
  return (
    now.left >= area.left - dx &&
    now.top >= area.top - dy &&
    now.left + now.width <= area.left + area.width + dx &&
    now.top + now.height <= area.top + area.height + dy
  );
}
