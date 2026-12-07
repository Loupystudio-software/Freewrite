// Relationship graphs: the relationship field format, the graph and its
// filters, the force layout, the Love/Hate mapping, saving, DS4U .asset round
// trip and sync in shared rooms.
// Run: pnpm test:relationships (builds @freewrite/core first)
"use strict";

const assert = require("assert");
const path = require("path");
const { pathToFileURL } = require("url");

const core = require(path.join(__dirname, "../packages/core/dist/index.js"));
const {
  createEmptyProject,
  serialize,
  deserialize,
  parseRelationshipValue,
  formatRelationshipValue,
  isRelationshipField,
  nextRelationshipFieldTitle,
  buildRelationshipGraph,
  filterRelationshipGraph,
  relationshipStylesInUse,
  relationshipTargetRef,
  resolveStyle,
  toLoveHateDatabase,
  ForceLayout,
  DEFAULT_GRAPH_VIEW,
  initYDocFromProject,
  extractProjectFromYDoc,
  syncRelationshipGraphToYDoc,
  removeRelationshipGraphFromYDoc,
  syncProjectGlobalsToYDoc,
  exportEntryProjectToDS4UAsset,
  importEntryProjectFromDS4UAsset,
} = core;

let passed = 0;
function test(name, fn) {
  return Promise.resolve()
    .then(fn)
    .then(() => {
      passed++;
      console.log(`  ok  ${name}`);
    });
}

const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

function sampleProject() {
  const p = createEmptyProject("Ties");
  const actor = (n, name, ext, extra = {}) => ({
    id: uuid(n), externalId: ext, name, description: "", isPlayer: false, pictures: [], portrait: null, color: "#3b82f6", fields: [], metadata: {}, ...extra,
  });
  const rel = (n, value) => ({ title: n === 1 ? "Relationship" : `Relationship ${n}`, type: "Text", value });
  p.actors = [
    actor(1, "Player", 1, { isPlayer: true, fields: [rel(1, "Actor:2|Friend|40")] }),
    actor(2, "Mara", 2, { fields: [rel(1, "Actor:3|Sister|75"), rel(2, "Actor:4|Member of"), rel(3, "Item:1|Quest giver"), { title: "Age", type: "Number", value: "31" }] }),
    actor(3, "Iven", 3, { fields: [rel(1, "Actor:2|Sister|60|Trust=20"), rel(2, `${uuid(40)}|Author`)] }),
    actor(4, "Harbor Guild", 4),
    actor(5, "Loner", 5),
  ];
  p.items = [{ id: uuid(20), externalId: 1, name: "Lost Ring", isItem: false, state: "unassigned", description: "", successDescription: "", failureDescription: "", fields: [], metadata: {} }];
  p.documents = [{ id: uuid(40), externalId: 1, title: "Diary", category: "gdd", description: "", tags: [], sections: [], fields: [], metadata: {} }];
  p.relationshipStyles = [{ name: "Member of", color: "violet", line: "dashed", membership: true }];
  return p;
}

async function main() {
  const Y = await import(pathToFileURL(path.join(__dirname, "../packages/core/node_modules/yjs/dist/yjs.mjs")).href);
  console.log("relationship graphs");

  await test("field values parse and format both ways", () => {
    assert.deepStrictEqual(parseRelationshipValue("Actor:12|Sister|75"), { table: "Actor", ref: "12", style: "Sister", affinity: 75, traits: {} });
    assert.deepStrictEqual(parseRelationshipValue("quest:3|Giver"), { table: "Item", ref: "3", style: "Giver", affinity: null, traits: {} });
    assert.deepStrictEqual(parseRelationshipValue(`${uuid(9)}|Author|-250|Trust=20`), { table: null, ref: uuid(9), style: "Author", affinity: -100, traits: { Trust: 20 } });
    assert.strictEqual(parseRelationshipValue("  "), null);
    assert.strictEqual(formatRelationshipValue({ table: "Actor", ref: "3", style: "Rival", affinity: -40 }), "Actor:3|Rival|-40");
    assert.strictEqual(formatRelationshipValue({ table: "Actor", ref: "3", style: "a|b", affinity: null }), "Actor:3|a/b");
    assert.strictEqual(formatRelationshipValue({ table: "Actor", ref: "3", style: "Ally", affinity: null, traits: { Trust: 5 } }), "Actor:3|Ally||Trust=5");
    const round = parseRelationshipValue("Actor:3|Ally||Trust=5");
    assert.deepStrictEqual(round, { table: "Actor", ref: "3", style: "Ally", affinity: null, traits: { Trust: 5 } });
    assert.ok(isRelationshipField({ title: "Relationship 4" }) && isRelationshipField({ title: "relationship" }));
    assert.ok(!isRelationshipField({ title: "Relationships notes" }));
    assert.strictEqual(nextRelationshipFieldTitle([{ title: "Relationship" }, { title: "Relationship 2" }]), "Relationship 3");
    assert.deepStrictEqual(relationshipTargetRef("actor", { id: uuid(1), externalId: 7 }), { table: "Actor", ref: "7" });
    assert.deepStrictEqual(relationshipTargetRef("document", { id: uuid(1), externalId: 7 }), { table: null, ref: uuid(1) });
  });

  await test("the graph resolves DS4U IDs and GUIDs", () => {
    const g = buildRelationshipGraph(sampleProject());
    assert.strictEqual(g.nodes.length, 7);
    assert.strictEqual(g.edges.length, 6);
    const author = g.edges.find((e) => e.style === "Author");
    assert.strictEqual(author.targetId, uuid(40));
    assert.strictEqual(g.edges.find((e) => e.style === "Quest giver").targetId, uuid(20));
    const styles = relationshipStylesInUse(g, sampleProject().relationshipStyles);
    assert.strictEqual(styles[0].key, "sister");
    assert.strictEqual(styles[0].count, 2);
    assert.strictEqual(resolveStyle([], "Sister").color, resolveStyle([], "sister").color);
    const p = sampleProject();
    p.actors[4].fields = [{ title: "Relationship", type: "Text", value: "Actor:99|Ghost" }];
    assert.strictEqual(buildRelationshipGraph(p).broken.length, 1);
  });

  await test("filters: styles, kinds, orphans and the local graph", () => {
    const g = buildRelationshipGraph(sampleProject());
    const all = filterRelationshipGraph(g, DEFAULT_GRAPH_VIEW);
    assert.strictEqual(all.nodes.length, 6, "the loner stays out");
    assert.strictEqual(filterRelationshipGraph(g, { ...DEFAULT_GRAPH_VIEW, showOrphans: true }).nodes.length, 7);
    const family = filterRelationshipGraph(g, { ...DEFAULT_GRAPH_VIEW, hiddenStyles: ["friend", "member of", "quest giver", "author"] });
    assert.deepStrictEqual(family.nodes.map((n) => n.label).sort(), ["Iven", "Mara"]);
    const noDocs = filterRelationshipGraph(g, { ...DEFAULT_GRAPH_VIEW, hiddenKinds: ["document", "item"] });
    assert.ok(!noDocs.nodes.some((n) => n.kind === "document" || n.kind === "item"));
    const local1 = filterRelationshipGraph(g, { ...DEFAULT_GRAPH_VIEW, focusId: uuid(1), depth: 1 });
    assert.deepStrictEqual(local1.nodes.map((n) => n.label).sort(), ["Mara", "Player"]);
    const local2 = filterRelationshipGraph(g, { ...DEFAULT_GRAPH_VIEW, focusId: uuid(1), depth: 2 });
    assert.deepStrictEqual(local2.nodes.map((n) => n.label).sort(), ["Harbor Guild", "Iven", "Lost Ring", "Mara", "Player"]);
  });

  await test("force layout settles the same way every time, linked nodes close", () => {
    const g = buildRelationshipGraph(sampleProject());
    const run = () => {
      const f = new ForceLayout();
      f.setGraph(g.nodes.map((n) => ({ id: n.id })), g.edges.map((e) => ({ source: e.sourceId, target: e.targetId })));
      f.run(600);
      return f;
    };
    const a = run();
    const b = run();
    assert.ok(a.settled);
    for (const n of a.nodes) {
      assert.ok(Number.isFinite(n.x) && Number.isFinite(n.y));
      assert.strictEqual(n.x, b.get(n.id).x);
    }
    const dist = (p, q) => Math.hypot(a.get(p).x - a.get(q).x, a.get(p).y - a.get(q).y);
    assert.ok(dist(uuid(2), uuid(3)) < dist(uuid(5), uuid(3)), "sisters closer than the loner");
    // A pinned node stays where it is held.
    a.pin(uuid(2), 500, 500);
    a.reheat();
    a.run(50);
    assert.deepStrictEqual([a.get(uuid(2)).x, a.get(uuid(2)).y], [500, 500]);
    // New node joins beside its neighbor, the others keep their place.
    const before = a.get(uuid(3)).x;
    a.setGraph([...a.nodes.map((n) => ({ id: n.id })), { id: "x" }], [...a.links, { source: "x", target: uuid(3) }]);
    assert.strictEqual(a.get(uuid(3)).x, before);
    assert.ok(Math.hypot(a.get("x").x - a.get(uuid(3)).x, a.get("x").y - a.get(uuid(3)).y) < 50);
  });

  await test("Love/Hate: actors become factions, membership becomes parents", () => {
    const db = toLoveHateDatabase(sampleProject());
    assert.deepStrictEqual(db.relationshipTraitDefinitions, ["Affinity", "Trust"]);
    const f = (name) => db.factions.find((x) => x.name === name);
    assert.strictEqual(f("Player").id, 0, "player faction is 0");
    assert.strictEqual(f("Mara").id, 2, "keeps the DS4U actor ID");
    assert.deepStrictEqual(f("Player").relationships, [{ factionID: 2, inheritable: true, traits: [40, 0] }]);
    assert.deepStrictEqual(f("Mara").parents, [4]);
    assert.deepStrictEqual(f("Mara").relationships, [{ factionID: 3, inheritable: true, traits: [75, 0] }]);
    assert.deepStrictEqual(f("Iven").relationships, [{ factionID: 2, inheritable: true, traits: [60, 20] }]);
    assert.strictEqual(db.warnings.length, 2, "quest and document targets are reported");
  });

  await test("saved and reloaded with the project", () => {
    const p = sampleProject();
    p.relationshipGraphs = [{ id: uuid(70), title: "Family", description: "", focusId: uuid(2), depth: 2, hiddenStyles: ["friend"], hiddenKinds: ["document"], showOrphans: false, metadata: {} }];
    const back = deserialize(serialize(p)).project;
    assert.deepStrictEqual(back.relationshipGraphs[0].hiddenStyles, ["friend"]);
    assert.strictEqual(back.relationshipStyles[0].membership, true);
    const old = JSON.parse(serialize(createEmptyProject("Old")));
    delete old.relationshipGraphs;
    delete old.relationshipStyles;
    const loaded = deserialize(JSON.stringify(old)).project;
    assert.deepStrictEqual(loaded.relationshipGraphs, []);
    assert.deepStrictEqual(loaded.relationshipStyles, []);
  });

  await test("relationship fields survive a DS4U .asset round trip", () => {
    const p = sampleProject();
    const { content } = exportEntryProjectToDS4UAsset(p);
    const back = importEntryProjectFromDS4UAsset(content).project;
    const mara = back.actors.find((a) => a.name === "Mara");
    const rels = mara.fields.filter(isRelationshipField).map((f) => f.value);
    assert.deepStrictEqual(rels, ["Actor:3|Sister|75", "Actor:4|Member of", "Item:1|Quest giver"]);
    const g = buildRelationshipGraph(back);
    assert.strictEqual(g.edges.filter((e) => e.style === "Sister").length, 2);
  });

  await test("graphs and styles sync in shared rooms", () => {
    const a = new Y.Doc();
    const b = new Y.Doc();
    a.on("update", (u) => Y.applyUpdate(b, u));
    b.on("update", (u) => Y.applyUpdate(a, u));
    const p = sampleProject();
    initYDocFromProject(p, a);
    assert.strictEqual(extractProjectFromYDoc(b).relationshipStyles[0].name, "Member of");
    const graph = { id: uuid(71), title: "Guild", description: "", focusId: null, depth: 1, hiddenStyles: [], hiddenKinds: [], showOrphans: true, metadata: {} };
    syncRelationshipGraphToYDoc(a, graph);
    assert.strictEqual(extractProjectFromYDoc(b).relationshipGraphs[0].title, "Guild");
    syncRelationshipGraphToYDoc(b, { ...graph, hiddenStyles: ["sister"] });
    assert.deepStrictEqual(extractProjectFromYDoc(a).relationshipGraphs[0].hiddenStyles, ["sister"]);
    syncProjectGlobalsToYDoc(a, { ...p, relationshipStyles: [{ name: "Rival", color: "red", line: "dotted", membership: false }] });
    assert.strictEqual(extractProjectFromYDoc(b).relationshipStyles[0].name, "Rival");
    removeRelationshipGraphFromYDoc(b, graph.id);
    assert.strictEqual(extractProjectFromYDoc(a).relationshipGraphs.length, 0);
  });

  console.log(`${passed} passed`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
