// Tests the dialogue preview tag parser (apps/web/src/features/richtext/richText.ts).
// Run: node scripts/test-richtext.cjs
"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const ts = require("typescript");

const source = fs.readFileSync(path.join(__dirname, "../apps/web/src/features/richtext/richText.ts"), "utf8");
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
});
const mod = { exports: {} };
new Function("module", "exports", outputText)(mod, mod.exports);
const { parseRichText, hasRichTags, parsePlayedText, visibleLength, sliceVisible } = mod.exports;

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log(`  ✓ ${name}`);
}
const texts = (segs) => segs.map((s) => (s.kind === "text" ? s.text : `{${s.label}}`)).join("");

test("plain text is one segment", () => {
  assert.deepStrictEqual(parseRichText("Hello there"), [{ kind: "text", text: "Hello there", style: {} }]);
  assert.strictEqual(hasRichTags("Hello there"), false);
  assert.strictEqual(hasRichTags("a < b and c > d"), false);
});

test("TMP bold, italic and nesting", () => {
  const s = parseRichText("a <b>bold <i>both</i></b> c");
  assert.strictEqual(texts(s), "a bold both c");
  assert.deepStrictEqual(s[1].style, { bold: true });
  assert.deepStrictEqual(s[2].style, { bold: true, italic: true });
  assert.deepStrictEqual(s[3].style, {});
});

test("TMP color by hex, quoted hex and name; bad color stays raw", () => {
  assert.strictEqual(parseRichText("<color=#ff0000>x</color>")[0].style.color, "#ff0000");
  assert.strictEqual(parseRichText('<color="#00FF0080">x</color>')[0].style.color, "#00FF0080");
  assert.strictEqual(parseRichText("<color=red>x</color>")[0].style.color, "red");
  assert.strictEqual(texts(parseRichText("<color=nope>x")), "<color=nope>x");
});

test("TMP size, mark, sup, br, hidden layout tags", () => {
  assert.strictEqual(parseRichText("<size=150%>x</size>")[0].style.scale, 1.5);
  assert.strictEqual(parseRichText("<size=10>x</size>")[0].style.scale, 0.6);
  assert.strictEqual(parseRichText("<mark=#ffff0055>x</mark>")[0].style.mark, "#ffff0055");
  assert.strictEqual(parseRichText("x<sup>2</sup>")[1].style.script, "sup");
  assert.strictEqual(texts(parseRichText("a<br>b")), "a\nb");
  assert.strictEqual(texts(parseRichText('<font="Arial">a</font><align=center>b</align>')), "ab");
});

test("unknown and unmatched tags stay as written", () => {
  assert.strictEqual(texts(parseRichText("<wave>hi</wave> [foo] </b>")), "<wave>hi</wave> [foo] </b>");
});

test("DS4U [a] spans and open-ended [a]", () => {
  const span = parseRichText("[a]soft[/a] loud");
  assert.deepStrictEqual(span[0], { kind: "text", text: "soft", style: { italic: true } });
  assert.deepStrictEqual(span[1].style, {});
  const open = parseRichText("[a]rest of it");
  assert.deepStrictEqual(open, [{ kind: "text", text: "rest of it", style: { italic: true } }]);
});

test("DS4U emphasis", () => {
  const s = parseRichText("[em2]Danger[/em2]!");
  assert.deepStrictEqual(s[0].style, { emphasis: 2 });
  assert.strictEqual(texts(s), "Danger!");
});

test("DS4U tokens: var, prompt var, lua, pic, directives", () => {
  const s = parseRichText("Hi [var=PlayerName], [var=?Answer] [lua(GetGold())] [pic=2] [f][auto][position=1]");
  assert.strictEqual(texts(s), "Hi {PlayerName}, {?Answer} {lua} {pic 2} {f}{auto}{position 1}");
  assert.strictEqual(s[1].title, 'Value of variable "PlayerName"');
  assert.strictEqual(s[5].title, "Lua: GetGold()");
});

test("lua code with brackets and parentheses", () => {
  const s = parseRichText('[lua(Variable["Gold"] + f(1))] coins');
  assert.strictEqual(s[0].title, 'Lua: Variable["Gold"] + f(1)');
  assert.strictEqual(texts(s), "{lua} coins");
});

test("mixed TMP and DS4U", () => {
  const s = parseRichText("<b>[em1]Hey[/em1] [var=Name]</b>");
  assert.deepStrictEqual(s[0].style, { bold: true, emphasis: 1 });
  assert.strictEqual(s[2].kind, "token");
  assert.deepStrictEqual(s[2].style, { bold: true });
});

test("played lines hide directives and the space they leave", () => {
  assert.strictEqual(texts(parsePlayedText("[pic=1] Hello [panel=2] you[f]")), "Hello you");
  assert.strictEqual(texts(parsePlayedText("[position=2]Leave[nosubtitle] now[auto]")), "Leave now");
  assert.deepStrictEqual(parsePlayedText("[pic=2]"), []);
  assert.strictEqual(texts(parsePlayedText("Hi [var=?Name] <sprite=3>")), "Hi {?Name} {sprite}");
});

test("typing a line out never shows part of a tag", () => {
  const segs = parsePlayedText("[pic=1]Is [em1]key[/em1] <color=#f00>red</color> \u{1F600}!");
  const full = "Is key red \u{1F600}!";
  assert.strictEqual(visibleLength(segs), full.length);
  for (let n = 0; n <= full.length; n++) {
    const shown = texts(sliceVisible(segs, n));
    assert.ok(full.startsWith(shown) && shown.length >= n && !/[\uD800-\uDBFF]$/.test(shown), JSON.stringify(shown));
  }
  assert.deepStrictEqual(sliceVisible(segs, 5)[1], { kind: "text", text: "ke", style: { emphasis: 1 } });
  assert.deepStrictEqual(sliceVisible(segs, full.length), segs);
});

console.log(`\n${passed} rich text tests passed`);
