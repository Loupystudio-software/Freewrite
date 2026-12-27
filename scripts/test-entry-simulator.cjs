// Simulator for the DS4U entry model (schema 2.0.0).
const path = require("path");
const fs = require("fs");
const assert = require("assert");

const core = require(path.join(__dirname, "../packages/core/dist/index.js"));
const { EntryProjectSchema, EntrySimulationEngine, deserializeEntryProject } = core;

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

let ext = 1;
const start = (n, extra = {}) => ({ id: id(n), externalId: 0, kind: "start", position: { x: 0, y: 0 }, ...extra });
const npc = (n, text, extra = {}) => ({ id: id(n), externalId: ext++, kind: "entry", actorId: NPC, dialogueText: text, position: { x: 0, y: 0 }, ...extra });
const pc = (n, text, extra = {}) => ({ id: id(n), externalId: ext++, kind: "entry", actorId: PC, dialogueText: text, position: { x: 0, y: 0 }, ...extra });
const group = (n, extra = {}) => ({ id: id(n), externalId: ext++, kind: "group", position: { x: 0, y: 0 }, ...extra });
const link = (from, to, priority = "Normal", destConversationId = null) => ({
  id: id(5000 + from * 10 + (to % 10) + Math.floor(Math.random() * 1e6) * 100),
  sourceEntryId: id(from),
  destEntryId: id(to),
  priority,
  destConversationId,
});

function project(convs) {
  return EntryProjectSchema.parse({
    format: "freewrite",
    schemaVersion: "2.0.0",
    project: { id: id(1), name: "Sim", createdAt: now, updatedAt: now },
    actors: [
      { id: NPC, name: "Mira", isPlayer: false },
      { id: PC, name: "Player", isPlayer: true },
    ],
    variables: [
      { id: id(10), name: "Gold", type: "number", initialValue: 20 },
      { id: id(11), name: "Visited", type: "boolean", initialValue: false },
    ],
    metadata: { applicationVersion: "test" },
    conversations: convs.map((c, i) => ({ id: id(900 + i), externalId: i + 1, title: `Conv ${i}`, actorId: PC, conversantId: NPC, ...c })),
  });
}
const sim = (p, opts, convIndex = 0) => new EntrySimulationEngine(p, p.conversations[convIndex].id, undefined, opts);
const lines = (s) => s.history.filter((h) => h.nodeType === "dialogue" || h.nodeType === "player_response").map((h) => h.text);
const menu = (s) => s.availableChoices.map((c) => c.responseText);

console.log("=== Entry simulator ===");

test("NPC line, response menu, NPC line, end", () => {
  const p = project([{
    entries: [start(1), npc(2, "Hello"), pc(3, "Hi"), pc(4, "Bye", { menuText: "Leave" }), npc(5, "See you")],
    links: [link(1, 2), link(2, 3), link(2, 4), link(3, 5)],
  }]);
  const e = sim(p);
  let s = e.start();
  assert.strictEqual(s.status, "waiting_for_choice");
  assert.deepStrictEqual(lines(s), ["Hello"]);
  assert.deepStrictEqual(menu(s), ["Hi", "Bye"]);
  assert.strictEqual(s.availableChoices[1].menuText, "Leave");
  s = e.choose(id(3));
  assert.strictEqual(s.status, "running");
  s = e.next();
  assert.strictEqual(s.status, "ended");
  assert.deepStrictEqual(lines(s), ["Hello", "Hi", "See you"]);
  assert.strictEqual(s.history[s.history.length - 1].nodeType, "end");
});

test("first priority level with a valid entry wins", () => {
  const p = project([{
    entries: [start(1), npc(2, "Rich", { conditions: 'Variable["Gold"] >= 100' }), npc(3, "Normal"), npc(4, "Low")],
    links: [link(1, 2, "High"), link(1, 3), link(1, 4, "Low")],
  }]);
  assert.deepStrictEqual(lines(sim(p).start()), ["Normal"]);
  const e = sim(p);
  e.setVariable("Gold", 500);
  assert.deepStrictEqual(lines(e.start()), ["Rich"]);
});

test("responses at a lower level are hidden when a higher level has any", () => {
  const p = project([{
    entries: [start(1), npc(2, "Q"), pc(3, "Special"), pc(4, "Plain")],
    links: [link(1, 2), link(2, 3, "AboveNormal"), link(2, 4)],
  }]);
  assert.deepStrictEqual(menu(sim(p).start()), ["Special"]);
});

test("Block skips a false entry, Passthrough evaluates its children", () => {
  const p = project([{
    entries: [
      start(1),
      npc(2, "Blocked", { conditions: "false" }),
      npc(3, "Passed", { conditions: "false", falseConditionAction: "Passthrough" }),
      npc(4, "Child of blocked"),
      npc(5, "Child of passthrough"),
    ],
    links: [link(1, 2), link(1, 3), link(2, 4), link(3, 5)],
  }]);
  assert.deepStrictEqual(lines(sim(p).start()), ["Child of passthrough"]);
});

test("group entries: condition gates, script runs only when passed through", () => {
  const p = project([{
    entries: [
      start(1),
      group(2, { conditions: 'Variable["Gold"] > 100', script: 'Variable["Visited"] = true' }),
      group(3, { script: 'Variable["Gold"] = Variable["Gold"] + 1' }),
      npc(4, "Rich branch"),
      npc(5, "Plain branch"),
    ],
    links: [link(1, 2), link(1, 3), link(2, 4), link(3, 5)],
  }]);
  const s = sim(p).start();
  assert.deepStrictEqual(lines(s), ["Plain branch"]);
  assert.strictEqual(s.variables.Visited, false);
  assert.strictEqual(s.variables.Gold, 21);
  assert.ok(s.history.some((h) => h.nodeType === "group" && h.nodeId === id(3)));
});

test("NPC entries take precedence over player entries", () => {
  const p = project([{
    entries: [start(1), npc(2, "Q"), pc(3, "Answer"), npc(4, "Interrupt")],
    links: [link(1, 2), link(2, 3), link(2, 4)],
  }]);
  const e = sim(p);
  const s = e.start();
  assert.strictEqual(s.status, "running");
  assert.deepStrictEqual(s.availableChoices, []);
  assert.deepStrictEqual(lines(e.next()), ["Q", "Interrupt"]);
});

test("entries with no text run their script and continue", () => {
  const p = project([{
    entries: [start(1), npc(2, "", { script: 'Variable["Gold"] = 99', sequence: "Continue()" }), npc(3, "Gold is [var=Gold]")],
    links: [link(1, 2), link(2, 3)],
  }]);
  const s = sim(p).start();
  assert.deepStrictEqual(lines(s), ["Gold is 99"]);
  assert.ok(s.history.some((h) => h.nodeType === "action"));
});

test("links into another conversation", () => {
  const p = project([
    { entries: [start(1), npc(2, "Go see the smith")], links: [link(1, 2), link(2, 12, "Normal", id(901))] },
    { entries: [start(11), npc(12, "Smith here"), pc(13, "Thanks")], links: [link(11, 12), link(12, 13)] },
  ]);
  const e = sim(p);
  let s = e.start();
  s = e.next();
  assert.strictEqual(s.conversationId, id(901));
  const jump = s.history.find((h) => h.nodeType === "jump");
  assert.strictEqual(jump.text, "Conv 1");
  assert.deepStrictEqual(lines(s), ["Go see the smith", "Smith here"]);
  assert.deepStrictEqual(menu(s), ["Thanks"]);
  const smith = p.conversations[1].entries.find((x) => x.id === id(12));
  assert.strictEqual(e.getLuaRuntime().runLua(`Dialog[${smith.externalId}].SimStatus`).result, "WasDisplayed");
});

test("a link to another conversation's START plays that conversation", () => {
  const p = project([
    { entries: [start(1), npc(2, "Off you go")], links: [link(1, 2), link(2, 11, "Normal", id(901))] },
    {
      entries: [start(11, { conditions: "true" }), npc(12, "Welcome", { conditions: "false" }), npc(13, "Back again")],
      links: [link(11, 12), link(11, 13, "Low")],
    },
  ]);
  const e = sim(p);
  e.start();
  const s = e.next();
  assert.strictEqual(s.conversationId, id(901));
  assert.deepStrictEqual(lines(s), ["Off you go", "Back again"]);
});

test("START of the same conversation is never a link target", () => {
  const p = project([{ entries: [start(1), npc(2, "Once")], links: [link(1, 2), link(2, 1)] }]);
  const s = sim(p).start();
  assert.deepStrictEqual(lines(s), ["Once"]);
});

test("single response is auto-picked when the menu is not forced", () => {
  const p = project([{ entries: [start(1), npc(2, "Q"), pc(3, "A"), npc(4, "Done")], links: [link(1, 2), link(2, 3), link(3, 4)] }]);
  const forced = sim(p).start();
  assert.strictEqual(forced.status, "waiting_for_choice");
  const e = sim(p, { alwaysForceResponseMenu: false });
  e.start();
  assert.deepStrictEqual(lines(e.getState()), ["Q", "A"]);
});

test("SimStatus marks offered and displayed entries", () => {
  ext = 1;
  const p = project([{ entries: [start(1), npc(2, "Q"), pc(3, "A"), pc(4, "B")], links: [link(1, 2), link(2, 3), link(2, 4)] }]);
  const e = sim(p);
  e.start();
  const lua = e.getLuaRuntime();
  assert.strictEqual(lua.getSimStatus(1, 1), "WasDisplayed");
  assert.strictEqual(lua.getSimStatus(1, 2), "WasOffered");
  assert.strictEqual(lua.runLua('Dialog[2].Fields.Dialogue_Text').result, "A");
});

test("loops of entries with no text stop", () => {
  const p = project([{ entries: [start(1), npc(2, ""), npc(3, "")], links: [link(1, 2), link(2, 3), link(3, 2)] }]);
  const s = sim(p, { maxAutoSteps: 20 }).start();
  assert.strictEqual(s.status, "ended");
  assert.ok(/Stopped/.test(s.error));
});

test("[var=] accepts any variable name in lines and choices", () => {
  const p = project([
    {
      entries: [start(1), npc(2, "[var=Quest.Done] [var=My Var] [var=Kiss/Kill] [Var = Gold] [var=\u00c9t\u00e9] [var=?Name]"), pc(3, "Pay [var=My Var]")],
      links: [link(1, 2), link(2, 3)],
    },
  ]);
  const v = (n, name, initialValue) => ({ ...p.variables[0], id: id(n), name, type: typeof initialValue === "number" ? "number" : "string", initialValue });
  p.variables.push(v(12, "Quest.Done", "yes"), v(13, "My Var", 7), v(14, "Kiss/Kill", "kiss"), v(15, "\u00c9t\u00e9", "hot"));
  const e = new EntrySimulationEngine(p, p.conversations[0].id);
  let s = e.start();
  assert.strictEqual(s.history.at(-1).text, "yes 7 kiss 20 hot [var=?Name]");
  s = e.submitInput("");
  assert.strictEqual(s.availableChoices[0].menuText, "Pay 7");
});

test("[var=?] and TextInput() wait for the player, then links use the answer", () => {
  const p = project([
    {
      entries: [
        start(1),
        npc(2, "Who goes there? [var=?Hero Name]", { sequence: "Camera(Closeup); TextInput(InputUI, Your bid, Gold, 3, clear)@1" }),
        npc(3, "Too poor.", { conditions: 'Variable["Gold"] < 50' }),
        npc(4, "Welcome, [var=Hero Name]. [var=Gold] it is."),
      ],
      links: [link(1, 2), link(2, 3, "High"), link(2, 4)],
    },
  ]);
  p.variables.push({ ...p.variables[0], id: id(12), name: "Hero Name", type: "string", initialValue: "Stranger" });
  const e = new EntrySimulationEngine(p, p.conversations[0].id);
  let s = e.start();
  assert.strictEqual(s.status, "waiting_for_input");
  assert.deepStrictEqual(s.pendingInput, { variable: "Hero Name", label: "", type: "string", maxLength: 0, initialValue: "Stranger" });
  assert.strictEqual(e.next().status, "waiting_for_input");
  s = e.submitInput('Mi"tsu\\ki');
  assert.deepStrictEqual(s.pendingInput, { variable: "Gold", label: "Your bid", type: "number", maxLength: 3, initialValue: "" });
  s = e.submitInput("7512");
  assert.strictEqual(s.pendingInput, null);
  assert.strictEqual(s.status, "running");
  assert.strictEqual(s.variables.Gold, 751);
  s = e.next();
  assert.strictEqual(s.history.filter((h) => h.nodeId === id(2) && h.nodeType === "dialogue").length, 1);
  assert.strictEqual(s.history.filter((h) => h.nodeType === "dialogue").at(-1).text, 'Welcome, Mi"tsu\\ki. 751 it is.');
  s = e.start();
  assert.strictEqual(s.status, "waiting_for_input");
});

test("TextInput() works on entries with no text and unknown variables", () => {
  const p = project([
    {
      entries: [start(1), npc(2, "", { sequence: "textinput(UI, var=Gold, Nick)" }), npc(3, "Hi [var=Nick]")],
      links: [link(1, 2), link(2, 3)],
    },
  ]);
  const e = new EntrySimulationEngine(p, p.conversations[0].id);
  assert.strictEqual(e.start().pendingInput.label, "20");
  const s = e.submitInput("Mo");
  assert.strictEqual(s.history.filter((h) => h.nodeType === "dialogue").at(-1).text, "Hi Mo");
});

test("migrated example project plays through", () => {
  const raw = fs.readFileSync(path.join(__dirname, "../fixtures/example-project.json"), "utf8");
  const { project: p } = deserializeEntryProject(raw);
  const e = new EntrySimulationEngine(p, p.conversations[0].id);
  let s = e.start();
  assert.strictEqual(s.status, "waiting_for_choice");
  assert.strictEqual(s.availableChoices.length, 2);
  s = e.choose(s.availableChoices[0].targetNodeId);
  for (let i = 0; i < 5 && s.status === "running"; i++) s = e.next();
  assert.strictEqual(s.status, "ended");
  assert.strictEqual(lines(s).length, 3);
  assert.strictEqual(s.variables.HasMetMira, true);
});

console.log(`\n${passed} tests passed`);
