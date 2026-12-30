// Project validator: empty entry warnings (#111).
const path = require("path");
const assert = require("assert");

const core = require(path.join(__dirname, "../packages/core/dist/index.js"));
const { EntryProjectSchema, validateProject, isEmptyEntry } = core;

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log("  ok -", name);
}

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const now = new Date().toISOString();
const NPC = id(2);

function projectWith(entryExtra) {
  return EntryProjectSchema.parse({
    format: "freewrite",
    schemaVersion: "2.0.0",
    project: { id: id(1), name: "Validator", createdAt: now, updatedAt: now },
    actors: [{ id: NPC, name: "Mira", isPlayer: false }],
    variables: [],
    metadata: { applicationVersion: "test" },
    conversations: [
      {
        id: id(900),
        externalId: 1,
        title: "Conv",
        actorId: NPC,
        conversantId: NPC,
        entries: [
          { id: id(10), externalId: 0, kind: "start", position: { x: 0, y: 0 } },
          { id: id(11), externalId: 1, kind: "entry", actorId: NPC, position: { x: 0, y: 100 }, ...entryExtra },
        ],
        links: [{ id: id(20), sourceEntryId: id(10), destEntryId: id(11) }],
      },
    ],
  });
}

const emptyWarnings = (extra) =>
  validateProject(projectWith(extra)).warnings.filter((w) => w.code === "EMPTY_DIALOGUE_TEXT" && w.entityId === id(11));

test("a truly empty entry is flagged", () => {
  assert.strictEqual(emptyWarnings({}).length, 1);
  assert.strictEqual(emptyWarnings({ dialogueText: "   ", sequence: "  \n" }).length, 1);
});

test("an entry with only a sequence is not flagged", () => {
  assert.strictEqual(emptyWarnings({ sequence: "Camera(Closeup)" }).length, 0);
});

test("menu text, conditions, script or a line are each enough", () => {
  for (const extra of [{ menuText: "Leave" }, { conditions: "Variable[\"Gold\"] > 5" }, { script: "Variable[\"Gold\"] = 1" }, { dialogueText: "Hi." }]) {
    assert.strictEqual(emptyWarnings(extra).length, 0, JSON.stringify(extra));
  }
});

test("isEmptyEntry helper", () => {
  assert.strictEqual(isEmptyEntry({ dialogueText: "", menuText: "", sequence: "", conditions: "", script: "" }), true);
  assert.strictEqual(isEmptyEntry({ dialogueText: "", menuText: "", sequence: "AudioWait(x)", conditions: "", script: "" }), false);
});

test("a file saved with blank names opens again, with warnings (#194)", () => {
  const p = core.importEntryProjectFromDS4UAsset(require("fs").readFileSync(path.join(__dirname, "../fixtures/ds4u-database.asset"), "utf8")).project;
  p.project.name = "";
  p.actors[0].name = "";
  p.actors[0].fields = [{ title: "", type: "Text", value: "kept" }];
  p.items[0].name = "";
  p.locations[0].name = "";
  p.variables[0].name = "";
  p.conversations[0].title = "";
  p.conversations[0].entries[1].fields = [{ title: " ", type: "Text", value: "x" }];
  const back = core.deserialize(core.serialize(p)).project;
  assert.deepStrictEqual(back.actors[0].fields, p.actors[0].fields);
  const codes = new Set(validateProject(back).warnings.map((w) => w.code));
  for (const c of ["ACTOR_NAME", "ITEM_NAME", "LOCATION_NAME", "VARIABLE_NAME", "CONVERSATION_TITLE", "FIELD_NAME"]) assert.ok(codes.has("EMPTY_" + c), c);
  const asset = core.exportEntryProjectToDS4UAsset(back).content;
  assert.ok(!/\btitle: *\n/.test(asset), "no nameless field in the .asset");
  assert.ok(!core.exportEntryProjectToChatMapperXML(back).content.includes('Name=" "'));
  new core.EntrySimulationEngine(back, back.conversations[0].id);
});

console.log(`validator: ${passed} tests passed`);
