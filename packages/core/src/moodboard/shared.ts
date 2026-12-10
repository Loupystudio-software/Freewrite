// Helpers shared by the moodboard file formats (tldraw, PureRef, PDF, pictures).

import { v4 as uuidv4 } from "uuid";
import { MOODBOARD_COLORS, type Moodboard } from "../models/moodboard.js";

/** An empty board with the given title. */
export function newMoodboard(title: string): Moodboard {
  const now = new Date().toISOString();
  return {
    id: uuidv4(),
    title: title.trim() || "Imported moodboard",
    description: "",
    items: [],
    links: [],
    strokes: [],
    frames: [],
    createdAt: now,
    updatedAt: now,
    metadata: {},
  };
}

/** A file name without folders and its last extension. */
export function fileBaseName(fileName: string): string {
  const base = fileName.split(/[\\/]/).pop() ?? fileName;
  const dot = base.lastIndexOf(".");
  return (dot > 0 ? base.slice(0, dot) : base).trim() || "Imported";
}

/**
 * Titles of boards imported from one file. A document with several pages
 * gives "document/page" for each, which the sidebar shows as a folder; a
 * single page keeps the document's name.
 */
export function importedBoardTitles(documentName: string, pageNames: string[]): string[] {
  const doc = documentName.replace(/\//g, "-").trim() || "Imported";
  if (pageNames.length <= 1) return [doc];
  const seen = new Map<string, number>();
  return pageNames.map((raw, i) => {
    let name = raw.trim() || `Page ${i + 1}`;
    const n = (seen.get(name) ?? 0) + 1;
    seen.set(name, n);
    if (n > 1) name = `${name} (${n})`;
    return `${doc}/${name}`;
  });
}

/** A board title as a file name: folders become dashes, unsafe characters go. */
export function moodboardFileName(title: string, ext: string): string {
  const safe = title
    .replace(/\s*\/\s*/g, " - ")
    .replace(/[<>:"\\|?*\u0000-\u001f]/g, "")
    .trim();
  return `${safe || "moodboard"}.${ext}`;
}

/** Hex color as [r, g, b] (0-255), or null. */
export function hexToRgb(hex: string): [number, number, number] | null {
  const m = hex.trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6})([0-9a-f]{2})?$/i);
  if (!m) return null;
  let h = m[1];
  if (h.length === 3) h = h.split("").map((c) => c + c).join("");
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

/** The MOODBOARD_COLORS name closest to a hex color. */
export function nearestMoodboardColor(hex: string, fallback = "grey"): string {
  const rgb = hexToRgb(hex);
  if (!rgb) return fallback;
  let best = fallback;
  let bestDist = Infinity;
  for (const [name, value] of Object.entries(MOODBOARD_COLORS)) {
    const c = hexToRgb(value)!;
    const d = (c[0] - rgb[0]) ** 2 + (c[1] - rgb[1]) ** 2 + (c[2] - rgb[2]) ** 2;
    if (d < bestDist) {
      bestDist = d;
      best = name;
    }
  }
  return best;
}

/** A stored color (a name or a hex) as a MOODBOARD_COLORS name. */
export function moodboardColorName(value: string | null | undefined, fallback: string): string {
  if (!value) return fallback;
  if (MOODBOARD_COLORS[value]) return value;
  return nearestMoodboardColor(value, fallback);
}

/** Box around everything on a board, or null when it is empty. */
export function moodboardBounds(board: Moodboard): { x: number; y: number; width: number; height: number } | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const add = (x: number, y: number) => {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  };
  for (const it of board.items) {
    add(it.position.x, it.position.y);
    add(it.position.x + it.size.width, it.position.y + it.size.height);
  }
  for (const f of board.frames) {
    // Frame titles sit above the box.
    add(f.position.x, f.position.y - 28);
    add(f.position.x + f.size.width, f.position.y + f.size.height);
  }
  for (const s of board.strokes) {
    const pad = (s.highlight ? s.size * 3 : s.size) / 2 + 2;
    for (const [x, y] of s.points) {
      add(x - pad, y - pad);
      add(x + pad, y + pad);
    }
  }
  if (minX === Infinity) return null;
  return { x: minX, y: minY, width: Math.max(1, maxX - minX), height: Math.max(1, maxY - minY) };
}

/** Plain text of a note's Markdown: good enough for formats without Markdown. */
export function markdownToPlainText(md: string): string {
  return md
    .replace(/\r\n?/g, "\n")
    .replace(/^\s{0,3}#{1,6}\s+/gm, "")
    .replace(/^(\s*)[-*+]\s+\[( |x|X)\]\s+/gm, (_m, sp: string, done: string) => `${sp}${done.trim() ? "☑" : "☐"} `)
    .replace(/^(\s*)[-*+]\s+/gm, "$1• ")
    .replace(/!\[([^\]]*)\]\(([^)]+)\)/g, "$1")
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, "$1")
    .replace(/<((?:https?|mailto):[^>]+)>/g, "$1")
    .replace(/(\*\*|__)(.+?)\1/g, "$2")
    .replace(/(^|[^*\w])[*_]([^*_\n]+)[*_](?=[^*\w]|$)/g, "$1$2")
    .replace(/~~(.+?)~~/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/^\s{0,3}>\s?/gm, "")
    .trim();
}

// --- Bytes --------------------------------------------------------------------------

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

export function bytesToBase64(bytes: Uint8Array): string {
  let out = "";
  let i = 0;
  for (; i + 2 < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + B64[(n >> 6) & 63] + B64[n & 63];
  }
  if (i < bytes.length) {
    const n = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8);
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + (i + 1 < bytes.length ? B64[(n >> 6) & 63] : "=") + "=";
  }
  return out;
}

const B64_LOOKUP: Record<string, number> = {};
for (let i = 0; i < 64; i++) B64_LOOKUP[B64[i]] = i;
B64_LOOKUP["-"] = 62;
B64_LOOKUP["_"] = 63;

export function base64ToBytes(b64: string): Uint8Array {
  const clean = b64.replace(/[^A-Za-z0-9+/\-_]/g, "");
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let o = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const a = B64_LOOKUP[clean[i]] ?? 0;
    const b = B64_LOOKUP[clean[i + 1]] ?? 0;
    const c = B64_LOOKUP[clean[i + 2]];
    const d = B64_LOOKUP[clean[i + 3]];
    const n = (a << 18) | (b << 12) | ((c ?? 0) << 6) | (d ?? 0);
    out[o++] = (n >> 16) & 255;
    if (c !== undefined && o < out.length) out[o++] = (n >> 8) & 255;
    if (d !== undefined && o < out.length) out[o++] = n & 255;
  }
  return out.subarray(0, o);
}

/** Bytes of a base64 data: URL, with its MIME type, or null. */
export function dataUrlToBytes(url: string): { mime: string; bytes: Uint8Array } | null {
  const m = url.match(/^data:([^;,]*)(;[^,]*)?,(.*)$/s);
  if (!m) return null;
  const isB64 = /;base64/i.test(m[2] ?? "");
  const bytes = isB64 ? base64ToBytes(m[3]) : new TextEncoder().encode(decodeURIComponent(m[3]));
  return { mime: m[1] || "application/octet-stream", bytes };
}

export function bytesToDataUrl(bytes: Uint8Array, mime: string): string {
  return `data:${mime};base64,${bytesToBase64(bytes)}`;
}

/** MIME type of a picture from its first bytes, or null. */
export function sniffImageMime(bytes: Uint8Array): string | null {
  const b = bytes;
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return "image/gif";
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45) return "image/webp";
  if (b[0] === 0x42 && b[1] === 0x4d) return "image/bmp";
  return null;
}
