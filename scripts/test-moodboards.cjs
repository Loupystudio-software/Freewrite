// Moodboards (#22) and the canvas pen (#15): the drawing helpers
// (apps/web/src/features/drawing/drawing.ts), the project model, saving, and
// per-item sync in shared rooms.
// Run: pnpm test:moodboards (builds @freewrite/core first)
"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const ts = require("typescript");
const { pathToFileURL } = require("url");

const core = require(path.join(__dirname, "../packages/core/dist/index.js"));
const {
  createEmptyProject,
  serialize,
  deserialize,
  ProjectSchema,
  MoodboardSchema,
  initYDocFromProject,
  extractProjectFromYDoc,
  syncMoodboardToYDoc,
  removeMoodboardFromYDoc,
  syncMoodboardPartsToYDoc,
  syncConversationToYDoc,
  moodboardColor,
  ConversationSchema,
} = core;

const CONV = "88888888-8888-4888-8888-888888888888";
function emptyProject(name) {
  const p = createEmptyProject(name);
  p.conversations = [ConversationSchema.parse({ id: CONV, title: "Dock meeting" })];
  return p;
}

const source = fs.readFileSync(path.join(__dirname, "../apps/web/src/features/drawing/drawing.ts"), "utf8");
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
});
const draw = { exports: {} };
new Function("module", "exports", outputText)(draw, draw.exports);
const { appendPoint, compactPoints, strokeBounds, hitsStroke, strokeAt, translatePoints, boxEdgePoint, dashArray, youTubeId, mediaKind, fitSize, videoSize, itemDisplaySize, boardFrameMembers, groupBoxAround } =
  draw.exports;

let Y;
let passed = 0;
const tests = [];
const test = (name, fn) => tests.push([name, fn]);

const BOARD = "11111111-1111-4111-8111-111111111111";
const NOTE = "22222222-2222-4222-8222-222222222222";
const PIC = "33333333-3333-4333-8333-333333333333";
const LINK = "44444444-4444-4444-8444-444444444444";
const STROKE = "55555555-5555-4555-8555-555555555555";
const STROKE2 = "66666666-6666-4666-8666-666666666666";

function board() {
  return MoodboardSchema.parse({
    id: BOARD,
    title: "Harbor",
    items: [
      { id: NOTE, type: "note", position: { x: 0, y: 0 }, size: { width: 200, height: 160 }, text: "**fog**", color: "yellow", z: 1 },
      { id: PIC, type: "image", position: { x: 400, y: 0 }, size: { width: 320, height: 180 }, url: "https://example.com/a.png", z: 2 },
    ],
    links: [{ id: LINK, sourceId: NOTE, targetId: PIC, color: "red", style: "dashed", arrow: "both", label: "inspires" }],
    strokes: [{ id: STROKE, points: [[0, 0, 0.5], [10, 10, 0.5]], color: "blue", size: 6, z: 3 }],
  });
}

function projectWithBoard() {
  const p = emptyProject("Moodboards");
  p.moodboards = [board()];
  p.conversations[0] = { ...p.conversations[0], moodboardId: BOARD };
  return p;
}

function pair() {
  const a = new Y.Doc();
  const b = new Y.Doc();
  a.on("update", (u) => Y.applyUpdate(b, u));
  b.on("update", (u) => Y.applyUpdate(a, u));
  return [a, b];
}

// --- Drawing helpers ---------------------------------------------------------

test("drops points closer than the minimum distance", () => {
  let pts = [[0, 0, 0.5]];
  pts = appendPoint(pts, [0.5, 0.5, 0.5], 1.5);
  assert.strictEqual(pts.length, 1);
  pts = appendPoint(pts, [3, 0, 0.5], 1.5);
  assert.strictEqual(pts.length, 2);
});

test("compacts coordinates and pressure", () => {
  assert.deepStrictEqual(compactPoints([[1.23456, 9.87654, 0.123456]]), [[1.2, 9.9, 0.12]]);
});

test("stroke bounds include half the pen width", () => {
  const b = strokeBounds([[10, 20, 0.5], [30, 60, 0.5]], 6);
  assert.deepStrictEqual(b, { x: 5, y: 15, width: 30, height: 50 });
});

test("hit-tests a point against a stroke, topmost first", () => {
  const line = [[0, 0, 0.5], [100, 0, 0.5]];
  assert.ok(hitsStroke(line, 4, 50, 3, 2));
  assert.ok(!hitsStroke(line, 4, 50, 10, 2));
  const a = { id: "a", points: line, size: 4 };
  const b = { id: "b", points: line, size: 4 };
  assert.strictEqual(strokeAt([a, b], 50, 0, 2).id, "b");
  assert.strictEqual(strokeAt([a, b], 50, 50, 2), null);
  // Highlighter strokes are wider.
  assert.ok(strokeAt([{ id: "h", points: line, size: 4, highlight: true }], 50, 6, 1));
});

test("moves a stroke", () => {
  assert.deepStrictEqual(translatePoints([[1, 2, 0.5]], 10, -2), [[11, 0, 0.5]]);
});

test("links leave items at their border, toward the other item", () => {
  const box = { x: 0, y: 0, width: 100, height: 50 };
  assert.deepStrictEqual(boxEdgePoint(box, { x: 300, y: 25 }), { x: 100, y: 25 });
  assert.deepStrictEqual(boxEdgePoint(box, { x: 50, y: -200 }), { x: 50, y: 0 });
  assert.strictEqual(dashArray("solid", 2), undefined);
  assert.strictEqual(dashArray("dashed", 2), "8 6");
});

test("recognizes pictures, videos and YouTube links", () => {
  assert.strictEqual(youTubeId("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=3"), "dQw4w9WgXcQ");
  assert.strictEqual(youTubeId("https://youtu.be/dQw4w9WgXcQ"), "dQw4w9WgXcQ");
  assert.strictEqual(mediaKind("https://youtu.be/dQw4w9WgXcQ"), "youtube");
  assert.strictEqual(mediaKind("https://cdn.example.com/a/b.JPG?x=1"), "image");
  assert.strictEqual(mediaKind("https://cdn.example.com/clip.webm"), "video");
  assert.strictEqual(mediaKind("data:image/png;base64,AAA"), "image");
  assert.strictEqual(mediaKind("javascript:alert(1)"), null);
  assert.strictEqual(mediaKind("https://example.com/page"), null);
});

test("fits media in a box, keeping its shape", () => {
  assert.deepStrictEqual(fitSize(1600, 900, 320), { width: 320, height: 180 });
  assert.deepStrictEqual(fitSize(100, 50, 320), { width: 100, height: 50 });
});

test("videos start at a readable size, in their own shape", () => {
  assert.deepStrictEqual(videoSize(), { width: 480, height: 270 });
  assert.deepStrictEqual(videoSize(640, 480), { width: 480, height: 360 });
  // Portrait videos stay about as big as a wide one.
  assert.deepStrictEqual(videoSize(1080, 1920), { width: 203, height: 360 });
  // Videos saved at 16x9 pixels by an early build are shown at the default size.
  assert.deepStrictEqual(itemDisplaySize("video", { width: 16, height: 9 }), { width: 480, height: 270 });
  assert.deepStrictEqual(itemDisplaySize("video", { width: 160, height: 90 }), { width: 160, height: 90 });
  assert.deepStrictEqual(itemDisplaySize("image", { width: 16, height: 9 }), { width: 16, height: 9 });
});

test("named colors resolve, unknown ones fall back", () => {
  assert.strictEqual(moodboardColor("red"), "#e03131");
  assert.strictEqual(moodboardColor("#123456"), "#123456");
  assert.strictEqual(moodboardColor("nope", "grey"), "#9fa8b2");
});

// --- Model and saving ------------------------------------------------------

test("projects saved before moodboards load with none", () => {
  const saved = JSON.parse(serialize(emptyProject("Old")));
  delete saved.moodboards;
  delete saved.conversations[0].moodboardId;
  const { project } = deserialize(JSON.stringify(saved));
  assert.deepStrictEqual(project.moodboards, []);
  assert.strictEqual(project.conversations[0].moodboardId, undefined);
});

test("moodboards and conversation backgrounds survive save and load", () => {
  const p = projectWithBoard();
  const { project } = deserialize(serialize(p));
  assert.deepStrictEqual(project.moodboards[0], board());
  assert.strictEqual(project.conversations[0].moodboardId, BOARD);
  assert.ok(ProjectSchema.safeParse(JSON.parse(serialize(p))).success);
});

test("link and stroke defaults", () => {
  const b = MoodboardSchema.parse({
    id: BOARD,
    title: "B",
    links: [{ id: LINK, sourceId: NOTE, targetId: PIC }],
    strokes: [{ id: STROKE, points: [[0, 0, 0.5]] }],
  });
  assert.deepStrictEqual(
    { color: b.links[0].color, style: b.links[0].style, arrow: b.links[0].arrow },
    { color: "grey", style: "solid", arrow: "end" }
  );
  assert.strictEqual(b.strokes[0].highlight, false);
});

// --- Shared rooms ------------------------------------------------------------

test("a room holds moodboards and conversation backgrounds", () => {
  const doc = initYDocFromProject(projectWithBoard(), new Y.Doc());
  const back = extractProjectFromYDoc(doc);
  const got = back.moodboards[0];
  assert.strictEqual(got.title, "Harbor");
  assert.deepStrictEqual(got.items.map((i) => i.id).sort(), [NOTE, PIC]);
  assert.strictEqual(got.links[0].label, "inspires");
  assert.strictEqual(got.strokes[0].id, STROKE);
  assert.strictEqual(back.conversations[0].moodboardId, BOARD);
});

test("two people drawing at once both keep their strokes", () => {
  const [a, b] = pair();
  initYDocFromProject(projectWithBoard(), a);
  const s1 = { id: STROKE2, points: [[5, 5, 0.5]], color: "red", size: 3, highlight: false, z: 4 };
  const s2 = { ...s1, id: "77777777-7777-4777-8777-777777777777", color: "green" };
  // Unlinked docs, so both writes are concurrent, then merged.
  const c = new Y.Doc();
  Y.applyUpdate(c, Y.encodeStateAsUpdate(a));
  syncMoodboardPartsToYDoc(a, BOARD, "strokes", [{ id: s1.id, value: s1 }]);
  syncMoodboardPartsToYDoc(c, BOARD, "strokes", [{ id: s2.id, value: s2 }]);
  Y.applyUpdate(a, Y.encodeStateAsUpdate(c));
  const strokes = extractProjectFromYDoc(b).moodboards[0].strokes.map((s) => s.id).sort();
  assert.deepStrictEqual(strokes, [STROKE, STROKE2, s2.id].sort());
});

test("erasing and moving items sync one by one", () => {
  const [a, b] = pair();
  initYDocFromProject(projectWithBoard(), a);
  syncMoodboardPartsToYDoc(a, BOARD, "strokes", [{ id: STROKE, value: null }]);
  const moved = { ...board().items[0], position: { x: 40, y: 40 } };
  syncMoodboardPartsToYDoc(a, BOARD, "items", [{ id: NOTE, value: moved }]);
  const got = extractProjectFromYDoc(b).moodboards[0];
  assert.strictEqual(got.strokes.length, 0);
  assert.deepStrictEqual(got.items.find((i) => i.id === NOTE).position, { x: 40, y: 40 });
});

test("renaming a board keeps what others drew on it", () => {
  const [a, b] = pair();
  initYDocFromProject(projectWithBoard(), a);
  // b draws, then a renames with its (older) copy of the board.
  syncMoodboardPartsToYDoc(b, BOARD, "strokes", [
    { id: STROKE2, value: { id: STROKE2, points: [[1, 1, 0.5]], color: "red", size: 3, highlight: false, z: 9 } },
  ]);
  syncMoodboardToYDoc(a, { ...board(), title: "Harbor at night" });
  const got = extractProjectFromYDoc(b).moodboards[0];
  assert.strictEqual(got.title, "Harbor at night");
  assert.strictEqual(got.strokes.length, 2);
});

test("new and deleted boards, and a conversation picking one", () => {
  const [a, b] = pair();
  const p = emptyProject("Rooms");
  initYDocFromProject(p, a);
  syncMoodboardToYDoc(a, board());
  assert.strictEqual(extractProjectFromYDoc(b).moodboards.length, 1);
  syncConversationToYDoc(a, { ...p.conversations[0], moodboardId: BOARD });
  assert.strictEqual(extractProjectFromYDoc(b).conversations[0].moodboardId, BOARD);
  removeMoodboardFromYDoc(a, BOARD);
  assert.strictEqual(extractProjectFromYDoc(b).moodboards.length, 0);
});

// --- Group boxes (#113) ------------------------------------------------------

const FRAME = "77777777-7777-4777-8777-777777777777";
const INNER = "99999999-9999-4999-8999-999999999999";

test("a group box holds what is centered inside it, and smaller groups", () => {
  const b = {
    ...board(),
    frames: [
      { id: FRAME, title: "Fog", color: null, position: { x: -40, y: -60 }, size: { width: 300, height: 260 } },
      { id: INNER, title: "Inner", color: null, position: { x: -20, y: -20 }, size: { width: 160, height: 90 } },
    ],
  };
  const m = boardFrameMembers(b, b.frames[0]);
  assert.deepStrictEqual(m.items, [NOTE]); // the picture at x 400 is outside
  assert.deepStrictEqual(m.strokes, [STROKE]);
  assert.deepStrictEqual(m.frames, [INNER]);
  assert.deepStrictEqual(boardFrameMembers(b, b.frames[1]).frames, []);
});

test("Ctrl+G wraps the selection with room for the title bar", () => {
  assert.strictEqual(groupBoxAround([]), null);
  assert.deepStrictEqual(groupBoxAround([{ x: 0, y: 0, width: 200, height: 160 }, { x: 400, y: 0, width: 320, height: 180 }]), {
    x: -30,
    y: -50,
    width: 780,
    height: 260,
  });
  assert.deepStrictEqual(groupBoxAround([{ x: 0, y: 0, width: 10, height: 10 }]), { x: -30, y: -50, width: 160, height: 90 });
});

test("website items load, and kinds from a newer Freewrite are dropped", () => {
  const b = MoodboardSchema.parse({
    id: BOARD,
    title: "Links",
    items: [
      { id: "11111111-1111-4111-8111-111111111111", type: "website", position: { x: 0, y: 0 }, size: { width: 640, height: 420 }, url: "https://example.com/" },
      { id: "22222222-2222-4222-8222-222222222222", type: "hologram", position: { x: 0, y: 0 }, size: { width: 10, height: 10 } },
    ],
  });
  assert.deepStrictEqual(b.items.map((i) => [i.type, i.url]), [["website", "https://example.com/"]]);
});
test("boards saved before groups load with none, and groups survive save and load", () => {
  assert.deepStrictEqual(MoodboardSchema.parse({ id: BOARD, title: "Old" }).frames, []);
  const p = projectWithBoard();
  p.moodboards[0].frames = [{ id: FRAME, title: "Fog", color: "teal", position: { x: 0, y: 0 }, size: { width: 300, height: 200 } }];
  const { project } = deserialize(serialize(p));
  assert.strictEqual(project.moodboards[0].frames[0].color, "teal");
});

test("groups sync one by one, also on boards shared before groups existed", () => {
  const [a, b] = pair();
  syncMoodboardToYDoc(a, board());
  // An older version shared this board: no frames map yet.
  a.getMap("moodboards").get(BOARD).delete("frames");
  assert.deepStrictEqual(extractProjectFromYDoc(b).moodboards[0].frames, []);
  const f = { id: FRAME, title: "Fog", color: null, position: { x: 0, y: 0 }, size: { width: 300, height: 200 } };
  syncMoodboardPartsToYDoc(b, BOARD, "frames", [{ id: FRAME, value: f }]);
  assert.strictEqual(extractProjectFromYDoc(a).moodboards[0].frames[0].title, "Fog");
  syncMoodboardPartsToYDoc(a, BOARD, "frames", [{ id: FRAME, value: { ...f, position: { x: 50, y: 0 } } }]);
  assert.strictEqual(extractProjectFromYDoc(b).moodboards[0].frames[0].position.x, 50);
  syncMoodboardPartsToYDoc(a, BOARD, "frames", [{ id: FRAME, value: null }]);
  assert.strictEqual(extractProjectFromYDoc(b).moodboards[0].frames.length, 0);
  assert.strictEqual(extractProjectFromYDoc(b).moodboards[0].items.length, 2);
});

// Board edits kept outside the open project: quick notes (#180).
const partsModule = { exports: {} };
new Function("module", "exports", "require", ts.transpileModule(
  fs.readFileSync(path.join(__dirname, "../apps/web/src/features/drawing/boardParts.ts"), "utf8"),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }
).outputText)(partsModule, partsModule.exports, require);
const { applyBoardChanges, boardOps, PendingBoardChanges } = partsModule.exports;

test("board ops patch, and remove an item with its links", () => {
  let b = board();
  const ops = boardOps((id) => (id === BOARD ? b : undefined), (_id, part, changes) => (b = applyBoardChanges(b, part, changes)));
  ops.patch(BOARD, "items", { [NOTE]: { text: "rain" }, [STROKE]: { text: "not an item" } });
  assert.strictEqual(b.items.find((i) => i.id === NOTE).text, "rain");
  assert.strictEqual(b.items.length, 2);
  ops.remove(BOARD, "items", [PIC]);
  assert.deepStrictEqual([b.items.length, b.links.length], [1, 0]);
});

test("pending changes keep what else was saved to the board", () => {
  const pending = new PendingBoardChanges();
  const note = board().items[0];
  pending.add("items", [{ id: NOTE, value: { ...note, text: "one" } }]);
  pending.add("items", [{ id: NOTE, value: { ...note, text: "two" } }]);
  assert.strictEqual(pending.size, 1);
  // Meanwhile the file got a second stroke.
  const file = board();
  file.strokes.push({ ...file.strokes[0], id: STROKE2 });
  const saved = pending.applyTo(file);
  assert.strictEqual(saved.items.find((i) => i.id === NOTE).text, "two");
  assert.strictEqual(saved.strokes.length, 2);
  assert.doesNotThrow(() => MoodboardSchema.parse(saved));
});

test("changes that failed to save go back under newer ones", () => {
  const pending = new PendingBoardChanges();
  const [note, pic] = board().items;
  pending.add("items", [{ id: NOTE, value: { ...note, text: "old" } }, { id: PIC, value: null }]);
  const failed = pending.take();
  assert.strictEqual(pending.size, 0);
  pending.add("items", [{ id: NOTE, value: { ...note, text: "new" } }]);
  pending.restore(failed);
  const saved = pending.applyTo(board());
  assert.deepStrictEqual(saved.items.map((i) => i.text), ["new"]);
  assert.strictEqual(saved.links.length, 0, "no link to the removed picture");
  assert.ok(pic);
});

(async () => {
  Y = await import(pathToFileURL(path.join(__dirname, "../packages/core/node_modules/yjs/dist/yjs.mjs")).href);
  for (const [name, fn] of tests) {
    fn();
    passed++;
    console.log("  ok -", name);
  }
  console.log(`\n${passed} moodboard tests passed.`);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
