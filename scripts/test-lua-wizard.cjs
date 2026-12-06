// Tests for the point-and-click Lua wizard (issue #21): generation, parsing,
// round-trips, syntax checks and evaluation in the DS4U Lua runtime.
const path = require("path");
const assert = require("assert");

const core = require(path.join(__dirname, "../packages/core/dist/index.js"));
const {
  DS4ULuaRuntime,
  generateConditionLua,
  parseConditionLua,
  appendConditionLua,
  generateScriptLua,
  parseScriptLua,
  appendScriptLua,
  checkLuaSyntax,
  luaIndex,
} = core;

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log("  ok -", name);
}

console.log("=== Lua wizard ===");

const project = {
  format: "freewrite",
  schemaVersion: "1.0.0",
  project: {
    id: "99999999-9999-9999-9999-999999999999",
    name: "Wizard",
    description: "",
    author: "",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
  actors: [
    {
      id: "11111111-1111-1111-1111-111111111111",
      name: "Old Man",
      isPlayer: false,
      description: "",
      pictures: [],
      portrait: null,
      color: "#fff",
      fields: [{ title: "Age", type: "Number", value: "80" }],
      metadata: {},
    },
  ],
  conversations: [],
  variables: [
    { id: "22222222-2222-2222-2222-222222222221", name: "Deputized", type: "boolean", initialValue: true, description: "" },
    { id: "22222222-2222-2222-2222-222222222222", name: "Global.Temperature", type: "number", initialValue: 20, description: "" },
    { id: "22222222-2222-2222-2222-222222222223", name: "Kiss/Kill", type: "string", initialValue: "kiss", description: "" },
  ],
  items: [
    {
      id: "33333333-3333-3333-3333-333333333333",
      name: "Arrest Snake",
      isItem: false,
      state: "unassigned",
      description: "",
      successDescription: "",
      failureDescription: "",
      fields: [],
      metadata: {},
    },
  ],
  locations: [],
  documents: [],
  metadata: { applicationVersion: "test", exportSettings: {} },
};

test("generates the reference example", () => {
  const lua = generateConditionLua(
    [
      { kind: "quest", name: "Arrest Snake", op: "==", value: "unassigned" },
      { kind: "variable", name: "Deputized", op: "==", value: true },
    ],
    "all"
  );
  assert.strictEqual(lua, '(CurrentQuestState("Arrest Snake") == "unassigned") and (Variable["Deputized"] == true)');
});

test("single condition has no parentheses", () => {
  assert.strictEqual(
    generateConditionLua([{ kind: "variable", name: "Global.Temperature", op: ">=", value: 30 }]),
    'Variable["Global.Temperature"] >= 30'
  );
});

test("uses DS4U table indices", () => {
  assert.strictEqual(luaIndex("Kiss/Kill"), "Kiss_Kill");
  assert.strictEqual(luaIndex("Old Man (2)"), "Old_Man__2_");
  assert.strictEqual(
    generateConditionLua([{ kind: "actor", name: "Old Man", field: "Age", op: ">", value: 18 }]),
    'Actor["Old_Man"].Age > 18'
  );
});

const conditionCases = [
  { mode: "all", conditions: [{ kind: "variable", name: "Deputized", op: "~=", value: false }] },
  {
    mode: "any",
    conditions: [
      { kind: "quest", name: "Arrest Snake", op: "~=", value: "success" },
      { kind: "questEntry", name: "Arrest Snake", entry: 2, op: "==", value: "active" },
      { kind: "variable", name: "Kiss_Kill", op: "==", value: 'say "hi"\nand or' },
      { kind: "item", name: "Sword", field: "Count", op: "<=", value: 3 },
      { kind: "lua", code: 'math.random(10) > 5 and Variable["x"]' },
    ],
  },
];

test("conditions round-trip through parse", () => {
  for (const c of conditionCases) {
    const lua = generateConditionLua(c.conditions, c.mode);
    const parsed = parseConditionLua(lua);
    // The raw clause containing a nested "and" is wrapped, so it stays one row.
    assert.deepStrictEqual(parsed, c, lua);
    assert.strictEqual(generateConditionLua(parsed.conditions, parsed.mode), lua);
  }
});

test("mixed and/or stays one raw row", () => {
  const src = 'Variable["a"] == 1 and Variable["b"] == 2 or Variable["c"] == 3';
  assert.deepStrictEqual(parseConditionLua(src), { mode: "all", conditions: [{ kind: "lua", code: src }] });
});

test("bare and negated variable checks parse", () => {
  const r = parseConditionLua('Variable["A"] and not Variable["B"]');
  assert.deepStrictEqual(r.conditions, [
    { kind: "variable", name: "A", op: "==", value: true },
    { kind: "variable", name: "B", op: "==", value: false },
  ]);
});

test("append keeps existing conditions", () => {
  assert.strictEqual(appendConditionLua("x == 1", "y == 2"), "(x == 1) and (y == 2)");
  assert.strictEqual(appendConditionLua("", "y == 2"), "y == 2");
});

const actions = [
  { kind: "setVariable", name: "Deputized", op: "=", value: false },
  { kind: "setVariable", name: "Global.Temperature", op: "+=", value: 5 },
  { kind: "setVariable", name: "Kiss_Kill", op: "=", value: "kill; or not" },
  { kind: "setVariable", name: "Deputized", op: "toggle", value: true },
  { kind: "setQuest", name: "Arrest Snake", value: "active" },
  { kind: "setQuestEntry", name: "Arrest Snake", entry: 1, value: "success" },
  { kind: "setActorField", name: "Old_Man", field: "Age", value: 81 },
  { kind: "alert", value: "Snake arrested!" },
  { kind: "lua", code: "Variable[\"Gold\"] = math.max(0, 5)" },
];

test("scripts round-trip through parse", () => {
  const lua = generateScriptLua(actions);
  assert.ok(checkLuaSyntax(lua, "script").ok, lua);
  assert.deepStrictEqual(parseScriptLua(lua), actions);
  assert.strictEqual(generateScriptLua(parseScriptLua(lua)), lua);
});

test("block scripts stay raw", () => {
  const src = 'if Variable["a"] then\n  Variable["b"] = 1\nend';
  assert.deepStrictEqual(parseScriptLua(src), [{ kind: "lua", code: src }]);
  const multi = 'Variable["a"] = 1 +\n 2';
  assert.deepStrictEqual(parseScriptLua(multi), [{ kind: "lua", code: multi }]);
  assert.strictEqual(appendScriptLua("a = 1", "b = 2"), "a = 1\nb = 2");
});

test("syntax checker reports errors", () => {
  assert.ok(checkLuaSyntax('Variable["a"] == 1', "condition").ok);
  const bad = checkLuaSyntax('Variable["a"] ==', "condition");
  assert.ok(!bad.ok && bad.error && bad.line === 1, JSON.stringify(bad));
  assert.ok(!checkLuaSyntax("x = = 1", "script").ok);
  assert.ok(!checkLuaSyntax("x = 1", "condition").ok);
});

test("generated Lua runs in the simulator runtime", () => {
  const rt = new DS4ULuaRuntime(project);
  const cond = generateConditionLua(conditionCases[1].conditions.slice(0, 1).concat([
    { kind: "variable", name: "Kiss/Kill", op: "==", value: "kiss" },
    { kind: "actor", name: "Old Man", field: "Age", op: "==", value: 80 },
    { kind: "variable", name: "Global.Temperature", op: "<", value: 25 },
  ]), "all");
  assert.deepStrictEqual(rt.evaluateCondition(cond), { passed: true }, cond);

  const script = generateScriptLua(actions.slice(0, 8));
  const res = rt.executeScript(script);
  assert.ok(res.success, res.error);
  assert.deepStrictEqual(res.alerts, ["Snake arrested!"]);
  assert.strictEqual(rt.evaluateCondition('CurrentQuestState("Arrest Snake") == "active"').passed, true);
  assert.strictEqual(rt.evaluateCondition('CurrentQuestEntryState("Arrest Snake", 1) == "success"').passed, true);
  assert.strictEqual(rt.evaluateCondition('Actor["Old_Man"].Age == 81').passed, true);
  assert.strictEqual(rt.getVariable("Global.Temperature"), 25);
  assert.strictEqual(rt.getVariable("Kiss/Kill"), "kill; or not");
  assert.strictEqual(rt.getVariable("Deputized"), true); // false, then toggled
  // Raw names still resolve to the DS4U index.
  assert.strictEqual(rt.evaluateCondition('Variable["Kiss/Kill"] == Variable["Kiss_Kill"]').passed, true);
  rt.destroy();
});

console.log(`\n${passed} Lua wizard tests passed.`);
