// Grid snapping and zoom anchoring shared by the conversation canvas and the
// location editor. Pure functions, tested by scripts/test-grid.cjs.

export interface Point {
  x: number;
  y: number;
}

export interface Size {
  width: number;
  height: number;
}

const snapValue = (value: number, grid: number) => Math.round(value / grid) * grid;

/**
 * Where a box whose top-left corner is `pos` should go so that its center sits
 * on the grid. Without a size (or with an empty one) the corner snaps instead,
 * which is what group boxes and other edge-aligned shapes want.
 */
export function snapBoxCenter(pos: Point, size: Size | null | undefined, grid: number): Point {
  if (!size || !(size.width > 0) || !(size.height > 0)) {
    return { x: snapValue(pos.x, grid), y: snapValue(pos.y, grid) };
  }
  const halfW = size.width / 2;
  const halfH = size.height / 2;
  return {
    x: Math.round(snapValue(pos.x + halfW, grid) - halfW),
    y: Math.round(snapValue(pos.y + halfH, grid) - halfH),
  };
}

/** How far `snapBoxCenter` moves the box, so a whole selection can shift by the same amount. */
export function snapBoxOffset(pos: Point, size: Size | null | undefined, grid: number): Point {
  const snapped = snapBoxCenter(pos, size, grid);
  return { x: snapped.x - pos.x, y: snapped.y - pos.y };
}

/**
 * A keyboard nudge moved a node from `from` to `to` by a few pixels. With
 * snapping on, turn it into whole grid steps in the same direction (the nudge
 * size counts as the step count, so Shift+arrow still goes further).
 */
export function gridNudge(from: Point, to: Point, nudge: number, grid: number): Point {
  const step = (d: number) => (d === 0 ? 0 : Math.sign(d) * grid * Math.max(1, Math.round(Math.abs(d) / nudge)));
  return { x: from.x + step(to.x - from.x), y: from.y + step(to.y - from.y) };
}

/**
 * New pan for a view drawn as `translate(pan) scale(zoom)` from its top-left
 * corner, so that the world point under `anchor` (viewport pixels) stays put
 * when the zoom goes from `zoom` to `nextZoom`.
 */
export function zoomAround(pan: Point, zoom: number, nextZoom: number, anchor: Point): Point {
  const worldX = (anchor.x - pan.x) / zoom;
  const worldY = (anchor.y - pan.y) / zoom;
  return { x: anchor.x - worldX * nextZoom, y: anchor.y - worldY * nextZoom };
}
