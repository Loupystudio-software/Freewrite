// Tests "/" folders and shown actor names
// (apps/web/src/features/naming/pathTree.ts and actorNames.ts).
// Run: node scripts/test-names.cjs
"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const ts = require("typescript");

const dir = path.join(__dirname, "../apps/web/src/features/naming");
function load(file) {
  const { outputText } = ts.transpileModule(fs.readFileSync(path.join(dir, `${file}.ts`), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  });
  const mod = { exports: {} };
  new Function("module", "exports", "require", outputText)(mod, mod.exports, (id) => load(id.replace("./", "")));
  return mod.exports;
}
const { buildPathTree, leafName, ancestorPaths, leavesOf } = load("pathTree");
const { shownActorName, findActorByName } = load("actorNames");

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log(`ok - ${name}`);
}

const actor = (name, display) => ({ name, fields: display === undefined ? [] : [{ title: "Display Name", type: "Text", value: display }] });

test("names with / make nested groups and keep the item unchanged", () => {
  const items = [actor("Okami"), actor("Village/Inn/Meow"), actor("Village/Friday")];
  const tree = buildPathTree(items, (a) => a.name, "/");
  assert.deepStrictEqual(tree.children.map((c) => c.segment), ["Okami", "Village"]);
  assert.deepStrictEqual(tree.children[1].children.map((c) => c.segment), ["Inn", "Friday"]);
  assert.deepStrictEqual(leavesOf(tree).map((a) => a.name), items.map((a) => a.name));
});

test("some items can stay out of groups", () => {
  const tree = buildPathTree(["None (A/B)", "A/B"], (s) => s, "/", (s) => s !== "None (A/B)");
  assert.deepStrictEqual(tree.children.map((c) => c.segment), ["None (A/B)", "A"]);
});

test("leaf and ancestors ignore empty parts", () => {
  assert.strictEqual(leafName("Village/Inn/Meow"), "Meow");
  assert.strictEqual(leafName("Village/"), "Village");
  assert.strictEqual(leafName("/"), "/");
  assert.strictEqual(leafName(""), "");
  assert.deepStrictEqual(ancestorPaths("Village//Inn/Meow"), ["Village", "Village/Inn"]);
  assert.deepStrictEqual(ancestorPaths("Meow"), []);
});

test("shown name is the Display Name field, else the last part", () => {
  assert.strictEqual(shownActorName(actor("Village/Friday")), "Friday");
  assert.strictEqual(shownActorName(actor("Village/Friday", "The Baker")), "The Baker");
  assert.strictEqual(shownActorName(actor("Village/Friday", "  ")), "Friday");
});

test("typed speakers match full names first, then a unique short name", () => {
  const list = [actor("Village/Guard"), actor("Castle/Guard"), actor("Village/Friday", "The Baker"), actor("Castle/Meow"), actor("Meow")];
  assert.strictEqual(findActorByName(list, "village/guard"), list[0]);
  assert.strictEqual(findActorByName(list, "Guard"), undefined);
  assert.strictEqual(findActorByName(list, "FRIDAY"), list[2]);
  assert.strictEqual(findActorByName(list, "the baker"), list[2]);
  assert.strictEqual(findActorByName(list, "Meow"), list[4]);
  assert.strictEqual(findActorByName(list, " "), undefined);
});

console.log(`\n${passed} tests passed`);
