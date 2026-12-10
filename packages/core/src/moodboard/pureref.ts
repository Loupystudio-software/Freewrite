// PureRef scenes (.pur) for moodboards (#22).
//
// PureRef has no published format. This follows the reverse-engineered
// description of PureRef 1.10 / 1.11 files by FyorDev (PureRef-format, MIT):
// a 224-byte header, the image files back to back, then one record per item
// (Qt data stream: big-endian numbers, UTF-16BE strings), a folder path and
// a table pairing item ids with image byte ranges. An MD5 of everything after
// the checksum field sits in the header.
//
// PureRef only knows pictures and text, so notes become text items with a
// colored background, and the web app flattens strokes and links into one
// transparent picture (see apps/web features/moodboardFiles).

import { v4 as uuidv4 } from "uuid";
import type { Moodboard } from "../models/moodboard.js";
import { bytesToDataUrl, fileBaseName, nearestMoodboardColor, newMoodboard, sniffImageMime } from "./shared.js";

export interface PureRefImage {
  /** The picture file (PNG is what PureRef itself stores). */
  bytes: Uint8Array;
  /** Size of the picture in pixels. */
  pixelWidth: number;
  pixelHeight: number;
  /** Where it is drawn on the canvas: top left corner and size. */
  x: number;
  y: number;
  width: number;
  height: number;
  z: number;
  name: string;
}

export interface PureRefText {
  text: string;
  /** Top left corner on the canvas. */
  x: number;
  y: number;
  /** Text scale (1 = PureRef's default text size). */
  scale: number;
  z: number;
  /** [r, g, b, a], 0-255. */
  color: [number, number, number, number];
  background: [number, number, number, number];
}

export interface PureRefScene {
  images: PureRefImage[];
  texts: PureRefText[];
}

// --- MD5 (RFC 1321), for the header checksum --------------------------------------------

const MD5_S = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
const MD5_K = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32) >>> 0);

export function md5Hex(data: Uint8Array): string {
  const bitLen = data.length * 8;
  const padded = new Uint8Array((((data.length + 8) >> 6) + 1) * 64);
  padded.set(data);
  padded[data.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(padded.length - 8, bitLen >>> 0, true);
  view.setUint32(padded.length - 4, Math.floor(bitLen / 2 ** 32), true);
  let a0 = 0x67452301;
  let b0 = 0xefcdab89;
  let c0 = 0x98badcfe;
  let d0 = 0x10325476;
  const m = new Uint32Array(16);
  for (let off = 0; off < padded.length; off += 64) {
    for (let i = 0; i < 16; i++) m[i] = view.getUint32(off + i * 4, true);
    let a = a0;
    let b = b0;
    let c = c0;
    let d = d0;
    for (let i = 0; i < 64; i++) {
      let f: number;
      let g: number;
      if (i < 16) {
        f = (b & c) | (~b & d);
        g = i;
      } else if (i < 32) {
        f = (d & b) | (~d & c);
        g = (5 * i + 1) % 16;
      } else if (i < 48) {
        f = b ^ c ^ d;
        g = (3 * i + 5) % 16;
      } else {
        f = c ^ (b | ~d);
        g = (7 * i) % 16;
      }
      const tmp = d;
      d = c;
      c = b;
      const sum = (a + f + MD5_K[i] + m[g]) >>> 0;
      const s = MD5_S[(i >> 4) * 4 + (i % 4)];
      b = (b + ((sum << s) | (sum >>> (32 - s)))) >>> 0;
      a = tmp;
    }
    a0 = (a0 + a) >>> 0;
    b0 = (b0 + b) >>> 0;
    c0 = (c0 + c) >>> 0;
    d0 = (d0 + d) >>> 0;
  }
  let hex = "";
  for (const word of [a0, b0, c0, d0]) {
    for (let i = 0; i < 4; i++) hex += ((word >>> (i * 8)) & 255).toString(16).padStart(2, "0");
  }
  return hex;
}

// --- Writing -------------------------------------------------------------------------

class Writer {
  private buf = new Uint8Array(1 << 16);
  private view = new DataView(this.buf.buffer);
  length = 0;

  private grow(n: number) {
    if (this.length + n <= this.buf.length) return;
    let size = this.buf.length * 2;
    while (size < this.length + n) size *= 2;
    const next = new Uint8Array(size);
    next.set(this.buf.subarray(0, this.length));
    this.buf = next;
    this.view = new DataView(next.buffer);
  }
  bytes(b: Uint8Array) {
    this.grow(b.length);
    this.buf.set(b, this.length);
    this.length += b.length;
  }
  u8(v: number) {
    this.grow(1);
    this.view.setUint8(this.length, v & 255);
    this.length += 1;
  }
  u16(v: number) {
    this.grow(2);
    this.view.setUint16(this.length, v, false);
    this.length += 2;
  }
  u32(v: number) {
    this.grow(4);
    this.view.setUint32(this.length, v >>> 0, false);
    this.length += 4;
  }
  i64(v: number) {
    this.grow(8);
    this.view.setBigInt64(this.length, BigInt(Math.trunc(v)), false);
    this.length += 8;
  }
  f64(v: number) {
    this.grow(8);
    this.view.setFloat64(this.length, v, false);
    this.length += 8;
  }
  utf16(s: string) {
    for (let i = 0; i < s.length; i++) this.u16(s.charCodeAt(i));
  }
  /** Qt QString: byte length, then UTF-16BE. */
  qstring(s: string) {
    this.u32(s.length * 2);
    this.utf16(s);
  }
  setU64(at: number, v: number) {
    this.view.setBigUint64(at, BigInt(v), false);
  }
  setU32(at: number, v: number) {
    this.view.setUint32(at, v >>> 0, false);
  }
  setU16(at: number, v: number) {
    this.view.setUint16(at, v, false);
  }
  setF64(at: number, v: number) {
    this.view.setFloat64(at, v, false);
  }
  setI32(at: number, v: number) {
    this.view.setInt32(at, v, false);
  }
  setUtf16(at: number, s: string) {
    for (let i = 0; i < s.length; i++) this.view.setUint16(at + i * 2, s.charCodeAt(i), false);
  }
  result(): Uint8Array {
    return this.buf.slice(0, this.length);
  }
  slice(from: number): Uint8Array {
    return this.buf.subarray(from, this.length);
  }
}

/** Qt transform matrix: m11 m12 m13 m21 m22 m23 (m13/m23 unused). */
function writeMatrix(w: Writer, sx: number, sy: number) {
  w.f64(sx);
  w.f64(0);
  w.f64(0);
  w.f64(0);
  w.f64(sy);
  w.f64(0);
}

const to16 = (v: number) => Math.round(Math.max(0, Math.min(255, v)) * 257);

/** A PureRef 1.11 scene file. */
export function writePureRef(scene: PureRefScene): Uint8Array {
  const w = new Writer();
  w.bytes(new Uint8Array(224));
  const imageCount = scene.images.length;
  const total = imageCount + scene.texts.length;
  w.setU32(0, 8);
  w.setUtf16(4, "1.10"); // PureRef 1.11 still writes the 1.10 format.
  w.setU16(12, total);
  w.setU16(14, imageCount);
  w.setU32(24, 12);
  w.setU32(40, 64);
  w.setU32(108, total);

  // Canvas area and view.
  let minX = -1000;
  let minY = -1000;
  let maxX = 1000;
  let maxY = 1000;
  for (const r of [...scene.images, ...scene.texts.map((t) => ({ ...t, width: 200, height: 100 }))]) {
    minX = Math.min(minX, r.x);
    minY = Math.min(minY, r.y);
    maxX = Math.max(maxX, r.x + r.width);
    maxY = Math.max(maxY, r.y + r.height);
  }
  w.setF64(112, minX - 1000);
  w.setF64(120, minY - 1000);
  w.setF64(128, maxX + 1000);
  w.setF64(136, maxY + 1000);
  w.setF64(144, 1); // zoom x
  w.setF64(176, 1); // zoom y
  w.setF64(208, 1);
  w.setI32(216, Math.round((minX + maxX) / 2));
  w.setI32(220, Math.round((minY + maxY) / 2));

  // Pictures, back to back.
  const ranges: [number, number][] = [];
  for (const img of scene.images) {
    const start = w.length;
    w.bytes(img.bytes);
    ranges.push([start, w.length]);
  }

  // Picture items (ids 0..n-1), then text items.
  scene.images.forEach((img, id) => {
    const at = w.length;
    w.i64(0); // end address, filled in below
    w.u32(34);
    w.utf16("GraphicsImageItem");
    w.qstring(img.name || "picture"); // source
    w.qstring(img.name || "picture"); // name
    w.f64(1);
    const hw = img.pixelWidth / 2;
    const hh = img.pixelHeight / 2;
    writeMatrix(w, img.width / img.pixelWidth, img.height / img.pixelHeight);
    w.f64(img.x + img.width / 2);
    w.f64(img.y + img.height / 2);
    w.f64(1);
    w.u32(id);
    w.f64(img.z);
    writeMatrix(w, 1, 1); // before crop
    w.f64(-hw);
    w.f64(-hh);
    w.f64(1); // crop scale
    const xs = [-hw, hw, hw, -hw, -hw];
    const ys = [-hh, -hh, hh, hh, -hh];
    w.u32(5);
    for (let i = 0; i < 5; i++) {
      w.u32(i === 0 ? 0 : 1);
      w.f64(xs[i]);
      w.f64(ys[i]);
    }
    w.f64(0);
    w.u32(1);
    w.u8(0);
    w.i64(-1);
    w.u32(0); // children
    w.setU64(at, w.length);
  });
  scene.texts.forEach((t, i) => {
    const at = w.length;
    w.i64(0);
    w.u32(32);
    w.utf16("GraphicsTextItem");
    w.qstring(t.text);
    writeMatrix(w, t.scale, t.scale);
    w.f64(t.x);
    w.f64(t.y);
    w.f64(1);
    w.u32(imageCount + i);
    w.f64(t.z);
    w.u8(1); // RGB
    w.u16(to16(t.color[3]));
    w.u16(to16(t.color[0]));
    w.u16(to16(t.color[1]));
    w.u16(to16(t.color[2]));
    w.u16(0);
    w.u8(1);
    w.u16(to16(t.background[3]));
    w.u16(to16(t.background[0]));
    w.u16(to16(t.background[1]));
    w.u16(to16(t.background[2]));
    w.u16(0);
    w.u32(0); // children
    w.setU64(at, w.length);
  });

  w.qstring(""); // folder the scene was saved in
  w.setU64(16, w.length); // where the picture table starts
  scene.images.forEach((_, id) => {
    w.u32(id);
    w.i64(ranges[id][0]);
    w.i64(ranges[id][1]);
  });
  const out = w.result();
  const hash = md5Hex(out.subarray(108));
  const view = new DataView(out.buffer);
  for (let i = 0; i < hash.length; i++) view.setUint16(44 + i * 2, hash.charCodeAt(i), false);
  return out;
}

// --- Reading -------------------------------------------------------------------------

class Reader {
  view: DataView;
  pos = 0;
  constructor(public bytes: Uint8Array) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }
  need(n: number) {
    if (this.pos + n > this.bytes.length) throw new Error("This PureRef file is cut short or damaged.");
  }
  u8() {
    this.need(1);
    return this.view.getUint8(this.pos++);
  }
  u16() {
    this.need(2);
    const v = this.view.getUint16(this.pos, false);
    this.pos += 2;
    return v;
  }
  u32() {
    this.need(4);
    const v = this.view.getUint32(this.pos, false);
    this.pos += 4;
    return v;
  }
  i32() {
    this.need(4);
    const v = this.view.getInt32(this.pos, false);
    this.pos += 4;
    return v;
  }
  u64() {
    this.need(8);
    const v = Number(this.view.getBigUint64(this.pos, false));
    this.pos += 8;
    return v;
  }
  f64() {
    this.need(8);
    const v = this.view.getFloat64(this.pos, false);
    this.pos += 8;
    return v;
  }
  /** QString, or null for Qt's "null string" (length 0xffffffff). */
  qstring(): string | null {
    const len = this.u32();
    if (len === 0xffffffff) return null;
    this.need(len);
    let s = "";
    for (let i = 0; i + 1 < len; i += 2) s += String.fromCharCode(this.view.getUint16(this.pos + i, false));
    this.pos += len;
    return s;
  }
  peekU32(at = this.pos) {
    return at + 4 <= this.bytes.length ? this.view.getUint32(at, false) : -1;
  }
}

interface RawImageItem {
  id: number;
  name: string;
  /** Corners of the shown area, already on the canvas. */
  box: { x: number; y: number; width: number; height: number };
  z: number;
  rotated: boolean;
}

/** Reads a matrix and returns [m11, m12, m21, m22]. */
function readMatrix(r: Reader): [number, number, number, number] {
  const m11 = r.f64();
  const m12 = r.f64();
  r.f64();
  const m21 = r.f64();
  const m22 = r.f64();
  r.f64();
  return [m11, m12, m21, m22];
}

function readColor(r: Reader): [number, number, number, number] {
  const mode = r.u8();
  const a = r.u16() / 257;
  const c1 = r.u16();
  const c2 = r.u16();
  const c3 = r.u16();
  if (mode === 2) {
    // HSV (hue in 1/100 degrees, as Qt stores it).
    const h = ((c1 / 100) % 360) / 60;
    const s = c2 / 65535;
    const v = c3 / 65535;
    const k = (n: number) => (n + h) % 6;
    const f = (n: number) => v - v * s * Math.max(0, Math.min(k(n), 4 - k(n), 1));
    return [f(5) * 255, f(3) * 255, f(1) * 255, a];
  }
  return [c1 / 257, c2 / 257, c3 / 257, a];
}

/** Pictures and texts of a PureRef 1.x scene. */
export function readPureRef(bytes: Uint8Array): PureRefScene & { warnings: string[] } {
  const r = new Reader(bytes);
  const warnings = new Set<string>();
  if (bytes.length < 224 || r.peekU32(0) !== 8) {
    throw new Error("This isn't a PureRef 1.x scene. If it was saved by PureRef 2, save a copy in the 1.x format first.");
  }
  r.pos = 12;
  const totalItems = r.u16();
  r.u16();
  const tableAt = r.u64();
  if (tableAt > bytes.length || tableAt < 224) throw new Error("This PureRef file is damaged (bad table address).");

  // The header points past the items and the folder name, at a table of
  // (item id, start, end) for each picture item.
  r.pos = tableAt;
  const refs: { id: number; start: number; end: number }[] = [];
  while (r.pos + 20 <= bytes.length) {
    const id = r.u32();
    const start = r.u64();
    const end = r.u64();
    refs.push({ id, start, end });
  }
  let itemsAt = 224;
  for (const ref of refs) itemsAt = Math.max(itemsAt, ref.end);
  // Duplicated pictures leave 4-byte ids between the files; items start at the first item tag.
  while (itemsAt + 12 <= tableAt) {
    const tag = r.peekU32(itemsAt + 8);
    if (tag === 32 || tag === 34) break;
    itemsAt += 4;
  }

  const imageItems: RawImageItem[] = [];
  const texts: PureRefText[] = [];
  r.pos = itemsAt;

  const readItem = (parentOffset: { x: number; y: number }) => {
    const itemStart = r.pos;
    const end = r.u64();
    const tagLen = r.u32();
    r.pos += tagLen;
    if (end <= itemStart || end > tableAt) throw new Error("This PureRef file is damaged (bad item).");
    let children = 0;
    let origin = { x: 0, y: 0 };
    if (tagLen === 34) {
      // "Brute force loaded" pictures have a zero here and no name.
      const bruteForce = r.peekU32() === 0;
      if (bruteForce) r.pos += 4;
      const source = r.qstring();
      const name = bruteForce ? null : r.qstring();
      r.f64();
      const [m11, m12, m21, m22] = readMatrix(r);
      const x = r.f64() + parentOffset.x;
      const y = r.f64() + parentOffset.y;
      r.f64();
      const id = r.u32();
      const z = r.f64();
      readMatrix(r);
      r.f64();
      r.f64();
      r.f64();
      const count = r.u32();
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (let i = 0; i < count; i++) {
        r.u32();
        const px = r.f64();
        const py = r.f64();
        const qx = m11 * px + m21 * py + x;
        const qy = m12 * px + m22 * py + y;
        minX = Math.min(minX, qx);
        minY = Math.min(minY, qy);
        maxX = Math.max(maxX, qx);
        maxY = Math.max(maxY, qy);
      }
      r.f64();
      r.u32();
      r.u8();
      r.u64();
      children = r.u32();
      origin = { x, y };
      if (count) {
        imageItems.push({
          id,
          name: name || source || "",
          box: { x: minX, y: minY, width: maxX - minX, height: maxY - minY },
          z,
          rotated: Math.abs(m12) > 1e-6 || Math.abs(m21) > 1e-6 || m11 < 0 || m22 < 0,
        });
      }
    } else if (tagLen === 32) {
      const text = r.qstring() ?? "";
      const [m11, m12, , m22] = readMatrix(r);
      const x = r.f64() + parentOffset.x;
      const y = r.f64() + parentOffset.y;
      r.f64();
      r.u32();
      const z = r.f64();
      const color = readColor(r);
      r.u16();
      const background = readColor(r);
      r.u16();
      children = r.u32();
      origin = { x, y };
      if (Math.abs(m12) > 1e-6) warnings.add("Rotated items were imported straight.");
      texts.push({ text, x, y, z, scale: Math.max(Math.abs(m11), Math.abs(m22)) || 1, color, background });
    } else {
      throw new Error("This PureRef file has an item Freewrite can't read.");
    }
    r.pos = end;
    for (let i = 0; i < children; i++) readItem(origin);
  };
  for (let i = 0; i < totalItems && r.pos + 12 <= tableAt; i++) readItem({ x: 0, y: 0 });

  // Pair picture items with their files (a 4-byte entry points at another item's picture).
  const fileOf = new Map<number, Uint8Array>();
  const pending: { id: number; target: number }[] = [];
  for (const ref of refs) {
    const data = bytes.subarray(ref.start, ref.end);
    if (data.length === 4) {
      const target = new DataView(data.buffer, data.byteOffset, 4).getUint32(0, false);
      if (target !== 0xffffffff) pending.push({ id: ref.id, target });
    } else if (data.length) {
      fileOf.set(ref.id, data);
    }
  }
  for (const p of pending) {
    const f = fileOf.get(p.target);
    if (f) fileOf.set(p.id, f);
  }

  const images: PureRefImage[] = [];
  for (const it of imageItems) {
    const data = fileOf.get(it.id);
    if (!data) {
      warnings.add("Some pictures are linked to files outside the scene and were left out.");
      continue;
    }
    if (it.rotated) warnings.add("Rotated or flipped pictures were imported straight.");
    images.push({
      bytes: data,
      pixelWidth: 0,
      pixelHeight: 0,
      x: it.box.x,
      y: it.box.y,
      width: it.box.width,
      height: it.box.height,
      z: it.z,
      name: it.name,
    });
  }
  return { images, texts, warnings: [...warnings] };
}

/** A board from a PureRef scene: pictures stay pictures, texts become notes. */
export function importMoodboardFromPureRef(bytes: Uint8Array, fileName = "PureRef"): { board: Moodboard; warnings: string[] } {
  const scene = readPureRef(bytes);
  const board = newMoodboard(fileBaseName(fileName));
  const warnings = [...scene.warnings];
  const ordered = [
    ...scene.images.map((img) => ({ z: img.z, img })),
    ...scene.texts.map((t) => ({ z: t.z, t })),
  ].sort((a, b) => a.z - b.z);
  let z = 0;
  for (const entry of ordered) {
    if ("img" in entry && entry.img) {
      const img = entry.img;
      const mime = sniffImageMime(img.bytes);
      if (!mime) {
        warnings.push(`"${img.name || "A picture"}" is in a format Freewrite can't show.`);
        continue;
      }
      board.items.push({
        id: uuidv4(),
        type: "image",
        position: { x: Math.round(img.x), y: Math.round(img.y) },
        size: { width: Math.max(1, Math.round(img.width)), height: Math.max(1, Math.round(img.height)) },
        text: "",
        url: bytesToDataUrl(img.bytes, mime),
        color: null,
        z: z++,
      });
    } else if ("t" in entry && entry.t) {
      const t = entry.t;
      if (!t.text.trim()) continue;
      const lines = t.text.split("\n");
      const longest = Math.max(...lines.map((l) => l.length));
      const em = 13 * t.scale;
      const bg = t.background;
      const color = bg[3] > 60 ? nearestMoodboardColor(`#${bg.slice(0, 3).map((c) => Math.round(c).toString(16).padStart(2, "0")).join("")}`, "yellow") : "white";
      board.items.push({
        id: uuidv4(),
        type: "note",
        position: { x: Math.round(t.x), y: Math.round(t.y) },
        size: { width: Math.round(Math.min(800, Math.max(120, longest * em * 0.52 + 24))), height: Math.round(Math.max(48, lines.length * em * 1.45 + 24)) },
        text: t.text,
        url: "",
        color: color === "black" ? "grey" : color,
        z: z++,
      });
    }
  }
  return { board, warnings };
}
