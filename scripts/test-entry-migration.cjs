// Migration from schema 1.0.0 (typed nodes) to 2.0.0 (DS4U entries).
const path = require("path");
const fs = require("fs");
const assert = require("assert");

const core = require(path.join(__dirname, "../packages/core/dist/index.js"));
const {
  LegacyProjectSchema: ProjectSchema,
  EntryProjectSchema,
  migrateProjectToEntryModel,
  deserializeEntryProject,
  checkEntryProject,
  getStartEntry,
  isPlayerEntry,
  isConnectorLink,
  rankPriorities,
  legacyExpressionLua,
  checkLuaSyntax,
} = core;

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log("  ok -", name);
}

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const now = new Date().toISOString();
const node = (n, type, extra = {}) => ({ id: id(n), type, position: { x: n * 100, y: 0 }, metadata: {}, ...extra });
const line = (n, text, speakerId = id(2)) =>
  node(n, "dialogue", { speakerId, dialogueText: text });
const reply = (n, text, speakerId = id(3)) =>
  node(n, "player_response", { speakerId, responseText: text });
const link = (n, from, to, extra = {}) => ({ id: id(n), sourceNodeId: id(from), targetNodeId: id(to), ...extra });

function project(conversations, extra = {}) {
  return ProjectSchema.parse({
    format: "freewrite",
    schemaVersion: "1.0.0",
    project: { id: id(1), name: "Migration", createdAt: now, updatedAt: now },
    actors: [
      { id: id(2), name: "Mira", isPlayer: false },
      { id: id(3), name: "Player", isPlayer: true },
    ],
    variables: [
      { id: id(10), name: "Gold", type: "number", initialValue: 20 },
      { id: id(11), name: "Has Key", type: "boolean", initialValue: false },
    ],
    metadata: { applicationVersion: "test" },
    conversations: conversations.map((c, i) => ({
      id: id(900 + i),
      title: `Conv ${i}`,
      actorId: id(3),
      conversantId: id(2),
      ...c,
    })),
    ...extra,
  });
}

function migrate(p) {
  const r = migrateProjectToEntryModel(p);
  EntryProjectSchema.parse(r.project);
  assert.deepStrictEqual(checkEntryProject(r.project), []);
  for (const conv of r.project.conversations) {
    for (const e of conv.entries) {
      if (e.conditions) assert.ok(checkLuaSyntax(e.conditions, "condition").ok, `condition Lua: ${e.conditions}`);
      if (e.script) assert.ok(checkLuaSyntax(e.script, "script").ok, `script Lua: ${e.script}`);
    }
  }
  return r;
}
const entry = (conv, n) => conv.entries.find((e) => e.id === id(n));
const linksFrom = (conv, n) => conv.links.filter((l) => l.sourceEntryId === id(n));

console.log("=== Entry model migration ===");

test("example project migrates to valid 2.0.0", () => {
  const raw = fs.readFileSync(path.join(__dirname, "../fixtures/example-project.json"), "utf8");
  const { project: p, warnings } = deserializeEntryProject(raw);
  assert.strictEqual(p.schemaVersion, "2.0.0");
  assert.deepStrictEqual(checkEntryProject(p), []);
  const conv = p.conversations[0];
  const start = getStartEntry(conv);
  assert.strictEqual(start.externalId, 0);
  assert.strictEqual(start.description, "Arrival");
  assert.ok(conv.entries.every((e) => ["start", "entry", "group"].includes(e.kind)));
  const players = conv.entries.filter((e) => isPlayerEntry(e, conv, p.actors));
  assert.strictEqual(players.length, 2);
  assert.ok(players.every((e) => e.dialogueText.length > 0));
  const action = conv.entries.find((e) => e.script.includes("HasMetMira"));
  assert.strictEqual(action.script, 'Variable["HasMetMira"] = true;');
  assert.strictEqual(action.sequence, "Continue()");
  assert.ok(warnings.some((w) => w.includes("End node")));
  assert.strictEqual(conv.links.some((l) => !conv.entries.find((e) => e.id === l.destEntryId)), false);
});

test("2.0.0 files load unchanged", () => {
  const raw = fs.readFileSync(path.join(__dirname, "../fixtures/example-project.json"), "utf8");
  const first = deserializeEntryProject(raw).project;
  const again = deserializeEntryProject(JSON.stringify(first));
  assert.deepStrictEqual(again.project, JSON.parse(JSON.stringify(first)));
  assert.deepStrictEqual(again.warnings, []);
});

test("player responses keep or gain a player actor", () => {
  const p = project([
    {
      startNodeId: id(20),
      nodes: [node(20, "start", { label: "Start" }), line(21, "Hi"), reply(22, "Hello"), reply(23, "No speaker", null), reply(24, "NPC speaker", id(2))],
      connections: [link(40, 20, 21), link(41, 21, 22), link(42, 21, 23), link(43, 21, 24)],
    },
  ]);
  const { project: out, warnings } = migrate(p);
  const conv = out.conversations[0];
  assert.ok(isPlayerEntry(entry(conv, 22), conv, out.actors));
  assert.strictEqual(entry(conv, 23).actorId, id(3));
  assert.ok(isPlayerEntry(entry(conv, 23), conv, out.actors));
  assert.ok(!isPlayerEntry(entry(conv, 24), conv, out.actors));
  assert.ok(warnings.some((w) => w.includes("non-player actor")));
  assert.strictEqual(getStartEntry(conv).description, "");
});

test("NPC lines with no speaker stay NPC when the conversation actor is the player", () => {
  const p = project([{ startNodeId: id(20), nodes: [node(20, "start"), line(21, "Hi", null)], connections: [link(40, 20, 21)] }]);
  const conv = migrate(p).project.conversations[0];
  assert.strictEqual(entry(conv, 21).actorId, id(2));
});

test("condition node becomes a group with the expression on the true branch", () => {
  const p = project([
    {
      startNodeId: id(20),
      nodes: [node(20, "start"), node(21, "condition", { expression: "Gold >= 10" }), line(22, "Rich"), line(23, "Poor")],
      connections: [link(40, 20, 21), link(41, 21, 22), link(42, 21, 23)],
    },
  ]);
  const conv = migrate(p).project.conversations[0];
  assert.strictEqual(entry(conv, 21).kind, "group");
  assert.strictEqual(entry(conv, 21).conditions, "");
  assert.strictEqual(entry(conv, 22).conditions, 'Variable["Gold"] >= 10');
  assert.strictEqual(entry(conv, 23).conditions, "");
  assert.deepStrictEqual(linksFrom(conv, 21).map((l) => l.priority), ["Normal", "BelowNormal"]);
});

test("condition on a shared destination goes on an inserted group", () => {
  const p = project([
    {
      startNodeId: id(20),
      nodes: [node(20, "start"), node(21, "condition", { expression: "Has Key" }), line(22, "Door opens"), line(23, "Knock")],
      connections: [link(40, 20, 21), link(41, 21, 22), link(42, 21, 23), link(43, 23, 22)],
    },
  ]);
  const conv = migrate(p).project.conversations[0];
  assert.strictEqual(entry(conv, 22).conditions, "");
  const first = linksFrom(conv, 21)[0];
  const group = conv.entries.find((e) => e.id === first.destEntryId);
  assert.strictEqual(group.kind, "group");
  assert.strictEqual(group.conditions, 'Variable["Has_Key"] == true');
  assert.deepStrictEqual(conv.links.filter((l) => l.sourceEntryId === group.id).map((l) => l.destEntryId), [id(22)]);
});

test("link conditions move to the destination entry", () => {
  const p = project([
    {
      startNodeId: id(20),
      nodes: [node(20, "start"), line(21, "Hi"), reply(22, "Pay", id(3)), reply(23, "Leave", id(3))],
      connections: [
        link(40, 20, 21),
        link(41, 21, 22, { conditionsString: 'Variable["Gold"] >= 5' }),
        link(42, 21, 23, { conditions: [{ variableName: "Gold", operator: "lessThan", value: 5 }] }),
      ],
    },
  ]);
  const conv = migrate(p).project.conversations[0];
  assert.strictEqual(entry(conv, 22).conditions, 'Variable["Gold"] >= 5');
  assert.strictEqual(entry(conv, 23).conditions, 'Variable["Gold"] < 5');
  assert.strictEqual(conv.entries.length, 4);
});

test("link condition combines with an existing entry condition", () => {
  const p = project([
    {
      startNodeId: id(20),
      nodes: [node(20, "start"), line(21, "Hi", id(2))],
      connections: [link(40, 20, 21, { conditionsString: "a == 1" })],
    },
  ]);
  p.conversations[0].nodes[1].conditionsString = "b == 2";
  const conv = migrate(p).project.conversations[0];
  assert.strictEqual(entry(conv, 21).conditions, "(b == 2) and (a == 1)");
});

test("End nodes, comments and Start nodes", () => {
  const p = project([
    {
      startNodeId: id(20),
      nodes: [
        node(20, "start", { label: "Start", metadata: { sequence: "Fade(in)", script: "x = 1", conditions: "" } }),
        node(21, "start", { label: "Old start" }),
        line(22, "Bye"),
        node(23, "end", { label: "End" }),
        node(24, "comment", { text: "Rewrite this" }),
      ],
      connections: [link(40, 20, 22), link(41, 22, 23), link(42, 21, 22)],
    },
  ]);
  const { project: out, warnings } = migrate(p);
  const conv = out.conversations[0];
  const start = getStartEntry(conv);
  assert.strictEqual(start.id, id(20));
  assert.strictEqual(start.sequence, "Fade(in)");
  assert.strictEqual(start.script, "x = 1");
  assert.deepStrictEqual(start.metadata, {});
  assert.strictEqual(entry(conv, 21).kind, "group");
  assert.strictEqual(entry(conv, 23), undefined);
  assert.deepStrictEqual(linksFrom(conv, 22), []);
  assert.deepStrictEqual(conv.notes, [{ id: id(24), position: { x: 2400, y: 0 }, title: "", text: "Rewrite this", color: null }]);
  assert.ok(warnings.some((w) => w.includes("extra Start node")));
});

test("conversation without a Start node gets a START entry", () => {
  const p = project([{ startNodeId: null, nodes: [line(21, "First"), line(22, "Second")], connections: [link(40, 21, 22)] }]);
  const conv = migrate(p).project.conversations[0];
  const start = getStartEntry(conv);
  assert.ok(start);
  assert.strictEqual(start.externalId, 0);
  assert.deepStrictEqual(linksFrom(conv, 0).length, 0);
  assert.deepStrictEqual(conv.links.filter((l) => l.sourceEntryId === start.id).map((l) => l.destEntryId), [id(21)]);
});

test("external ids keep 0 for START and stay unique", () => {
  const p = project([
    {
      startNodeId: id(20),
      nodes: [node(20, "start", { externalId: 5 }), line(21, "A"), line(22, "B"), line(23, "C")],
      connections: [link(40, 20, 21)],
    },
  ]);
  p.conversations[0].nodes[1].externalId = 0;
  p.conversations[0].nodes[2].externalId = 7;
  p.conversations[0].nodes[3].externalId = 7;
  const conv = migrate(p).project.conversations[0];
  assert.strictEqual(getStartEntry(conv).externalId, 0);
  assert.strictEqual(entry(conv, 21).externalId, null);
  assert.strictEqual(entry(conv, 22).externalId, 7);
  assert.strictEqual(entry(conv, 23).externalId, null);
});

test("integer priorities map to DS4U levels by rank", () => {
  assert.deepStrictEqual(rankPriorities([0, 0]), ["Normal", "Normal"]);
  assert.deepStrictEqual(rankPriorities([1, 0, -1]), ["AboveNormal", "Normal", "BelowNormal"]);
  assert.deepStrictEqual(rankPriorities([5, 2, 0, -1, -9]), ["High", "AboveNormal", "Normal", "BelowNormal", "Low"]);
  let merged = false;
  rankPriorities([3, 2, 1], () => (merged = true));
  assert.ok(merged);
});

test("links to player responses keep one level, ordered by old priority", () => {
  const p = project([
    {
      startNodeId: id(20),
      nodes: [node(20, "start"), line(21, "Q"), reply(22, "Low"), reply(23, "High")],
      connections: [link(40, 20, 21), link(41, 21, 22, { priority: 0 }), link(42, 21, 23, { priority: 3 })],
    },
  ]);
  const conv = migrate(p).project.conversations[0];
  assert.deepStrictEqual(linksFrom(conv, 21).map((l) => [l.destEntryId, l.priority]), [[id(23), "Normal"], [id(22), "Normal"]]);
});

test("action nodes become script entries", () => {
  const p = project(
    [
      {
        startNodeId: id(20),
        nodes: [
          node(20, "start"),
          node(21, "action", { actionType: "set_variable", parameters: { variable: "Gold", value: 50 } }),
          node(22, "action", { actionType: "PlayCutscene", parameters: { Name: "intro" } }),
          node(23, "action", { actionType: "shake_camera", parameters: { strength: 2 } }),
        ],
        connections: [link(40, 20, 21), link(41, 21, 22), link(42, 22, 23)],
      },
    ],
    { lua: { customFunctions: [{ id: id(60), name: "PlayCutscene", params: [{ name: "Name", type: "string" }] }] } }
  );
  const { project: out, warnings } = migrate(p);
  const conv = out.conversations[0];
  assert.strictEqual(entry(conv, 21).script, 'Variable["Gold"] = 50;');
  assert.strictEqual(entry(conv, 22).script, 'PlayCutscene("intro");');
  assert.strictEqual(entry(conv, 23).script, '-- Freewrite action: shake_camera {"strength":2}');
  assert.ok(conv.entries.filter((e) => e.kind === "entry").every((e) => e.sequence === "Continue()" && e.dialogueText === ""));
  assert.strictEqual(warnings.filter((w) => w.includes("no Lua equivalent")).length, 1);
});

test("legacy structured actions and conditions on entries become Lua", () => {
  const p = project([
    {
      startNodeId: id(20),
      nodes: [
        node(20, "start"),
        line(21, "Hi", id(2)),
      ],
      connections: [link(40, 20, 21)],
    },
  ]);
  Object.assign(p.conversations[0].nodes[1], {
    script: "Alert(1)",
    conditions: [{ variableId: id(11), operator: "equals", value: true }],
    actions: [{ variableName: "Gold", value: 3 }],
  });
  const conv = migrate(p).project.conversations[0];
  assert.strictEqual(entry(conv, 21).conditions, 'Variable["Has_Key"] == true');
  assert.strictEqual(entry(conv, 21).script, 'Alert(1)\nVariable["Gold"] = 3;');
});

test("legacy expressions", () => {
  const p = project([]);
  assert.strictEqual(legacyExpressionLua("", p), "");
  assert.strictEqual(legacyExpressionLua("true", p), "");
  assert.strictEqual(legacyExpressionLua("Gold != 3", p), 'Variable["Gold"] ~= 3');
  assert.strictEqual(legacyExpressionLua('Gold == "x"', p), 'Variable["Gold"] == "x"');
  assert.strictEqual(legacyExpressionLua("Gold > Has Key", p), 'Variable["Gold"] > Variable["Has_Key"]');
  assert.strictEqual(legacyExpressionLua('Variable["Gold"] >= 1', p), 'Variable["Gold"] >= 1');
  assert.strictEqual(legacyExpressionLua("a != b && c", p), "a ~= b  and  c");
});

test("links stay in their conversation", () => {
  const p = project([{ startNodeId: id(20), nodes: [node(20, "start"), line(21, "A")], connections: [link(40, 20, 21)] }]);
  const conv = migrate(p).project.conversations[0];
  assert.ok(conv.links.every((l) => l.destConversationId === null && !isConnectorLink(l, conv.id)));
});

test("checkEntryProject reports broken models", () => {
  const p = migrate(project([{ startNodeId: id(20), nodes: [node(20, "start"), line(21, "A")], connections: [link(40, 20, 21)] }])).project;
  const conv = p.conversations[0];
  conv.links.push({ id: id(70), sourceEntryId: id(21), destConversationId: id(999), destEntryId: id(20), priority: "Normal", metadata: {} });
  conv.entries.push({ ...conv.entries[0], id: id(71) });
  const codes = checkEntryProject(p).map((i) => i.code).sort();
  assert.deepStrictEqual(codes, ["DUPLICATE_ENTRY_ID", "LINK_DEST_CONVERSATION_MISSING", "START_COUNT"]);
});

console.log(`\n${passed} tests passed`);
