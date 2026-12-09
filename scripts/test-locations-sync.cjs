// Location maps in shared rooms: elements sync one by one, so moving a pin
// doesn't resend the map picture, and old rooms (one plain object per
// location) still load.
// Run: pnpm test:locations (builds @freewrite/core first)
"use strict";

const assert = require("assert");
const path = require("path");
const { pathToFileURL } = require("url");

const core = require(path.join(__dirname, "../packages/core/dist/index.js"));
const { createEmptyProject, LocationSchema, LocationElementSchema, initYDocFromProject, extractProjectFromYDoc, syncLocationToYDoc, removeLocationFromYDoc } = core;

let Y;
const LOC = "11111111-1111-4111-8111-111111111111";
const PIN = "22222222-2222-4222-8222-222222222222";
const PIC = "33333333-3333-4333-8333-333333333333";
const ZONE = "44444444-4444-4444-8444-444444444444";
// A 2 MB "picture", the size of a typical uploaded map.
const BIG_URL = "data:image/png;base64," + "A".repeat(2 * 1024 * 1024);

function location() {
  return LocationSchema.parse({
    id: LOC,
    name: "Harbor",
    elements: [
      { id: PIC, type: "image", name: "Map", imageUrl: BIG_URL, zIndex: 0, opacity: 1 },
      { id: PIN, type: "spot", name: "Dock", x: 10, y: 20, zIndex: 1 },
    ],
  });
}

function pair(project) {
  const a = initYDocFromProject(project, new Y.Doc());
  const b = new Y.Doc();
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
  const sent = [];
  a.on("update", (u) => {
    sent.push(u.length);
    Y.applyUpdate(b, u);
  });
  b.on("update", (u) => Y.applyUpdate(a, u));
  return { a, b, sent };
}

const tests = [];
const test = (name, fn) => tests.push([name, fn]);

test("a location round-trips through a room", () => {
  const p = createEmptyProject("Maps");
  p.locations = [location()];
  const { b } = pair(p);
  const out = extractProjectFromYDoc(b).locations[0];
  assert.deepStrictEqual(out, p.locations[0]);
});

test("moving a pin sends the pin, not the map picture", () => {
  const p = createEmptyProject("Maps");
  const loc = location();
  p.locations = [loc];
  const { a, b, sent } = pair(p);
  const moved = { ...loc, elements: loc.elements.map((el) => (el.id === PIN ? { ...el, x: 99 } : el)) };
  syncLocationToYDoc(a, moved);
  assert.strictEqual(sent.length, 1);
  assert.ok(sent[0] < 1024, `update was ${sent[0]} bytes`);
  const out = extractProjectFromYDoc(b).locations[0];
  assert.strictEqual(out.elements.find((el) => el.id === PIN).x, 99);
  assert.strictEqual(out.elements.find((el) => el.id === PIC).imageUrl.length, BIG_URL.length);
  // Nothing changed: nothing sent.
  syncLocationToYDoc(a, moved);
  assert.strictEqual(sent.length, 1);
});

test("details, added, removed and reordered elements sync", () => {
  const p = createEmptyProject("Maps");
  const loc = location();
  p.locations = [loc];
  const { a, b } = pair(p);
  const zone = LocationElementSchema.parse({ id: ZONE, type: "zone_rect", name: "Market", zIndex: 2 });
  let next = { ...loc, name: "Ashfall/Harbor", elements: [...loc.elements, zone] };
  syncLocationToYDoc(a, next);
  let out = extractProjectFromYDoc(b).locations[0];
  assert.strictEqual(out.name, "Ashfall/Harbor");
  assert.deepStrictEqual(out.elements.map((el) => el.id), [PIC, PIN, ZONE]);
  next = { ...next, elements: [next.elements[2], next.elements[0]] };
  syncLocationToYDoc(a, next);
  out = extractProjectFromYDoc(b).locations[0];
  assert.deepStrictEqual(out.elements.map((el) => el.id), [ZONE, PIC]);
  removeLocationFromYDoc(a, LOC);
  assert.strictEqual(extractProjectFromYDoc(b).locations.length, 0);
});

test("two people moving different pins at once both keep their move", () => {
  const p = createEmptyProject("Maps");
  const loc = location();
  const zone = LocationElementSchema.parse({ id: ZONE, type: "zone_rect", name: "Market", zIndex: 2 });
  loc.elements.push(zone);
  p.locations = [loc];
  const a = initYDocFromProject(p, new Y.Doc());
  const b = new Y.Doc();
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
  const move = (id, x) => ({ ...loc, elements: loc.elements.map((el) => (el.id === id ? { ...el, x } : el)) });
  syncLocationToYDoc(a, move(PIN, 5));
  syncLocationToYDoc(b, move(ZONE, 7));
  Y.applyUpdate(a, Y.encodeStateAsUpdate(b));
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
  for (const doc of [a, b]) {
    const els = extractProjectFromYDoc(doc).locations[0].elements;
    assert.strictEqual(els.find((el) => el.id === PIN).x, 5);
    assert.strictEqual(els.find((el) => el.id === ZONE).x, 7);
  }
});

test("rooms saved before per-element sync still load, and upgrade on the next edit", () => {
  const loc = location();
  const doc = new Y.Doc();
  doc.getMap("locations").set(LOC, loc);
  assert.deepStrictEqual(extractProjectFromYDoc(doc).locations[0], loc);
  syncLocationToYDoc(doc, { ...loc, name: "Renamed" });
  assert.ok(doc.getMap("locations").get(LOC) instanceof Y.Map);
  const out = extractProjectFromYDoc(doc).locations[0];
  assert.strictEqual(out.name, "Renamed");
  assert.strictEqual(out.elements.length, 2);
});

(async () => {
  Y = await import(pathToFileURL(path.join(__dirname, "../packages/core/node_modules/yjs/dist/yjs.mjs")).href);
  let passed = 0;
  for (const [name, fn] of tests) {
    fn();
    passed++;
    console.log("  ok -", name);
  }
  console.log(`\n${passed} location sync tests passed.`);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
