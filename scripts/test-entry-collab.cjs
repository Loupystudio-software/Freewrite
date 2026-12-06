// Shared documents on the entry model: room upgrade from 1.0.0 and per-entry sync.
const path = require("path");
const fs = require("fs");
const assert = require("assert");

const core = require(path.join(__dirname, "../packages/core/dist/index.js"));
const { pathToFileURL } = require("url");
let Y; // the ES module build, the same instance packages/core uses
const {
  LegacyProjectSchema,
  initYDocFromProject,
  extractProjectFromYDoc,
  upgradeYDocToEntryModel,
  syncEntryToYDoc,
  removeEntryFromYDoc,
  syncLinkToYDoc,
  syncNoteToYDoc,
  removeNoteFromYDoc,
  syncFrameToYDoc,
  removeFrameFromYDoc,
  ProjectSchema,
  deserialize,
  validateProject,
} = core;

let passed = 0;
const tests = [];
function test(name, fn) {
  tests.push([name, fn]);
}
function run(name, fn) {
  fn();
  passed++;
  console.log("  ok -", name);
}

const legacy = LegacyProjectSchema.parse(JSON.parse(fs.readFileSync(path.join(__dirname, "../fixtures/example-project.json"), "utf8")));

/** A room written by a 1.0.0 client (typed nodes and connections). */
function legacyRoom() {
  const doc = new Y.Doc();
  doc.transact(() => {
    const p = doc.getMap("project");
    for (const k of ["id", "name", "description", "author", "createdAt", "updatedAt"]) p.set(k, legacy.project[k]);
    const meta = doc.getMap("metadata");
    meta.set("format", "freewrite");
    meta.set("schemaVersion", "1.0.0");
    meta.set("applicationVersion", "old");
    for (const a of legacy.actors) doc.getMap("actors").set(a.id, a);
    for (const v of legacy.variables) doc.getMap("variables").set(v.id, v);
    for (const conv of legacy.conversations) {
      const m = new Y.Map();
      for (const k of ["id", "externalId", "title", "description", "actorId", "conversantId", "startNodeId", "priority", "fields", "metadata"])
        m.set(k, conv[k] ?? null);
      const nodes = new Y.Map();
      for (const n of conv.nodes) nodes.set(n.id, n);
      m.set("nodes", nodes);
      const conns = new Y.Map();
      for (const c of conv.connections) conns.set(c.id, c);
      m.set("connections", conns);
      doc.getMap("conversations").set(conv.id, m);
    }
  });
  return doc;
}

function pair() {
  const a = new Y.Doc();
  const b = new Y.Doc();
  a.on("update", (u) => Y.applyUpdate(b, u));
  b.on("update", (u) => Y.applyUpdate(a, u));
  return [a, b];
}

test("a 1.0.0 room reads as entries before and after the upgrade", () => {
  const doc = legacyRoom();
  const before = extractProjectFromYDoc(doc);
  assert.strictEqual(before.schemaVersion, "2.0.0");
  assert.ok(before.conversations[0].entries.some((e) => e.kind === "start"));
  assert.strictEqual(upgradeYDocToEntryModel(doc), true);
  assert.strictEqual(upgradeYDocToEntryModel(doc), false);
  const after = extractProjectFromYDoc(doc);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(after.conversations)), JSON.parse(JSON.stringify(before.conversations)));
  assert.strictEqual(validateProject(after).errors.length, 0);
});

test("two clients upgrading the same room at once agree", () => {
  const base = Y.encodeStateAsUpdate(legacyRoom());
  const a = new Y.Doc();
  const b = new Y.Doc();
  Y.applyUpdate(a, base);
  Y.applyUpdate(b, base);
  upgradeYDocToEntryModel(a);
  upgradeYDocToEntryModel(b);
  Y.applyUpdate(a, Y.encodeStateAsUpdate(b));
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
  const pa = extractProjectFromYDoc(a);
  const pb = extractProjectFromYDoc(b);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(pa)), JSON.parse(JSON.stringify(pb)));
  const conv = pa.conversations[0];
  assert.strictEqual(conv.entries.filter((e) => e.kind === "start").length, 1);
  assert.strictEqual(validateProject(pa).errors.length, 0);
});

test("entries, links and notes sync one at a time", () => {
  const { project } = deserialize(JSON.stringify(legacy));
  const [a, b] = pair();
  initYDocFromProject(project, a);
  const conv = project.conversations[0];
  const start = conv.entries.find((e) => e.kind === "start");
  const entry = { ...conv.entries.find((e) => e.kind === "entry"), id: "11111111-1111-4111-8111-111111111111", dialogueText: "New line" };
  syncEntryToYDoc(a, conv.id, entry);
  syncLinkToYDoc(a, conv.id, {
    id: "22222222-2222-4222-8222-222222222222",
    sourceEntryId: start.id,
    destConversationId: null,
    destEntryId: entry.id,
    priority: "High",
    metadata: {},
  });
  const note = { id: "33333333-3333-4333-8333-333333333333", position: { x: 1, y: 2 }, text: "Team note", color: null };
  syncNoteToYDoc(a, conv.id, note);
  let seen = extractProjectFromYDoc(b).conversations[0];
  assert.strictEqual(seen.entries.find((e) => e.id === entry.id).dialogueText, "New line");
  assert.strictEqual(seen.links.find((l) => l.destEntryId === entry.id).priority, "High");
  assert.strictEqual(seen.notes[0].text, "Team note");
  removeEntryFromYDoc(b, conv.id, entry.id);
  removeNoteFromYDoc(b, conv.id, note.id);
  seen = extractProjectFromYDoc(a).conversations[0];
  assert.ok(!seen.entries.some((e) => e.id === entry.id));
  assert.strictEqual(seen.notes.length, 0);
});

test("node groups sync, also in rooms made before they existed", () => {
  const { project } = deserialize(JSON.stringify(legacy));
  const [a, b] = pair();
  initYDocFromProject(project, a);
  const conv = project.conversations[0];
  // A 2.0.0 room from before node groups: no "frames" map yet.
  a.transact(() => a.getMap("conversations").get(conv.id).delete("frames"));
  assert.deepStrictEqual(extractProjectFromYDoc(b).conversations[0].frames, []);
  const frame = {
    id: "33333333-3333-4333-8333-333333333333",
    title: "Shop talk",
    color: "teal",
    position: { x: -40, y: 10 },
    size: { width: 600, height: 300 },
  };
  syncFrameToYDoc(b, conv.id, frame);
  assert.deepStrictEqual(extractProjectFromYDoc(a).conversations[0].frames, [frame]);
  syncFrameToYDoc(a, conv.id, { ...frame, position: { x: 0, y: 0 } });
  assert.deepStrictEqual(extractProjectFromYDoc(b).conversations[0].frames[0].position, { x: 0, y: 0 });
  removeFrameFromYDoc(b, conv.id, frame.id);
  assert.strictEqual(extractProjectFromYDoc(a).conversations[0].frames.length, 0);
});

test("node groups are saved, and older 2.0.0 files load without them", () => {
  const { project } = deserialize(JSON.stringify(legacy));
  const conv = project.conversations[0];
  const frame = { id: "44444444-4444-4444-8444-444444444444", title: "Intro", color: null, position: { x: 0, y: 0 }, size: { width: 300, height: 200 } };
  const saved = JSON.parse(JSON.stringify({ ...project, conversations: [{ ...conv, frames: [frame] }] }));
  assert.deepStrictEqual(ProjectSchema.parse(saved).conversations[0].frames, [frame]);
  delete saved.conversations[0].frames;
  assert.deepStrictEqual(ProjectSchema.parse(saved).conversations[0].frames, []);
  assert.deepStrictEqual(deserialize(JSON.stringify(saved)).project.conversations[0].frames, []);
});

(async () => {
  Y = await import(pathToFileURL(path.join(__dirname, "../packages/core/node_modules/yjs/dist/yjs.mjs")).href);
  for (const [name, fn] of tests) run(name, fn);
  console.log(`\n${passed} shared document tests passed.`);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
