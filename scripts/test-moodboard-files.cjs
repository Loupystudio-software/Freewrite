// Moodboard import/export formats (#22): tldraw (.tldr), PureRef (.pur), the
// PDF and ZIP writers and board naming, all from packages/core/src/moodboard.
// Run: pnpm test:moodboard-files (builds @freewrite/core first)
"use strict";

const assert = require("assert");
const crypto = require("crypto");
const path = require("path");

const core = require(path.join(__dirname, "../packages/core/dist/index.js"));
const {
  newMoodboard,
  exportMoodboardsToTldraw,
  importMoodboardsFromTldraw,
  tldrawIndexKey,
  tldrawRichTextToPlain,
  writePureRef,
  readPureRef,
  importMoodboardFromPureRef,
  md5Hex,
  writeImagePdf,
  writeZip,
  crc32,
  importedBoardTitles,
  moodboardFileName,
  markdownToPlainText,
  moodboardBounds,
  MoodboardSchema,
} = core;

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`  ok  ${name}`);
  } catch (err) {
    console.error(`FAIL  ${name}`);
    throw err;
  }
}

// 1x1 PNG
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64"
);
const PNG_URL = `data:image/png;base64,${PNG.toString("base64")}`;
let n = 0;
const id = () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;

function sampleBoard(title) {
  const b = newMoodboard(title);
  const note = { id: id(), type: "note", position: { x: 40, y: 60 }, size: { width: 240, height: 160 }, text: "# Okami\n- fox spirit\n- **brave**", url: "", color: "orange", z: 1 };
  const note2 = { id: id(), type: "note", position: { x: 420, y: 80 }, size: { width: 200, height: 200 }, text: "Mitsuki", url: "", color: "#4ba1f1", z: 2 };
  const pic = { id: id(), type: "image", position: { x: 60, y: 320 }, size: { width: 300, height: 200 }, text: "forest", url: PNG_URL, color: null, z: 3 };
  const yt = { id: id(), type: "video", position: { x: 420, y: 320 }, size: { width: 480, height: 270 }, text: "", url: "https://youtu.be/dQw4w9WgXcQ", color: null, z: 4 };
  const vid = { id: id(), type: "video", position: { x: 950, y: 320 }, size: { width: 320, height: 180 }, text: "loop", url: "https://example.com/loop.webm", color: null, z: 5 };
  const site = { id: id(), type: "website", position: { x: 1300, y: 40 }, size: { width: 520, height: 360 }, text: "wiki", url: "https://example.com/wiki/Okami", color: null, z: 8 };
  b.items.push(note, note2, pic, yt, vid, site);
  b.links.push({ id: id(), sourceId: note.id, targetId: note2.id, label: "friends", color: "red", style: "dashed", arrow: "both", width: 2.5 });
  b.links.push({ id: id(), sourceId: pic.id, targetId: yt.id, label: "", color: "grey", style: "dotted", arrow: "end", width: 4 });
  b.links.push({ id: id(), sourceId: note.id, targetId: site.id, label: "reference", color: "blue", style: "solid", arrow: "end", width: 2.5 });
  b.strokes.push({ id: id(), points: [[50, 600, 0.5], [80, 620, 0.5], [120, 610, 0.5]], color: "violet", size: 6, highlight: false, z: 6 });
  b.strokes.push({ id: id(), points: [[50, 700, 0.3], [200, 700, 0.7]], color: "yellow", size: 10, highlight: true, z: 7 });
  b.frames.push({ id: id(), title: "Cast", color: "rose", position: { x: 20, y: 20 }, size: { width: 640, height: 300 } });
  return MoodboardSchema.parse(b);
}

console.log("Naming");
test("multi-page documents become document/page boards", () => {
  assert.deepStrictEqual(importedBoardTitles("Moonlit", ["Cast", "Places"]), ["Moonlit/Cast", "Moonlit/Places"]);
  assert.deepStrictEqual(importedBoardTitles("Moonlit", ["Only page"]), ["Moonlit"]);
  assert.deepStrictEqual(importedBoardTitles("a/b", ["", "x", "x"]), ["a-b/Page 1", "a-b/x", "a-b/x (2)"]);
  assert.strictEqual(moodboardFileName("Characters/Okami: v2?", "png"), "Characters - Okami v2.png");
});
test("Markdown flattens to plain text", () => {
  assert.strictEqual(markdownToPlainText("## Okami\n- **brave**\n- [x] lantern\n[site](https://a.b)"), "Okami\n• brave\n☑ lantern\nsite");
});
test("bounds cover items, strokes and frame titles", () => {
  const b = sampleBoard("x");
  const box = moodboardBounds(b);
  assert.ok(box.x <= 20 && box.y <= -8 && box.x + box.width >= 1270);
  assert.strictEqual(moodboardBounds(newMoodboard("empty")), null);
});

console.log("tldraw");
test("index keys sort in order", () => {
  const keys = Array.from({ length: 4000 }, (_, i) => tldrawIndexKey(i));
  assert.strictEqual(keys[0], "a0");
  assert.strictEqual(keys[61], "az");
  assert.strictEqual(keys[62], "b00");
  for (let i = 1; i < keys.length; i++) assert.ok(keys[i - 1] < keys[i], `${keys[i - 1]} < ${keys[i]}`);
});
test("export writes one page per board, with assets, bindings and parented items", () => {
  const file = JSON.parse(exportMoodboardsToTldraw([sampleBoard("Characters/Okami"), sampleBoard("Places")], { documentName: "Moonlit" }));
  assert.strictEqual(file.tldrawFileFormatVersion, 1);
  assert.strictEqual(file.schema.schemaVersion, 2);
  const pages = file.records.filter((r) => r.typeName === "page");
  assert.deepStrictEqual(pages.map((p) => p.name), ["Characters/Okami", "Places"]);
  const shapes = file.records.filter((r) => r.typeName === "shape");
  const types = shapes.map((s) => s.type).sort();
  for (const t of ["arrow", "bookmark", "draw", "embed", "frame", "highlight", "image", "note", "video"]) assert.ok(types.includes(t), t);
  const bookmark = shapes.find((s) => s.type === "bookmark");
  assert.strictEqual(bookmark.props.url, "https://example.com/wiki/Okami", "websites become tldraw link cards");
  const frame = shapes.find((s) => s.type === "frame");
  const inFrame = shapes.filter((s) => s.parentId === frame.id);
  assert.ok(inFrame.some((s) => s.type === "note"), "notes inside the group box are its children");
  const note = inFrame.find((s) => s.type === "note");
  assert.deepStrictEqual([note.x, note.y], [20, 40], "child coordinates are relative to the frame");
  assert.strictEqual(file.records.filter((r) => r.typeName === "binding").length, 12);
  assert.strictEqual(file.records.filter((r) => r.typeName === "asset").length, 4);
  const draw = shapes.find((s) => s.type === "draw");
  assert.ok(Array.isArray(draw.props.segments[0].points), "strokes use the plain point format (draw v2)");
  assert.strictEqual(file.schema.sequences["com.tldraw.shape.draw"], 2);
});
test("round trip keeps items, links, strokes, frames and Markdown", () => {
  const src = sampleBoard("Characters/Okami");
  const { boards, warnings } = importMoodboardsFromTldraw(exportMoodboardsToTldraw([src, sampleBoard("Places")], { documentName: "Moonlit" }), "x.tldr");
  assert.deepStrictEqual(warnings, []);
  assert.deepStrictEqual(boards.map((b) => b.title), ["Moonlit/Characters/Okami", "Moonlit/Places"]);
  const b = MoodboardSchema.parse(boards[0]);
  assert.strictEqual(b.items.length, 6);
  const site = b.items.find((i) => i.type === "website");
  assert.deepStrictEqual([site.url, site.size, site.text, site.position], ["https://example.com/wiki/Okami", { width: 520, height: 360 }, "wiki", { x: 1300, y: 40 }]);
  const note = b.items.find((i) => i.text.startsWith("# Okami"));
  assert.deepStrictEqual([note.position, note.size, note.color], [{ x: 40, y: 60 }, { width: 240, height: 160 }, "orange"]);
  assert.strictEqual(b.items.find((i) => i.text === "Mitsuki").color, "light-blue", "hex colors map to the nearest palette color");
  assert.strictEqual(b.items.find((i) => i.type === "image").url, PNG_URL);
  assert.ok(b.items.find((i) => i.type === "video" && /dQw4w9WgXcQ/.test(i.url)));
  assert.ok(b.items.find((i) => i.type === "video" && i.url === "https://example.com/loop.webm"));
  const link = b.links.find((l) => l.label === "friends");
  assert.deepStrictEqual([link.style, link.arrow, link.color, link.width], ["dashed", "both", "red", 2.5]);
  const toSite = b.links.find((l) => l.label === "reference");
  assert.deepStrictEqual([toSite.sourceId, toSite.targetId, toSite.style, toSite.arrow, toSite.color], [note.id, site.id, "solid", "end", "blue"], "links to websites survive (#174)");
  assert.deepStrictEqual(b.strokes.map((s) => [s.highlight, s.color, s.size, s.points.length]), [[true, "yellow", 10, 2], [false, "violet", 6, 3]]);
  assert.deepStrictEqual(b.strokes[0].points, [[50, 700, 0.3], [200, 700, 0.7]]);
  assert.deepStrictEqual([b.frames[0].title, b.frames[0].color, b.frames[0].position], ["Cast", "rose", { x: 20, y: 20 }]);
});
test("reads tldraw's own compressed draw paths, rich text and rotation", () => {
  // Delta path as tldraw 4+ writes it: Float32 first point, Float16 deltas.
  const buf = Buffer.alloc(12 + 6);
  buf.writeFloatLE(10, 0);
  buf.writeFloatLE(20, 4);
  buf.writeFloatLE(0.5, 8);
  buf.writeUInt16LE(0x4900, 12); // +10
  buf.writeUInt16LE(0x4500, 14); // +5
  buf.writeUInt16LE(0, 16);
  const json = JSON.stringify({
    tldrawFileFormatVersion: 1,
    schema: { schemaVersion: 2, sequences: {} },
    records: [
      { id: "document:document", typeName: "document", name: "", gridSize: 10, meta: {} },
      { id: "page:p", typeName: "page", name: "Page 1", index: "a1", meta: {} },
      { id: "shape:g", typeName: "shape", type: "group", parentId: "page:p", index: "a1", x: 100, y: 100, rotation: 0, props: {} },
      { id: "shape:d", typeName: "shape", type: "draw", parentId: "shape:g", index: "a1", x: 1, y: 2, rotation: 0, props: { color: "light-red", size: "xl", isPen: false, scaleX: 2, scaleY: 1, segments: [{ type: "free", path: buf.toString("base64") }] } },
      { id: "shape:t", typeName: "shape", type: "text", parentId: "page:p", index: "a2", x: 5, y: 5, rotation: 0.5, props: { w: 100, scale: 1, color: "blue", richText: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Friday" }] }, { type: "bulletList", content: [{ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "night market" }] }] }] }] } } },
      { id: "shape:x", typeName: "shape", type: "sparkles", parentId: "page:p", index: "a3", x: 0, y: 0, rotation: 0, props: {} },
    ],
  });
  const { boards, warnings } = importMoodboardsFromTldraw(json, "Meow.tldr");
  assert.deepStrictEqual(boards.map((b) => b.title), ["Meow"]);
  const s = boards[0].strokes[0];
  assert.deepStrictEqual(s.points, [[121, 122, 0.5], [141, 127, 0.5]]);
  assert.deepStrictEqual([s.color, s.size], ["red", 18]);
  assert.strictEqual(boards[0].items[0].text, "Friday\n- night market");
  assert.ok(warnings.some((w) => /sparkles/.test(w)));
  assert.ok(warnings.some((w) => /Rotated/.test(w)));
});
test("tldraw link cards and page embeds become website items", () => {
  const json = JSON.stringify({
    tldrawFileFormatVersion: 1,
    schema: { schemaVersion: 2, sequences: {} },
    records: [
      { id: "document:document", typeName: "document", name: "", gridSize: 10, meta: {} },
      { id: "page:p", typeName: "page", name: "Page 1", index: "a1", meta: {} },
      { id: "shape:b", typeName: "shape", type: "bookmark", parentId: "page:p", index: "a1", x: 10, y: 20, rotation: 0, meta: {}, props: { w: 300, h: 320, assetId: null, url: "https://example.org/" } },
      { id: "shape:e", typeName: "shape", type: "embed", parentId: "page:p", index: "a2", x: 400, y: 20, rotation: 0, meta: {}, props: { w: 720, h: 500, url: "https://codepen.io/team/codepen/embed/PNaGbb" } },
      { id: "shape:j", typeName: "shape", type: "bookmark", parentId: "page:p", index: "a3", x: 0, y: 0, rotation: 0, meta: {}, props: { w: 300, h: 320, url: "javascript:alert(1)" } },
    ],
  });
  const { boards } = importMoodboardsFromTldraw(json, "Links.tldr");
  const items = MoodboardSchema.parse(boards[0]).items;
  assert.deepStrictEqual(items.map((i) => [i.type, i.url]), [["website", "https://example.org/"], ["website", "https://codepen.io/team/codepen/embed/PNaGbb"]]);
  assert.deepStrictEqual(items[0].size, { width: 640, height: 420 }, "plain link cards get the default page size");
  assert.deepStrictEqual(items[1].size, { width: 720, height: 500 });
});
test("rich text to plain text", () => {
  assert.strictEqual(tldrawRichTextToPlain({ type: "doc", content: [{ type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Meow" }] }, { type: "paragraph" }, { type: "paragraph", content: [{ type: "text", text: "a" }, { type: "hardBreak" }, { type: "text", text: "b" }] }] }), "## Meow\n\na\nb");
});
test("tldraw 1 files and junk are refused with a clear message", () => {
  assert.throws(() => importMoodboardsFromTldraw('{"document":{"version":15}}'), /tldraw 1/);
  assert.throws(() => importMoodboardsFromTldraw("not json"), /isn't a tldraw file/);
});

console.log("PureRef");
test("md5 matches Node's", () => {
  for (const len of [0, 1, 55, 56, 64, 1000]) {
    const data = crypto.randomBytes(len);
    assert.strictEqual(md5Hex(new Uint8Array(data)), crypto.createHash("md5").update(data).digest("hex"));
  }
});
test("write then read keeps pictures and texts", () => {
  const bytes = writePureRef({
    images: [
      { bytes: new Uint8Array(PNG), pixelWidth: 1, pixelHeight: 1, x: 10, y: 20, width: 300, height: 200, z: 1, name: "forest" },
      { bytes: new Uint8Array(PNG), pixelWidth: 1, pixelHeight: 1, x: -400, y: 20, width: 100, height: 50, z: 2, name: "b" },
    ],
    texts: [{ text: "Okami\nfox", x: 5, y: 300, scale: 1.5, z: 3, color: [29, 29, 29, 255], background: [241, 172, 75, 230] }],
  });
  // Header: Qt string "1.10", counts, table address, checksum.
  const view = new DataView(bytes.buffer);
  assert.strictEqual(view.getUint32(0), 8);
  assert.strictEqual(Buffer.from(bytes.subarray(4, 12)).swap16().toString("utf16le"), "1.10");
  assert.deepStrictEqual([view.getUint16(12), view.getUint16(14)], [3, 2]);
  const hash = Buffer.from(bytes.subarray(44, 108)).swap16().toString("utf16le");
  assert.strictEqual(hash, crypto.createHash("md5").update(bytes.subarray(108)).digest("hex"));
  const scene = readPureRef(bytes);
  assert.deepStrictEqual(scene.images.map((i) => [i.x, i.y, i.width, i.height, i.name, i.bytes.length]), [[10, 20, 300, 200, "forest", PNG.length], [-400, 20, 100, 50, "b", PNG.length]]);
  assert.strictEqual(scene.texts[0].text, "Okami\nfox");
  assert.strictEqual(scene.texts[0].scale, 1.5);
  assert.deepStrictEqual(scene.texts[0].background.map(Math.round), [241, 172, 75, 230]);
});
test("a scene imports as one board named after the file", () => {
  const bytes = writePureRef({
    images: [{ bytes: new Uint8Array(PNG), pixelWidth: 1, pixelHeight: 1, x: 0, y: 0, width: 64, height: 64, z: 1, name: "p" }],
    texts: [{ text: "Project Afro", x: 0, y: 80, scale: 1, z: 2, color: [0, 0, 0, 255], background: [241, 172, 75, 255] }],
  });
  const { board } = importMoodboardFromPureRef(bytes, "refs/Afro.pur");
  assert.strictEqual(board.title, "Afro");
  assert.deepStrictEqual(board.items.map((i) => i.type), ["image", "note"]);
  assert.ok(board.items[0].url.startsWith("data:image/png;base64,"));
  assert.strictEqual(board.items[1].color, "yellow");
  MoodboardSchema.parse(board);
});
test("damaged files are refused", () => {
  assert.throws(() => readPureRef(new Uint8Array(100)), /PureRef 1\.x/);
  const bytes = writePureRef({ images: [], texts: [] });
  const cut = bytes.slice(0, 230);
  new DataView(cut.buffer).setBigUint64(16, 999999n);
  assert.throws(() => readPureRef(cut), /damaged/);
});

console.log("PDF and ZIP");
test("PDF xref offsets point at their objects, labels name the pages", () => {
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
  const pdf = Buffer.from(writeImagePdf([{ jpeg, pixelWidth: 1, pixelHeight: 1, width: 100, height: 50, label: "Characters/Okami" }, { jpeg, pixelWidth: 1, pixelHeight: 1, width: 10, height: 10, label: "Places" }], "Moonlit"));
  const text = pdf.toString("latin1");
  const startxref = Number(/startxref\n(\d+)/.exec(text)[1]);
  assert.ok(text.slice(startxref).startsWith("xref"));
  const offsets = [...text.slice(startxref).matchAll(/(\d{10}) 00000 n/g)].map((m) => Number(m[1]));
  offsets.forEach((o, i) => assert.ok(text.slice(o).startsWith(`${i + 1} 0 obj`), `object ${i + 1}`));
  assert.ok(text.includes("/Count 2"));
  assert.ok(text.includes("/PageLabels"));
  assert.ok(text.includes("/MediaBox [0 0 100.00 50.00]"));
});
test("ZIP entries carry their CRC and data", () => {
  const a = new TextEncoder().encode("hello");
  const zip = Buffer.from(writeZip([{ name: "Okami.png", data: a }, { name: "Okami.png", data: a }]));
  assert.strictEqual(zip.readUInt32LE(0), 0x04034b50);
  assert.strictEqual(zip.readUInt32LE(14), crc32(a));
  assert.strictEqual(crc32(new TextEncoder().encode("123456789")), 0xcbf43926);
  const end = zip.length - 22;
  assert.strictEqual(zip.readUInt32LE(end), 0x06054b50);
  assert.strictEqual(zip.readUInt16LE(end + 10), 2);
  assert.ok(zip.includes(Buffer.from("Okami (2).png")), "duplicate names get a number");
});

console.log(`\n${passed} moodboard file tests passed.`);
