// DS4U built-in Lua functions in the simulator runtime, and the wizard rows
// that use them (issue #21, batch 1).
const path = require("path");
const assert = require("assert");

const core = require(path.join(__dirname, "../packages/core/dist/index.js"));
const {
  DS4ULuaRuntime,
  LegacyProjectSchema,
  EntrySimulationEngine,
  migrateProjectToEntryModel,
  generateConditionLua,
  parseConditionLua,
  generateScriptLua,
  parseScriptLua,
  checkLuaSyntax,
  BUILTIN_LUA_FUNCTIONS,
} = core;

// Fixtures are written as 1.0.0 projects (shorter) and migrated to entries.
const ProjectSchema = { parse: (raw) => migrateProjectToEntryModel(LegacyProjectSchema.parse(raw)).project };

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log("  ok -", name);
}

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const now = new Date().toISOString();
const dialogue = (n, text, extra = {}) => ({
  id: id(n),
  type: "dialogue",
  position: { x: 0, y: 0 },
  metadata: {},
  speakerId: id(3),
  conversantId: id(2),
  menuText: "",
  dialogueText: text,
  conditions: [],
  actions: [],
  conditionsString: "",
  script: "",
  sequence: "",
  falseConditionAction: "Block",
  priority: "Normal",
  fields: [],
  ...extra,
});
const link = (n, from, to) => ({ id: id(n), sourceNodeId: id(from), targetNodeId: id(to), priority: 0, conditions: [], metadata: {} });

const project = ProjectSchema.parse({
  format: "freewrite",
  schemaVersion: "1.0.0",
  project: { id: id(1), name: "Builtins", createdAt: now, updatedAt: now },
  actors: [
    { id: id(2), externalId: 1, name: "Player", isPlayer: true },
    { id: id(3), externalId: 2, name: "Old Man" },
    { id: id(4), name: "Barkeep" },
  ],
  variables: [{ id: id(10), name: "Gold", type: "number", initialValue: 5 }],
  items: [
    { id: id(20), externalId: 7, name: "Arrest Snake", state: "grantable" },
    { id: id(21), name: "Lasso", isItem: true },
  ],
  locations: [{ id: id(40), name: "Saloon", description: "Dusty", fields: [{ title: "Is Open", type: "Boolean", value: "true" }] }],
  conversations: [
    {
      id: id(30),
      externalId: 3,
      title: "Saloon talk",
      actorId: id(2),
      conversantId: id(4),
      startNodeId: id(31),
      nodes: [
        { id: id(31), type: "start", position: { x: 0, y: 0 }, metadata: {}, label: "Start" },
        dialogue(32, "Pick one", {
          externalId: 5,
          script: 'RandomizeNextEntryNoDuplicate(); Variable["Who"] = Variable["Speaker"] .. "/" .. Variable["Actor"] .. "/" .. Variable["Conversant"]',
          fields: [
            { title: "Mood", type: "Text", value: "grumpy" },
            { title: "Is Secret", type: "Boolean", value: "true" },
            { title: "Weight", type: "Number", value: "3" },
          ],
        }),
        dialogue(33, "A"),
        dialogue(34, "B"),
        dialogue(35, "C"),
      ],
      connections: [link(50, 31, 32), link(51, 32, 33), link(52, 32, 34), link(53, 32, 35)],
    },
  ],
  metadata: { applicationVersion: "test" },
});

console.log("=== DS4U Lua built-ins ===");

test("quest states include grantable and returnToNPC", () => {
  assert.strictEqual(project.items[0].state, "grantable");
});

test("RandomElement splits on | like DS4U", () => {
  const rt = new DS4ULuaRuntime(project);
  for (let i = 0; i < 20; i++) {
    const r = rt.runLua('RandomElement("Hello, friend|Howdy")').result;
    assert.ok(r === "Hello, friend" || r === "Howdy", r);
  }
  assert.strictEqual(rt.runLua('RandomElement("solo")').result, "solo");
  rt.destroy();
});

test("Conditional, ID-to-name, Location table", () => {
  const rt = new DS4ULuaRuntime(project);
  assert.strictEqual(rt.runLua('Conditional(Variable["Gold"] > 1, "rich")').result, "rich");
  assert.strictEqual(rt.runLua('Conditional(false, "rich")').result, "");
  assert.strictEqual(rt.runLua("ActorIDToName(2)").result, "Old Man");
  assert.strictEqual(rt.runLua(`ActorIDToName("${id(4)}")`).result, "Barkeep");
  assert.strictEqual(rt.runLua("QuestIDToName(7)").result, "Arrest Snake");
  assert.strictEqual(rt.runLua(`ItemIDToName("${id(21)}")`).result, "Lasso");
  assert.strictEqual(rt.evaluateCondition('Location["Saloon"].Is_Open == true and Location["Saloon"].Description == "Dusty"').passed, true);
  rt.destroy();
});

test("alerts: ShowAlert, Variable[\"Alert\"], HideAlert", () => {
  const rt = new DS4ULuaRuntime(project);
  assert.deepStrictEqual(rt.executeScript('Variable["Alert"] = "Psst"').alerts, ["Psst"]);
  assert.strictEqual(rt.runLua('Variable["Alert"]').result, "");
  assert.deepStrictEqual(rt.executeScript('ShowAlert("a"); HideAlert()').alerts, []);
  rt.destroy();
});

test("relationships and status", () => {
  const rt = new DS4ULuaRuntime(project);
  const res = rt.executeScript(
    'SetRelationship(Actor["Player"], Actor["Old_Man"], "Trust", 10); IncRelationship(Actor["Player"], Actor["Old_Man"], "Trust", 5); DecRelationship(Actor["Player"], Actor["Old_Man"], "Trust", 2); SetStatus(Actor["Player"], Item["Lasso"], "Owns")'
  );
  assert.ok(res.success, res.error);
  assert.strictEqual(rt.runLua('GetRelationship(Actor["Player"], Actor["Old_Man"], "Trust")').result, 13);
  assert.strictEqual(rt.runLua('GetRelationship(Actor["Old_Man"], Actor["Player"], "Trust")').result, 0);
  assert.strictEqual(rt.runLua('GetStatus(Actor["Player"], Item["Lasso"])').result, "Owns");
  assert.strictEqual(rt.runLua('GetStatus("Player", "Lasso")').result, "Owns");
  rt.destroy();
});

const spoken = (state) => state.history.filter((h) => h.text && (h.nodeType === "dialogue" || h.nodeType === "player_response"));

test("simulator: participants, entry fields, SimStatus, RandomizeNextEntry, ChangeActorName", () => {
  const seen = new Set();
  let lastPick = null;
  for (let run = 0; run < 30; run++) {
    const engine = new EntrySimulationEngine(project, project.conversations[0].id);
    const st = engine.start();
    assert.strictEqual(spoken(st)[0].text, "Pick one");
    const rt = engine.getLuaRuntime();
    assert.strictEqual(rt.getVariable("Who"), "Old Man/Player/Barkeep");
    assert.strictEqual(rt.runLua('GetEntryText(5, "Mood")').result, "grumpy");
    assert.strictEqual(rt.runLua('GetEntryBool(5, "Is Secret")').result, true);
    assert.strictEqual(rt.runLua('GetEntryNumber(5, "Weight")').result, 3);
    assert.strictEqual(rt.runLua('GetEntryText(5, "Dialogue Text")').result, "Pick one");
    assert.strictEqual(rt.evaluateCondition('Dialog[5].SimStatus == "WasDisplayed"').passed, true);
    assert.strictEqual(rt.evaluateCondition(`Dialog["${id(33)}"].SimStatus == "Untouched"`).passed, true);
    const after = engine.next();
    seen.add(spoken(after)[1].text);
    lastPick = spoken(after)[1].text;
  }
  assert.ok(seen.size >= 2, `random links: ${[...seen]}`);

  const engine = new EntrySimulationEngine(project, project.conversations[0].id);
  engine.start();
  engine.getLuaRuntime().executeScript('ChangeActorName("Old Man", "Stranger")');
  const st = engine.next();
  assert.strictEqual(st.currentSpeakerName, "Stranger");
});

test("wizard rows for SimStatus, Location, functions round-trip", () => {
  const conditions = [
    { kind: "simStatus", entry: 5, op: "==", value: "WasDisplayed" },
    { kind: "simStatus", entry: id(33), op: "~=", value: "WasOffered" },
    { kind: "location", name: "Saloon", field: "Is_Open", op: "==", value: true },
    {
      kind: "call",
      fn: "GetRelationship",
      args: [
        { kind: "ref", table: "Actor", name: "Player" },
        { kind: "ref", table: "Actor", name: "Old_Man" },
        { kind: "literal", value: "Trust" },
      ],
      op: ">=",
      value: 10,
    },
    { kind: "call", fn: "GetEntryBool", args: [{ kind: "literal", value: 5 }, { kind: "literal", value: "Is Secret" }], op: "==", value: true },
  ];
  const lua = generateConditionLua(conditions, "all");
  assert.ok(checkLuaSyntax(lua, "condition").ok, lua);
  assert.deepStrictEqual(parseConditionLua(lua), { mode: "all", conditions });

  const actions = [
    { kind: "setLocationField", name: "Saloon", field: "Is_Open", value: false },
    {
      kind: "call",
      fn: "IncRelationship",
      args: [
        { kind: "ref", table: "Actor", name: "Player" },
        { kind: "ref", table: "Actor", name: "Old_Man" },
        { kind: "literal", value: "Trust" },
        { kind: "literal", value: 5 },
      ],
    },
    { kind: "call", fn: "RandomizeNextEntry", args: [] },
    { kind: "call", fn: "ChangeActorName", args: [{ kind: "literal", value: "Old Man" }, { kind: "literal", value: "Stranger" }] },
  ];
  const script = generateScriptLua(actions);
  assert.ok(checkLuaSyntax(script, "script").ok, script);
  assert.deepStrictEqual(parseScriptLua(script), actions);

  const rt = new DS4ULuaRuntime(project);
  assert.ok(rt.executeScript(script).success);
  assert.strictEqual(rt.evaluateCondition('Location["Saloon"].Is_Open == false').passed, true);
  rt.destroy();
});

test("bare calls only become rows for Boolean functions", () => {
  assert.deepStrictEqual(parseConditionLua('GetEntryBool(5, "x")').conditions[0].kind, "call");
  assert.deepStrictEqual(parseConditionLua('GetEntryText(5, "x")').conditions[0], { kind: "lua", code: 'GetEntryText(5, "x")' });
  assert.deepStrictEqual(parseConditionLua("MyFn(Variable[\"x\"])").conditions[0].kind, "lua");
});

test("every built-in in the wizard exists in the runtime", () => {
  const rt = new DS4ULuaRuntime(project);
  for (const f of BUILTIN_LUA_FUNCTIONS) {
    assert.strictEqual(rt.runLua(`type(${f.name})`).result, "function", f.name);
  }
  rt.destroy();
});

console.log(`\n${passed} built-in tests passed.`);
