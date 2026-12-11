// tldraw files (.tldr) for moodboards (#22). One board is one tldraw page.
//
// Export writes the record format of tldraw 5.x: a store snapshot with a
// schema listing each record type's migration version. Freehand strokes are
// written at an older draw version (plain point lists) and tldraw migrates
// them up when the file opens, which spares us its compressed point format.
// Import reads current and older files: draw paths in both encodings, text
// as rich text or plain text, arrows with bindings or inline terminals.

import { v4 as uuidv4 } from "uuid";
import type {
  Moodboard,
  MoodboardFrame,
  MoodboardItem,
  MoodboardLink,
  MoodboardStroke,
} from "../models/moodboard.js";
import {
  dataUrlToBytes,
  fileBaseName,
  importedBoardTitles,
  markdownToPlainText,
  moodboardColorName,
  newMoodboard,
  base64ToBytes,
} from "./shared.js";

// --- Shared vocabulary -------------------------------------------------------------

/** tldraw's color names. Freewrite's palette is tldraw's, minus light red. */
const TL_COLORS = new Set([
  "black", "grey", "light-violet", "violet", "blue", "light-blue", "yellow",
  "orange", "green", "light-green", "light-red", "red", "white",
]);

/** Freewrite pen sizes (S/M/L/XL in the style panel) and tldraw's size names. */
const PEN_SIZE_BY_TL: Record<string, number> = { s: 3, m: 6, l: 10, xl: 18 };
const LINK_WIDTH_BY_TL: Record<string, number> = { s: 1.5, m: 2.5, l: 4, xl: 6 };

function tlSize(px: number, table: Record<string, number>): string {
  let best = "m";
  let bestDist = Infinity;
  for (const [name, size] of Object.entries(table)) {
    const d = Math.abs(size - px);
    if (d < bestDist) {
      bestDist = d;
      best = name;
    }
  }
  return best;
}

function toTlColor(name: string | null | undefined, fallback: string): string {
  const n = moodboardColorName(name, fallback);
  return TL_COLORS.has(n) ? n : fallback;
}

function fromTlColor(name: unknown, fallback: string): string {
  if (typeof name !== "string") return fallback;
  if (name === "light-red") return "red";
  return TL_COLORS.has(name) ? name : fallback;
}

/** Moodboard group colors (FRAME_COLORS in the web app) and tldraw colors. */
const FRAME_TO_TL: Record<string, string> = {
  slate: "black", blue: "blue", teal: "light-blue", green: "green", amber: "orange", rose: "red", purple: "violet",
};
const TL_TO_FRAME: Record<string, string> = {
  blue: "blue", "light-blue": "teal", green: "green", "light-green": "green", orange: "amber", yellow: "amber",
  red: "rose", "light-red": "rose", violet: "purple", "light-violet": "purple",
};

/** tldraw's default note is this square, scaled by its `scale` prop. */
const NOTE_SIZE = 200;

/**
 * Migration versions this exporter writes, from tldraw 5.7. Draw and
 * highlight are deliberately older (see the top of this file).
 */
const SCHEMA_SEQUENCES: Record<string, number> = {
  "com.tldraw.store": 5,
  "com.tldraw.asset": 1,
  "com.tldraw.camera": 1,
  "com.tldraw.document": 2,
  "com.tldraw.instance": 26,
  "com.tldraw.instance_page_state": 5,
  "com.tldraw.page": 1,
  "com.tldraw.instance_presence": 6,
  "com.tldraw.pointer": 1,
  "com.tldraw.shape": 4,
  "com.tldraw.user": 1,
  "com.tldraw.asset.image": 6,
  "com.tldraw.asset.video": 5,
  "com.tldraw.asset.bookmark": 2,
  "com.tldraw.shape.arrow": 8,
  "com.tldraw.shape.bookmark": 4,
  "com.tldraw.shape.draw": 2,
  "com.tldraw.shape.embed": 4,
  "com.tldraw.shape.frame": 1,
  "com.tldraw.shape.geo": 14,
  "com.tldraw.shape.group": 0,
  "com.tldraw.shape.highlight": 1,
  "com.tldraw.shape.image": 7,
  "com.tldraw.shape.line": 5,
  "com.tldraw.shape.note": 15,
  "com.tldraw.shape.text": 4,
  "com.tldraw.shape.video": 6,
  "com.tldraw.binding.arrow": 1,
};

const DIGITS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";

/** The i-th fractional index key ("a0", "a1", ... "az", "b10", ...), in sort order. */
export function tldrawIndexKey(i: number): string {
  // Integer keys: the head letter says how many digits follow (a = 1, b = 2, ...).
  let n = i;
  for (let len = 1, head = 97; len <= 4; len++, head++) {
    const count = 62 ** len;
    if (n < count) {
      let v = n;
      let s = "";
      for (let k = 0; k < len; k++) {
        s = DIGITS[v % 62] + s;
        v = Math.floor(v / 62);
      }
      return String.fromCharCode(head) + s;
    }
    n -= count;
  }
  throw new Error("Too many shapes on one page");
}

function toRichText(text: string) {
  return {
    type: "doc",
    content: text.split("\n").map((line) => (line ? { type: "paragraph", content: [{ type: "text", text: line }] } : { type: "paragraph" })),
  };
}

/** Plain text of tldraw rich text (a TipTap document). */
export function tldrawRichTextToPlain(node: unknown): string {
  const walk = (n: any, listPrefix?: string): string => {
    if (!n || typeof n !== "object") return "";
    if (n.type === "text") return typeof n.text === "string" ? n.text : "";
    if (n.type === "hardBreak") return "\n";
    const kids: any[] = Array.isArray(n.content) ? n.content : [];
    if (n.type === "bulletList") return kids.map((k) => walk(k, "- ")).join("\n");
    if (n.type === "orderedList") return kids.map((k, i) => walk(k, `${i + 1}. `)).join("\n");
    if (n.type === "listItem") return (listPrefix ?? "- ") + kids.map((k) => walk(k)).join("\n");
    const inner = kids.map((k) => walk(k)).join("");
    if (n.type === "doc") return kids.map((k) => walk(k)).join("\n");
    if (n.type === "heading") return `${"#".repeat(Math.min(6, Number(n.attrs?.level) || 1))} ${inner}`;
    return inner;
  };
  return walk(node).replace(/\n{3,}/g, "\n\n").trim();
}

function guessMime(url: string, kind: "image" | "video"): string | null {
  const data = /^data:([^;,]+)/.exec(url);
  if (data) return data[1];
  const ext = /\.([a-z0-9]+)(?:[?#].*)?$/i.exec(url)?.[1]?.toLowerCase();
  const table: Record<string, string> = {
    png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", svg: "image/svg+xml",
    avif: "image/avif", mp4: "video/mp4", webm: "video/webm", mov: "video/quicktime", m4v: "video/mp4", ogv: "video/ogg",
  };
  return (ext && table[ext]) || (kind === "image" ? "image/png" : "video/mp4");
}

function youTubeId(url: string): string | null {
  const m = url.match(/^https?:\/\/(?:www\.|m\.)?(?:youtube(?:-nocookie)?\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/)|youtu\.be\/)([\w-]{11})/i);
  return m ? m[1] : null;
}

// --- Export -------------------------------------------------------------------------

export interface TldrawExportOptions {
  /** Name stored in the document record. */
  documentName?: string;
}

type TlRecord = Record<string, unknown> & { id: string; typeName: string };

function shapeBase(id: string, type: string, x: number, y: number, parentId: string, index: string): TlRecord {
  return { id, typeName: "shape", type, x, y, rotation: 0, index, parentId, isLocked: false, opacity: 1, meta: {} };
}

function inside(frame: MoodboardFrame, x: number, y: number, w: number, h: number): boolean {
  return (
    x >= frame.position.x &&
    y >= frame.position.y &&
    x + w <= frame.position.x + frame.size.width &&
    y + h <= frame.position.y + frame.size.height
  );
}

/** The smallest group box holding a rectangle, if any. */
function frameFor(frames: MoodboardFrame[], x: number, y: number, w: number, h: number): MoodboardFrame | null {
  let best: MoodboardFrame | null = null;
  for (const f of frames) {
    if (!inside(f, x, y, w, h)) continue;
    if (!best || f.size.width * f.size.height < best.size.width * best.size.height) best = f;
  }
  return best;
}

function itemRecords(item: MoodboardItem, parentId: string, origin: { x: number; y: number }, index: string, assets: TlRecord[]): TlRecord {
  const id = `shape:${item.id}`;
  const x = item.position.x - origin.x;
  const y = item.position.y - origin.y;
  const { width: w, height: h } = item.size;
  if (item.type === "note") {
    const scale = Math.max(0.1, w / NOTE_SIZE);
    return {
      ...shapeBase(id, "note", x, y, parentId, index),
      // The Markdown, so a round trip through tldraw keeps it if the note wasn't edited there.
      // tldraw notes are square at least: the real size comes back on import.
      meta: { freewriteMarkdown: item.text, freewriteSize: { width: w, height: h } },
      props: {
        color: toTlColor(item.color, "yellow"),
        labelColor: "black",
        size: "s",
        font: "sans",
        fontSizeAdjustment: null,
        align: "start",
        verticalAlign: "start",
        growY: Math.max(0, h / scale - NOTE_SIZE),
        url: "",
        richText: toRichText(markdownToPlainText(item.text)),
        scale,
        textLastEditedBy: null,
      },
    };
  }
  const url = item.url.trim();
  if (item.type === "website") {
    // tldraw's link card. Its own size is fixed, so ours rides in meta for the way back.
    return {
      ...shapeBase(id, "bookmark", x, y, parentId, index),
      meta: { freewriteSize: { width: w, height: h }, freewriteCaption: item.text },
      props: { w: Math.max(300, Math.min(w, 600)), h: 320, assetId: null, url },
    };
  }
  if (item.type === "video" && youTubeId(url)) {
    return {
      ...shapeBase(id, "embed", x, y, parentId, index),
      props: { w, h, url: `https://www.youtube.com/watch?v=${youTubeId(url)}` },
    };
  }
  const kind = item.type === "video" ? "video" : "image";
  let assetId: string | null = null;
  if (url) {
    assetId = `asset:${item.id}`;
    const mime = guessMime(url, kind);
    assets.push({
      id: assetId,
      typeName: "asset",
      type: kind,
      props: {
        w,
        h,
        name: item.text || (kind === "image" ? "picture" : "video"),
        isAnimated: kind === "video" || mime === "image/gif",
        mimeType: mime,
        src: url,
        ...(url.startsWith("data:") ? { fileSize: Math.max(1, dataUrlToBytes(url)?.bytes.length ?? 1) } : {}),
      },
      meta: {},
    });
  }
  if (kind === "video") {
    return {
      ...shapeBase(id, "video", x, y, parentId, index),
      props: { w, h, time: 0, playing: true, autoplay: true, url: "", assetId, altText: item.text },
    };
  }
  return {
    ...shapeBase(id, "image", x, y, parentId, index),
    props: { w, h, playing: true, url: "", assetId, crop: null, flipX: false, flipY: false, altText: item.text },
  };
}

function strokeRecord(stroke: MoodboardStroke, parentId: string, origin: { x: number; y: number }, index: string): TlRecord {
  const xs = stroke.points.map((p) => p[0]);
  const ys = stroke.points.map((p) => p[1]);
  const ox = Math.min(...xs);
  const oy = Math.min(...ys);
  const pressured = stroke.points.some((p) => p[2] !== 0.5);
  const points = stroke.points.map(([x, y, z]) => ({ x: x - ox, y: y - oy, z: pressured ? z : 0.5 }));
  const common = {
    color: toTlColor(stroke.color, "black"),
    size: tlSize(stroke.size, PEN_SIZE_BY_TL),
    segments: [{ type: "free", points }],
    isComplete: true,
    isPen: pressured,
    scale: 1,
  };
  const type = stroke.highlight ? "highlight" : "draw";
  return {
    ...shapeBase(`shape:${stroke.id}`, type, ox - origin.x, oy - origin.y, parentId, index),
    props: stroke.highlight ? common : { ...common, fill: "none", dash: "draw", isClosed: false },
  };
}

function linkRecords(link: MoodboardLink, items: Map<string, MoodboardItem>, pageId: string, index: string): TlRecord[] {
  const a = items.get(link.sourceId);
  const b = items.get(link.targetId);
  if (!a || !b) return [];
  const ca = { x: a.position.x + a.size.width / 2, y: a.position.y + a.size.height / 2 };
  const cb = { x: b.position.x + b.size.width / 2, y: b.position.y + b.size.height / 2 };
  const id = `shape:${link.id}`;
  const arrow: TlRecord = {
    ...shapeBase(id, "arrow", ca.x, ca.y, pageId, index),
    props: {
      kind: "arc",
      labelColor: "black",
      color: toTlColor(link.color, "grey"),
      fill: "none",
      dash: link.style === "solid" ? "solid" : link.style,
      size: tlSize(link.width, LINK_WIDTH_BY_TL),
      arrowheadStart: link.arrow === "both" ? "arrow" : "none",
      arrowheadEnd: link.arrow === "none" ? "none" : "arrow",
      font: "sans",
      start: { x: 0, y: 0 },
      end: { x: cb.x - ca.x, y: cb.y - ca.y },
      bend: 0,
      richText: toRichText(link.label),
      labelPosition: 0.5,
      scale: 1,
      elbowMidPoint: 0.5,
    },
  };
  const binding = (terminal: "start" | "end", to: MoodboardItem): TlRecord => ({
    id: `binding:${uuidv4()}`,
    typeName: "binding",
    type: "arrow",
    fromId: id,
    toId: `shape:${to.id}`,
    props: { terminal, normalizedAnchor: { x: 0.5, y: 0.5 }, isExact: false, isPrecise: false, snap: "none" },
    meta: {},
  });
  return [arrow, binding("start", a), binding("end", b)];
}

/** One or more boards as a tldraw file, one page each. */
export function exportMoodboardsToTldraw(boards: Moodboard[], opts: TldrawExportOptions = {}): string {
  const records: TlRecord[] = [
    { id: "document:document", typeName: "document", gridSize: 10, name: opts.documentName ?? "", meta: {} },
  ];
  boards.forEach((board, pageIndex) => {
    const pageId = `page:${board.id}`;
    records.push({ id: pageId, typeName: "page", name: board.title, index: tldrawIndexKey(pageIndex), meta: {} });
    const assets: TlRecord[] = [];
    let next = 0;
    const counters = new Map<string, number>();
    const indexIn = (parent: string) => {
      if (parent === pageId) return tldrawIndexKey(next++);
      const n = counters.get(parent) ?? 0;
      counters.set(parent, n + 1);
      return tldrawIndexKey(n);
    };
    // Group boxes go first, so they sit under everything.
    for (const f of board.frames) {
      records.push({
        ...shapeBase(`shape:${f.id}`, "frame", f.position.x, f.position.y, pageId, indexIn(pageId)),
        props: { w: f.size.width, h: f.size.height, name: f.title, color: FRAME_TO_TL[f.color ?? ""] ?? "black" },
      });
    }
    type Drawable = { z: number; order: number; make: (parent: string, origin: { x: number; y: number }, index: string) => TlRecord; box: [number, number, number, number] };
    const drawables: Drawable[] = [];
    for (const it of board.items) {
      drawables.push({
        z: it.z,
        order: 1,
        box: [it.position.x, it.position.y, it.size.width, it.size.height],
        make: (parent, origin, index) => itemRecords(it, parent, origin, index, assets),
      });
    }
    for (const s of board.strokes) {
      if (!s.points.length) continue;
      const xs = s.points.map((p) => p[0]);
      const ys = s.points.map((p) => p[1]);
      const x = Math.min(...xs);
      const y = Math.min(...ys);
      drawables.push({
        z: s.z,
        order: s.highlight ? 0 : 2,
        box: [x, y, Math.max(...xs) - x, Math.max(...ys) - y],
        make: (parent, origin, index) => strokeRecord(s, parent, origin, index),
      });
    }
    drawables.sort((a, b) => a.order - b.order || a.z - b.z);
    for (const d of drawables) {
      const frame = frameFor(board.frames, ...d.box);
      const parent = frame ? `shape:${frame.id}` : pageId;
      const origin = frame ? frame.position : { x: 0, y: 0 };
      records.push(d.make(parent, origin, indexIn(parent)));
    }
    const items = new Map(board.items.map((it) => [it.id, it]));
    for (const link of board.links) records.push(...linkRecords(link, items, pageId, indexIn(pageId)));
    records.push(...assets);
  });
  return JSON.stringify({
    tldrawFileFormatVersion: 1,
    schema: { schemaVersion: 2, sequences: SCHEMA_SEQUENCES },
    records,
  });
}

// --- Import -------------------------------------------------------------------------

export interface MoodboardImportResult {
  boards: Moodboard[];
  warnings: string[];
}

type Mat = [number, number, number, number, number, number]; // a b c d e f

const IDENTITY: Mat = [1, 0, 0, 1, 0, 0];

function multiply(m: Mat, n: Mat): Mat {
  return [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ];
}

function apply(m: Mat, x: number, y: number): { x: number; y: number } {
  return { x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5] };
}

function localMatrix(shape: any): Mat {
  const r = Number(shape.rotation) || 0;
  const cos = Math.cos(r);
  const sin = Math.sin(r);
  return [cos, sin, -sin, cos, Number(shape.x) || 0, Number(shape.y) || 0];
}

function float16(bits: number): number {
  const sign = bits >> 15 ? -1 : 1;
  const exp = (bits >> 10) & 31;
  const frac = bits & 1023;
  if (exp === 0) return sign * frac * 2 ** -24;
  if (exp === 31) return frac ? NaN : sign * Infinity;
  return sign * (1 + frac / 1024) * 2 ** (exp - 15);
}

/** Points of a draw segment, whichever way the file stores them. */
function segmentPoints(segment: any): { x: number; y: number; z: number }[] {
  if (Array.isArray(segment?.points)) {
    return segment.points.map((p: any) => ({ x: Number(p.x) || 0, y: Number(p.y) || 0, z: typeof p.z === "number" ? p.z : 0.5 }));
  }
  const raw = typeof segment?.path === "string" ? segment.path : typeof segment?.points === "string" ? segment.points : "";
  if (!raw) return [];
  const bytes = base64ToBytes(raw);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out: { x: number; y: number; z: number }[] = [];
  if (typeof segment?.points === "string") {
    // Early base64: absolute Float16 x, y, z per point.
    for (let o = 0; o + 6 <= bytes.length; o += 6) {
      out.push({ x: float16(view.getUint16(o, true)), y: float16(view.getUint16(o + 2, true)), z: float16(view.getUint16(o + 4, true)) });
    }
    return out;
  }
  const dim = segment.dim === 2 ? 2 : 3;
  const first = dim * 4;
  if (bytes.length < first) return [];
  let x = view.getFloat32(0, true);
  let y = view.getFloat32(4, true);
  let z = dim === 3 ? view.getFloat32(8, true) : 0.5;
  out.push({ x, y, z });
  const step = dim * 2;
  for (let o = first; o + step <= bytes.length; o += step) {
    x += float16(view.getUint16(o, true));
    y += float16(view.getUint16(o + 2, true));
    if (dim === 3) z += float16(view.getUint16(o + 4, true));
    out.push({ x, y, z });
  }
  return out;
}

function shapeText(props: any): string {
  if (props?.richText) return tldrawRichTextToPlain(props.richText);
  return typeof props?.text === "string" ? props.text.trim() : "";
}

function geoOutline(geo: string, w: number, h: number): [number, number][] {
  if (geo === "ellipse" || geo === "oval" || geo === "cloud") {
    const pts: [number, number][] = [];
    for (let i = 0; i <= 48; i++) {
      const a = (i / 48) * Math.PI * 2;
      pts.push([w / 2 + (Math.cos(a) * w) / 2, h / 2 + (Math.sin(a) * h) / 2]);
    }
    return pts;
  }
  if (geo === "triangle") return [[w / 2, 0], [w, h], [0, h], [w / 2, 0]];
  if (geo === "diamond") return [[w / 2, 0], [w, h / 2], [w / 2, h], [0, h / 2], [w / 2, 0]];
  return [[0, 0], [w, 0], [w, h], [0, h], [0, 0]];
}

/** Boards from a tldraw file, one per page ("document/page" when there are several). */
export function importMoodboardsFromTldraw(json: string, fileName = "tldraw"): MoodboardImportResult {
  let data: any;
  try {
    data = JSON.parse(json);
  } catch {
    throw new Error("This isn't a tldraw file (it isn't JSON).");
  }
  if (data?.document?.version && !Array.isArray(data?.records)) {
    throw new Error("This file comes from tldraw 1. Open it on tldraw.com and save it again to update it.");
  }
  if (!Array.isArray(data?.records)) throw new Error("This isn't a tldraw file (no records).");
  const warnings = new Set<string>();

  const byId = new Map<string, any>();
  for (const r of data.records) if (r && typeof r.id === "string") byId.set(r.id, r);
  const pages = data.records
    .filter((r: any) => r?.typeName === "page")
    .sort((a: any, b: any) => (String(a.index) < String(b.index) ? -1 : String(a.index) > String(b.index) ? 1 : 0));
  if (!pages.length) throw new Error("This tldraw file has no pages.");
  const shapes = data.records.filter((r: any) => r?.typeName === "shape");
  const children = new Map<string, any[]>();
  for (const s of shapes) {
    const list = children.get(s.parentId) ?? [];
    list.push(s);
    children.set(s.parentId, list);
  }
  for (const list of children.values()) list.sort((a, b) => (String(a.index) < String(b.index) ? -1 : 1));
  const bindings = data.records.filter((r: any) => r?.typeName === "binding" && r.type === "arrow");

  const docName = (typeof byId.get("document:document")?.name === "string" && byId.get("document:document").name.trim()) || fileBaseName(fileName);
  const titles = importedBoardTitles(docName, pages.map((p: any) => String(p.name ?? "")));

  const boards = pages.map((page: any, pi: number) => {
    const board = newMoodboard(titles[pi]);
    const shapeToItem = new Map<string, string>();
    let z = 0;
    const arrows: { shape: any; m: Mat }[] = [];

    const addStroke = (pts: { x: number; y: number; z: number }[], m: Mat, color: string, size: number, highlight: boolean, pen: boolean) => {
      if (!pts.length) return;
      board.strokes.push({
        id: uuidv4(),
        points: pts.map((p) => {
          const q = apply(m, p.x, p.y);
          return [Math.round(q.x * 10) / 10, Math.round(q.y * 10) / 10, pen ? Math.round(p.z * 100) / 100 : 0.5] as [number, number, number];
        }),
        color,
        size,
        highlight,
        z: z++,
      });
    };
    const addItem = (shape: any, m: Mat, item: Omit<MoodboardItem, "id" | "position" | "z">) => {
      const p = apply(m, 0, 0);
      if (Math.abs(Number(shape.rotation) || 0) > 0.01) warnings.add("Rotated shapes were imported straight.");
      const id = uuidv4();
      shapeToItem.set(shape.id, id);
      board.items.push({ ...item, id, position: { x: Math.round(p.x), y: Math.round(p.y) }, z: z++ });
    };

    const visit = (shape: any, parent: Mat) => {
      const m = multiply(parent, localMatrix(shape));
      const props = shape.props ?? {};
      const scale = Number(props.scale) || 1;
      switch (shape.type) {
        case "note": {
          let text = shapeText(props);
          const md = shape.meta?.freewriteMarkdown;
          if (typeof md === "string" && markdownToPlainText(md) === text) text = md;
          let size = { width: NOTE_SIZE * scale, height: (NOTE_SIZE + (Number(props.growY) || 0)) * scale };
          const saved = shape.meta?.freewriteSize;
          if (saved && Math.abs(Number(saved.width) - size.width) < 1 && Number(saved.height) > 0 && Math.abs(Math.max(Number(saved.height), size.width) - size.height) < 1) {
            size = { width: size.width, height: Number(saved.height) };
          }
          addItem(shape, m, {
            type: "note",
            size,
            text,
            url: "",
            color: fromTlColor(props.color, "yellow"),
          });
          break;
        }
        case "text": {
          const text = shapeText(props);
          if (!text) break;
          const lines = text.split("\n").length;
          const w = (Number(props.w) || 200) * scale;
          addItem(shape, m, { type: "note", size: { width: Math.max(80, w), height: Math.max(48, lines * 30 * scale + 24) }, text, url: "", color: "white" });
          break;
        }
        case "geo": {
          const w = Number(props.w) || 100;
          const h = (Number(props.h) || 100) + (Number(props.growY) || 0);
          const text = shapeText(props);
          if (text) {
            addItem(shape, m, { type: "note", size: { width: w, height: h }, text, url: "", color: fromTlColor(props.color, "yellow") });
          } else {
            const pts = geoOutline(String(props.geo ?? "rectangle"), w, h).map(([x, y]) => ({ x, y, z: 0.5 }));
            addStroke(pts, m, fromTlColor(props.color, "black"), PEN_SIZE_BY_TL[props.size] ?? 6, false, false);
            if (!["rectangle", "ellipse", "oval", "triangle", "diamond", "cloud"].includes(props.geo)) {
              warnings.add("Some shapes were imported as rectangles.");
            }
          }
          break;
        }
        case "draw":
        case "highlight": {
          const sx = Number(props.scaleX) || 1;
          const sy = Number(props.scaleY) || 1;
          const pts: { x: number; y: number; z: number }[] = [];
          for (const seg of props.segments ?? []) {
            for (const p of segmentPoints(seg)) pts.push({ x: p.x * sx, y: p.y * sy, z: p.z });
          }
          addStroke(pts, m, fromTlColor(props.color, "black"), PEN_SIZE_BY_TL[props.size] ?? 6, shape.type === "highlight", !!props.isPen);
          break;
        }
        case "line": {
          const pts = Object.values(props.points ?? {})
            .sort((a: any, b: any) => (String(a.index) < String(b.index) ? -1 : 1))
            .map((p: any) => ({ x: Number(p.x) || 0, y: Number(p.y) || 0, z: 0.5 }));
          addStroke(pts, m, fromTlColor(props.color, "black"), PEN_SIZE_BY_TL[props.size] ?? 6, false, false);
          break;
        }
        case "image":
        case "video": {
          const asset = props.assetId ? byId.get(props.assetId) : null;
          const src = typeof asset?.props?.src === "string" ? asset.props.src : typeof props.url === "string" ? props.url : "";
          if (!src) {
            warnings.add("Some pictures had no file in the tldraw document and were left out.");
            break;
          }
          if (props.crop) warnings.add("Cropped pictures were imported uncropped.");
          addItem(shape, m, {
            type: shape.type,
            size: { width: Number(props.w) || 320, height: Number(props.h) || 180 },
            text: typeof props.altText === "string" ? props.altText : "",
            url: src,
            color: null,
          });
          break;
        }
        case "embed": {
          const url = String(props.url ?? "");
          const size = { width: Number(props.w) || 480, height: Number(props.h) || 270 };
          if (youTubeId(url)) addItem(shape, m, { type: "video", size, text: "", url, color: null });
          else if (/^https?:\/\//i.test(url)) addItem(shape, m, { type: "website", size: { width: Math.max(320, size.width), height: Math.max(220, size.height) }, text: "", url, color: null });
          break;
        }
        case "bookmark": {
          // Link cards become live pages (#163), at the size they had if they came from Freewrite.
          const url = String(props.url ?? "");
          const meta = shape.meta ?? {};
          const saved = meta.freewriteSize;
          const size =
            saved && Number(saved.width) > 0 && Number(saved.height) > 0
              ? { width: Number(saved.width), height: Number(saved.height) }
              : { width: 640, height: 420 };
          const text = typeof meta.freewriteCaption === "string" ? meta.freewriteCaption : "";
          if (/^https?:\/\//i.test(url)) addItem(shape, m, { type: "website", size, text, url, color: null });
          break;
        }
        case "arrow":
          arrows.push({ shape, m });
          break;
        case "frame": {
          const p = apply(m, 0, 0);
          board.frames.push({
            id: uuidv4(),
            title: String(props.name ?? "") || "Group",
            color: TL_TO_FRAME[props.color] ?? null,
            position: { x: Math.round(p.x), y: Math.round(p.y) },
            size: { width: Number(props.w) || 160, height: Number(props.h) || 90 },
          });
          break;
        }
        case "group":
          break;
        default:
          warnings.add(`Shapes of type "${shape.type}" aren't supported and were left out.`);
      }
      for (const child of children.get(shape.id) ?? []) visit(child, m);
    };
    for (const shape of children.get(page.id) ?? []) visit(shape, IDENTITY);

    // Arrows between two imported items become links; loose arrows become lines.
    for (const { shape, m } of arrows) {
      const props = shape.props ?? {};
      const bound = (terminal: "start" | "end"): string | undefined => {
        const b = bindings.find((x: any) => x.fromId === shape.id && x.props?.terminal === terminal);
        if (b) return b.toId;
        const t = props[terminal];
        return t?.type === "binding" ? t.boundShapeId : undefined;
      };
      const from = shapeToItem.get(bound("start") ?? "");
      const to = shapeToItem.get(bound("end") ?? "");
      const startHead = props.arrowheadStart && props.arrowheadStart !== "none";
      const endHead = props.arrowheadEnd && props.arrowheadEnd !== "none";
      if (from && to && from !== to) {
        const reversed = startHead && !endHead;
        board.links.push({
          id: uuidv4(),
          sourceId: reversed ? to : from,
          targetId: reversed ? from : to,
          label: shapeText(props),
          color: fromTlColor(props.color, "grey"),
          style: props.dash === "dashed" ? "dashed" : props.dash === "dotted" ? "dotted" : "solid",
          arrow: startHead && endHead ? "both" : startHead || endHead ? "end" : "none",
          width: LINK_WIDTH_BY_TL[props.size] ?? 2.5,
        });
      } else {
        const s = props.start ?? { x: 0, y: 0 };
        const e = props.end ?? { x: 0, y: 0 };
        addStroke(
          [
            { x: Number(s.x) || 0, y: Number(s.y) || 0, z: 0.5 },
            { x: Number(e.x) || 0, y: Number(e.y) || 0, z: 0.5 },
          ],
          m,
          fromTlColor(props.color, "black"),
          PEN_SIZE_BY_TL[props.size] ?? 6,
          false,
          false
        );
        warnings.add("Arrows not joining two items were imported as lines.");
      }
    }
    return board;
  });
  return { boards, warnings: [...warnings] };
}
