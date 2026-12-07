// Tests inline Markdown links, media previews and to-do toggling
// (apps/web/src/features/richtext/markdownInline.ts).
// Run: node scripts/test-markdown-inline.cjs
"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const ts = require("typescript");

const source = fs.readFileSync(path.join(__dirname, "../apps/web/src/features/richtext/markdownInline.ts"), "utf8");
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
});
const mod = { exports: {} };
new Function("module", "exports", outputText)(mod, mod.exports);
const { tokenizeInline, lineEmbeds, onlyEmbeds, mediaEmbed, safeUrl, toggleTodoLine } = mod.exports;

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log(`  ✓ ${name}`);
}

test("plain text and formatting", () => {
  assert.deepStrictEqual(tokenizeInline("hi **there** *you* `x`"), [
    { kind: "text", text: "hi " },
    { kind: "bold", text: "there" },
    { kind: "text", text: " " },
    { kind: "italic", text: "you" },
    { kind: "text", text: " " },
    { kind: "code", text: "x" },
  ]);
});

test("[label](url) is a link on the text, never a preview", () => {
  const t = tokenizeInline("see [the doc](https://example.com/a.png) now");
  assert.deepStrictEqual(t[1], { kind: "link", label: "the doc", url: "https://example.com/a.png", bare: false, embed: false });
  assert.strictEqual(lineEmbeds(t).length, 0);
});

test("![alt](url) is an inline picture", () => {
  const t = tokenizeInline("![map](https://example.com/map.jpg)");
  assert.deepStrictEqual(t, [{ kind: "image", alt: "map", url: "https://example.com/map.jpg" }]);
});

test("bare URLs become links, trailing punctuation stays text", () => {
  const t = tokenizeInline("go to https://example.com/page. Then (https://en.wikipedia.org/wiki/Foo_(bar)).");
  assert.strictEqual(t[1].url, "https://example.com/page");
  assert.strictEqual(t[2].text, ". Then (");
  assert.strictEqual(t[3].url, "https://en.wikipedia.org/wiki/Foo_(bar)");
  assert.strictEqual(t[4].text, ").");
});

test("bare picture/video links get a preview, once", () => {
  const t = tokenizeInline("look https://x.io/a.PNG and https://x.io/b.webm and https://x.io/a.PNG");
  assert.deepStrictEqual(lineEmbeds(t), [
    { kind: "image", url: "https://x.io/a.PNG" },
    { kind: "video", url: "https://x.io/b.webm" },
  ]);
  assert.strictEqual(onlyEmbeds(t), false);
});

test("a line of only media links shows only the media", () => {
  assert.strictEqual(onlyEmbeds(tokenizeInline("https://x.io/a.gif  https://x.io/b.mp4")), true);
  assert.strictEqual(onlyEmbeds(tokenizeInline("https://x.io/page")), false);
});

test("<url> suppresses the preview", () => {
  const t = tokenizeInline("<https://x.io/a.png>");
  assert.strictEqual(t[0].kind, "link");
  assert.strictEqual(t[0].embed, false);
  assert.strictEqual(lineEmbeds(t).length, 0);
});

test("YouTube links get a preview", () => {
  assert.deepStrictEqual(mediaEmbed("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=1"), {
    kind: "youtube", url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=1", videoId: "dQw4w9WgXcQ",
  });
  assert.strictEqual(mediaEmbed("https://youtu.be/dQw4w9WgXcQ").videoId, "dQw4w9WgXcQ");
  assert.strictEqual(mediaEmbed("https://youtube.com/shorts/abcdefghijk").videoId, "abcdefghijk");
  assert.strictEqual(mediaEmbed("https://youtube.com/channel/x"), null);
  assert.strictEqual(mediaEmbed("https://cdn.example/media?format=webp").kind, "image");
});

test("unsafe schemes stay plain text", () => {
  assert.strictEqual(safeUrl("javascript:alert(1)"), null);
  assert.strictEqual(safeUrl("data:image/png;base64,AAAA"), null);
  assert.deepStrictEqual(tokenizeInline("[x](javascript:alert(1))")[0].kind, "text");
  assert.deepStrictEqual(tokenizeInline("![x](file:///etc/passwd)"), [{ kind: "text", text: "![x](file:///etc/passwd)" }]);
  assert.strictEqual(safeUrl("mailto:a@b.c"), "mailto:a@b.c");
  assert.strictEqual(mediaEmbed("mailto:a@b.png"), null);
});

test("to-dos tick and untick on their own line only", () => {
  const text = "# Plan\n- [ ] write\n  * [x] draw\n- not a todo";
  assert.strictEqual(toggleTodoLine(text, 1), "# Plan\n- [x] write\n  * [x] draw\n- not a todo");
  assert.strictEqual(toggleTodoLine(text, 2), "# Plan\n- [ ] write\n  * [ ] draw\n- not a todo");
  assert.strictEqual(toggleTodoLine(text, 3), text);
  assert.strictEqual(toggleTodoLine(text, 9), text);
  assert.strictEqual(toggleTodoLine("- [X] done", 0), "- [ ] done");
});

console.log(`\n${passed} markdown inline tests passed`);
