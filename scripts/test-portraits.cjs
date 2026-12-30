// Actor pictures, matching them to files (#189), and portraits in the simulator.
const path = require("path");
const assert = require("assert");
// The same Yjs copy as core: a second one breaks its type checks.
const Y = require(path.join(__dirname, "../packages/core/node_modules/yjs/dist/yjs.mjs"));
const core = require(path.join(__dirname, "../packages/core/dist/index.js"));

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log("  ok -", name);
}

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const now = new Date().toISOString();
const actor = (extra = {}) => core.ActorSchema.parse({ id: id(2), name: "Mitsuki", ...extra });
const guid = (c) => c.repeat(32);
const find = (paths, ref, kind = "image") =>
  core.findAssetFile(core.indexAssetFiles(paths.map((p) => (typeof p === "string" ? { path: p } : p))), typeof ref === "string" ? { name: ref } : ref, kind)?.path ?? null;

console.log("=== Portraits ===");

test("files match by name, without case, extension or folder", () => {
  assert.strictEqual(find(["Art/hero.PNG"], "Assets/Portraits/Hero.png"), "Art/hero.PNG");
  assert.strictEqual(find(["a/b/hero.webp"], "Hero"), "a/b/hero.webp");
  assert.strictEqual(find(["hero.png"], "Assets\\Art\\Hero.psd"), "hero.png");
  assert.strictEqual(find(["hero.psd", "hero.mp3"], "hero"), null);
  assert.strictEqual(find(["hero_sad.png"], "hero"), null);
  assert.strictEqual(find(["hero.png", "hero.mp3"], "hero", "audio"), "hero.mp3");
  assert.strictEqual(find(["Dr. Friday.png"], "Dr. Friday"), "Dr. Friday.png");
  assert.strictEqual(find(["hero.png"], ""), null);
  assert.strictEqual(find(["hero.png"], "https://example.com/hero.png"), null);
});

test("the closest folder, then the extension, then the top of the tree wins", () => {
  const files = ["Old/hero.png", "Meow/Portraits/hero.png", "Friday/Portraits/hero.png"];
  assert.strictEqual(find(files, "Assets/Friday/Portraits/hero.png"), "Friday/Portraits/hero.png");
  assert.strictEqual(find(["hero.jpg", "hero.png"], "Assets/hero.png"), "hero.png");
  assert.strictEqual(find(["x/y/hero.png", "x/hero.png"], "hero"), "x/hero.png");
});

test("Unity GUIDs come from .meta files and win over names", () => {
  assert.strictEqual(core.readMetaGuid(`fileFormatVersion: 2\r\nguid: ${guid("a")}\r\nTextureImporter:`), guid("a"));
  assert.strictEqual(core.readMetaGuid("nothing"), null);
  const files = [{ path: "x.png", guid: guid("a") }, "hero.png"];
  assert.strictEqual(find(files, { name: "hero", guid: guid("a") }), "x.png");
  assert.strictEqual(find(files, { name: "hero", guid: guid("b") }), "hero.png");
});

test("pictures are numbered like [pic=N]", () => {
  const names = (a) => core.actorPictures(a).map((p) => p.name);
  assert.deepStrictEqual(names(actor()), []);
  assert.deepStrictEqual(names(actor({ portrait: "a", pictures: ["b", "c"] })), ["a", "b", "c"]);
  assert.deepStrictEqual(names(actor({ portrait: "a", pictures: ["a", "b"] })), ["a", "b"]);
  assert.deepStrictEqual(names(actor({ pictures: ["a", "b"] })), ["a", "b"]);
  const unity = actor({
    metadata: { ds4u: { extra: { portrait: { fileID: "0" }, spritePortrait: { fileID: "1", guid: guid("a") }, alternatePortraits: [{ guid: guid("b") }], spritePortraits: [] } } },
  });
  assert.deepStrictEqual(core.actorPictures(unity).map((p) => p.guid), [guid("a"), guid("b")]);
});

test("portraits of a real .asset file are found by GUID", () => {
  const raw = require("fs").readFileSync(path.join(__dirname, "../fixtures/ds4u-database.asset"), "utf8");
  const { project } = core.importEntryProjectFromDS4UAsset(raw);
  const rhea = project.actors.find((a) => a.name === "Captain Rhea");
  assert.deepStrictEqual(core.actorPictures(rhea), [{ number: 1, name: "", guid: "e63e2479a8b2dc54ea311a230ce6c979" }]);
  assert.deepStrictEqual(project.actors.filter((a) => a !== rhea).flatMap(core.actorPictures), []);
});

test("renaming, adding and removing pictures", () => {
  const apply = (a, n, name) => ({ ...a, ...core.renameActorPicture(a, n, name) });
  const names = (a) => core.actorPictures(a).map((p) => p.name);
  let a = apply(actor(), 1, "a");
  assert.strictEqual(a.portrait, "a");
  a = apply(apply(a, 2, "b"), 3, "c");
  assert.deepStrictEqual(names(a), ["a", "b", "c"]);
  assert.deepStrictEqual(names(apply(a, 2, "B")), ["a", "B", "c"]);
  assert.deepStrictEqual(names(apply(a, 2, "")), ["a", "c"]);
  assert.deepStrictEqual(names(apply(a, 1, "")), ["b", "c"]);
  assert.deepStrictEqual(names(apply(actor({ pictures: ["a", "b"] }), 1, "z")), ["z", "b"]);
});

test("stored pictures no actor uses are dropped", () => {
  const file = { name: "a.png", url: "data:," };
  const files = { "assets/a.png": file, "b.png": file, [`guid:${guid("a")}`]: file };
  const used = actor({ portrait: "Assets/A.png", metadata: { ds4u: { extra: { portrait: { guid: guid("a") } } } } });
  assert.deepStrictEqual(Object.keys(core.pruneUnusedPictures(files, [used])), ["assets/a.png", `guid:${guid("a")}`]);
  const kept = { "assets/a.png": file };
  assert.strictEqual(core.pruneUnusedPictures(kept, [used]), kept);
});

const NPC = id(2);
const PC = id(3);
function play(lines, mitsuki = { portrait: "Art/base.png", pictures: ["Art/sad.png", "Art/angry.png"] }) {
  const entries = [{ id: id(100), kind: "start", position: { x: 0, y: 0 } }];
  const links = [];
  lines.forEach((l, i) => {
    entries.push({ id: id(101 + i), kind: "entry", actorId: NPC, dialogueText: "Hi", position: { x: 0, y: 0 }, ...l });
    links.push({ id: id(500 + i), sourceEntryId: id(100 + i), destEntryId: id(101 + i) });
  });
  const p = core.EntryProjectSchema.parse({
    format: "freewrite",
    schemaVersion: "2.0.0",
    project: { id: id(1), name: "P", createdAt: now, updatedAt: now },
    actors: [actor(mitsuki), { id: PC, name: "Okami", isPlayer: true, portrait: "okami" }],
    variables: [{ id: id(10), name: "Mood", type: "number", initialValue: 3 }],
    metadata: { applicationVersion: "test" },
    conversations: [{ id: id(900), title: "C", actorId: PC, conversantId: NPC, entries, links }],
  });
  const run = () => {
    const e = new core.EntrySimulationEngine(p, id(900));
    let s = e.start();
    while (s.status === "running" || s.status === "waiting_for_choice")
      s = s.status === "running" ? e.next() : e.choose(s.availableChoices[0].targetNodeId);
    return s.history.filter((h) => h.portrait !== undefined).map((h) => h.portrait && h.portrait.name);
  };
  const first = run();
  assert.deepStrictEqual(run(), first, "a restart plays the same portraits");
  return first;
}

test("[pic=N] changes one line, whoever is numbered wrong keeps the portrait", () => {
  assert.deepStrictEqual(play([{}, { dialogueText: "[pic=2]Oh" }, {}, { dialogueText: "[pic=9]Oh" }, { dialogueText: "[pic=[var=Mood]]Grr" }]), [
    "Art/base.png",
    "Art/sad.png",
    "Art/base.png",
    "Art/base.png",
    "Art/angry.png",
  ]);
});

test("[pica=N] uses the conversation actor's pictures; [picc=N] is the listener's", () => {
  assert.deepStrictEqual(play([{ dialogueText: "[pica=1]x" }, { dialogueText: "[picc=2]x" }, { dialogueText: "[pica=1][pic=3]x" }]), [
    "okami",
    "Art/base.png",
    "Art/angry.png",
  ]);
});

test("SetPortrait() lasts until changed, also from silent entries and other speakers", () => {
  const got = play([
    { sequence: "SetPortrait(Mitsuki, pic=2)" },
    {},
    { dialogueText: "[pic=3]x" },
    { actorId: PC, sequence: "setportrait(Mitsuki, angry)@2" },
    {},
    { dialogueText: "", sequence: "AudioWait(a); SetPortrait(Mitsuki, Smug)" },
    {},
    { sequence: "SetPortrait(Nobody, pic=2); SetPortrait(Mitsuki, default)" },
  ]);
  assert.deepStrictEqual(got, ["Art/sad.png", "Art/sad.png", "Art/angry.png", "okami", "Art/angry.png", "Smug", "Art/base.png"]);
});

test("SetPortrait() takes a variable, and scripts share Current_Portrait with it", () => {
  assert.deepStrictEqual(
    play([
      { sequence: "SetPortrait(Mitsuki, pic=Mood)" },
      { script: 'Actor["Mitsuki"].Current_Portrait = "pic=2"' },
      { sequence: "SetPortrait(Mitsuki, pic=Nothing)" },
      { sequence: "SetPortrait(Mitsuki, Portraits/Angry)" },
      { script: 'Actor["Mitsuki"].Current_Portrait = nil' },
    ]),
    ["Art/angry.png", "Art/sad.png", "Art/base.png", "Art/angry.png", "Art/base.png"]
  );
});

test("actors without pictures have no portrait", () => {
  assert.deepStrictEqual(play([{ dialogueText: "[pic=1]x" }], {}), [null]);
});

test("stored pictures sync between collaborators, and only when they change", () => {
  const p = core.createEmptyProject("P");
  p.pictureFiles = { "a.png": { name: "a.png", url: "data:a" } };
  const doc = core.initYDocFromProject(p);
  assert.deepStrictEqual(core.extractProjectFromYDoc(doc).pictureFiles, p.pictureFiles);
  let updates = 0;
  doc.on("update", () => updates++);
  core.syncPictureFilesToYDoc(doc, { ...p.pictureFiles });
  assert.strictEqual(updates, 0);
  const other = new Y.Doc();
  core.syncPictureFilesToYDoc(doc, { "b.png": { name: "b.png", url: "data:b" } });
  Y.applyUpdate(other, Y.encodeStateAsUpdate(doc));
  assert.deepStrictEqual(Object.keys(core.extractProjectFromYDoc(other).pictureFiles), ["b.png"]);
});

test("two people editing different actors at the same moment both keep their change", () => {
  const p = core.createEmptyProject("P");
  p.actors = [actor(), actor({ id: PC, name: "Okami" })];
  const a = core.initYDocFromProject(p);
  const b = new Y.Doc();
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
  const edit = (doc, id, name) => {
    const mine = core.extractProjectFromYDoc(doc);
    const actors = mine.actors.map((x) => (x.id === id ? { ...x, portrait: name } : x));
    core.syncProjectGlobalsToYDoc(doc, { ...mine, actors });
    core.syncPictureFilesToYDoc(doc, { ...mine.pictureFiles, [name]: { name, url: `data:${name}` } });
  };
  edit(a, NPC, "a.png");
  edit(b, PC, "b.png");
  const [fromA, fromB] = [Y.encodeStateAsUpdate(a), Y.encodeStateAsUpdate(b)];
  Y.applyUpdate(a, fromB);
  Y.applyUpdate(b, fromA);
  for (const doc of [a, b]) {
    const got = core.extractProjectFromYDoc(doc);
    assert.deepStrictEqual(got.actors.map((x) => x.portrait), ["a.png", "b.png"]);
    assert.deepStrictEqual(Object.keys(got.pictureFiles).sort(), ["a.png", "b.png"]);
  }
  // Deleting still works.
  core.syncProjectGlobalsToYDoc(a, { ...core.extractProjectFromYDoc(a), actors: [p.actors[0]] });
  assert.strictEqual(core.extractProjectFromYDoc(a).actors.length, 1);
});

console.log(`\n${passed} tests passed`);
