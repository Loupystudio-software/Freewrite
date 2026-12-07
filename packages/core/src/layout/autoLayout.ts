import type { Entry, EntryConversation, EntryProject } from "../models/entry.js";

/**
 * Auto-layout for imported conversations.
 *
 * DS4U, Chat Mapper and the DS4U CSV place entries for 160x30 boxes, so on
 * Freewrite's canvas (entries are about 220-280 x 100-130) they land on top of
 * each other. `autoLayoutEntryProject` lays every conversation out again as a
 * top-to-bottom flow from START, one layer per link depth, with node centers
 * on the canvas grid.
 *
 * The positions read from the file are kept in `metadata.ds4uPosition`, and
 * the position the layout picked in `metadata.autoLayout`. While an entry
 * still sits where the layout put it (the user did not move it), exporters
 * write the original position back (see `exportPosition`), so a round trip
 * through Freewrite does not reshuffle the DS4U editor's own layout.
 */

export interface Point {
  x: number;
  y: number;
}

export interface AutoLayoutOptions {
  /** Canvas grid; node centers land on multiples of it. */
  grid?: number;
  /** Horizontal distance between node centers in one layer. */
  columnWidth?: number;
  /** Vertical distance between layer centers. */
  rowHeight?: number;
  /** Width and height the layout assumes for a node, to turn centers into top-left corners. */
  nodeSize?: { width: number; height: number };
}

export const AUTO_LAYOUT_DEFAULTS: Required<AutoLayoutOptions> = {
  grid: 20,
  columnWidth: 320,
  rowHeight: 200,
  nodeSize: { width: 240, height: 100 },
};

/** Jump stubs for links into other conversations stack below-right of their source (DialogueCanvas JUMP_OFFSET). */
const STUB_STEP = 56;

const isPoint = (v: unknown): v is Point =>
  !!v && typeof v === "object" && Number.isFinite((v as Point).x) && Number.isFinite((v as Point).y);

/**
 * Where exporters should write an entry: its original DS4U position while it
 * has not been moved since the auto-layout, else where it is now.
 */
export function exportPosition(entry: Pick<Entry, "position" | "metadata">): Point {
  const meta = entry.metadata ?? {};
  const original = meta.ds4uPosition;
  const laid = meta.autoLayout;
  if (isPoint(original) && isPoint(laid) && laid.x === entry.position.x && laid.y === entry.position.y) return original;
  return entry.position;
}

/** True while the entry sits where the auto-layout put it. */
export function isAutoLaidOut(entry: Pick<Entry, "position" | "metadata">): boolean {
  const laid = entry.metadata?.autoLayout;
  return isPoint(laid) && laid.x === entry.position.x && laid.y === entry.position.y;
}

/** Layer (depth) of every entry: longest path from START over forward links, cycles broken by DFS. */
function computeLayers(entries: Entry[], children: Map<string, string[]>, original: Map<string, Point>): Map<string, number> {
  const byOriginal = (a: string, b: string) => {
    const pa = original.get(a)!;
    const pb = original.get(b)!;
    return pa.y - pb.y || pa.x - pb.x;
  };
  // Roots: START first, then entries nothing links to, then whatever is left
  // (closed cycles), each group in the file's own reading order.
  const incoming = new Set<string>();
  for (const list of children.values()) for (const c of list) incoming.add(c);
  const start = entries.filter((e) => e.kind === "start").map((e) => e.id);
  const orphans = entries.filter((e) => e.kind !== "start" && !incoming.has(e.id)).map((e) => e.id).sort(byOriginal);
  const rest = entries.map((e) => e.id).sort(byOriginal);

  // DFS to find back edges, so the rest is a DAG.
  const state = new Map<string, 1 | 2>();
  const forward = new Map<string, string[]>();
  const order: string[] = []; // post-order
  const visit = (root: string) => {
    if (state.has(root)) return;
    const stack: { id: string; i: number }[] = [{ id: root, i: 0 }];
    state.set(root, 1);
    forward.set(root, []);
    while (stack.length) {
      const top = stack[stack.length - 1];
      const kids = children.get(top.id) ?? [];
      if (top.i < kids.length) {
        const kid = kids[top.i++];
        const s = state.get(kid);
        if (s === 1) continue; // back edge
        forward.get(top.id)!.push(kid);
        if (s === 2) continue;
        state.set(kid, 1);
        forward.set(kid, []);
        stack.push({ id: kid, i: 0 });
      } else {
        state.set(top.id, 2);
        order.push(top.id);
        stack.pop();
      }
    }
  };
  for (const id of [...start, ...orphans, ...rest]) visit(id);

  const layer = new Map<string, number>();
  for (const id of order.slice().reverse()) {
    const l = layer.get(id) ?? 0;
    layer.set(id, l);
    for (const kid of forward.get(id) ?? []) layer.set(kid, Math.max(layer.get(kid) ?? 0, l + 1));
  }
  return layer;
}

/** Lays one conversation out. Returns the new top-left position of every entry, by id. */
export function computeConversationLayout(conv: EntryConversation, options: AutoLayoutOptions = {}): Map<string, Point> {
  const opts = { ...AUTO_LAYOUT_DEFAULTS, ...options };
  const entries = conv.entries;
  const result = new Map<string, Point>();
  if (!entries.length) return result;

  const original = new Map(entries.map((e) => [e.id, isPoint(e.metadata?.ds4uPosition) ? (e.metadata.ds4uPosition as Point) : e.position]));
  const ids = new Set(entries.map((e) => e.id));
  const children = new Map<string, string[]>();
  const parents = new Map<string, string[]>();
  const stubs = new Map<string, number>();
  for (const link of conv.links) {
    if (!ids.has(link.sourceEntryId)) continue;
    if (link.destConversationId && link.destConversationId !== conv.id) {
      stubs.set(link.sourceEntryId, (stubs.get(link.sourceEntryId) ?? 0) + 1);
      continue;
    }
    if (!ids.has(link.destEntryId) || link.destEntryId === link.sourceEntryId) continue;
    const list = children.get(link.sourceEntryId) ?? [];
    if (!list.includes(link.destEntryId)) list.push(link.destEntryId);
    children.set(link.sourceEntryId, list);
    const back = parents.get(link.destEntryId) ?? [];
    back.push(link.sourceEntryId);
    parents.set(link.destEntryId, back);
  }
  // Children in the order the author laid them out, left to right.
  for (const list of children.values()) list.sort((a, b) => original.get(a)!.x - original.get(b)!.x || original.get(a)!.y - original.get(b)!.y);

  const layerOf = computeLayers(entries, children, original);
  const layers: string[][] = [];
  for (const e of entries) {
    const l = layerOf.get(e.id) ?? 0;
    (layers[l] ??= []).push(e.id);
  }
  for (let i = 0; i < layers.length; i++) layers[i] ??= [];

  // Order within layers: start from the file's x order, then a few barycenter
  // sweeps down and up to cut crossings.
  const pos = new Map<string, number>();
  const index = () => layers.forEach((layer) => layer.forEach((id, i) => pos.set(id, i)));
  for (const layer of layers) layer.sort((a, b) => original.get(a)!.x - original.get(b)!.x);
  index();
  const bary = (id: string, neighbours: Map<string, string[]>, layerIndex: number, delta: number) => {
    const ns = (neighbours.get(id) ?? []).filter((n) => layerOf.get(n) === layerIndex + delta);
    if (!ns.length) return pos.get(id)!;
    return ns.reduce((s, n) => s + pos.get(n)!, 0) / ns.length;
  };
  for (let sweep = 0; sweep < 4; sweep++) {
    for (let l = 1; l < layers.length; l++) {
      const b = new Map(layers[l].map((id) => [id, bary(id, parents, l, -1)]));
      layers[l].sort((x, y) => b.get(x)! - b.get(y)! || pos.get(x)! - pos.get(y)!);
      layers[l].forEach((id, i) => pos.set(id, i));
    }
    for (let l = layers.length - 2; l >= 0; l--) {
      const b = new Map(layers[l].map((id) => [id, bary(id, children, l, 1)]));
      layers[l].sort((x, y) => b.get(x)! - b.get(y)! || pos.get(x)! - pos.get(y)!);
      layers[l].forEach((id, i) => pos.set(id, i));
    }
  }

  // Horizontal centers, in columns. A node with jump stubs needs the column to
  // its right for them.
  // Columns go in half steps, so a parent can sit centered over two children.
  const width = (id: string) => (stubs.has(id) ? 2 : 1);
  const half = (v: number) => Math.round(v * 2) / 2;
  const col = new Map<string, number>();
  for (let l = 0; l < layers.length; l++) {
    const layer = layers[l];
    // Wanted column: average of the parents' columns, else packed.
    const wanted = layer.map((id) => {
      const ps = (parents.get(id) ?? []).filter((p) => col.has(p) && (layerOf.get(p) ?? 0) < l);
      return ps.length ? ps.reduce((s, p) => s + col.get(p)!, 0) / ps.length : null;
    });
    const total = layer.reduce((s, id) => s + width(id), 0);
    // Default: the layer centered under column 0.
    let next = -(total - 1) / 2;
    const placed: number[] = [];
    layer.forEach((id, i) => {
      const w = wanted[i] ?? next;
      const c = Math.max(next, half(w));
      placed.push(c);
      next = c + width(id);
    });
    // Pushing right drifts the layer; pull it back left as far as the wanted
    // positions allow, keeping the order and the spacing.
    const drift = layer.reduce((s, id, i) => s + (placed[i] - (wanted[i] ?? placed[i])), 0) / layer.length;
    const shift = half(drift);
    layer.forEach((id, i) => col.set(id, placed[i] - shift));
  }

  // Rows: a layer whose nodes have stacks of stubs needs more room below.
  const { grid, columnWidth, rowHeight, nodeSize } = opts;
  const snap = (v: number) => Math.round(v / grid) * grid + 0; // + 0 turns -0 into 0
  let y = 0;
  for (const layer of layers) {
    const extra = Math.max(0, ...layer.map((id) => (stubs.get(id) ?? 0) - 1)) * STUB_STEP;
    for (const id of layer) {
      const cx = snap(col.get(id)! * columnWidth);
      const cy = snap(y);
      result.set(id, { x: cx - Math.round(nodeSize.width / 2), y: cy - Math.round(nodeSize.height / 2) });
    }
    y += rowHeight + extra;
  }
  return result;
}

/**
 * Lays out every conversation of an imported project, in place, and records
 * the original and laid-out positions in each entry's metadata.
 */
export function autoLayoutEntryProject<P extends EntryProject>(project: P, options: AutoLayoutOptions = {}): P {
  for (const conv of project.conversations) {
    const layout = computeConversationLayout(conv, options);
    conv.entries = conv.entries.map((e) => {
      const next = layout.get(e.id);
      if (!next) return e;
      const ds4uPosition = isPoint(e.metadata?.ds4uPosition) ? e.metadata.ds4uPosition : { ...e.position };
      return { ...e, position: next, metadata: { ...e.metadata, ds4uPosition, autoLayout: { ...next } } };
    });
  }
  return project;
}
