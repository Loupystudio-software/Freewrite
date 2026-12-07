// DS4U CSV / Chat Mapper XML import and export for the entry model (2.0.0).
const path = require("path");
const fs = require("fs");
const assert = require("assert");

const core = require(path.join(__dirname, "../packages/core/dist/index.js"));
const {
  EntryProjectSchema,
  checkEntryProject,
  exportEntryProjectToDialogueSystemCSV,
  exportEntryProjectToChatMapperXML,
  importEntryProjectFromDialogueSystemCSV,
  importEntryProjectFromChatMapperXML,
  EntrySimulationEngine,
  deserializeEntryProject,
  parseCSVRows,
} = core;

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log("  ok -", name);
}

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const now = new Date().toISOString();
const NPC = id(2);
const PC = id(3);
const SMITH = id(4);
const fixture = (f) => fs.readFileSync(path.join(__dirname, "../fixtures", f), "utf8");

const entry = (n, ext, extra = {}) => ({ id: id(n), externalId: ext, kind: "entry", position: { x: n * 10, y: n * 20 }, ...extra });
const link = (n, from, to, extra = {}) => ({ id: id(n), sourceEntryId: id(from), destEntryId: id(to), ...extra });

const rich = EntryProjectSchema.parse({
  format: "freewrite",
  schemaVersion: "2.0.0",
  project: { id: id(1), name: "Round trip", author: "Test", createdAt: now, updatedAt: now },
  actors: [
    { id: NPC, externalId: 1, name: "Mira", isPlayer: false },
    { id: PC, externalId: 2, name: "Player", isPlayer: true },
    { id: SMITH, externalId: 3, name: "Smith", isPlayer: false },
  ],
  variables: [{ id: id(10), externalId: 1, name: "Gold", type: "number", initialValue: 20 }],
  locations: [{ id: id(20), name: "Forge" }],
  metadata: { applicationVersion: "test" },
  conversations: [
    {
      id: id(900), externalId: 1, title: "Market", description: "Morning market", actorId: PC, conversantId: NPC,
      entries: [
        entry(100, 0, { kind: "start", sequence: "Fade(in)", script: 'Variable["Gold"] = 5;', conditions: "true" }),
        entry(101, 1, { actorId: NPC, dialogueText: "Need anything?", description: "Greeting", locationId: id(20) }),
        entry(102, 2, { kind: "group", conditions: 'Variable["Gold"] >= 10' }),
        entry(103, 3, { actorId: PC, dialogueText: "Buy bread", menuText: "Bread" }),
        entry(104, 4, { actorId: PC, dialogueText: "Just looking", falseConditionAction: "Passthrough", conditions: "false" }),
        entry(105, 5, { actorId: NPC, conversantId: SMITH, dialogueText: "Ask the smith." }),
      ],
      links: [
        link(200, 100, 101),
        link(201, 101, 102, { priority: "High" }),
        link(202, 102, 103),
        link(203, 101, 104, { priority: "BelowNormal" }),
        link(204, 104, 105),
        link(205, 105, 301, { destConversationId: id(901) }),
        // DS4U "link to conversation": another conversation's START.
        link(206, 103, 300, { destConversationId: id(901) }),
      ],
      notes: [{ id: id(250), position: { x: 0, y: 0 }, text: "SECRET NOTE never exported" }],
    },
    {
      id: id(901), externalId: 2, title: "Forge", actorId: PC, conversantId: SMITH,
      entries: [entry(300, 0, { kind: "start" }), entry(301, 1, { actorId: SMITH, dialogueText: "Hot iron!" })],
      links: [link(400, 300, 301, { priority: "Low" })],
    },
  ],
});

/** Structure that must survive a round trip, keyed by DS4U IDs. */
function shape(p) {
  const actorName = (aid) => p.actors.find((a) => a.id === aid)?.name ?? null;
  return p.conversations.map((c) => {
    const ext = (eid, conv = c) => conv.entries.find((e) => e.id === eid)?.externalId;
    return {
      title: c.title,
      description: c.description,
      actor: actorName(c.actorId),
      conversant: actorName(c.conversantId),
      entries: [...c.entries]
        .sort((a, b) => a.externalId - b.externalId)
        .map((e) => ({
          id: e.externalId, kind: e.kind, actor: e.kind === "start" ? null : actorName(e.actorId ?? c.actorId), conversant: actorName(e.conversantId),
          menu: e.menuText, text: e.dialogueText, cond: e.conditions, script: e.script, seq: e.sequence,
          fca: e.falseConditionAction, desc: e.description, pos: core.exportPosition(e),
        })),
      links: c.links.map((l) => {
        const dc = l.destConversationId ? p.conversations.find((x) => x.id === l.destConversationId) : c;
        return [ext(l.sourceEntryId), dc.title, ext(l.destEntryId, dc), l.priority];
      }).sort((a, b) => a[0] - b[0]),
    };
  });
}

console.log("=== Entry model DS4U import/export ===");

test("CSV round trip keeps every DS4U field", () => {
  const out = exportEntryProjectToDialogueSystemCSV(rich);
  assert.deepStrictEqual(out.warnings, []);
  assert.ok(!out.content.includes("SECRET NOTE"));
  const back = importEntryProjectFromDialogueSystemCSV(out.content);
  assert.deepStrictEqual(checkEntryProject(back.project), []);
  assert.deepStrictEqual(shape(back.project), shape(rich));
  const forge = back.project.conversations[0].entries.find((e) => e.externalId === 1);
  assert.strictEqual(forge.locationId, null);
  assert.deepStrictEqual(forge.fields, [{ title: "Location", type: "Location", value: "Forge" }]);
});

test("CSV columns carry DS4U values", () => {
  const rows = parseCSVRows(exportEntryProjectToDialogueSystemCSV(rich).content);
  const group = rows.find((r) => r[1] === "1" && r[2] === "2");
  assert.strictEqual(group[7], "True");
  const pass = rows.find((r) => r[1] === "1" && r[2] === "4");
  assert.strictEqual(pass[8], "1");
  const smithLine = rows.find((r) => r[1] === "1" && r[2] === "5");
  assert.strictEqual(smithLine[4], "3");
  const start = rows.find((r) => r[1] === "1" && r[2] === "0");
  assert.deepStrictEqual([start[10], start[11], start[12]], ["true", 'Variable["Gold"] = 5;', "Fade(in)"]);
  const jump = rows.find((r) => r[1] === "1" && r[2] === "5" && r.length === 7);
  assert.deepStrictEqual(jump.slice(1), ["1", "5", "2", "1", "True", "2"]);
  const high = rows.find((r) => r.length === 7 && r[2] === "1" && r[4] === "2");
  assert.strictEqual(high[6], "4");
});

test("XML round trip keeps every DS4U field", () => {
  const out = exportEntryProjectToChatMapperXML(rich);
  assert.deepStrictEqual(out.warnings, []);
  assert.ok(!out.content.includes("SECRET NOTE"));
  assert.ok(out.content.includes('IsGroup="true"'));
  assert.ok(out.content.includes('IsConnector="true"'));
  const back = importEntryProjectFromChatMapperXML(out.content);
  assert.deepStrictEqual(checkEntryProject(back.project), []);
  assert.deepStrictEqual(shape(back.project), shape(rich));
});

test("exporting some conversations drops links into the others", () => {
  const out = exportEntryProjectToDialogueSystemCSV(rich, { conversationIds: [id(900)] });
  assert.strictEqual(out.warnings.length, 2);
  assert.ok(out.warnings.every((w) => w.includes('"Forge"')));
  const back = importEntryProjectFromDialogueSystemCSV(out.content);
  assert.strictEqual(back.project.conversations.length, 1);
  assert.deepStrictEqual(checkEntryProject(back.project), []);
});

test("entries without external IDs get free ones, START keeps 0", () => {
  const p = JSON.parse(JSON.stringify(rich));
  p.conversations[0].entries[1].externalId = null;
  p.conversations[0].entries[2].externalId = 0;
  const back = importEntryProjectFromDialogueSystemCSV(exportEntryProjectToDialogueSystemCSV(EntryProjectSchema.parse(p)).content).project;
  const ids = back.conversations[0].entries.map((e) => e.externalId).sort();
  assert.deepStrictEqual(ids, [0, 1, 2, 3, 4, 5]);
  assert.strictEqual(back.conversations[0].entries.filter((e) => e.kind === "start").length, 1);
});

test("fixtures import and play", () => {
  for (const [name, imp] of [["example-ds4u.csv", importEntryProjectFromDialogueSystemCSV], ["example-chatmapper.xml", importEntryProjectFromChatMapperXML]]) {
    const { project } = imp(fixture(name));
    assert.deepStrictEqual(checkEntryProject(project), [], name);
    const e = new EntrySimulationEngine(project, project.conversations[0].id);
    const s = e.start();
    assert.strictEqual(s.status, "waiting_for_choice", name);
    assert.strictEqual(s.availableChoices.length, 2, name);
  }
});

test("migrated project exports the same as it re-imports", () => {
  const { project } = deserializeEntryProject(fixture("example-project.json"));
  const csv = exportEntryProjectToDialogueSystemCSV(project).content;
  const back = importEntryProjectFromDialogueSystemCSV(csv).project;
  assert.strictEqual(exportEntryProjectToDialogueSystemCSV(back).content, csv);
  const xml = exportEntryProjectToChatMapperXML(project).content;
  assert.strictEqual(exportEntryProjectToChatMapperXML(importEntryProjectFromChatMapperXML(xml).project).content, xml);
});

console.log(`\n${passed} tests passed`);
