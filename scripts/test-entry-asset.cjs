// DS4U DialogueDatabase .asset import and export (issue #4).
// Extra databases can be checked for a lossless round trip with
// DS4U_ASSET=path/to/Database.asset (several paths separated by the OS path
// delimiter).
const path = require("path");
const fs = require("fs");
const assert = require("assert");

const core = require(path.join(__dirname, "../packages/core/dist/index.js"));
const {
  EntryProjectSchema,
  checkEntryProject,
  importEntryProjectFromDS4UAsset,
  exportEntryProjectToDS4UAsset,
  importEntryProjectFromDialogueSystemCSV,
  parseUnityYaml,
  initYDocFromProject,
  extractProjectFromYDoc,
  DS4U_DATABASE_SCRIPT_GUID,
} = core;

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log("  ok -", name);
}

const fixturePath = path.join(__dirname, "../fixtures/ds4u-database.asset");
const fixture = fs.readFileSync(fixturePath, "utf8");
/** What saving and reopening a .freewrite file does to a project. */
const reload = (p) => EntryProjectSchema.parse(JSON.parse(JSON.stringify(p)));
const db = (text) => Object.values(parseUnityYaml(text).documents[0].value)[0];
const field = (rec, title) => rec.fields.find((f) => f.title === title);

console.log("DS4U .asset database");

const { project, warnings } = importEntryProjectFromDS4UAsset(fixture);

test("imports the database without warnings or model issues", () => {
  assert.deepStrictEqual(warnings, []);
  assert.deepStrictEqual(checkEntryProject(project), []);
  assert.strictEqual(project.project.name, "Harbor Tales");
  assert.strictEqual(project.project.author, "Freewrite tests");
  assert.match(project.project.description, /^A tiny harbor town .* unchanged\.$/);
});

test("maps actors, quests, locations and variables", () => {
  const [player, rhea] = project.actors;
  assert.strictEqual(player.isPlayer, true);
  assert.strictEqual(rhea.name, "Captain Rhea");
  assert.strictEqual(rhea.description, "Runs the harbor.");
  assert.deepStrictEqual(rhea.fields, [{ title: "Age", type: "Number", value: "42" }]);
  const quest = project.items[0];
  assert.strictEqual(quest.isItem, false);
  assert.strictEqual(quest.state, "active");
  assert.deepStrictEqual(quest.fields, [{ title: "Entry Count", type: "Number", value: "1" }]);
  assert.strictEqual(project.locations[0].name, "Pier");
  const vars = Object.fromEntries(project.variables.map((v) => [v.name, [v.type, v.initialValue, v.externalId]]));
  assert.deepStrictEqual(vars, { Alert: ["string", "", 0], Coins: ["number", 3, 1], HasLantern: ["boolean", false, 2] });
});

test("maps entries, groups, Passthrough, scripts and links", () => {
  const [rheaConv, hint] = project.conversations;
  assert.strictEqual(rheaConv.title, "Harbor/Rhea");
  const byExt = (c, n) => c.entries.find((e) => e.externalId === n);
  assert.strictEqual(byExt(rheaConv, 0).kind, "start");
  assert.strictEqual(byExt(rheaConv, 0).sequence, "None()");
  assert.strictEqual(byExt(rheaConv, 4).kind, "group");
  const e1 = byExt(rheaConv, 1);
  assert.strictEqual(e1.dialogueText, "Ahoy! Have you seen my lantern?");
  assert.strictEqual(e1.actorId, project.actors[1].id);
  assert.match(e1.conditions, /CurrentQuestState\("Find the Lantern"\) == "active"/);
  // The entry Title is kept but not shown; translations keep their type.
  assert.ok(!e1.fields.some((f) => f.title === "Title"));
  assert.deepStrictEqual(e1.fields.find((f) => f.title === "Dialogue Text fr"), {
    title: "Dialogue Text fr",
    type: "Localization",
    value: "Ohé ! Avez-vous vu ma lanterne ?",
  });
  const e3 = byExt(rheaConv, 3);
  assert.strictEqual(e3.falseConditionAction, "Passthrough");
  assert.strictEqual(e3.script, 'SetQuestState("Find the Lantern", "success");\nVariable["Coins"] = Variable["Coins"] + 5');
  // The START entry of "Harbor/Hint" has isRoot 0, as some databases do.
  assert.strictEqual(byExt(hint, 0).kind, "start");

  const linkFrom = (c, n) => c.links.filter((l) => l.sourceEntryId === byExt(c, n).id);
  assert.deepStrictEqual(linkFrom(rheaConv, 1).map((l) => l.priority), ["Normal", "AboveNormal", "BelowNormal"]);
  const cross = linkFrom(rheaConv, 2)[0];
  assert.strictEqual(cross.destConversationId, hint.id);
  assert.strictEqual(cross.destEntryId, byExt(hint, 1).id);
});

test("writes an untouched database back byte for byte", () => {
  const out = exportEntryProjectToDS4UAsset(reload(project));
  assert.deepStrictEqual(out.warnings, []);
  assert.strictEqual(out.fileName, "Harbor Tales.asset");
  assert.strictEqual(out.content, fixture);
});

test("writes a link to another conversation's START as a DS4U connector to entry 0", () => {
  const p = reload(project);
  const [conv, hint] = [p.conversations[0], p.conversations.find((c) => c.title === "Harbor/Hint")];
  const from = conv.entries.find((e) => e.externalId === 1);
  const start = hint.entries.find((e) => e.kind === "start");
  conv.links.push({ id: "00000000-0000-4000-8000-000000000009", sourceEntryId: from.id, destConversationId: hint.id, destEntryId: start.id, priority: "Normal", metadata: {} });
  const out = exportEntryProjectToDS4UAsset(p);
  assert.deepStrictEqual(out.warnings, []);
  const o1 = db(out.content).conversations[0].dialogueEntries.find((e) => e.id === "1");
  const l = o1.outgoingLinks[o1.outgoingLinks.length - 1];
  assert.deepStrictEqual([l.destinationConversationID, l.destinationDialogueID, l.isConnector], [String(hint.externalId), "0", "1"]);
  const back = importEntryProjectFromDS4UAsset(out.content).project;
  const backConv = back.conversations[0];
  const backHint = back.conversations.find((c) => c.title === "Harbor/Hint");
  const backLink = backConv.links.find((x) => x.destConversationId === backHint.id && backHint.entries.find((e) => e.id === x.destEntryId)?.kind === "start");
  assert.ok(backLink);
});

test("keeps the database through a collaboration room", () => {
  const doc = initYDocFromProject(reload(project));
  const fromRoom = extractProjectFromYDoc(doc);
  assert.strictEqual(exportEntryProjectToDS4UAsset(reload(fromRoom)).content, fixture);
});

test("writes edits and keeps what Freewrite does not show", () => {
  const p = reload(project);
  const conv = p.conversations[0];
  const e1 = conv.entries.find((e) => e.externalId === 1);
  e1.dialogueText = "Ahoy!\nHave you seen my lantern?";
  e1.fields.find((f) => f.title === "Dialogue Text fr").value = "Ohé !";
  conv.title = "Harbor/Captain";
  const newEntry = {
    id: "00000000-0000-4000-8000-000000000001", externalId: null, kind: "entry", actorId: null, conversantId: null,
    menuText: "", dialogueText: "Fair winds.", sequence: "", conditions: "", script: "", falseConditionAction: "Block",
    description: "", fields: [], position: { x: 300.4, y: 200 }, metadata: {},
  };
  conv.entries.push(newEntry);
  conv.links.push({ id: "00000000-0000-4000-8000-000000000002", sourceEntryId: e1.id, destConversationId: null, destEntryId: newEntry.id, priority: "High", metadata: {} });
  p.actors.push({ id: "00000000-0000-4000-8000-000000000003", name: "Gull", isPlayer: false, description: "", pictures: [], portrait: null, color: "#fff", fields: [], metadata: {} });
  p.variables = p.variables.filter((v) => v.name !== "Coins");
  p.variables.find((v) => v.name === "HasLantern").initialValue = true;

  const text = exportEntryProjectToDS4UAsset(p).content;
  const out = db(text);
  const c = out.conversations[0];
  assert.strictEqual(field(c, "Title").value, "Harbor/Captain");
  assert.strictEqual(c.nodeColor, "Blue");
  assert.strictEqual(c.overrideSettings.cancelSubtitle.key, "27");
  const o1 = c.dialogueEntries.find((e) => e.id === "1");
  assert.strictEqual(field(o1, "Dialogue Text").value, "Ahoy!\nHave you seen my lantern?");
  assert.deepStrictEqual(field(o1, "Dialogue Text fr"), { title: "Dialogue Text fr", value: "Ohé !", type: "4", typeString: "" });
  assert.strictEqual(field(o1, "Title").value, "New Dialogue Entry");
  assert.deepStrictEqual(o1.outgoingLinks.map((l) => [l.destinationDialogueID, l.priority]), [["2", "2"], ["3", "3"], ["4", "1"], ["5", "4"]]);
  // A new entry gets the next ID and DS4U's template fields.
  const o5 = c.dialogueEntries.find((e) => e.id === "5");
  assert.deepStrictEqual(o5.fields.map((f) => f.title), ["Title", "Pictures", "Description", "Actor", "Conversant", "Menu Text", "Dialogue Text", "Parenthetical", "Audio Files", "Video File", "Sequence"]);
  assert.strictEqual(field(o5, "Actor").value, "1");
  assert.strictEqual(field(o5, "Conversant").value, "2");
  assert.deepStrictEqual(o5.canvasRect, { serializedVersion: "2", x: "300.4", y: "200", width: "160", height: "30" });
  assert.deepStrictEqual(o5.onExecute, { m_PersistentCalls: { m_Calls: [] } });
  // Same-conversation link DS4U flagged as a connector stays flagged.
  assert.strictEqual(c.dialogueEntries.find((e) => e.id === "4").outgoingLinks[0].isConnector, "1");
  assert.strictEqual(out.actors[1].portrait.guid, "e63e2479a8b2dc54ea311a230ce6c979");
  assert.deepStrictEqual(out.actors[2].fields.map((f) => [f.title, f.value]), [["Name", "Gull"], ["Pictures", "[]"], ["Description", ""], ["IsPlayer", "False"]]);
  assert.strictEqual(out.actors[2].id, "3");
  assert.deepStrictEqual(out.variables.map((v) => field(v, "Name").value), ["Alert", "HasLantern"]);
  assert.strictEqual(field(out.variables[1], "Initial Value").value, "True");
  assert.strictEqual(out.globalUserScript, 'Variable["Tide"] = "low"');
  assert.strictEqual(out.emphasisSettings[0].color.r, "1");

  // And it reads back the same.
  const again = importEntryProjectFromDS4UAsset(text);
  assert.deepStrictEqual(again.warnings, []);
  assert.strictEqual(again.project.conversations[0].entries.length, 6);
  assert.strictEqual(exportEntryProjectToDS4UAsset(reload(again.project)).content, text);
});

test("writes a project that never was an .asset with DS4U's defaults", () => {
  const csv = fs.readFileSync(path.join(__dirname, "../fixtures/example-ds4u.csv"), "utf8");
  const p = importEntryProjectFromDialogueSystemCSV(csv).project;
  const out = exportEntryProjectToDS4UAsset(p);
  assert.ok(out.content.startsWith("%YAML 1.1\n%TAG !u! tag:unity3d.com,2011:\n--- !u!114 &11400000\nMonoBehaviour:\n"));
  const d = db(out.content);
  assert.strictEqual(d.m_Script.guid, DS4U_DATABASE_SCRIPT_GUID);
  assert.strictEqual(d.m_Name, p.project.name);
  for (const c of d.conversations) {
    const start = c.dialogueEntries.find((e) => e.id === "0");
    assert.strictEqual(start.isRoot, "1");
    assert.strictEqual(field(start, "Title").value, "START");
    for (const e of c.dialogueEntries) assert.strictEqual(e.conversationID, c.id);
  }
  const back = importEntryProjectFromDS4UAsset(out.content).project;
  assert.deepStrictEqual(checkEntryProject(back), []);
  const count = (q) => q.conversations.map((c) => [c.title, c.entries.length, c.links.length]);
  assert.deepStrictEqual(count(back), count(p));
  assert.deepStrictEqual(back.actors.map((a) => [a.name, a.isPlayer]), p.actors.map((a) => [a.name, a.isPlayer]));
});

test("refuses binary assets with a hint", () => {
  assert.throws(() => importEntryProjectFromDS4UAsset("\u0000\u0000\u0000\u0013UnityFS\u0000\u0001"), /Force Text/);
  assert.throws(() => importEntryProjectFromDS4UAsset("%YAML 1.1\n--- !u!1 &1\nGameObject:\n  m_Name: x\n"), /No Dialogue System database/);
});

for (const extra of (process.env.DS4U_ASSET || "").split(path.delimiter).filter(Boolean)) {
  test(`round trip of ${path.basename(extra)}`, () => {
    const text = fs.readFileSync(extra, "utf8").replace(/\r\n/g, "\n");
    const res = importEntryProjectFromDS4UAsset(text);
    assert.deepStrictEqual(checkEntryProject(res.project), []);
    assert.strictEqual(exportEntryProjectToDS4UAsset(reload(res.project)).content, text);
  });
}

test("every custom field type survives, translations as Localization (#194)", () => {
  const { project } = importEntryProjectFromDS4UAsset(fixture);
  const all = core.CustomFieldTypeSchema.options.map((type) => ({ title: type === "Localization" ? "fr" : `My ${type}`, type, value: "1" }));
  const conv = project.conversations[0];
  const start = conv.entries.find((e) => e.kind === "start");
  const owners = (p) => [p.actors[0], p.items[0], p.locations[0], p.conversations[0], p.conversations[0].entries.find((e) => e.id === start.id || e.kind === "start")];
  for (const o of owners(project)) o.fields = [...o.fields, ...all];
  const { content } = exportEntryProjectToDS4UAsset(project);
  assert.ok(/title: fr\n\s+value: 1\n\s+type: 4\n\s+typeString: CustomFieldType_Localization/.test(content));
  const back = importEntryProjectFromDS4UAsset(content).project;
  for (const o of owners(back)) for (const f of all) assert.deepStrictEqual(o.fields.find((x) => x.title === f.title), f);

  // Files saved before the Localization type existed hold translations as Text.
  for (const o of owners(back)) o.fields = o.fields.map((f) => (f.type === "Localization" ? { ...f, type: "Text" } : f));
  assert.strictEqual(exportEntryProjectToDS4UAsset(back).content, content);
});

console.log(`${passed} passed`);
