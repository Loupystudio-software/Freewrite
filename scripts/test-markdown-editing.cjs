// Tests Enter / Tab editing in Markdown fields: lists, to-dos and tables
// continue on Enter, list items indent with Tab (#141).
// (apps/web/src/features/richtext/markdownEditing.ts)
// Run: node scripts/test-markdown-editing.cjs
"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const ts = require("typescript");

const source = fs.readFileSync(path.join(__dirname, "../apps/web/src/features/richtext/markdownEditing.ts"), "utf8");
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
});
const mod = { exports: {} };
new Function("module", "exports", outputText)(mod, mod.exports);
const { markdownEnterEdit, markdownIndentEdit } = mod.exports;

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log(`  ✓ ${name}`);
}

// "^" marks the caret (or two "^" a selection) in and out.
function run(fn, input, ...args) {
  const a = input.indexOf("^");
  const b = input.indexOf("^", a + 1);
  const text = input.replace(/\^/g, "");
  const end = b === -1 ? a : b - 1;
  const edit = fn(text, a, end, ...args);
  if (!edit) return null;
  const out = text.slice(0, edit.start) + edit.text + text.slice(edit.end);
  const ce = edit.caretEnd ?? edit.caret;
  return ce !== edit.caret
    ? out.slice(0, edit.caret) + "^" + out.slice(edit.caret, ce) + "^" + out.slice(ce)
    : out.slice(0, edit.caret) + "^" + out.slice(edit.caret);
}
const enter = (s) => run(markdownEnterEdit, s);
const tab = (s, outdent = false) => run(markdownIndentEdit, s, outdent);

test("Enter continues a bullet list", () => {
  assert.strictEqual(enter("- apples^"), "- apples\n- ^");
  assert.strictEqual(enter("* apples^\n* pears"), "* apples\n* ^\n* pears");
});

test("Enter keeps the nesting", () => {
  assert.strictEqual(enter("- a\n  - b^"), "- a\n  - b\n  - ^");
});

test("Enter counts up numbered lists", () => {
  assert.strictEqual(enter("1. one^"), "1. one\n2. ^");
  assert.strictEqual(enter("9) nine^"), "9) nine\n10) ^");
});

test("Enter on a to-do adds an unticked one", () => {
  assert.strictEqual(enter("- [x] done^"), "- [x] done\n- [ ] ^");
  assert.strictEqual(enter("  - [ ] sub^"), "  - [ ] sub\n  - [ ] ^");
});

test("Enter mid-item moves the rest to the new item", () => {
  assert.strictEqual(enter("- apples ^pears"), "- apples \n- ^pears");
});

test("Enter on an empty item steps out one level, then ends the list", () => {
  assert.strictEqual(enter("- a\n  - ^"), "- a\n- ^");
  assert.strictEqual(enter("- a\n- ^"), "- a\n^");
  assert.strictEqual(enter("- [ ] ^"), "^");
});

test("plain text, caret in the marker and selections keep a plain line break", () => {
  assert.strictEqual(enter("hello^"), null);
  assert.strictEqual(enter("^- a"), null);
  assert.strictEqual(enter("---^"), null);
  assert.strictEqual(enter("- a^b^"), null);
});

test("Enter in a table row adds an empty row below with the same columns", () => {
  assert.strictEqual(enter("| a | b |\n|---|---|\n| 1 | 2 |^"), "| a | b |\n|---|---|\n| 1 | 2 |\n| ^ |  |");
  // Mid-row the row is not split: the new row still goes below.
  assert.strictEqual(enter("| a | b |\n|---|---|\n| 1^ | 2 |\n| 3 | 4 |"), "| a | b |\n|---|---|\n| 1 | 2 |\n| ^ |  |\n| 3 | 4 |");
});

test("Enter on the header row adds the row under the separator", () => {
  assert.strictEqual(enter("| a | b ^|\n| - | - |"), "| a | b |\n| - | - |\n| ^ |  |");
});

test("Enter on an empty table row ends the table", () => {
  assert.strictEqual(enter("| a |\n|---|\n| 1 |\n| ^ |"), "| a |\n|---|\n| 1 |\n^");
});

test("Tab indents list items, Shift+Tab outdents them", () => {
  assert.strictEqual(tab("- a\n- b^"), "- a\n  - b^");
  assert.strictEqual(tab("- a\n  - b^", true), "- a\n- b^");
  assert.strictEqual(tab("^- a\n- b^"), "  ^- a\n  - b^");
  assert.strictEqual(tab("- a^", true), null); // nothing to outdent
  assert.strictEqual(tab("hello^"), null); // Tab keeps moving focus
});

console.log(`\n${passed} tests passed`);
