// Auto-layout of imported conversations: DS4U places entries for 160x30
// boxes, so .asset, CSV and XML imports are laid out again for Freewrite's
// canvas, and exports keep the file's positions for entries nobody moved.
const path = require("path");
const fs = require("fs");
const assert = require("assert");

const core = require(path.join(__dirname, "../packages/core/dist/index.js"));
const {
  importEntryProjectFromDS4UAsset,
  exportEntryProjectToDS4UAsset,
  importEntryProjectFromDialogueSystemCSV,
  exportEntryProjectToDialogueSystemCSV,
  importEntryProjectFromChatMapperXML,
  computeConversationLayout,
  exportPosition,
  isAutoLaidOut,
  AUTO_LAYOUT_DEFAULTS,
} = core;

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log("  ok -", name);
}

const fixture = (name) => fs.readFileSync(path.join(__dirname, "../fixtures", name), "utf8");
const { width: W, height: H } = AUTO_LAYOUT_DEFAULTS.nodeSize;
const GRID = AUTO_LAYOUT_DEFAULTS.grid;
const center = (e) => ({ x: e.position.x + W / 2, y: e.position.y + H / 2 });

/** No two entries of a conversation closer than a node box. */
function assertReadable(conv) {
  const es = conv.entries;
  for (let i = 0; i < es.length; i++)
    for (let j = i + 1; j < es.length; j++) {
      const a = es[i].position;
      const b = es[j].position;
      const apart = Math.abs(a.x - b.x) >= W + 40 || Math.abs(a.y - b.y) >= H + 40;
      assert.ok(apart, `"${conv.title}": entries ${es[i].externalId} and ${es[j].externalId} overlap (${a.x},${a.y} / ${b.x},${b.y})`);
    }
}

function assertFlow(conv) {
  const start = conv.entries.find((e) => e.kind === "start");
  for (const e of conv.entries) {
    const c = center(e);
    assert.ok(c.x % GRID === 0, "center x on the grid");
    assert.ok(c.y % GRID === 0, "center y on the grid");
    assert.ok(e.position.y >= start.position.y, "START is the top row");
    assert.ok(isAutoLaidOut(e));
  }
}

console.log("Auto-layout of imported conversations");

const sources = {
  ".asset": importEntryProjectFromDS4UAsset(fixture("ds4u-database.asset")).project,
  CSV: importEntryProjectFromDialogueSystemCSV(fixture("example-ds4u.csv")).project,
  XML: importEntryProjectFromChatMapperXML(fixture("example-chatmapper.xml")).project,
};

for (const [name, project] of Object.entries(sources)) {
  test(`${name} import: no overlaps, top-to-bottom, centers on the grid`, () => {
    assert.ok(project.conversations.some((c) => c.entries.length > 1));
    for (const conv of project.conversations) {
      assertReadable(conv);
      assertFlow(conv);
    }
  });
}

test("a linked entry sits below its source, unless the link loops back", () => {
  const ids = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  const entry = (n, x, y, kind = "entry") => ({
    id: ids(n), externalId: n, kind, actorId: null, conversantId: null, menuText: "", dialogueText: `#${n}`, sequence: "",
    conditions: "", script: "", falseConditionAction: "Block", description: "", fields: [], position: { x, y }, metadata: {},
  });
  const link = (n, a, b) => ({ id: ids(100 + n), sourceEntryId: ids(a), destConversationId: null, destEntryId: ids(b), priority: "Normal", metadata: {} });
  // All stacked at nearly the same spot, as DS4U's small boxes would be.
  const conv = {
    id: ids(999), title: "Loop", description: "", actorId: null, conversantId: null, notes: [], frames: [], fields: [], metadata: {},
    entries: [entry(0, 0, 0, "start"), entry(1, 5, 30), entry(2, 0, 60), entry(3, 170, 60), entry(4, 0, 90)],
    links: [link(1, 0, 1), link(2, 1, 2), link(3, 1, 3), link(4, 2, 4), link(5, 3, 4), link(6, 4, 1)],
  };
  const layout = computeConversationLayout(conv);
  const y = (n) => layout.get(ids(n)).y;
  const x = (n) => layout.get(ids(n)).x;
  assert.ok(y(0) < y(1) && y(1) < y(2) && y(2) === y(3) && y(3) < y(4));
  assert.ok(x(2) < x(3), "keeps the file's left-to-right order");
  assert.strictEqual(x(1), (x(2) + x(3)) / 2, "parent centered over its two children");
});

test(".asset round trip writes the file's own positions back", () => {
  const text = fixture("ds4u-database.asset");
  const { project } = importEntryProjectFromDS4UAsset(text);
  assert.strictEqual(exportEntryProjectToDS4UAsset(project).content, text);
});

test("a moved entry is exported where the user put it", () => {
  const { project } = importEntryProjectFromDialogueSystemCSV(fixture("example-ds4u.csv"));
  const conv = project.conversations.find((c) => c.entries.length > 1);
  const moved = conv.entries.find((e) => e.kind !== "start");
  const kept = conv.entries.find((e) => e.kind === "start");
  const original = { ...moved.metadata.ds4uPosition };
  moved.position = { x: moved.position.x + 40, y: moved.position.y };
  assert.ok(!isAutoLaidOut(moved));
  assert.deepStrictEqual(exportPosition(moved), moved.position);
  assert.deepStrictEqual(exportPosition(kept), kept.metadata.ds4uPosition);
  const back = importEntryProjectFromDialogueSystemCSV(exportEntryProjectToDialogueSystemCSV(project).content).project;
  const again = back.conversations.find((c) => c.title === conv.title).entries.find((e) => e.externalId === moved.externalId);
  assert.deepStrictEqual(again.metadata.ds4uPosition, moved.position);
  assert.notDeepStrictEqual(again.metadata.ds4uPosition, original);
});

console.log(`${passed} tests passed`);
