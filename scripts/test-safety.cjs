// Endless loops, simulator errors, deleted actors and locations, duplicate entry numbers.
const assert = require("assert");
const path = require("path");
const {
  createEmptyProject, DS4ULuaRuntime, EntrySimulationEngine, withoutReferencesTo, countReferencesTo, validateProject,
} = require(path.join(__dirname, "../packages/core/dist/index.js"));

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const actor = (n, name, isPlayer, fields = []) => ({ id: id(n), externalId: n, name, description: "", isPlayer, pictures: [], portrait: null, color: "#3b82f6", fields, metadata: {} });
const entry = (n, over = {}) => ({
  id: id(100 + n), externalId: n, kind: n ? "entry" : "start", actorId: null, conversantId: null, menuText: "", dialogueText: n ? `Line ${n}` : "",
  sequence: "", conditions: "", script: "", falseConditionAction: "Block", description: "", fields: [], position: { x: 0, y: 0 }, metadata: {}, ...over,
});
const link = (a, b) => ({ id: id(1000 + a * 10 + b), sourceEntryId: id(100 + a), destConversationId: null, destEntryId: id(100 + b), priority: "Normal", metadata: {} });
const place = (n, name, over = {}) => ({ id: id(n), externalId: n, name, parentId: null, description: "", color: "#60a5fa", backgroundColor: "#16181d", elements: [], fields: [], metadata: {}, ...over });
function project(entries, links) {
  const p = createEmptyProject("Safety");
  p.actors = [actor(1, "Mira", false), actor(2, "Player", true), actor(3, "Tom", false)];
  p.conversations = [{ id: id(50), title: "Talk", description: "", actorId: id(1), conversantId: id(2), entries, links, notes: [], frames: [], fields: [], metadata: {} }];
  return p;
}

const tests = {
  "an endless loop is stopped, and Lua still works afterwards"() {
    const lua = new DS4ULuaRuntime();
    for (const code of ["while true do end", "while true do pcall(function() while true do end end) end", "local co = coroutine.wrap(function() while true do end end) co()"]) {
      const t = Date.now();
      const r = lua.executeScript(code);
      assert.strictEqual(r.success, false);
      assert.match(r.error, /endless loop/);
      assert.ok(Date.now() - t < 4000, "stopped in time");
    }
    assert.strictEqual(lua.runLua("1 + 1").result, 2);
    assert.strictEqual(lua.executeScript("local n = 0.0 for i = 1, 300000 do n = n + i end Variable['n'] = n").success, true);
    assert.strictEqual(lua.getVariable("n"), 45000150000);
  },
  "the simulator reports failed scripts and conditions, once each"() {
    const p = project(
      [entry(0), entry(1, { script: "nope(" }), entry(2, { conditions: "Variable[" }), entry(3, { conditions: "missing.field == 1" })],
      [link(0, 1), link(1, 2), link(1, 3)]
    );
    const sim = new EntrySimulationEngine(p, id(50));
    sim.start();
    sim.next();
    const { issues, status } = sim.getState();
    assert.strictEqual(status, "ended");
    assert.deepStrictEqual(issues.map((i) => [i.kind, i.entryNumber]), [["script", 1], ["condition", 2], ["condition", 3]]);
    assert.ok(issues.every((i) => i.message && !i.message.includes("[string")), issues.map((i) => i.message).join("\n"));

  },
  "deleting an actor leaves nothing pointing at it"() {
    const p = project([entry(0), entry(1, { actorId: id(3) }), entry(2, { conversantId: id(3) }), entry(3)], [link(0, 1), link(1, 2), link(2, 3)]);
    p.actors[0].fields = [{ title: "Relationship", type: "Text", value: "Actor:3|Brother" }, { title: "Friend", type: "Actor", value: "3" }, { title: "Age", type: "Number", value: "3" }];
    p.locations = [place(7, "Mill", { elements: [{ id: id(70), type: "spot", name: "Spot", linkedEntityType: "actor", linkedEntityId: id(3) }] })];
    assert.strictEqual(countReferencesTo(p, "actor", id(3)), 4);
    const next = withoutReferencesTo(p, "actor", id(3));
    assert.ok(!JSON.stringify({ ...next, actors: [next.actors[0], next.actors[1]] }).includes(id(3)));
    assert.deepStrictEqual(next.actors[0].fields.map((f) => [f.title, f.value]), [["Friend", ""], ["Age", "3"]]);
    assert.strictEqual(next.conversations[0].entries[3], p.conversations[0].entries[3], "untouched entries stay the same object");
    const locked = withoutReferencesTo(p, "actor", id(3), (file) => file !== id(50));
    assert.strictEqual(locked.conversations[0], p.conversations[0]);
    assert.strictEqual(withoutReferencesTo(p, "actor", id(9)).conversations, p.conversations);
  },
  "deleting a location leaves nothing pointing at it"() {
    const p = project([entry(0), entry(1, { locationId: id(7) })], [link(0, 1)]);
    p.conversations[0].locationId = id(7);
    p.locations = [place(7, "Mill"), place(8, "Attic", { parentId: id(7) })];
    const next = withoutReferencesTo(p, "location", id(7));
    assert.strictEqual(next.conversations[0].locationId, null);
    assert.strictEqual(next.conversations[0].entries[1].locationId, null);
    assert.strictEqual(next.locations[1].parentId, null);
    assert.strictEqual(countReferencesTo(p, "location", id(7)), 3);
  },
  "the status bar lists missing actors, missing locations and entry numbers used twice"() {
    const p = project([entry(0), entry(1, { actorId: id(9) }), entry(2, { externalId: 1 })], [link(0, 1), link(1, 2)]);
    p.locations = [place(8, "Attic", { parentId: id(7) })];
    const { errors, warnings } = validateProject(p);
    assert.deepStrictEqual(errors.map((e) => e.code), ["DUPLICATE_ENTRY_NUMBER"]);
    assert.deepStrictEqual(warnings.map((e) => e.code).sort(), ["MISSING_ACTOR", "MISSING_LOCATION"]);
  },
};
for (const [name, fn] of Object.entries(tests)) {
  fn();
  console.log("  ok -", name);
}
console.log(`${Object.keys(tests).length} safety tests passed.`);
