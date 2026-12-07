import { getStroke } from "perfect-freehand";
import { MOODBOARD_COLORS } from "@freewrite/core";
import { HIGHLIGHT_SCALE, type StrokePoint } from "./drawing";

/**
 * SVG path of a freehand stroke, as a filled outline that thins and thickens
 * with pen pressure (perfect-freehand, MIT). Mouse input has no pressure, so
 * it gets simulated from speed.
 */
export function strokePathData(points: StrokePoint[], size: number, opts: { highlight?: boolean; complete?: boolean } = {}): string {
  const pressured = points.some((p) => p[2] !== 0.5);
  const outline = getStroke(points, {
    size: opts.highlight ? size * HIGHLIGHT_SCALE : size,
    thinning: opts.highlight ? 0 : 0.55,
    smoothing: 0.5,
    streamline: 0.45,
    simulatePressure: !pressured,
    last: opts.complete ?? true,
    start: { taper: false, cap: true },
    end: { taper: false, cap: true },
  });
  if (outline.length < 2) return "";
  let d = `M${outline[0][0].toFixed(1)},${outline[0][1].toFixed(1)}Q`;
  for (let i = 0; i < outline.length; i++) {
    const [x0, y0] = outline[i];
    const [x1, y1] = outline[(i + 1) % outline.length];
    d += `${x0.toFixed(1)},${y0.toFixed(1)} ${((x0 + x1) / 2).toFixed(1)},${((y0 + y1) / 2).toFixed(1)} `;
  }
  return d + "Z";
}

/**
 * CSS color of a moodboard color name. "black" is ink: it follows the theme's
 * text color, so it stays readable on dark and light canvases (as in tldraw).
 */
export function inkColor(name: string | null | undefined, fallback = "black"): string {
  const key = name && (MOODBOARD_COLORS[name] || /^#/.test(name)) ? name : fallback;
  if (key === "black") return "rgb(var(--fw-text))";
  return MOODBOARD_COLORS[key] ?? key;
}
