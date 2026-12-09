// Freehand drawing shared by moodboards (#22) and the pen on dialogue canvases
// (#15). Pure functions, no imports, tested by scripts/test-drawing.cjs.

/** Canvas point plus pen pressure (0-1). */
export type StrokePoint = [number, number, number];

export interface DrawStyle {
  /** A MOODBOARD_COLORS name. */
  color: string;
  /** Pen size in canvas pixels. */
  size: number;
}

export interface Bounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Pen sizes offered in the style panel, tldraw's S/M/L/XL. */
export const PEN_SIZES: { label: string; size: number }[] = [
  { label: "S", size: 3 },
  { label: "M", size: 6 },
  { label: "L", size: 10 },
  { label: "XL", size: 18 },
];

/** Highlighter strokes are this much wider than ink of the same size. */
export const HIGHLIGHT_SCALE = 3;

/**
 * Adds a point unless it is closer than `minDistance` (canvas pixels) to the
 * last one, which keeps strokes light without changing their shape.
 */
export function appendPoint(points: StrokePoint[], p: StrokePoint, minDistance: number): StrokePoint[] {
  const last = points[points.length - 1];
  if (last && Math.hypot(p[0] - last[0], p[1] - last[1]) < minDistance) return points;
  return [...points, p];
}

/** Rounds coordinates to 0.1 px and pressure to 0.01, to keep the shared document small. */
export function compactPoints(points: StrokePoint[]): StrokePoint[] {
  return points.map(([x, y, p]) => [Math.round(x * 10) / 10, Math.round(y * 10) / 10, Math.round(p * 100) / 100]);
}

/** Box around a stroke, padded by half its width. */
export function strokeBounds(points: StrokePoint[], width: number): Bounds {
  if (!points.length) return { x: 0, y: 0, width: 1, height: 1 };
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [x, y] of points) {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  const pad = width / 2 + 2;
  return { x: minX - pad, y: minY - pad, width: maxX - minX + pad * 2, height: maxY - minY + pad * 2 };
}

/** Distance from p to the segment ab. */
function segmentDistance(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len = dx * dx + dy * dy;
  const t = len ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len)) : 0;
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/** Whether a point is on a stroke of the given width, give or take `tolerance`. */
export function hitsStroke(points: StrokePoint[], width: number, x: number, y: number, tolerance: number): boolean {
  const reach = width / 2 + tolerance;
  if (points.length === 1) return Math.hypot(points[0][0] - x, points[0][1] - y) <= reach;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    if (segmentDistance(x, y, a[0], a[1], b[0], b[1]) <= reach) return true;
  }
  return false;
}

/** The stroke under a point, topmost first (last in the list). */
export function strokeAt<T extends { points: StrokePoint[]; size: number; highlight?: boolean }>(
  strokes: T[],
  x: number,
  y: number,
  tolerance: number
): T | null {
  for (let i = strokes.length - 1; i >= 0; i--) {
    const s = strokes[i];
    const width = s.highlight ? s.size * HIGHLIGHT_SCALE : s.size;
    if (hitsStroke(s.points, width, x, y, tolerance)) return s;
  }
  return null;
}

/** Moves every point of a stroke. */
export function translatePoints(points: StrokePoint[], dx: number, dy: number): StrokePoint[] {
  return points.map(([x, y, p]) => [x + dx, y + dy, p]);
}

// --- Links between moodboard items ---------------------------------------------

/** Where the line from a box's center towards `to` leaves the box. */
export function boxEdgePoint(box: Bounds, to: { x: number; y: number }): { x: number; y: number } {
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const dx = to.x - cx;
  const dy = to.y - cy;
  if (!dx && !dy) return { x: cx, y: cy };
  const sx = dx ? box.width / 2 / Math.abs(dx) : Infinity;
  const sy = dy ? box.height / 2 / Math.abs(dy) : Infinity;
  const s = Math.min(sx, sy);
  return { x: cx + dx * s, y: cy + dy * s };
}

/** SVG dash pattern for a link style, scaled by its width. */
export function dashArray(style: string, width: number): string | undefined {
  if (style === "dashed") return `${width * 4} ${width * 3}`;
  if (style === "dotted") return `0 ${width * 2.5}`;
  return undefined;
}

// --- Pictures and videos ---------------------------------------------------------

export type MediaKind = "image" | "video" | "youtube";

const IMAGE_EXT = /\.(png|jpe?g|gif|webp|avif|svg|bmp)(\?.*)?$/i;
const VIDEO_EXT = /\.(mp4|webm|ogv|ogg|mov|m4v)(\?.*)?$/i;

/** YouTube video id of a watch, short, embed or youtu.be URL. */
export function youTubeId(url: string): string | null {
  const m = url.match(/^https?:\/\/(?:www\.|m\.)?(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/)|youtu\.be\/)([\w-]{11})/i);
  return m ? m[1] : null;
}

/** What a URL shows, or null when it is not a picture or video Freewrite can display. */
export function mediaKind(url: string): MediaKind | null {
  const u = url.trim();
  if (/^data:image\//i.test(u)) return "image";
  if (/^data:video\//i.test(u)) return "video";
  if (!/^https?:\/\//i.test(u) && !/^blob:/i.test(u)) return null;
  if (youTubeId(u)) return "youtube";
  if (VIDEO_EXT.test(u)) return "video";
  if (IMAGE_EXT.test(u)) return "image";
  return null;
}

/** Default width of a new video on a moodboard (pictures use 360). */
export const VIDEO_WIDTH = 480;
/** Shortest side a video can be resized to. */
export const VIDEO_MIN_SIDE = 90;

/**
 * Size of a new video: VIDEO_WIDTH wide at its own shape (16:9 when unknown),
 * with tall videos capped so they stay about as big as a wide one.
 */
export function videoSize(w?: number, h?: number): { width: number; height: number } {
  let ratio = w && h && w > 0 && h > 0 ? w / h : 16 / 9;
  ratio = Math.min(21 / 9, Math.max(9 / 16, ratio));
  if (ratio >= 1) return { width: VIDEO_WIDTH, height: Math.round(VIDEO_WIDTH / ratio) };
  const height = Math.round(VIDEO_WIDTH * 0.75);
  return { width: Math.round(height * ratio), height };
}

/** Box an item is shown at: repairs videos saved at a few pixels by early builds. */
export function itemDisplaySize(type: string, size: { width: number; height: number }): { width: number; height: number } {
  if (type === "video" && Math.max(size.width, size.height) < VIDEO_MIN_SIDE) return videoSize(size.width, size.height);
  return size;
}

/** Size that fits `w` x `h` inside `max` x `max`, keeping its shape. */
export function fitSize(w: number, h: number, max: number): { width: number; height: number } {
  if (!(w > 0) || !(h > 0)) return { width: max, height: Math.round(max * 0.5625) };
  const s = Math.min(1, max / Math.max(w, h));
  return { width: Math.round(w * s), height: Math.round(h * s) };
}

// --- Group boxes on a moodboard (#113) -------------------------------------------

interface BoxLike {
  id: string;
  position: { x: number; y: number };
  size: { width: number; height: number };
}

/**
 * Ids of what sits inside a moodboard group box: items and strokes whose
 * center is inside it, and smaller groups that fit entirely inside (the same
 * rule as dialogue node groups).
 */
export function boardFrameMembers(
  board: {
    items: (BoxLike & { type: string })[];
    strokes: { id: string; points: StrokePoint[]; size: number; highlight?: boolean }[];
    frames?: BoxLike[];
  },
  frame: BoxLike
): { items: string[]; strokes: string[]; frames: string[] } {
  const x0 = frame.position.x;
  const y0 = frame.position.y;
  const x1 = x0 + frame.size.width;
  const y1 = y0 + frame.size.height;
  const centerIn = (b: Bounds) => {
    const cx = b.x + b.width / 2;
    const cy = b.y + b.height / 2;
    return cx >= x0 && cy >= y0 && cx <= x1 && cy <= y1;
  };
  const items = board.items
    .filter((i) => centerIn({ x: i.position.x, y: i.position.y, ...itemDisplaySize(i.type, i.size) }))
    .map((i) => i.id);
  const strokes = board.strokes
    .filter((s) => s.points.length && centerIn(strokeBounds(s.points, s.highlight ? s.size * HIGHLIGHT_SCALE : s.size)))
    .map((s) => s.id);
  const frames = (board.frames ?? [])
    .filter(
      (f) =>
        f.id !== frame.id &&
        f.position.x >= x0 &&
        f.position.y >= y0 &&
        f.position.x + f.size.width <= x1 &&
        f.position.y + f.size.height <= y1
    )
    .map((f) => f.id);
  return { items, strokes, frames };
}

/** Box around boxes, with room for a group's title bar on top. */
export function groupBoxAround(
  boxes: Bounds[],
  pad = { side: 30, top: 50 },
  min = { width: 160, height: 90 }
): { x: number; y: number; width: number; height: number } | null {
  if (!boxes.length) return null;
  const x0 = Math.min(...boxes.map((b) => b.x));
  const y0 = Math.min(...boxes.map((b) => b.y));
  const x1 = Math.max(...boxes.map((b) => b.x + b.width));
  const y1 = Math.max(...boxes.map((b) => b.y + b.height));
  return {
    x: Math.round(x0 - pad.side),
    y: Math.round(y0 - pad.top),
    width: Math.round(Math.max(min.width, x1 - x0 + pad.side * 2)),
    height: Math.round(Math.max(min.height, y1 - y0 + pad.top + pad.side)),
  };
}
