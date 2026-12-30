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
  assert.strictEqual(forge.locationId, back.project.locations[0].id);
  assert.deepStrictEqual(forge.fields, []);
});

test("CSV follows the layout of the DS4U manual", () => {
  const rows = parseCSVRows(exportEntryProjectToDialogueSystemCSV(rich).content);
  const at = (name) => rows.findIndex((r) => r[0] === name && r.length === 1);
  assert.deepStrictEqual(rows[at("Actors") + 1], ["ID", "Portrait", "AltPortraits", "SpritePortrait", "AltSpritePortraits", "Name", "Pictures", "Description", "IsPlayer"]);
  assert.deepStrictEqual(rows[at("Actors") + 3], ["1", "", "[]", "", "[]", "Mira", "[]", "", "False"]);
  assert.deepStrictEqual(rows[at("Variables") + 1], ["ID", "Name", "Initial Value", "Description", "InitialValueType"]);
  assert.deepStrictEqual(rows[at("Variables") + 3], ["1", "Gold", "20", "", "Number"]);
  const head = rows[at("DialogueEntries") + 1];
  assert.deepStrictEqual(head.slice(0, 13), ["entrytag", "ConvID", "ID", "Actor", "Conversant", "MenuText", "DialogueText", "IsGroup", "FalseConditionAction", "ConditionPriority", "Conditions", "Script", "Sequence"]);
  assert.strictEqual(head.at(-1), "canvasRect");
  const entry = (conv, id) => {
    const r = rows.find((x) => x.length === head.length && x[1] === String(conv) && x[2] === String(id));
    return Object.fromEntries(head.map((h, i) => [h, r[i]]));
  };
  assert.strictEqual(entry(1, 1).entrytag, "Mira_1_1");
  assert.strictEqual(entry(1, 1).Location, "1");
  assert.strictEqual(entry(1, 3).Location, "{{omit}}");
  assert.strictEqual(entry(1, 2).IsGroup, "True");
  assert.strictEqual(entry(1, 2).ConditionPriority, "High");
  assert.strictEqual(entry(1, 4).FalseConditionAction, "Passthrough");
  assert.strictEqual(entry(1, 5).Conversant, "3");
  assert.deepStrictEqual([entry(1, 0).Conditions, entry(1, 0).Script, entry(1, 0).Sequence], ["true", 'Variable["Gold"] = 5;', "Fade(in)"]);
  const links = rows.slice(at("OutgoingLinks") + 1);
  assert.deepStrictEqual(links[0], ["OriginConvID", "OriginID", "DestConvID", "DestID", "ConditionPriority"]);
  assert.ok(links.some((l) => l.join() === "1,1,1,2,High"));
  assert.ok(links.some((l) => l.join() === "1,5,2,1,Normal"));
});

test("XML round trip keeps every DS4U field", () => {
  const out = exportEntryProjectToChatMapperXML(rich);
  // Two links reach Forge #1 with different priorities; the format has one per entry.
  assert.strictEqual(out.warnings.length, 1);
  assert.ok(!out.content.includes("SECRET NOTE"));
  assert.ok(out.content.includes("<Assets>"));
  assert.ok(out.content.includes('<Field Hint="" Type="Number"><Title>Initial Value</Title><Value>20</Value></Field>'));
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
  for (const [name, imp] of [["example-ds4u.csv", importEntryProjectFromDialogueSystemCSV], ["example-chatmapper.xml", importEntryProjectFromChatMapperXML],
    // Files exported by Freewrite 0.1, before it followed the real layouts.
    ["freewrite-0.1-ds4u.csv", importEntryProjectFromDialogueSystemCSV], ["freewrite-0.1-chatmapper.xml", importEntryProjectFromChatMapperXML]]) {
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

const TYPES = core.CustomFieldTypeSchema.options;
const VALUES = { Text: 'Hé, "q"\nline 2; a,b', Number: "007", Boolean: "True", Files: "[a.png;b.png]", Localization: " Bonjour <b>&amp; ", Actor: "1", Item: "1", Location: "1" };
const allFields = TYPES.map((type) => ({ title: type === "Localization" ? "fr" : `My ${type}`, type, value: VALUES[type] }));

test("custom fields of every asset survive CSV and XML (#194)", () => {
  const p = JSON.parse(JSON.stringify(rich));
  p.actors[0].fields = [{ title: "Display Name", type: "Text", value: "Mira the Bold" }, ...allFields];
  p.actors[0].pictures = ["Assets/Mira.png", "Assets/Mira2.png"];
  p.items = [
    { id: id(30), externalId: 1, name: "Find bread", isItem: false, state: "active", description: "Two\nlines", successDescription: "Yum", failureDescription: "Hungry", fields: allFields, metadata: {} },
    { id: id(31), externalId: 2, name: "Loaf", isItem: true, state: "unassigned", description: "", successDescription: "", failureDescription: "", fields: [], metadata: {} },
  ];
  p.locations[0].externalId = 1;
  p.locations[0].description = "Hot";
  p.locations[0].fields = allFields;
  p.conversations[0].fields = allFields;
  p.conversations[0].locationId = id(20);
  p.conversations[0].entries.forEach((e) => (e.fields = allFields));
  p.conversations[0].entries[3].script = 'ShowAlert("a\\nb");\nVariable["Gold"] = 1';
  p.variables[0].metadata = { ds4u: { keys: ["id", "fields"], extra: {}, fieldOrder: [], fieldTypes: {}, hiddenFields: [{ title: "Group", value: "Money", type: "0", typeString: "CustomFieldType_Text" }] } };
  const project = EntryProjectSchema.parse(p);
  const sorted = (l) => [...l].sort((a, b) => (a.title < b.title ? -1 : 1));
  const strip = ({ id: _i, metadata: _m, elements: _e, color: _c, fields, ...rest }) => ({ ...rest, fields: sorted(fields) });
  for (const [exp, imp] of [[exportEntryProjectToDialogueSystemCSV, importEntryProjectFromDialogueSystemCSV], [exportEntryProjectToChatMapperXML, importEntryProjectFromChatMapperXML]]) {
    const content = exp(project).content;
    const back = imp(content).project;
    for (const list of ["actors", "items", "locations"]) assert.deepStrictEqual(back[list].map(strip), project[list].map(strip), list);
    assert.deepStrictEqual(sorted(back.conversations[0].fields), sorted(allFields));
    assert.strictEqual(back.conversations[0].locationId, back.locations[0].id);
    for (const e of back.conversations[0].entries) assert.deepStrictEqual(sorted(e.fields), sorted(allFields));
    assert.strictEqual(back.conversations[0].entries.find((e) => e.externalId === 3).script, project.conversations[0].entries[3].script);
    assert.strictEqual(back.variables[0].metadata.ds4u.hiddenFields[0].value, "Money");
    assert.strictEqual(exp(back).content, content);
  }
});

test("a database in the layout of the DS4U manual imports", () => {
  const csv = [
    "\uFEFFDatabase,,,", "Name,Version,Author,Description,Emphasis1,Emphasis2,Emphasis3,Emphasis4", 'CSV Import,1.5.1.0,John Smith,"This, is it.",#ff0000ff b--,#ff0000ff b--,#ff0000ff b--,#ff0000ff b--',
    "Global User Script", 'x = 1',
    "Actors", "ID,Portrait,AltPortraits,Name,Pictures,Description,IsPlayer,Display Name fr", "Number,Special,Special,Text,Files,Text,Boolean,Localization",
    "1,,[],Player,[../../Art/Player.png],Hero.,True,Joueur", "2,Hart,[],Private Hart,[],,False,{{omit}}", "",
    "Items", "ID,Name,Description,Success Description,Failure Description,State,Entry Count,Is Item", "Number,Text,Text,Text,Text,Text,Number,Boolean", "1,Kill,One\\nTwo,,,unassigned,2,False",
    "Variables", "ID,Name,Initial Value,Description", "Number,Text,Text,Text", "0,Alert,,Show alerts.",
    "Conversations", "ID,Title,Description,Actor,Conversant", "Number,Text,Text,Actor,Actor", "1,Private Hart,Talk,1,2",
    "DialogueEntries", "entrytag,ConvID,ID,Actor,Conversant,Title,MenuText,DialogueText,IsGroup,FalseConditionAction,ConditionPriority,Conditions,Script,Sequence,FR,canvasRect",
    "Text,Number,Number,Number,Number,Text,Text,Text,Boolean,Special,Special,Text,Text,Text,Localization,Text",
    "Player_1_0,1,0,1,2,START,,,False,Block,Normal,,,None(),{{omit}},{{omit}}",
    "Private_Hart_1_1,1,1,2,1,No Quest Yet,,Lieutenant!,False,Passthrough,High,,,,Mon lieutenant !,10;60",
    "OutgoingLinks", "OriginConvID,OriginID,DestConvID,DestID,ConditionPriority", "Number,Number,Number,Number,Special", "1,0,1,1,High",
  ].join("\r\n");
  const { project: p, warnings } = importEntryProjectFromDialogueSystemCSV(csv);
  assert.deepStrictEqual(warnings, []);
  assert.deepStrictEqual(checkEntryProject(p), []);
  assert.strictEqual(p.project.description, "This, is it.");
  assert.deepStrictEqual(p.actors.map((a) => [a.name, a.isPlayer, a.portrait, a.pictures.length]), [["Player", true, null, 1], ["Private Hart", false, "Hart", 0]]);
  assert.deepStrictEqual(p.actors[0].fields, [{ title: "Display Name fr", type: "Localization", value: "Joueur" }]);
  assert.deepStrictEqual(p.actors[1].fields, []);
  assert.strictEqual(p.items[0].description, "One\nTwo");
  assert.strictEqual(p.variables[0].externalId, 0);
  const line = p.conversations[0].entries[1];
  assert.deepStrictEqual([line.dialogueText, line.falseConditionAction], ["Lieutenant!", "Passthrough"]);
  assert.deepStrictEqual(line.fields, [{ title: "Title", type: "Text", value: "No Quest Yet" }, { title: "FR", type: "Localization", value: "Mon lieutenant !" }]);
  assert.strictEqual(p.conversations[0].links[0].priority, "High");
  assert.strictEqual(p.conversations[0].entries[0].fields.length, 0);
  // The global script and database settings go back out, to .asset too.
  assert.ok(exportEntryProjectToDialogueSystemCSV(p).content.includes("Global User Script\nx = 1\n"));
  assert.ok(core.exportEntryProjectToDS4UAsset(p).content.includes("globalUserScript: x = 1"));
});

test("a Chat Mapper file imports", () => {
  const f = (type, title, value) => `<Field Hint="" Type="${type}">\n  <Title>${title}</Title>\n  <Value>${value}</Value>\n</Field>`;
  const { project: p, warnings } = importEntryProjectFromChatMapperXML(`<?xml version="1.0" encoding="utf-8"?>
<ChatMapperProject Language="en" Title="Ferry" Version="1.9" Author="CM" EmphasisColor1="#ff0000">
<Description>d</Description><UserScript>Variable["has_token"] = false</UserScript>
<Assets>
<Actors><Actor ID="1"><Fields>${f("Text", "Name", "Traveller")}${f("Boolean", "IsPlayer", "True")}</Fields></Actor><Actor ID="2"><Fields>${f("Text", "Name", "Ferryman")}${f("Number", "Age", "60")}</Fields></Actor></Actors>
<Items><Item ID="1"><Fields>${f("Text", "Name", "Brass Token")}${f("Boolean", "Is Item", "True")}</Fields></Item></Items>
<Locations><Location ID="1"><Fields>${f("Text", "Name", "The Jetty")}</Fields></Location></Locations>
<Conversations><Conversation ID="1" NodeColor="White" LockedMode="Unlocked"><Fields>${f("Text", "Title", "Passage")}${f("Actor", "Actor", "1")}${f("Actor", "Conversant", "2")}</Fields>
<DialogEntries>
<DialogEntry ID="0" IsRoot="true" IsGroup="false"><Fields>${f("Text", "Title", "START")}${f("Actor", "Actor", "1")}${f("Actor", "Conversant", "2")}</Fields><OutgoingLinks><Link OriginConvoID="1" DestinationConvoID="1" OriginDialogID="0" DestinationDialogID="1" IsConnector="false" /></OutgoingLinks></DialogEntry>
<DialogEntry ID="1" ConditionPriority="High" FalseCondtionAction="Passthrough" IsRoot="false" IsGroup="false"><Fields>${f("Actor", "Actor", "2")}${f("Actor", "Conversant", "1")}${f("Localization", "Dialogue Text", "Tokens &amp; coins")}${f("Localization", "fr", "Jetons")}</Fields><ConditionsString>1 &lt; 2</ConditionsString></DialogEntry>
</DialogEntries></Conversation></Conversations>
<UserVariables><UserVariable><Fields>${f("Text", "Name", "has_token")}${f("Text", "Initial Value", "False")}</Fields></UserVariable></UserVariables>
</Assets></ChatMapperProject>`);
  assert.deepStrictEqual(warnings, []);
  assert.deepStrictEqual(checkEntryProject(p), []);
  assert.deepStrictEqual(p.actors.map((a) => a.name), ["Traveller", "Ferryman"]);
  assert.strictEqual(p.actors[1].fields[0].value, "60");
  assert.deepStrictEqual([p.items[0].name, p.items[0].isItem, p.locations[0].name], ["Brass Token", true, "The Jetty"]);
  assert.deepStrictEqual([p.variables[0].name, p.variables[0].type, p.variables[0].initialValue], ["has_token", "boolean", false]);
  const [start, line] = p.conversations[0].entries;
  assert.deepStrictEqual(start.fields, []);
  assert.deepStrictEqual([line.dialogueText, line.conditions, line.falseConditionAction], ["Tokens & coins", "1 < 2", "Passthrough"]);
  assert.deepStrictEqual(line.fields, [{ title: "fr", type: "Localization", value: "Jetons" }]);
  assert.strictEqual(p.conversations[0].links[0].priority, "High");
  const out = exportEntryProjectToChatMapperXML(p).content;
  assert.ok(out.includes('EmphasisColor1="#ff0000"') && out.includes("<UserScript>Variable["));
});

test("files of another kind are refused or reported, not read as empty", () => {
  assert.throws(() => importEntryProjectFromDialogueSystemCSV("name,age\nBob,3\n"), /not a Dialogue System CSV/);
  assert.strictEqual(importEntryProjectFromChatMapperXML("<ChatMapperProject><Title>x</Title></ChatMapperProject>").warnings.length, 1);
});

console.log(`\n${passed} tests passed`);
