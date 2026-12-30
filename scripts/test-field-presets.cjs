// Custom fields only where asked for: presets, empty DS4U defaults on import, and the clean-up.
const path = require("path");
const fs = require("fs");
const assert = require("assert");
const core = require(path.join(__dirname, "../packages/core/dist/index.js"));

let passed = 0;
function run(name, fn) {
  fn();
  passed++;
  console.log("  ok -", name);
}
const fixture = (f) => fs.readFileSync(path.join(__dirname, "../fixtures", f), "utf8");
const load = () => core.deserialize(fixture("example-project.json")).project;
const records = (p) => [...p.actors, ...p.items, ...p.locations, ...p.conversations, ...p.conversations.flatMap((c) => c.entries)];
const titles = (p) => [...new Set(records(p).flatMap((r) => r.fields.map((f) => f.title)))].sort();
const preset = (x) => core.FieldPresetSchema.parse({ id: x.title, ...x });
const asset = core.exportEntryProjectToDS4UAsset;
const readAsset = (text) => core.importEntryProjectFromDS4UAsset(text).project;

console.log("Field presets");

run("nothing starts with a field unless a preset says so", () => {
  assert.deepEqual(core.startingFields(undefined, "entry"), []);
  const presets = [
    preset({ title: "Pictures", type: "Files", value: "[]", kinds: ["entry", "quest"] }),
    preset({ title: "Mood", kinds: ["entry"], value: "calm", automatic: true }),
    preset({ title: "", kinds: ["entry"], automatic: true }),
  ];
  assert.deepEqual(core.startingFields(presets, "entry"), [{ title: "Mood", type: "Text", value: "calm" }]);
  assert.deepEqual(core.startingFields(presets, "actor"), []);
  assert.deepEqual(core.presetsFor(presets, "entry", [{ title: "Mood", type: "Text", value: "" }]).map((p) => p.title), ["Pictures"]);
});

run("a project comes back from every format without extra fields", () => {
  const p = load();
  assert.deepEqual(titles(p), []);
  assert.deepEqual(titles(readAsset(asset(p).content)), []);
  assert.deepEqual(titles(core.importEntryProjectFromDialogueSystemCSV(core.exportEntryProjectToDialogueSystemCSV(p).content).project), []);
  assert.deepEqual(titles(core.importEntryProjectFromChatMapperXML(core.exportEntryProjectToChatMapperXML(p).content).project), []);
});

run("the .asset keeps its empty fields; filled ones are shown", () => {
  const text = fixture("ds4u-database.asset");
  const p = readAsset(text);
  assert.ok(!titles(p).includes("Audio Files"));
  assert.equal(asset(p).content, asset(readAsset(asset(p).content)).content);
  assert.match(asset(p).content, /title: Audio Files/);
  const filled = readAsset(asset({ ...p, conversations: p.conversations.map((c) => ({ ...c, entries: c.entries.map((e) => ({ ...e, fields: [...e.fields, { title: "Audio Files", type: "Files", value: "[a.wav]" }] })) })) }).content);
  for (const e of filled.conversations[0].entries) assert.deepEqual(e.fields.filter((f) => f.title === "Audio Files"), [{ title: "Audio Files", type: "Files", value: "[a.wav]" }], "once, with its value");
});

run("a field added again is written once", () => {
  const p = readAsset(asset(load()).content);
  const e = p.conversations[0].entries[1];
  e.fields.push({ title: "Audio Files", type: "Files", value: "[]" });
  const count = (x) => asset(x).content.split("title: Audio Files").length;
  const before = count(p);
  e.fields.pop();
  assert.equal(before, count(p));
});

run("the clean-up takes only empty DS4U fields, and exports stay the same", () => {
  // As projects imported by older versions hold them: shown on every record.
  const p = readAsset(asset(load()).content);
  const exported = asset(p).content;
  for (const e of p.conversations.flatMap((c) => c.entries)) {
    const ds = e.metadata.ds4u;
    const isDefault = (h) => core.isEmptyDs4uDefault(h);
    e.fields = ds.hiddenFields.filter(isDefault).map((h) => ({ title: h.title, type: h.type === "3" ? "Files" : "Text", value: h.value }));
    ds.hiddenFields = ds.hiddenFields.filter((h) => !isDefault(h));
  }
  const entry = p.conversations[0].entries[1];
  entry.fields.push({ title: "Mood", type: "Text", value: "" });
  entry.fields.find((f) => f.title === "Audio Files").value = "[a.wav]";
  const { project, count } = core.removeEmptyDs4uFields(p);
  assert.ok(count > 0);
  assert.deepEqual(titles(project), ["Audio Files", "Mood"]);
  assert.equal(core.removeEmptyDs4uFields(project).project, project, "nothing left to do");
  entry.fields.pop();
  entry.fields.find((f) => f.title === "Audio Files").value = "[]";
  assert.equal(asset(core.removeEmptyDs4uFields(p).project).content, exported);

  p.fieldPresets = [preset({ title: "Pictures", kinds: ["entry"] })];
  assert.deepEqual(titles(core.removeEmptyDs4uFields(p).project), ["Pictures"], "presets stay");
  assert.equal(core.removeEmptyDs4uFields(p, () => false).count, 0, "locked files are left alone");
});

run("presets are saved and shared", () => {
  const p = load();
  assert.deepEqual(p.fieldPresets, []);
  p.fieldPresets = [preset({ title: "Mood", kinds: ["entry"] })];
  assert.deepEqual(core.deserialize(core.serialize(p)).project.fieldPresets, p.fieldPresets);
  assert.deepEqual(core.extractProjectFromYDoc(core.initYDocFromProject(p)).fieldPresets, p.fieldPresets);
});

console.log(`${passed} passed`);
