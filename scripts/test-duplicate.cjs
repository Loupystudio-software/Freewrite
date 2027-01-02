// Ctrl+D copies: names, ids and links of duplicated files and selections.
// Run: pnpm test:duplicate (builds @freewrite/core first)
"use strict";
const assert = require("assert");
const path = require("path");
const core = require(path.join(__dirname, "../packages/core/dist/index.js"));
const { randomUUID: id } = require("crypto");
const eq = assert.deepStrictEqual;

// Names
const name = core.nextCopyName;
eq(name("Find the key", ["Find the key"]), "Find the key 1");
eq(name("Find the key", ["Find the key", "find the KEY 1"]), "Find the key 2");
eq(name("Quest 3", ["Quest 1", "Quest 3"]), "Quest 4");
eq(name("Quest 1", ["Quest 1", "Quest 2", "Quest 3"]), "Quest 4");
eq(name("Village/Guard", ["Village/Guard"]), "Village/Guard 1");
eq(name("Winter 1999", ["Winter 1999"]), "Winter 1999 1");
eq(name("Agent 007", []), "Agent 007 1");
eq(name("7", ["7"]), "7 1");
eq(name("", [""]), "");

const entry = (o) => core.EntrySchema.parse({ id: id(), position: { x: 0, y: 0 }, ...o });
const link = (a, b, o = {}) => core.LinkSchema.parse({ id: id(), sourceEntryId: a.id, destEntryId: b.id, ...o });
const start = entry({ kind: "start", externalId: 0 });
const a = entry({ externalId: 1, dialogueText: "A", metadata: { ds4uPosition: { x: 1, y: 1 }, autoLayout: { x: 0, y: 0 }, keep: 1 } });
const b = entry({ externalId: 7, dialogueText: "B" });
const otherStart = entry({ kind: "start", externalId: 0 });
const other = core.ConversationSchema.parse({ id: id(), title: "Other", externalId: 2, entries: [otherStart] });
const convId = id();
const out = link(b, otherStart, { destConversationId: other.id, metadata: { canvasPosition: { x: 5, y: 5 } } });
const conv = core.ConversationSchema.parse({
  id: convId,
  title: "Intro",
  externalId: 1,
  entries: [start, a, b],
  // The last one names its own conversation, as some imports do.
  links: [link(start, a), link(a, b), out, link(b, a, { destConversationId: convId })],
  notes: [{ id: id(), position: { x: 0, y: 0 }, text: "note" }],
  frames: [{ id: id(), position: { x: 0, y: 0 }, size: { width: 10, height: 10 } }],
});
const project = core.createEmptyProject("Test", "");
const before = JSON.stringify(conv);

// A whole conversation
const copy = core.duplicateConversation(conv, [conv, other]);
eq(copy.title, "Intro 1");
const idsOf = (c) => [c.id, ...[...c.entries, ...c.links, ...c.notes, ...c.frames].map((x) => x.id)];
eq(idsOf(copy).filter((x) => idsOf(conv).includes(x)), [], "every id is new");
eq(copy.links.length, 4);
eq(copy.links[2].destConversationId, other.id);
eq(copy.links[2].destEntryId, otherStart.id);
eq(copy.links[3].destConversationId, null, "a link inside the original stays inside the copy");
eq(copy.entries.map((e) => e.externalId), [0, 1, 7]);
project.conversations = [conv, other, copy];
eq(core.checkEntryProject(project), []);
eq(core.validateProject(project).errors.filter((e) => /DUPLICATE/.test(e.code)), []);
const numbers = core.buildIdMaps(project).conv;
eq(new Set(numbers.values()).size, 3, "three DS4U conversation IDs");
core.deserialize(core.serialize(project));
eq(JSON.stringify(conv), before, "the original is untouched");

// A selection of nodes
const parts = core.duplicateConversationParts(conv, new Set([start.id, a.id, b.id]), { x: 40, y: 40 });
eq(parts.entries.map((e) => [e.dialogueText, e.externalId, e.position]), [["A", 8, { x: 40, y: 40 }], ["B", 9, { x: 40, y: 40 }]]);
eq(parts.entries[0].metadata, { keep: 1 });
eq(parts.links.length, 2, "links between the copies only");
eq(core.duplicateConversationParts(conv, new Set([b.id]), { x: 40, y: 0 }, new Set([out.id])).links[0].metadata.canvasPosition, { x: 45, y: 5 });

// Quests
const quest = core.ItemSchema.parse({ id: id(), name: "Quest", externalId: 4, fields: [{ title: "Entry 1", value: "x" }] });
const q1 = core.duplicateNamedRecord(quest, [quest]);
const q2 = core.duplicateNamedRecord(q1, [quest, q1]);
eq([q1.name, q2.name, q1.externalId, q2.externalId], ["Quest 1", "Quest 2", 5, 6]);
eq(q1.fields, quest.fields);

// Documents and sections
const section = (title) => core.DocumentSectionSchema.parse({ id: id(), title, content: "text" });
const doc = core.DocumentSchema.parse({ id: id(), title: "Lore", sections: [section("Overview"), section("Overview 1")] });
const d = core.duplicateDocument(doc, [doc], ["Lore", "Lore 1"]);
eq(d.title, "Lore 2");
eq(d.sections.map((s) => s.title), ["Overview", "Overview 1"]);
assert(d.sections.every((s, i) => s.id !== doc.sections[i].id));
eq(core.duplicateSection(doc.sections[0], doc.sections).title, "Overview 2");

// Maps
const shape = core.LocationElementSchema.parse({ id: id(), type: "path", name: "Path", points: [{ x: 1, y: 2 }], locked: true, zIndex: 3 });
const s = core.duplicateLocationElement(shape, [shape], { x: 20, y: 20 });
eq([s.name, s.points, s.locked, s.zIndex], ["Path 1", [{ x: 21, y: 22 }], false, 4]);

// Moodboards
const item = (z) => ({ id: id(), type: "note", position: { x: 0, y: 0 }, size: { width: 10, height: 10 }, z });
const i1 = item(1);
const i2 = item(2);
const board = core.MoodboardSchema.parse({
  id: id(),
  title: "Board",
  items: [i1, i2],
  links: [{ id: id(), sourceId: i1.id, targetId: i2.id }],
  strokes: [{ id: id(), points: [[0, 0, 0.5]], z: 5 }],
});
const m = core.duplicateMoodboard(board, ["Board"]);
eq(m.title, "Board 1");
eq([m.links[0].sourceId, m.links[0].targetId], [m.items[0].id, m.items[1].id]);
const one = core.duplicateMoodboardParts(board, new Set([i1.id]), { x: 40, y: 40 });
eq([one.items.length, one.links.length, one.strokes.length, one.items[0].z], [1, 0, 0, 6]);

console.log("Duplicate tests passed.");
