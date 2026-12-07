// Removed document categories (World/Lore, Quest brief, Design notes, Other)
// still load, as GDD documents, from files and from collaboration rooms.
const path = require("path");
const assert = require("assert");
const fs = require("fs");
const core = require(path.join(__dirname, "../packages/core/dist/index.js"));
const { DocumentSchema, LegacyProjectSchema, migrateProjectToEntryModel, normalizeDocumentCategory, extractProjectFromYDoc, initYDocFromProject } = core;

const id = "0b6c1a7e-8c39-4f7e-9b1e-2b8a3d2b3c4d";
for (const old of ["lore", "quest_brief", "notes", "other", "something-new"]) {
  assert.strictEqual(DocumentSchema.parse({ id, title: "x", category: old }).category, "gdd", old);
  assert.strictEqual(normalizeDocumentCategory(old), "gdd");
}
assert.strictEqual(DocumentSchema.parse({ id, title: "x" }).category, "gdd");
assert.strictEqual(DocumentSchema.parse({ id, title: "x", category: "screenplay" }).category, "screenplay");

const raw = JSON.parse(fs.readFileSync(path.join(__dirname, "../fixtures/example-project.json"), "utf8"));
raw.documents = [{ id, title: "Lore/Elves", category: "lore" }];
const migrated = migrateProjectToEntryModel(LegacyProjectSchema.parse(raw));
const project = migrated.project ?? migrated;
assert.strictEqual(project.documents[0].category, "gdd");
assert.strictEqual(project.documents[0].title, "Lore/Elves", "titles are stored unchanged");

const ydoc = initYDocFromProject(project);
ydoc.getMap("documents").set(id, { ...project.documents[0], category: "quest_brief" });
assert.strictEqual(extractProjectFromYDoc(ydoc).documents[0].category, "gdd");
console.log("document categories: ok");
