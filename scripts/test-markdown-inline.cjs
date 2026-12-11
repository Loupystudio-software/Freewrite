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
const { tokenizeInline, lineEmbeds, onlyEmbeds, mediaEmbed, tweetId, giphyMediaUrl, klipyTitle, safeUrl, toggleTodoLine } = mod.exports;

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
  assert.strictEqual(lineEmbeds(tokenizeInline("<https://news.example/a>"), { websites: true }).length, 0);
  assert.strictEqual(lineEmbeds(tokenizeInline("<https://x.com/a/status/123>"), { tweets: true }).length, 0);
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

test("Giphy page links resolve to the GIF file", () => {
  const gif = "https://media.giphy.com/media/ICOgUNjpvO0PC/giphy.gif";
  assert.deepStrictEqual(mediaEmbed("https://giphy.com/gifs/cat-kitten-ICOgUNjpvO0PC"), {
    kind: "image",
    url: "https://giphy.com/gifs/cat-kitten-ICOgUNjpvO0PC",
    src: gif,
  });
  assert.strictEqual(giphyMediaUrl("https://giphy.com/gifs/ICOgUNjpvO0PC"), gif);
  assert.strictEqual(giphyMediaUrl("https://www.giphy.com/stickers/hello-ICOgUNjpvO0PC/"), gif);
  assert.strictEqual(giphyMediaUrl("https://giphy.com/embed/ICOgUNjpvO0PC"), gif);
  assert.strictEqual(giphyMediaUrl("https://giphy.com/explore/cats"), null);
  assert.strictEqual(mediaEmbed("https://media.giphy.com/media/ICOgUNjpvO0PC/giphy.gif?cid=1").kind, "image");
});

test("Tenor page links use Tenor's player", () => {
  assert.deepStrictEqual(mediaEmbed("https://tenor.com/view/cat-dance-gif-16443868"), {
    kind: "tenor",
    url: "https://tenor.com/view/cat-dance-gif-16443868",
    postId: "16443868",
  });
  assert.strictEqual(mediaEmbed("https://tenor.com/fr/view/chat-gif-123456").postId, "123456");
  assert.strictEqual(mediaEmbed("https://tenor.com/pt-BR/view/x-gif-98765").postId, "98765");
  assert.strictEqual(mediaEmbed("https://tenor.com/search/cat-gifs"), null);
  assert.strictEqual(mediaEmbed("https://media.tenor.com/AbCdAAAAC/cat.gif").kind, "image");
});

test("Klipy page links are recognised, Klipy media files play directly", () => {
  assert.deepStrictEqual(mediaEmbed("https://klipy.com/gifs/hello-hi-662"), {
    kind: "klipy",
    url: "https://klipy.com/gifs/hello-hi-662",
    type: "gifs",
    slug: "hello-hi-662",
  });
  assert.strictEqual(mediaEmbed("https://www.klipy.com/gifs/greetings-PSr/").slug, "greetings-PSr");
  assert.strictEqual(mediaEmbed("https://klipy.com/stickers/cat-wave-12").type, "stickers");
  assert.strictEqual(mediaEmbed("https://klipy.com/clips/fox-run-1").type, "clips");
  assert.strictEqual(mediaEmbed("https://klipy.com/fr/gifs/bonjour-3").slug, "bonjour-3");
  assert.strictEqual(mediaEmbed("https://klipy.com/gifs"), null);
  assert.strictEqual(mediaEmbed("https://klipy.com/search/love"), null);
  assert.strictEqual(mediaEmbed("https://klipy.com.evil.example/gifs/x-1"), null);
  assert.strictEqual(klipyTitle("hello-hi-662"), "Hello hi");
  assert.strictEqual(klipyTitle("greetings-PSr"), "Greetings PSr");
  assert.strictEqual(klipyTitle("662"), "662");
  const base = "/ii/935d7ab9d8c6202580a668421940ec81/14/af/";
  for (const host of ["static.klipy.com", "static1.klipy.com", "static2.klipy.com"]) {
    assert.strictEqual(mediaEmbed(`https://${host}${base}um0L4dFH.gif`).kind, "image");
    assert.strictEqual(mediaEmbed(`https://${host}${base}eUbp2uNc.webp`).kind, "image");
    assert.deepStrictEqual(mediaEmbed(`https://${host}${base}MCCBoQlZ.mp4`), { kind: "video", url: `https://${host}${base}MCCBoQlZ.mp4`, loop: true });
  }
});

test("Imgur .gifv plays as a looping MP4", () => {
  const e = mediaEmbed("https://i.imgur.com/abc123.gifv");
  assert.strictEqual(e.kind, "video");
  assert.strictEqual(e.src, "https://i.imgur.com/abc123.mp4");
  assert.strictEqual(e.loop, true);
});

test("audio links get a player", () => {
  for (const ext of ["mp3", "wav", "ogg", "flac", "m4a", "opus"]) {
    assert.deepStrictEqual(mediaEmbed(`https://example.com/sfx/hit.${ext}`), { kind: "audio", url: `https://example.com/sfx/hit.${ext}` });
  }
  assert.strictEqual(mediaEmbed("https://example.com/a.MP3?dl=1").kind, "audio");
  assert.strictEqual(mediaEmbed("https://example.com/clip.ogv").kind, "video");
  const t = tokenizeInline("https://example.com/theme.mp3");
  assert.strictEqual(onlyEmbeds(t), true);
  assert.strictEqual(lineEmbeds(t)[0].kind, "audio");
});

test("X / Twitter posts and their mirrors (#107)", () => {
  const id = "1585341984679469056";
  for (const u of [
    `https://x.com/elonmusk/status/${id}`,
    `https://twitter.com/elonmusk/status/${id}?s=20`,
    `https://mobile.twitter.com/elonmusk/status/${id}/`,
    `https://www.x.com/i/status/${id}`,
    `https://x.com/i/web/status/${id}`,
    `https://fxtwitter.com/elonmusk/status/${id}`,
    `https://vxtwitter.com/elonmusk/status/${id}/photo/1`,
    `https://fixupx.com/elonmusk/statuses/${id}`,
  ]) {
    assert.deepStrictEqual(mediaEmbed(u), { kind: "tweet", url: u, tweetId: id }, u);
  }
  for (const u of ["https://x.com/elonmusk", "https://x.com/home", "https://x.com/a/status/abc", "https://x.com.evil.example/a/status/1", "https://x.com/a/status/1/likes"]) {
    assert.strictEqual(mediaEmbed(u), null, u);
  }
  assert.strictEqual(tweetId(new URL("https://twitter.com/jack/status/20")), "20");
});

test("posts and website cards only show when asked for", () => {
  const t = tokenizeInline("https://x.com/jack/status/20");
  assert.deepStrictEqual(lineEmbeds(t), []);
  // With posts off the line keeps its link text.
  assert.strictEqual(onlyEmbeds(t, lineEmbeds(t)), false);
  const on = lineEmbeds(t, { tweets: true });
  assert.deepStrictEqual(on, [{ kind: "tweet", url: "https://x.com/jack/status/20", tweetId: "20" }]);
  assert.strictEqual(onlyEmbeds(t, on), true);

  const line = tokenizeInline("read https://news.example/a and [this](https://b.example/) https://news.example/a");
  assert.deepStrictEqual(lineEmbeds(line), []);
  // Masked [links] stay plain, repeated URLs show once.
  assert.deepStrictEqual(lineEmbeds(line, { websites: true }), [{ kind: "website", url: "https://news.example/a" }]);
  // A card keeps the link above it.
  const alone = tokenizeInline("https://news.example/a");
  assert.strictEqual(onlyEmbeds(alone, lineEmbeds(alone, { websites: true })), false);
  // Mail links and media never become cards; at most three cards per line.
  assert.deepStrictEqual(lineEmbeds(tokenizeInline("mailto:a@b.c https://x.io/a.png"), { websites: true }).map((e) => e.kind), ["image"]);
  const many = tokenizeInline("https://a.example/ https://b.example/ https://c.example/ https://d.example/");
  assert.strictEqual(lineEmbeds(many, { websites: true }).length, 3);
});

console.log(`\n${passed} markdown inline tests passed`);
