// Tests the canvas position of links into other conversations
// (apps/web/src/features/canvas/jumpStubs.ts), and that exports ignore it.
// Run: pnpm test:jumps
"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const ts = require("typescript");
const core = require("../packages/core/dist/index.js");

const source = fs.readFileSync(path.join(__dirname, "../apps/web/src/features/canvas/jumpStubs.ts"), "utf8");
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
});
const mod = { exports: {} };
new Function("module", "exports", outputText)(mod, mod.exports);
const { jumpNodeId, jumpStubs, savedJumpPosition, withJumpPosition, withoutFollowingStubs } = mod.exports;

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log(`ok - ${name}`);
}

const uid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const entry = (n, externalId, kind, x, y) => ({ id: uid(n), externalId, kind, position: { x, y }, dialogueText: `Line ${n}` });
const link = (n, from, to, conv = null) => ({ id: uid(n), sourceEntryId: uid(from), destEntryId: uid(to), destConversationId: conv });
const project = core.EntryProjectSchema.parse({
  schemaVersion: core.ENTRY_SCHEMA_VERSION,
  format: "freewrite",
  project: { id: uid(1), name: "Jumps", createdAt: new Date(0).toISOString(), updatedAt: new Date(0).toISOString() },
  metadata: { applicationVersion: "test" },
  conversations: [
    {
      id: uid(10), externalId: 1, title: "A",
      entries: [entry(11, 0, "start", 0, 0), entry(12, 1, "entry", 100, 200)],
      links: [link(13, 11, 12), link(14, 12, 21, uid(20)), link(15, 12, 22, uid(20))],
    },
    { id: uid(20), externalId: 2, title: "B", entries: [entry(21, 0, "start", 0, 0), entry(22, 1, "entry", 0, 200)], links: [link(23, 21, 22)] },
  ],
});
const conv = project.conversations[0];
const [, first, second] = conv.links;

test("links without a position stack beside their source", () => {
  assert.deepStrictEqual(jumpStubs(conv, "down").map((s) => [s.id, s.position]), [
    [jumpNodeId(first.id), { x: 400, y: 310 }],
    [jumpNodeId(second.id), { x: 400, y: 366 }],
  ]);
});

const moved = { ...conv, links: conv.links.map((l) => (l === first ? withJumpPosition(l, { x: -50, y: 40 }) : l)) };

test("a moved link keeps its position and the others stay put", () => {
  for (const flow of ["down", "right", "left"]) {
    assert.deepStrictEqual(jumpStubs(moved, flow)[0].position, { x: -50, y: 40 });
    assert.deepStrictEqual(jumpStubs(moved, flow)[1], jumpStubs(conv, flow)[1]);
  }
});

test("a broken saved position falls back to automatic placement", () => {
  for (const bad of [null, 3, {}, { x: "1", y: 2 }, { x: NaN, y: 2 }]) {
    assert.strictEqual(savedJumpPosition({ metadata: { canvasPosition: bad } }), null);
  }
});

test("moving a source along doesn't pin links that follow it", () => {
  const p = { x: 1, y: 1 };
  const all = { [first.sourceEntryId]: p, [jumpNodeId(first.id)]: p, [jumpNodeId(second.id)]: p };
  assert.deepStrictEqual(Object.keys(withoutFollowingStubs(moved.links, all)), [first.sourceEntryId, jumpNodeId(first.id)]);
  const alone = { [jumpNodeId(second.id)]: p };
  assert.deepStrictEqual(withoutFollowingStubs(moved.links, alone), alone);
});

test("the position is saved with the project and never exported", () => {
  const withMove = { ...project, conversations: [moved, project.conversations[1]] };
  const parsed = core.EntryProjectSchema.parse(JSON.parse(JSON.stringify(withMove)));
  assert.deepStrictEqual(savedJumpPosition(parsed.conversations[0].links[1]), { x: -50, y: 40 });
  for (const exporter of ["exportEntryProjectToDialogueSystemCSV", "exportEntryProjectToChatMapperXML", "exportEntryProjectToDS4UAsset"]) {
    assert.strictEqual(core[exporter](withMove).content, core[exporter](project).content, exporter);
  }
});

console.log(`\n${passed} tests passed`);
