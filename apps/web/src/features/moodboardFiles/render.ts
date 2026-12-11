// Draws a moodboard onto a canvas, for PNG/JPG/PDF export and for the
// drawing layer of PureRef scenes (#22). Mirrors the editor's look: group
// boxes at the back, then links, then items and strokes in stacking order.

import { MOODBOARD_COLORS, markdownToPlainText, moodboardBounds, moodboardColor, type Moodboard, type MoodboardItem } from "@freewrite/core";
import { boxEdgePoint, dashArray, youTubeId } from "../drawing/drawing";
import { strokePathData } from "../drawing/strokePath";
import { youTubeThumbnail } from "../drawing/mediaFiles";
import { websiteLabel } from "../embeds/websiteEmbed";

export type ExportBackground = "light" | "dark" | "transparent";

export interface RenderOptions {
  /** Pixels per canvas unit. */
  scale?: number;
  background?: ExportBackground;
  /** Space around the content, in canvas units. */
  padding?: number;
  /** Leave out notes, pictures, videos, websites and group boxes (PureRef's drawing layer). */
  drawingsOnly?: boolean;
  /** Longest side of the result, in pixels; the scale shrinks to fit. */
  maxSide?: number;
}

export interface RenderedBoard {
  canvas: HTMLCanvasElement;
  /** Canvas position of the image's top left corner, and units per pixel. */
  origin: { x: number; y: number };
  scale: number;
}

interface Palette {
  bg: string | null;
  panel: string;
  text: string;
  muted: string;
}

const PALETTES: Record<ExportBackground, Palette> = {
  light: { bg: "#f7f7f8", panel: "#ffffff", text: "#1d1d1d", muted: "#6b7280" },
  dark: { bg: "#18181b", panel: "#27272a", text: "#ececec", muted: "#a1a1aa" },
  transparent: { bg: null, panel: "#ffffff", text: "#1d1d1d", muted: "#6b7280" },
};

/** Group box hues (Tailwind 400 shades of FRAME_COLORS). */
const FRAME_HEX: Record<string, string> = {
  slate: "#94a3b8", blue: "#60a5fa", teal: "#2dd4bf", green: "#4ade80", amber: "#fbbf24", rose: "#fb7185", purple: "#c084fc",
};

const FONT = `"Inter", "Segoe UI", system-ui, -apple-system, sans-serif`;

function ink(name: string | null | undefined, pal: Palette, fallback = "black"): string {
  const key = name && (MOODBOARD_COLORS[name] || /^#/.test(name)) ? name : fallback;
  if (key === "black") return pal.text;
  return MOODBOARD_COLORS[key] ?? key;
}

function mix(a: string, b: string, t: number): string {
  const pa = parseHex(a);
  const pb = parseHex(b);
  if (!pa || !pb) return a;
  const c = pa.map((v, i) => Math.round(v * t + pb[i] * (1 - t)));
  return `rgb(${c[0]}, ${c[1]}, ${c[2]})`;
}

function parseHex(hex: string): [number, number, number] | null {
  const m = hex.match(/^#([0-9a-f]{6})/i);
  if (!m) return null;
  return [parseInt(m[1].slice(0, 2), 16), parseInt(m[1].slice(2, 4), 16), parseInt(m[1].slice(4, 6), 16)];
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, Math.min(r, w / 2, h / 2));
}

// --- Media ------------------------------------------------------------------------

type Drawable = HTMLImageElement | HTMLVideoElement | ImageBitmap;

function loadImage(src: string, cors: boolean): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (cors) img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("load failed"));
    img.src = src;
  });
}

async function viaFetch(url: string): Promise<HTMLImageElement> {
  const res = await fetch(url, { mode: "cors" });
  if (!res.ok) throw new Error(String(res.status));
  const blobUrl = URL.createObjectURL(await res.blob());
  try {
    return await loadImage(blobUrl, false);
  } finally {
    setTimeout(() => URL.revokeObjectURL(blobUrl), 30_000);
  }
}

/** A picture ready to draw without tainting the canvas, or null. */
export async function loadDrawableImage(url: string): Promise<HTMLImageElement | null> {
  if (!url) return null;
  if (/^(data|blob):/i.test(url)) return loadImage(url, false).catch(() => null);
  try {
    return await loadImage(url, true);
  } catch {
    return viaFetch(url).catch(() => null);
  }
}

function videoFrame(url: string): Promise<HTMLVideoElement | null> {
  return new Promise((resolve) => {
    const v = document.createElement("video");
    if (!/^(data|blob):/i.test(url)) v.crossOrigin = "anonymous";
    v.muted = true;
    v.preload = "auto";
    const done = (ok: boolean) => {
      clearTimeout(timer);
      resolve(ok ? v : null);
    };
    const timer = setTimeout(() => done(false), 6000);
    v.onloadeddata = () => {
      v.currentTime = Math.min(0.5, (v.duration || 1) / 4);
    };
    v.onseeked = () => done(true);
    v.onerror = () => done(false);
    v.src = url;
  });
}

async function loadMedia(item: MoodboardItem): Promise<Drawable | null> {
  const url = item.url.trim();
  if (!url) return null;
  if (item.type === "image") return loadDrawableImage(url);
  if (youTubeId(url)) {
    const thumb = youTubeThumbnail(url);
    return thumb ? loadDrawableImage(thumb) : null;
  }
  return videoFrame(url);
}

function mediaSize(m: Drawable): [number, number] {
  if (m instanceof HTMLVideoElement) return [m.videoWidth, m.videoHeight];
  if (m instanceof HTMLImageElement) return [m.naturalWidth, m.naturalHeight];
  return [m.width, m.height];
}

// --- Text ---------------------------------------------------------------------------

function wrapLines(ctx: CanvasRenderingContext2D, text: string, width: number): string[] {
  const out: string[] = [];
  for (const para of text.split("\n")) {
    if (!para) {
      out.push("");
      continue;
    }
    let line = "";
    for (const word of para.split(/(\s+)/)) {
      const next = line + word;
      if (line && ctx.measureText(next).width > width) {
        out.push(line.trimEnd());
        line = word.trimStart();
        // A single word wider than the box gets cut by characters.
        while (ctx.measureText(line).width > width && line.length > 1) {
          let cut = line.length - 1;
          while (cut > 1 && ctx.measureText(line.slice(0, cut)).width > width) cut--;
          out.push(line.slice(0, cut));
          line = line.slice(cut);
        }
      } else {
        line = next;
      }
    }
    out.push(line.trimEnd());
  }
  return out;
}

function drawNote(ctx: CanvasRenderingContext2D, item: MoodboardItem, pal: Palette) {
  const { x, y } = item.position;
  const { width: w, height: h } = item.size;
  const color = moodboardColor(item.color, "yellow");
  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.18)";
  ctx.shadowBlur = 8;
  ctx.shadowOffsetY = 2;
  roundRect(ctx, x, y, w, h, 6);
  ctx.fillStyle = mix(color, pal.panel, 0.2);
  ctx.fill();
  ctx.restore();
  ctx.save();
  roundRect(ctx, x, y, w, h, 6);
  ctx.clip();
  ctx.strokeStyle = mix(color, pal.panel, 0.45);
  ctx.lineWidth = 1;
  roundRect(ctx, x + 0.5, y + 0.5, w - 1, h - 1, 6);
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, 4);
  // Text: headings bold, the rest as plain text.
  const pad = 12;
  let cy = y + 4 + pad;
  ctx.textBaseline = "top";
  for (const raw of item.text.replace(/\r\n?/g, "\n").split("\n")) {
    const heading = /^\s{0,3}(#{1,6})\s+/.exec(raw);
    const size = heading ? Math.max(14, 20 - heading[1].length * 2) : 13;
    ctx.font = `${heading ? "600" : "400"} ${size}px ${FONT}`;
    ctx.fillStyle = pal.text;
    const plain = markdownToPlainText(raw);
    const lines = raw.trim() ? wrapLines(ctx, plain, w - pad * 2) : [""];
    for (const line of lines) {
      if (cy + size > y + h - 4) break;
      ctx.fillText(line, x + pad, cy);
      cy += size * 1.55;
    }
  }
  ctx.restore();
}

function caption(ctx: CanvasRenderingContext2D, item: MoodboardItem, pal: Palette) {
  if (!item.text.trim()) return;
  ctx.save();
  ctx.font = `400 11px ${FONT}`;
  ctx.fillStyle = pal.muted;
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  let t = item.text.trim();
  while (t.length > 1 && ctx.measureText(t).width > item.size.width) t = t.slice(0, -2) + "…";
  ctx.fillText(t, item.position.x + item.size.width / 2, item.position.y + item.size.height + 4);
  ctx.restore();
}

function drawMedia(ctx: CanvasRenderingContext2D, item: MoodboardItem, media: Drawable | null, pal: Palette) {
  const { x, y } = item.position;
  const { width: w, height: h } = item.size;
  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.25)";
  ctx.shadowBlur = 10;
  ctx.shadowOffsetY = 2;
  roundRect(ctx, x, y, w, h, 6);
  ctx.fillStyle = item.type === "video" ? "#000000" : pal.panel;
  ctx.fill();
  ctx.restore();
  ctx.save();
  roundRect(ctx, x, y, w, h, 6);
  ctx.clip();
  if (media) {
    const [mw, mh] = mediaSize(media);
    if (mw && mh) {
      // Pictures cover their box; videos fit inside it.
      const s = item.type === "image" ? Math.max(w / mw, h / mh) : Math.min(w / mw, h / mh);
      const dw = mw * s;
      const dh = mh * s;
      ctx.drawImage(media, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
    }
  } else {
    ctx.fillStyle = item.type === "video" ? "#111111" : mix(pal.muted, pal.panel, 0.12);
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = pal.muted;
    ctx.font = `400 12px ${FONT}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(item.type === "video" ? "Video" : "Picture", x + w / 2, y + h / 2 + (item.type === "video" ? 26 : 0));
  }
  if (item.type === "video") {
    const r = Math.min(26, w / 6, h / 4);
    ctx.fillStyle = "rgba(0,0,0,0.55)";
    ctx.beginPath();
    ctx.arc(x + w / 2, y + h / 2, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.moveTo(x + w / 2 - r * 0.35, y + h / 2 - r * 0.5);
    ctx.lineTo(x + w / 2 + r * 0.55, y + h / 2);
    ctx.lineTo(x + w / 2 - r * 0.35, y + h / 2 + r * 0.5);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
  caption(ctx, item, pal);
}

/** Shortens text with an ellipsis until it fits `max` pixels. */
function fit(ctx: CanvasRenderingContext2D, text: string, max: number): string {
  let t = text;
  while (t.length > 1 && ctx.measureText(t).width > max) t = t.slice(0, -2) + "…";
  return t;
}

/**
 * A website node (#163) as a card with its address: an exported picture
 * can't hold a live page, and a screenshot of another site isn't ours to take.
 */
function drawWebsite(ctx: CanvasRenderingContext2D, item: MoodboardItem, pal: Palette) {
  const { x, y } = item.position;
  const { width: w, height: h } = item.size;
  const accent = "#38bdf8";
  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.25)";
  ctx.shadowBlur = 10;
  ctx.shadowOffsetY = 2;
  roundRect(ctx, x, y, w, h, 6);
  ctx.fillStyle = pal.panel;
  ctx.fill();
  ctx.restore();
  ctx.save();
  roundRect(ctx, x, y, w, h, 6);
  ctx.clip();
  // Address bar.
  const bar = Math.min(28, h / 4);
  ctx.fillStyle = mix(pal.muted, pal.panel, 0.1);
  ctx.fillRect(x, y, w, bar);
  ctx.fillStyle = mix(pal.muted, pal.panel, 0.35);
  ctx.fillRect(x, y + bar - 1, w, 1);
  ctx.font = `400 11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`;
  ctx.fillStyle = pal.muted;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  const url = item.url.trim();
  ctx.fillText(fit(ctx, url || "No address", w - 20), x + 10, y + bar / 2);
  // Globe and site name in the middle.
  const cx = x + w / 2;
  const cy = y + bar + (h - bar) / 2 - 12;
  const r = Math.max(6, Math.min(22, w / 10, (h - bar) / 6));
  ctx.strokeStyle = accent;
  ctx.lineWidth = Math.max(1.2, r / 10);
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.moveTo(cx - r, cy);
  ctx.lineTo(cx + r, cy);
  ctx.moveTo(cx, cy - r);
  ctx.ellipse(cx, cy, r * 0.45, r, 0, -Math.PI / 2, Math.PI * 1.5);
  ctx.stroke();
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  ctx.fillStyle = pal.text;
  ctx.font = `600 14px ${FONT}`;
  ctx.fillText(fit(ctx, url ? websiteLabel(url) : "Website", w - 24), cx, cy + r + 10);
  ctx.restore();
  caption(ctx, item, pal);
}

function arrowHead(ctx: CanvasRenderingContext2D, tip: { x: number; y: number }, from: { x: number; y: number }, size: number) {
  const a = Math.atan2(tip.y - from.y, tip.x - from.x);
  ctx.beginPath();
  ctx.moveTo(tip.x, tip.y);
  ctx.lineTo(tip.x - size * Math.cos(a - 0.45), tip.y - size * Math.sin(a - 0.45));
  ctx.lineTo(tip.x - size * 0.75 * Math.cos(a), tip.y - size * 0.75 * Math.sin(a));
  ctx.lineTo(tip.x - size * Math.cos(a + 0.45), tip.y - size * Math.sin(a + 0.45));
  ctx.closePath();
  ctx.fill();
}

function drawLinks(ctx: CanvasRenderingContext2D, board: Moodboard, pal: Palette) {
  const items = new Map(board.items.map((it) => [it.id, it]));
  for (const link of board.links) {
    const a = items.get(link.sourceId);
    const b = items.get(link.targetId);
    if (!a || !b) continue;
    const ba = { x: a.position.x, y: a.position.y, width: a.size.width, height: a.size.height };
    const bb = { x: b.position.x, y: b.position.y, width: b.size.width, height: b.size.height };
    const ca = { x: ba.x + ba.width / 2, y: ba.y + ba.height / 2 };
    const cb = { x: bb.x + bb.width / 2, y: bb.y + bb.height / 2 };
    const start = boxEdgePoint(ba, cb);
    const end = boxEdgePoint(bb, ca);
    const color = ink(link.color, pal, "grey");
    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = link.width;
    ctx.lineCap = "round";
    const dash = dashArray(link.style, link.width);
    ctx.setLineDash(dash ? dash.split(" ").map(Number) : []);
    const head = Math.max(4, 9 - link.width) * link.width;
    const pullBack = (p: { x: number; y: number }, q: { x: number; y: number }, by: number) => {
      const len = Math.hypot(q.x - p.x, q.y - p.y) || 1;
      return { x: p.x + ((q.x - p.x) / len) * by, y: p.y + ((q.y - p.y) / len) * by };
    };
    const s = link.arrow === "both" ? pullBack(start, end, head * 0.6) : start;
    const e = link.arrow !== "none" ? pullBack(end, start, head * 0.6) : end;
    ctx.beginPath();
    ctx.moveTo(s.x, s.y);
    ctx.lineTo(e.x, e.y);
    ctx.stroke();
    ctx.setLineDash([]);
    if (link.arrow !== "none") arrowHead(ctx, end, start, head);
    if (link.arrow === "both") arrowHead(ctx, start, end, head);
    if (link.label) {
      const mid = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
      ctx.font = `500 11px ${FONT}`;
      const tw = ctx.measureText(link.label).width;
      roundRect(ctx, mid.x - tw / 2 - 6, mid.y - 9, tw + 12, 18, 4);
      ctx.fillStyle = pal.bg ?? pal.panel;
      ctx.fill();
      ctx.fillStyle = pal.text;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(link.label, mid.x, mid.y + 0.5);
    }
    ctx.restore();
  }
}

function drawFrames(ctx: CanvasRenderingContext2D, board: Moodboard, pal: Palette) {
  for (const f of board.frames) {
    const hue = FRAME_HEX[f.color ?? ""] ?? FRAME_HEX.slate;
    const { x, y } = f.position;
    const { width: w, height: h } = f.size;
    ctx.save();
    roundRect(ctx, x, y, w, h, 8);
    ctx.fillStyle = mix(hue, pal.bg ?? pal.panel, 0.07);
    ctx.fill();
    ctx.setLineDash([6, 5]);
    ctx.lineWidth = 2;
    ctx.strokeStyle = mix(hue, pal.bg ?? pal.panel, 0.6);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.font = `600 12px ${FONT}`;
    const title = f.title || "Group";
    const tw = Math.min(w - 4, ctx.measureText(title).width + 16);
    roundRect(ctx, x + 2, y + 2, tw, 24, 6);
    ctx.fillStyle = mix(hue, pal.bg ?? pal.panel, 0.22);
    ctx.fill();
    ctx.fillStyle = pal.text;
    ctx.textBaseline = "middle";
    ctx.fillText(title, x + 10, y + 14, tw - 14);
    ctx.restore();
  }
}

/** The board drawn on a new canvas. Remote media that can't be read shows as a placeholder. */
export async function renderMoodboard(board: Moodboard, opts: RenderOptions = {}): Promise<RenderedBoard> {
  const pal = PALETTES[opts.background ?? "light"];
  const padding = opts.padding ?? 48;
  const bounds = moodboardBounds(board) ?? { x: 0, y: 0, width: 640, height: 400 };
  const box = {
    x: bounds.x - padding,
    y: bounds.y - padding,
    width: bounds.width + padding * 2,
    height: bounds.height + padding * 2 + 18, // room for captions
  };
  let scale = opts.scale ?? 2;
  const maxSide = opts.maxSide ?? 8000;
  scale = Math.min(scale, maxSide / box.width, maxSide / box.height);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(box.width * scale));
  canvas.height = Math.max(1, Math.round(box.height * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("This browser can't draw the board.");
  if (pal.bg && !opts.drawingsOnly) {
    ctx.fillStyle = pal.bg;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  ctx.setTransform(scale, 0, 0, scale, -box.x * scale, -box.y * scale);

  const media = new Map<string, Drawable | null>();
  if (!opts.drawingsOnly) {
    await Promise.all(
      board.items.filter((it) => it.type === "image" || it.type === "video").map(async (it) => media.set(it.id, await loadMedia(it).catch(() => null)))
    );
    drawFrames(ctx, board, pal);
  }
  drawLinks(ctx, board, pal);
  type Layer = { z: number; draw: () => void };
  const layers: Layer[] = [];
  if (!opts.drawingsOnly) {
    for (const it of board.items) {
      const draw =
        it.type === "note"
          ? () => drawNote(ctx, it, pal)
          : it.type === "website"
          ? () => drawWebsite(ctx, it, pal)
          : () => drawMedia(ctx, it, media.get(it.id) ?? null, pal);
      layers.push({ z: it.z, draw });
    }
  }
  for (const s of board.strokes) {
    layers.push({
      z: s.z,
      draw: () => {
        const d = strokePathData(s.points, s.size, { highlight: s.highlight });
        if (!d) return;
        ctx.save();
        ctx.globalAlpha = s.highlight ? 0.4 : 1;
        ctx.fillStyle = ink(s.color, pal);
        ctx.fill(new Path2D(d));
        ctx.restore();
      },
    });
  }
  layers.sort((a, b) => a.z - b.z).forEach((l) => l.draw());
  return { canvas, origin: { x: box.x, y: box.y }, scale };
}

export function canvasToBlob(canvas: HTMLCanvasElement, type: "image/png" | "image/jpeg", quality = 0.92): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Couldn't encode the picture."))), type, quality)
  );
}

export async function blobBytes(blob: Blob): Promise<Uint8Array> {
  return new Uint8Array(await blob.arrayBuffer());
}
