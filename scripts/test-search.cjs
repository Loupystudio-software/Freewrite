// Project-wide search (issue #200): wildcards, options, the text index and the results.
// Run: pnpm test:search (builds @freewrite/core first)
"use strict";
const assert = require("assert");
const path = require("path");
const { compileSearch, findMatches, collectProjectTexts, searchTexts, createEmptyProject, ProjectSchema, SEARCH_GROUPS } = require(
  path.join(__dirname, "../packages/core/dist/index.js")
);
const { randomUUID: id } = require("crypto");

const hits = (term, text, opts) => {
  const re = compileSearch(term, opts);
  return re ? findMatches(text, re).map((m) => text.slice(m.start, m.end)) : null;
};
const eq = assert.deepStrictEqual;

// Plain terms
eq(hits("lantern", "Lantern, lanterns and lantern_chime"), ["Lantern", "lantern", "lantern"]);
eq(hits("lantern", "Lantern lantern", { matchCase: true }), ["lantern"]);
eq(hits("lantern", "lantern lanterns Has_Lantern", { wholeWord: true }), ["lantern"]);
eq(hits("a.b(c)[d]{e}|^$+?/", "a.b(c)[d]{e}|^$+?/ aXb"), ["a.b(c)[d]{e}|^$+?/"]);
eq(hits("  two words ", "two words"), ["two words"]);
eq(hits("été", "Un ÉTÉ, des étés"), ["ÉTÉ", "été"]);
eq(hits("té", "été té", { wholeWord: true }), ["té"], "accented letters are part of the word");
eq(hits("aa", "aaaa"), ["aa", "aa"]);

// Wildcards
eq(hits("lantern*", "a lantern, lanterns, lantern_chime!"), ["lantern", "lanterns", "lantern_chime"]);
eq(hits("*tern", "a lantern lanterns"), ["lantern", "lantern"]);
eq(hits("*tern", "a lantern lanterns", { wholeWord: true }), ["lantern"]);
eq(hits("Audio*(*)", "AudioWait(a); Camera(b); Audio(c)"), ["AudioWait(a)", "Audio(c)"]);
eq(hits("a*c", "a b\nc a-c"), ["a-c"], "* stays on its line");
eq(hits("a**c", "abc"), ["abc"]);
eq(hits("a*b", "a bx b", { wholeWord: true }), ["a bx b"]);
eq(hits("\\*bold\\*", "*bold* bold"), ["*bold*"]);
for (const empty of ["", "  ", "*", "**", "* *"]) assert.strictEqual(hits(empty, "text"), null, JSON.stringify(empty));
const slow = Date.now();
hits("*a*a*a*a*a*a*b", "a".repeat(5000));
hits("a*a*a*a*a*a*b", "a ".repeat(5000));
assert(Date.now() - slow < 3000, "many wildcards on a long line stay quick");

// Embedded files and link ids are never matched, and offsets don't move
eq(hits("abc", "![x](data:image/png;base64,abcabc) abc [[actor:abc-1|abc]]"), ["abc", "abc"]);

// The index
const p = createEmptyProject("Lantern Hill", "Me");
const [mitsuki, conv, entry, doc, sec, board, loc] = Array.from({ length: 7 }, id);
Object.assign(p, {
  actors: [{ id: mitsuki, name: "Mitsuki", description: "Courier", pictures: ["data:image/png;base64,lantern"], fields: [
    { title: "Relationship", type: "Text", value: "Actor:2|Friend|40" }, { title: "Mood", type: "Text", value: "Calm" }] }],
  variables: [{ id: id(), name: "Has_Lantern", type: "boolean", initialValue: false, description: "Carries the lantern" }],
  items: [{ id: id(), name: "Spirit lantern", description: "" }],
  conversations: [{ id: conv, title: "Shrine/Okami", actorId: mitsuki, notes: [{ id: id(), position: { x: 0, y: 0 }, text: "lantern note" }],
    entries: [{ id: entry, externalId: 2, position: { x: 0, y: 0 }, menuText: "Same lantern.", dialogueText: "Same lantern.",
      script: 'Variable["Has_Lantern"] = true', sequence: "AudioWait(lantern_chime); SetActive(SpiritLantern, true)" }] }],
  documents: [{ id: doc, title: "GDD", sections: [{ id: sec, title: "Pitch", content: "first\nlantern and lantern\nlast lantern" }] },
    { id: id(), title: "Open", category: "screenplay", sections: [{ id: id(), content: "EXT. LANTERN" }] }],
  moodboards: [{ id: board, title: "Mood", items: [{ id: id(), type: "image", position: { x: 0, y: 0 }, size: { width: 1, height: 1 }, text: "Lantern", url: "data:image/png;base64,lantern" }] }],
  locations: [{ id: loc, name: "Shrine", elements: [{ id: id(), type: "spot", name: "Lantern garden" }] }],
});
p.lua = { customFunctions: [{ id: id(), name: "LightLantern" }] };
const texts = collectProjectTexts(ProjectSchema.parse(p));
assert.strictEqual(new Set(texts.map((t) => t.key)).size, texts.length, "keys are unique");
const kinds = SEARCH_GROUPS.flatMap((g) => g.kinds);
assert(texts.every((t) => kinds.includes(t.kind)));

const r = searchTexts(texts, compileSearch("lantern"));
eq(r.counts, { menuText: 1, dialogueText: 1, lua: 1, sequence: 2, notes: 1, gdd: 3, screenplay: 1, moodboard: 1, map: 1, item: 1, variable: 2, scripting: 1, project: 1 });
assert.strictEqual(r.total, Object.values(r.counts).reduce((a, b) => a + b));
assert.strictEqual(r.rows.reduce((a, x) => a + x.count, 0), r.total);

// One row per line, numbered within its text
const gdd = r.rows.filter((x) => x.source.kind === "gdd");
eq(gdd.map((x) => [x.first, x.count, x.snippet.map((s) => s.text).join("")]), [[0, 2, "lantern and lantern"], [2, 1, "last lantern"]]);
eq(gdd[0].source.target, { type: "section", documentId: doc, id: sec });

// Identical texts of an entry are told apart, in the order the inspector shows them
const same = texts.filter((t) => t.text === "Same lantern.");
eq(same.map((t) => [t.kind, t.twin, t.where]), [["menuText", 0, "#2 · Mitsuki"], ["dialogueText", 1, "#2 · Mitsuki"]]);

// Relationship fields: only the style, not the stored "Actor:2|..."
eq(searchTexts(texts, compileSearch("Actor:2")).total, 0);
eq(searchTexts(texts, compileSearch("friend")).counts, { field: 1 });
eq(searchTexts(texts, compileSearch("mood", { matchCase: false })).counts, { moodboard: 1, field: 1 });

// Long lines are cut around the match
const long = searchTexts([{ ...texts[0], text: "x".repeat(500) + "needle" + "y".repeat(900) }], compileSearch("needle")).rows[0].snippet;
eq([long[0].text, long.filter((s) => s.hit).length, long.at(-1).text], ["…", 1, "…"]);
assert(long.map((s) => s.text).join("").length < 420);
eq(searchTexts(texts, null), { rows: [], total: 0, counts: {} });

console.log("Search tests passed");
