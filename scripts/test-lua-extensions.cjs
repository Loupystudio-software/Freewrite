// Custom Lua functions, third-party packs, link conditions and their sync
// (issue #21, batch 2).
const path = require("path");
const assert = require("assert");

const core = require(path.join(__dirname, "../packages/core/dist/index.js"));
const {
  DS4ULuaRuntime,
  DialogueSimulationEngine,
  EntrySimulationEngine,
  migrateProjectToEntryModel,
  LegacyProjectSchema: ProjectSchema,
  LUA_PACKS,
  projectLuaFunctions,
  parseConditionLua,
  generateConditionLua,
  parseScriptLua,
  initYDocFromProject,
  extractProjectFromYDoc,
  syncProjectGlobalsToYDoc,
} = core;

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log("  ok -", name);
}

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const now = new Date().toISOString();
const dialogue = (n, text) => ({
  id: id(n), type: "dialogue", position: { x: 0, y: 0 }, metadata: {}, speakerId: null, conversantId: null,
  menuText: "", dialogueText: text, conditions: [], actions: [], conditionsString: "", script: "", sequence: "",
  falseConditionAction: "Block", priority: "Normal", fields: [],
});

const base = {
  format: "freewrite",
  schemaVersion: "1.0.0",
  project: { id: id(1), name: "Ext", createdAt: now, updatedAt: now },
  actors: [{ id: id(2), name: "Player", isPlayer: true }],
  variables: [{ id: id(10), name: "Gold", type: "number", initialValue: 20 }],
  metadata: { applicationVersion: "test" },
};

const project = ProjectSchema.parse({
  ...base,
  lua: {
    enabledPacks: ["invector", "opsive-ucc", "adventure-creator"],
    customFunctions: [
      {
        id: id(60),
        name: "IsRich",
        group: "Economy",
        params: [{ name: "Threshold", type: "number" }],
        returns: "boolean",
        action: false,
        simulator: 'return Variable["Gold"] >= Threshold',
      },
      { id: id(61), name: "PlayCutscene", params: [{ name: "Cutscene name", type: "string" }], returns: null, action: true },
      { id: id(62), name: "GetKarma", params: [], returns: "number", action: false },
      { id: id(63), name: "Broken", params: [], returns: "boolean", simulator: "return (" },
    ],
  },
  conversations: [
    {
      id: id(30),
      title: "Links",
      startNodeId: id(31),
      nodes: [
        { id: id(31), type: "start", position: { x: 0, y: 0 }, metadata: {}, label: "Start" },
        dialogue(32, "Rich path"),
        dialogue(33, "Poor path"),
      ],
      connections: [
        { id: id(50), sourceNodeId: id(31), targetNodeId: id(32), priority: 1, conditionsString: 'Variable["Gold"] >= 100' },
        { id: id(51), sourceNodeId: id(31), targetNodeId: id(33), priority: 0 },
      ],
    },
  ],
});

console.log("=== Lua extensions ===");

test("old projects load with empty Lua settings", () => {
  const p = ProjectSchema.parse(base);
  assert.deepStrictEqual(p.lua, { customFunctions: [], enabledPacks: [] });
});

test("packs and custom functions are offered to the editor", () => {
  const fns = projectLuaFunctions(project.lua);
  const names = fns.map((f) => f.name);
  for (const pack of LUA_PACKS) for (const f of pack.functions) assert.ok(names.includes(f.name), f.name);
  assert.ok(names.includes("IsRich") && names.includes("PlayCutscene"));
  assert.strictEqual(fns.find((f) => f.name === "IsRich").group, "Economy");
  assert.deepStrictEqual(projectLuaFunctions({ enabledPacks: [], customFunctions: [] }), []);
});

test("pack stand-ins keep state in the simulator", () => {
  const rt = new DS4ULuaRuntime(project);
  assert.ok(rt.executeScript("vAddHealth(-30); vAddItemByID(7, 2, true); vRemoveItemByID(7, 1)").success);
  assert.strictEqual(rt.runLua("vGetHealth()").result, 70);
  assert.strictEqual(rt.runLua("vGetItemCount(7)").result, 1);
  assert.ok(rt.executeScript('uccSetAttribute("Player", "Stamina", 40); uccAddItem("Player", "Rope", 3)').success);
  assert.strictEqual(rt.runLua('uccGetAttribute("Player", "Stamina")').result, 40);
  assert.strictEqual(rt.runLua('uccGetItemCount("Player", "Rope")').result, 3);
  assert.ok(rt.executeScript('acSetBoolean("DoorOpen", true); acIncItemCount("Key", 2)').success);
  assert.strictEqual(rt.evaluateCondition('acGetBoolean("DoorOpen") == true and acGetItemCount("Key") == 2').passed, true);
  assert.strictEqual(rt.runLua('acGetObjectiveStateByTitle("Escape", "Player")').result, "none");
  rt.destroy();
});

test("custom functions: simulator code, neutral defaults, load errors", () => {
  const rt = new DS4ULuaRuntime(project);
  assert.strictEqual(rt.evaluateCondition("IsRich(10)").passed, true);
  assert.strictEqual(rt.evaluateCondition("IsRich(50)").passed, false);
  assert.strictEqual(rt.runLua("GetKarma()").result, 0);
  assert.ok(rt.executeScript('PlayCutscene("intro")').success);
  assert.strictEqual(rt.getFunctionErrors().length, 1);
  assert.ok(rt.getFunctionErrors()[0].startsWith("Broken:"), rt.getFunctionErrors()[0]);
  rt.destroy();
  // Packs that are off are not defined.
  const plain = new DS4ULuaRuntime(ProjectSchema.parse(base));
  assert.strictEqual(plain.runLua("type(vGetHealth)").result, "nil");
  plain.destroy();
});

test("wizard parses calls to project functions", () => {
  const fns = projectLuaFunctions(project.lua);
  // A bare Boolean custom call becomes a row only when its function is known.
  assert.strictEqual(parseConditionLua("IsRich(10)", fns).conditions[0].kind, "call");
  assert.strictEqual(parseConditionLua("IsRich(10)").conditions[0].kind, "lua");
  const lua = generateConditionLua(parseConditionLua("(IsRich(10)) and (vGetHealth() > 50)", fns).conditions, "all");
  assert.strictEqual(lua, "(IsRich(10) == true) and (vGetHealth() > 50)");
  assert.deepStrictEqual(parseScriptLua('PlayCutscene("intro"); vAddHealth(5)').map((a) => a.kind), ["call", "call"]);
});

test("link conditions steer the simulator", () => {
  const poor = new DialogueSimulationEngine(project.conversations[0], project);
  assert.strictEqual(poor.start().history[0].text, "Poor path");
  const rich = new DialogueSimulationEngine(project.conversations[0], project, { Gold: 150 });
  assert.strictEqual(rich.start().history[0].text, "Rich path");
  // Migrated to entries, the link condition lives on a group and still steers.
  const entries = migrateProjectToEntryModel(project).project;
  const cid = entries.conversations[0].id;
  const said = (state) => state.history.filter((h) => h.text).map((h) => h.text);
  assert.ok(said(new EntrySimulationEngine(entries, cid).start()).includes("Poor path"));
  assert.ok(said(new EntrySimulationEngine(entries, cid, { Gold: 150 }).start()).includes("Rich path"));
});

test("Lua settings and migrated link conditions sync through the shared document", () => {
  const entries = migrateProjectToEntryModel(project).project;
  const doc = initYDocFromProject(entries);
  const back = extractProjectFromYDoc(doc);
  assert.deepStrictEqual(back.lua, project.lua);
  assert.ok(back.conversations[0].entries.some((e) => e.conditions === 'Variable["Gold"] >= 100'));
  syncProjectGlobalsToYDoc(doc, { ...entries, lua: { ...project.lua, enabledPacks: ["invector"] } });
  assert.deepStrictEqual(extractProjectFromYDoc(doc).lua.enabledPacks, ["invector"]);
});

console.log(`\n${passed} extension tests passed.`);
