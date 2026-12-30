// Translations as DS4U localized fields (issue #194): helpers, languages, play, sync and exports.
const path = require("path");
const fs = require("fs");
const assert = require("assert");
const { pathToFileURL } = require("url");
const core = require(path.join(__dirname, "../packages/core/dist/index.js"));

let passed = 0;
function run(name, fn) {
  fn();
  passed++;
  console.log("  ok -", name);
}

const load = () => core.deserialize(fs.readFileSync(path.join(__dirname, "../fixtures/example-project.json"), "utf8")).project;
const clone = (x) => JSON.parse(JSON.stringify(x));
const LANGS = [{ code: "fr", name: "French" }, { code: "de", name: "German" }];
const spoken = (p) => p.conversations[0].entries.find((e) => e.kind === "entry" && e.dialogueText);
const textOf = (kind, record, base) => core.translatableTexts({ kind, record }).find((t) => t.base === base);
/** The record with one text translated. */
const translate = (kind, record, base, code, value) => ({
  ...record,
  fields: core.setTranslation(record.fields, textOf(kind, record, base), code, value),
});
const value = (record, title) => record.fields.find((f) => f.title === title)?.value;

(async () => {
  const Y = await import(pathToFileURL(path.join(__dirname, "../packages/core/node_modules/yjs/dist/yjs.mjs")).href);
  console.log("Translations");

  run("fields are named and typed the way DS4U reads them", () => {
    let e = translate("entry", spoken(load()), "", "fr", "Bonjour");
    e = translate("entry", { ...e, menuText: "Hi" }, "Menu Text", "pt-BR", "Oi");
    assert.deepEqual(e.fields.slice(-2).map((f) => [f.title, f.type, f.value]), [["fr", "Localization", "Bonjour"], ["Menu Text pt-BR", "Localization", "Oi"]]);
    assert.equal(value(translate("entry", e, "", "fr", ""), "fr"), undefined, "an empty text removes the field");
  });

  run("a translation is outdated once its original changes, unknown when imported", () => {
    const e = translate("entry", { ...spoken(load()), dialogueText: "Hello" }, "", "fr", "Bonjour");
    const get = (x) => core.getTranslation(x.fields, textOf("entry", x, ""), "fr");
    assert.equal(get(e).outdated, false);
    const changed = { ...e, dialogueText: "Goodbye" };
    assert.equal(get(changed).outdated, true);
    assert.equal(get(changed).source, "Hello");
    assert.equal(get(translate("entry", changed, "", "fr", "Bonjour")).outdated, false, "confirmed for the new original");
    const imported = { ...e, fields: [{ title: "fr", type: "Localization", value: "Bonjour" }], dialogueText: "Other" };
    assert.equal(get(imported).outdated, false);
  });

  run("quests offer their descriptions and entries, not their state", () => {
    const quest = {
      ...load().items[0], name: "Main/Rescue", isItem: false, description: "d",
      fields: [{ title: "Entry Count", type: "Number", value: "1" }, { title: "Entry 1", type: "Text", value: "Go" }, { title: "Entry 1 State", type: "Text", value: "active" }],
    };
    const texts = core.translatableTexts({ kind: "item", record: quest });
    assert.deepEqual(texts.map((t) => t.base), ["Name", "Description", "Success Description", "Failure Description", "Entry 1"]);
    assert.equal(texts[0].original, "Rescue");
    const q = translate("item", quest, "Entry 1", "fr", "Va");
    assert.equal(value(q, "Entry 1 fr"), "Va");
    assert.deepEqual(core.detectLanguages({ actors: [], conversations: [], items: [q] }), [{ code: "fr", count: 1 }]);
  });

  run("languages are found, look-alikes are not", () => {
    const p = load();
    const e = spoken(p);
    e.fields = [
      { title: "fr", type: "Localization", value: "a" },
      { title: "Menu Text fr", type: "Text", value: "b" },
      { title: "es", type: "Text", value: "not typed as a translation" },
      { title: "Sequence Notes", type: "Text", value: "x" },
      { title: "Menu Text Klingon", type: "Localization", value: "c" },
    ];
    assert.deepEqual(core.detectLanguages(p), [{ code: "fr", count: 2 }, { code: "Klingon", count: 1 }]);
    assert.equal(core.languageName("fr"), "French");
    assert.equal(core.languageName("Klingon"), "Klingon");
  });

  run("codes DS4U could confuse with its own fields are refused", () => {
    for (const bad of ["", "f r", "State", "Title", "FR"]) assert.ok(core.languageCodeProblem(bad, LANGS), bad);
    for (const good of ["es", "pt-BR", "Klingon"]) assert.equal(core.languageCodeProblem(good, LANGS), null, good);
  });

  run("play uses the translation, or the original where there is none", () => {
    const p = load();
    const conv = p.conversations[0];
    conv.entries = conv.entries.map((e) => (e.kind === "entry" && e.dialogueText ? translate("entry", e, "", "fr", `FR ${e.dialogueText}`) : e));
    const left = conv.entries.findIndex((e) => e.kind === "entry" && e.dialogueText);
    p.actors = p.actors.map((a) => translate("actor", a, "Display Name", "fr", `${a.name} (fr)`));
    const before = JSON.stringify(p);
    const fr = core.localizeProject(p, "fr");
    assert.equal(JSON.stringify(p), before, "the project itself is untouched");
    const engine = new core.EntrySimulationEngine(fr, conv.id);
    let s = engine.start();
    for (let i = 0; i < 5 && !s.history.some((h) => h.nodeType === "dialogue"); i++) s = engine.next();
    const line = s.history.find((h) => h.nodeType === "dialogue");
    assert.match(line.text, /^FR /);
    assert.match(line.speakerName, /\(fr\)$/);
    assert.equal(core.localizeProject(p, "de").conversations[0].entries[left].dialogueText, conv.entries[left].dialogueText);
    assert.equal(core.localizeProject(p, null), p);
  });

  run("the table lists every text to translate, and only redoes what changed", () => {
    const p = load();
    p.items = [core.ItemSchema.parse({ id: "99999999-9999-4999-8999-999999999999", name: "Lantern", description: "Find it" })];
    p.conversations.push({ ...clone(p.conversations[0]), id: "88888888-8888-4888-8888-888888888888", title: "Other" });
    const line = spoken(p);
    Object.assign(line, translate("entry", line, "", "fr", "Bonjour"));
    const rows = core.collectTranslationRows(p);
    const row = rows.find((r) => r.key === `${line.id}/`);
    assert.ok(row.speaker);
    assert.equal(core.translationState(row, "fr"), "done");
    assert.equal(core.translationState(row, "de"), "missing");
    assert.ok(rows.every((r) => r.text.original.trim()), "nothing to translate in an empty text");
    assert.deepEqual([...new Set(rows.map((r) => r.file.type))], ["conversation", "actors", "items"]);
    const edited = { ...p, conversations: p.conversations.map((c, i) => (i ? c : { ...c, entries: c.entries.map((e) => (e.id === line.id ? { ...e, dialogueText: "New" } : e)) })) };
    const again = core.collectTranslationRows(edited);
    assert.equal(core.translationState(again.find((r) => r.key === row.key && r.file.id === row.file.id), "fr"), "outdated");
    const other = (list) => list.find((r) => r.file.title === "Other");
    assert.equal(other(again), other(rows));
  });

  // --- Collaboration -------------------------------------------------------------

  /** Two people in a room; sync() exchanges what they did since. */
  function room(project) {
    const a = core.initYDocFromProject(project);
    const b = new Y.Doc();
    const sync = () => {
      const [ua, ub] = [Y.encodeStateAsUpdate(a, Y.encodeStateVector(b)), Y.encodeStateAsUpdate(b, Y.encodeStateVector(a))];
      Y.applyUpdate(b, ua);
      Y.applyUpdate(a, ub);
      const seen = (doc) => {
        const p = core.extractProjectFromYDoc(doc);
        const byId = (list) => [...list].sort((x, y) => (x.id < y.id ? -1 : 1));
        return { actors: byId(p.actors), items: byId(p.items), entries: byId(p.conversations.flatMap((c) => c.entries)), localization: p.localization };
      };
      assert.deepEqual(seen(a), seen(b));
    };
    sync();
    return { a, b, sync, read: () => core.extractProjectFromYDoc(b) };
  }
  const inDoc = (doc, id) => core.extractProjectFromYDoc(doc).conversations.flatMap((c) => c.entries).find((e) => e.id === id);

  run("two languages and a rewrite of the same line, all at once", () => {
    const p = load();
    const { id } = spoken(p);
    const conv = p.conversations[0].id;
    const { a, b, sync, read } = room(p);
    core.syncEntryToYDoc(a, conv, translate("entry", inDoc(a, id), "", "fr", "Bonjour"));
    core.syncEntryToYDoc(b, conv, translate("entry", inDoc(b, id), "", "de", "Hallo"));
    sync();
    // Again on fields both already have, while the original is rewritten.
    core.syncEntryToYDoc(a, conv, { ...inDoc(a, id), dialogueText: "Rewritten" });
    core.syncEntryToYDoc(b, conv, translate("entry", inDoc(b, id), "", "de", "Hallo!"));
    sync();
    const e = read().conversations.flatMap((c) => c.entries).find((x) => x.id === id);
    assert.equal(e.dialogueText, "Rewritten");
    assert.equal(value(e, "fr"), "Bonjour");
    assert.equal(value(e, "de"), "Hallo!");
    assert.equal(core.getTranslation(e.fields, textOf("entry", e, ""), "de").outdated, true);
  });

  run("two people typing in the same translation keep every letter", () => {
    const p = load();
    const { id } = spoken(p);
    const conv = p.conversations[0].id;
    const { a, b, sync } = room(p);
    core.syncEntryToYDoc(a, conv, translate("entry", inDoc(a, id), "", "fr", "Bonjour"));
    sync();
    core.syncEntryToYDoc(a, conv, translate("entry", inDoc(a, id), "", "fr", "Oh, Bonjour"));
    core.syncEntryToYDoc(b, conv, translate("entry", inDoc(b, id), "", "fr", "Bonjour!"));
    sync();
    assert.equal(value(inDoc(a, id), "fr"), "Oh, Bonjour!");
    assert.equal(value(inDoc(b, id), "fr"), "Oh, Bonjour!");
  });

  run("a removed translation stays removed, and can be written again", () => {
    const p = load();
    const { id } = spoken(p);
    const conv = p.conversations[0].id;
    Object.assign(spoken(p), translate("entry", spoken(p), "", "fr", "Bonjour"));
    const { a, b, sync } = room(p);
    core.syncEntryToYDoc(a, conv, translate("entry", inDoc(a, id), "", "fr", ""));
    core.syncEntryToYDoc(b, conv, { ...inDoc(b, id), dialogueText: "Edited" });
    sync();
    assert.equal(value(inDoc(b, id), "fr"), undefined);
    core.syncEntryToYDoc(b, conv, translate("entry", inDoc(b, id), "", "fr", "Salut"));
    sync();
    assert.equal(value(inDoc(a, id), "fr"), "Salut");
    // Retyped as a plain field: no longer a translation.
    const plain = inDoc(a, id);
    core.syncEntryToYDoc(a, conv, { ...plain, fields: plain.fields.map((f) => (f.title === "fr" ? { ...f, type: "Text", value: "note" } : f)) });
    sync();
    assert.equal(value(inDoc(b, id), "fr"), "note");
  });

  run("actors and quests keep both languages, and the languages themselves sync", () => {
    const p = load();
    p.localization = { mainLanguage: "English", languages: LANGS };
    p.items = [core.ItemSchema.parse({ id: "99999999-9999-4999-8999-999999999999", name: "Lantern", description: "Find it" })];
    const { a, b, sync, read } = room(p);
    const edit = (doc, list, base, code, text) => {
      const q = core.extractProjectFromYDoc(doc);
      const at = q[list].findIndex((x) => x.id === p[list][0].id);
      q[list][at] = translate(list === "actors" ? "actor" : "item", q[list][at], base, code, text);
      core.syncProjectGlobalsToYDoc(doc, q);
    };
    edit(a, "actors", "Display Name", "fr", "Gardien");
    edit(b, "actors", "Display Name", "de", "Wächter");
    edit(a, "items", "Description", "fr", "Trouver");
    edit(b, "items", "Description", "de", "Finden");
    sync();
    const r = Object.fromEntries(["actors", "items"].map((k) => [k, read()[k].filter((x) => x.id === p[k][0].id)]));
    assert.equal(value(r.actors[0], "Display Name fr"), "Gardien");
    assert.equal(value(r.actors[0], "Display Name de"), "Wächter");
    assert.equal(value(r.items[0], "Description fr"), "Trouver");
    assert.equal(value(r.items[0], "Description de"), "Finden");
    assert.deepEqual(read().localization, p.localization);
  });

  run("a translated record stays the same object until it changes", () => {
    const p = load();
    const { id } = spoken(p);
    const { a, sync } = room(p);
    core.syncEntryToYDoc(a, p.conversations[0].id, translate("entry", inDoc(a, id), "", "fr", "Bonjour"));
    sync();
    assert.equal(inDoc(a, id), inDoc(a, id));
  });

  run("a project opened in a used room replaces its translations", () => {
    const p = load();
    const { id } = spoken(p);
    const { a } = room(p);
    core.syncEntryToYDoc(a, p.conversations[0].id, translate("entry", inDoc(a, id), "", "fr", "Bonjour"));
    core.initYDocFromProject(p, a);
    assert.equal(value(inDoc(a, id), "fr"), undefined);
  });

  // --- Files ---------------------------------------------------------------------

  run("saved in the project file; older files open without languages", () => {
    const p = load();
    assert.deepEqual(p.localization, { mainLanguage: "", languages: [] });
    p.localization = { mainLanguage: "English", languages: LANGS };
    Object.assign(spoken(p), translate("entry", spoken(p), "", "fr", "Bonjour"));
    const again = core.deserialize(core.serialize(p)).project;
    assert.deepEqual(again.localization, p.localization);
    assert.equal(spoken(again).fields.find((f) => f.title === "fr").source, spoken(p).dialogueText);
  });

  run("exports carry the translations, not the originals kept for checking; imports set the languages up", () => {
    const p = clone(load());
    const e = spoken(p);
    Object.assign(e, translate("entry", e, "", "fr", "Bonjour"));
    e.fields.find((f) => f.title === "fr").source = "KEPT-ORIGINAL";
    p.actors[0] = translate("actor", p.actors[0], "Display Name", "de", "Wächter");
    const formats = {
      csv: [core.exportEntryProjectToDialogueSystemCSV, core.importEntryProjectFromDialogueSystemCSV],
      xml: [core.exportEntryProjectToChatMapperXML, core.importEntryProjectFromChatMapperXML],
      asset: [core.exportEntryProjectToDS4UAsset, core.importEntryProjectFromDS4UAsset],
    };
    for (const [name, [write, read]] of Object.entries(formats)) {
      const { content } = write(p);
      assert.ok(!content.includes("KEPT-ORIGINAL"), name);
      const back = read(content).project;
      assert.deepEqual(back.localization.languages, [{ code: "de", name: "German" }, { code: "fr", name: "French" }], name);
      const field = back.conversations.flatMap((c) => c.entries).flatMap((x) => x.fields).find((f) => f.title === "fr");
      assert.deepEqual(field, { title: "fr", type: "Localization", value: "Bonjour" }, name);
    }
  });

  run("search finds translations with their language", () => {
    const p = load();
    Object.assign(spoken(p), translate("entry", { ...spoken(p), menuText: "Hi" }, "Menu Text", "fr", "Salut"));
    const hit = core.collectProjectTexts(p).filter((t) => t.text === "Salut");
    assert.equal(hit.length, 1);
    assert.equal(hit[0].language, "fr");
    assert.equal(core.collectProjectTexts(p).some((t) => t.text === "Menu Text fr"), false);
  });

  console.log(`${passed} passed`);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
