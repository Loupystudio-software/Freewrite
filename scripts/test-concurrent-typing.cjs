// Two people typing at the same moment in one document, entry or actor: every letter is kept.
const path = require("path");
const assert = require("assert");
const core = require(path.join(__dirname, "../packages/core/dist/index.js"));
const { pathToFileURL } = require("url");
const {
  createEmptyProject,
  initYDocFromProject,
  extractProjectFromYDoc,
  syncDocumentToYDoc,
  syncEntryToYDoc,
  removeEntryFromYDoc,
  syncProjectGlobalsToYDoc,
  upgradeYDocRecords,
} = core;

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const field = (title, value) => ({ title, type: "Text", value });
const section = (n, content = "") => ({
  id: id(n), title: `Section ${n}`, level: 1, type: "text", content, collapsed: false, linkedEntityIds: [], metadata: {},
});

function sample() {
  const p = createEmptyProject("Typing");
  p.actors = [
    { id: id(1), name: "Mira", description: "Smith", isPlayer: false, pictures: [], portrait: null, color: "#3b82f6",
      fields: [field("Mood", "calm"), field("Goal", "gold")], metadata: {} },
    { id: id(2), name: "Tom", description: "", isPlayer: true, pictures: [], portrait: null, color: "#3b82f6", fields: [], metadata: {} },
  ];
  p.documents = [{ id: id(10), title: "GDD", category: "gdd", description: "", tags: [],
    sections: [section(11, "One. "), section(12, "Two. "), section(13, "Three. ")], fields: [], metadata: {} }];
  const entry = { id: id(21), externalId: 1, kind: "entry", actorId: id(1), conversantId: null, menuText: "", dialogueText: "Hi",
    sequence: "", conditions: "", script: "", falseConditionAction: "Block", description: "", fields: [], position: { x: 0, y: 0 }, metadata: {} };
  p.conversations = [{ id: id(20), title: "Talk", description: "", actorId: id(1), conversantId: id(2), entries: [entry], links: [],
    notes: [], frames: [], fields: [], metadata: {} }];
  return p;
}

async function main() {
  const Y = await import(pathToFileURL(path.join(__dirname, "../packages/core/node_modules/yjs/dist/yjs.mjs")).href);

  /** Two people in a room. Their changes only meet at meet(). */
  const room = (project = sample(), seed = (doc) => initYDocFromProject(project, doc)) => {
    const a = new Y.Doc();
    const b = new Y.Doc();
    seed(a);
    const meet = () => {
      const [ua, ub] = [Y.encodeStateAsUpdate(a, Y.encodeStateVector(b)), Y.encodeStateAsUpdate(b, Y.encodeStateVector(a))];
      Y.applyUpdate(a, ub);
      Y.applyUpdate(b, ua);
      assert.deepStrictEqual(extractProjectFromYDoc(a), extractProjectFromYDoc(b));
      return extractProjectFromYDoc(a);
    };
    meet();
    return { a, b, meet };
  };
  const docOf = (y) => extractProjectFromYDoc(y).documents[0];
  const entryOf = (y) => extractProjectFromYDoc(y).conversations[0].entries[0];
  const typeSection = (y, n, text, atStart = false) => {
    const d = docOf(y);
    syncDocumentToYDoc(y, { ...d, sections: d.sections.map((s) => (s.id === id(n) ? { ...s, content: atStart ? text + s.content : s.content + text } : s)) });
  };
  const typeActor = (y, change) => {
    const p = extractProjectFromYDoc(y);
    syncProjectGlobalsToYDoc(y, { ...p, actors: p.actors.map((x) => (x.id === id(1) ? change(x) : x)) });
  };

  const tests = {
    "a project comes out as it went in"() {
      const p = sample();
      const { a } = room(p);
      const out = extractProjectFromYDoc(a);
      assert.deepStrictEqual(out.actors, p.actors);
      assert.deepStrictEqual(out.documents, p.documents);
      assert.deepStrictEqual(out.conversations[0].entries, p.conversations[0].entries);
    },
    "two sections of one document"() {
      const { a, b, meet } = room();
      for (const ch of "alpha") typeSection(a, 11, ch);
      for (const ch of "beta") typeSection(b, 12, ch);
      const s = meet().documents[0].sections;
      assert.deepStrictEqual(s.map((x) => x.content), ["One. alpha", "Two. beta", "Three. "]);
    },
    "one section, both ends"() {
      const { a, b, meet } = room();
      for (const ch of "alpha") typeSection(a, 11, ch);
      typeSection(b, 11, "beta ", true);
      assert.strictEqual(meet().documents[0].sections[0].content, "beta One. alpha");
    },
    "adding a section while someone types, and moving one"() {
      const { a, b, meet } = room();
      const d = docOf(a);
      syncDocumentToYDoc(a, { ...d, sections: [d.sections[2], d.sections[0], section(14, "New"), d.sections[1]] });
      typeSection(b, 11, "x");
      typeSection(b, 12, "y");
      assert.deepStrictEqual(meet().documents[0].sections.map((x) => x.content), ["Three. ", "One. x", "New", "Two. y"]);
    },
    "both move the same section: it shows once"() {
      const { a, b, meet } = room();
      for (const y of [a, b]) {
        const d = docOf(y);
        syncDocumentToYDoc(y, { ...d, sections: [d.sections[2], d.sections[0], d.sections[1]] });
      }
      const p = meet();
      assert.strictEqual(p.documents[0].sections.length, 3);
      syncDocumentToYDoc(a, { ...p.documents[0], title: "Still fine" });
      assert.strictEqual(meet().documents[0].sections.length, 3);
    },
    "two fields of one entry"() {
      const { a, b, meet } = room();
      syncEntryToYDoc(a, id(20), { ...entryOf(a), dialogueText: "Hi there" });
      syncEntryToYDoc(b, id(20), { ...entryOf(b), menuText: "Greet", position: { x: 50, y: 0 } });
      const e = meet().conversations[0].entries[0];
      assert.deepStrictEqual([e.dialogueText, e.menuText, e.position.x], ["Hi there", "Greet", 50]);
    },
    "a deleted entry stays deleted while someone types in it"() {
      const { a, b, meet } = room();
      removeEntryFromYDoc(a, id(20), id(21));
      syncEntryToYDoc(b, id(20), { ...entryOf(b), dialogueText: "Hi again" });
      assert.strictEqual(meet().conversations[0].entries.length, 0);
    },
    "two custom fields of one actor, and the project description"() {
      const { a, b, meet } = room();
      typeActor(a, (x) => ({ ...x, fields: [{ ...x.fields[0], value: "calm sea" }, x.fields[1]] }));
      typeActor(b, (x) => ({ ...x, description: "Smith's child", fields: [x.fields[0], { ...x.fields[1], value: "goldfish" }] }));
      const p = extractProjectFromYDoc(b);
      syncProjectGlobalsToYDoc(b, { ...p, project: { ...p.project, description: "About Mira" } });
      const out = meet();
      assert.deepStrictEqual(out.actors[0].fields.map((f) => f.value), ["calm sea", "goldfish"]);
      assert.strictEqual(out.actors[0].description, "Smith's child");
      assert.strictEqual(out.project.description, "About Mira");
    },
    "both switch a yes/no field: it stays a yes or no"() {
      const p = sample();
      p.actors[0].fields = [{ title: "Alive", type: "Boolean", value: "True" }];
      const { a, b, meet } = room(p);
      for (const y of [a, b]) typeActor(y, (x) => ({ ...x, fields: [{ ...x.fields[0], value: "False" }] }));
      assert.strictEqual(meet().actors[0].fields[0].value, "False");
    },
    "emoji are never cut in half"() {
      const { a, b, meet } = room();
      typeSection(a, 11, "\u{1F600}");
      meet();
      const d = docOf(b);
      syncDocumentToYDoc(b, { ...d, sections: d.sections.map((s, i) => (i ? s : { ...s, content: "One. \u{1F601}" })) });
      assert.strictEqual(meet().documents[0].sections[0].content, "One. \u{1F601}");
    },
    "an unchanged record stays the same object"() {
      const { a } = room();
      const before = extractProjectFromYDoc(a);
      typeSection(a, 11, "x");
      const after = extractProjectFromYDoc(a);
      assert.strictEqual(after.conversations[0].entries[0], before.conversations[0].entries[0]);
      assert.strictEqual(after.actors[0], before.actors[0]);
      assert.notStrictEqual(after.documents[0], before.documents[0]);
      assert.strictEqual(after.documents[0].sections[1], before.documents[0].sections[1]);
    },
    "a room saved by an earlier version is read, upgraded and typed in"() {
      const p = sample();
      const { a, b, meet } = room(p, (doc) => {
        initYDocFromProject({ ...p, actors: [], documents: [], conversations: [] }, doc);
        for (const x of p.actors) doc.getMap("actors").set(x.id, x);
        for (const x of p.documents) doc.getMap("documents").set(x.id, x);
      });
      assert.strictEqual(docOf(b).sections.length, 3);
      upgradeYDocRecords(a, (file) => file === id(10));
      assert.ok(!(a.getMap("documents").get(id(10)) instanceof Y.Map), "a locked document is left alone");
      upgradeYDocRecords(a);
      meet();
      typeSection(a, 11, "a");
      typeSection(b, 12, "b");
      assert.deepStrictEqual(meet().documents[0].sections.map((x) => x.content), ["One. a", "Two. b", "Three. "]);
    },
    "random typing never loses a letter"() {
      const { a, b, meet } = room();
      const want = { a: 0, b: 0 };
      let seed = 7;
      const rnd = (n) => (seed = (seed * 48271) % 2147483647) % n;
      for (let i = 0; i < 400; i++) {
        const [who, y] = rnd(2) ? ["a", a] : ["b", b];
        const d = docOf(y);
        const n = rnd(3);
        const c = d.sections[n].content;
        const at = rnd(c.length + 1);
        syncDocumentToYDoc(y, { ...d, sections: d.sections.map((s, k) => (k === n ? { ...s, content: c.slice(0, at) + (who === "a" ? "\u00e4" : "\u00df") + c.slice(at) } : s)) });
        want[who]++;
        if (!rnd(5)) meet();
      }
      const all = meet().documents[0].sections.map((s) => s.content).join("");
      assert.strictEqual(all.split("\u00e4").length - 1, want.a);
      assert.strictEqual(all.split("\u00df").length - 1, want.b);
    },
  };
  for (const [name, fn] of Object.entries(tests)) {
    fn();
    console.log("  ok -", name);
  }
  console.log(`${Object.keys(tests).length} concurrent typing tests passed.`);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
