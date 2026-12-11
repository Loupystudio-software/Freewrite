// Tests what website sections (#109) make of a URL
// (apps/web/src/features/embeds/websiteEmbed.ts).
// Run: node scripts/test-website-embed.cjs
"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const ts = require("typescript");

function load(file, modules = {}) {
  const source = fs.readFileSync(path.join(__dirname, "../apps/web/src/features", file), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  });
  const mod = { exports: {} };
  const req = (name) => {
    if (!(name in modules)) throw new Error(`unexpected import ${name}`);
    return modules[name];
  };
  new Function("module", "exports", "require", outputText)(mod, mod.exports, req);
  return mod.exports;
}

const inline = load("richtext/markdownInline.ts");
const { websiteTarget, normalizeWebsiteUrl, clampWebsiteHeight, websiteLabel, refusesFrames } = load(
  "embeds/websiteEmbed.ts",
  { "../richtext/markdownInline": inline }
);

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log(`  ✓ ${name}`);
}

test("bare domains get https://, junk is refused", () => {
  assert.strictEqual(normalizeWebsiteUrl("example.com"), "https://example.com/");
  assert.strictEqual(normalizeWebsiteUrl("  wiki.example.org/page?a=1 "), "https://wiki.example.org/page?a=1");
  assert.strictEqual(normalizeWebsiteUrl("localhost:5173"), "http://localhost:5173/");
  assert.strictEqual(normalizeWebsiteUrl("http://example.com/x"), "http://example.com/x");
  assert.strictEqual(normalizeWebsiteUrl("javascript:alert(1)"), null);
  assert.strictEqual(normalizeWebsiteUrl("mailto:a@b.c"), null);
  assert.strictEqual(normalizeWebsiteUrl("just some words"), null);
  assert.strictEqual(normalizeWebsiteUrl(""), null);
});

test("ordinary pages are framed as they are", () => {
  assert.deepStrictEqual(websiteTarget("https://example.com/wiki"), {
    kind: "frame",
    url: "https://example.com/wiki",
    src: "https://example.com/wiki",
  });
});

test("YouTube and Tenor use their players", () => {
  assert.strictEqual(
    websiteTarget("https://www.youtube.com/watch?v=dQw4w9WgXcQ").src,
    "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0"
  );
  assert.strictEqual(websiteTarget("https://tenor.com/view/cat-dance-gif-123456").src, "https://tenor.com/embed/123456");
});

test("Vimeo, Spotify and SoundCloud pages use their players", () => {
  assert.strictEqual(websiteTarget("https://vimeo.com/76979871").src, "https://player.vimeo.com/video/76979871");
  assert.strictEqual(
    websiteTarget("https://open.spotify.com/intl-fr/track/4uLU6hMCjMI75M1A2tKUQC?si=x").src,
    "https://open.spotify.com/embed/track/4uLU6hMCjMI75M1A2tKUQC"
  );
  assert.strictEqual(
    websiteTarget("https://soundcloud.com/artist/song").src,
    "https://w.soundcloud.com/player/?url=https%3A%2F%2Fsoundcloud.com%2Fartist%2Fsong"
  );
});

test("files show as media", () => {
  assert.strictEqual(websiteTarget("https://example.com/map.png").kind, "media");
  assert.strictEqual(websiteTarget("https://example.com/theme.ogg").embed.kind, "audio");
  assert.strictEqual(websiteTarget("https://klipy.com/gifs/happy-cat").embed.kind, "klipy");
});

test("sites that refuse frames become link cards", () => {
  assert.strictEqual(websiteTarget("https://x.com/someone").kind, "blocked");
  // A post shows in X's own player (#107).
  assert.strictEqual(websiteTarget("https://x.com/someone/status/1").embed.kind, "tweet");
  assert.strictEqual(websiteTarget("https://www.github.com/a/b").kind, "blocked");
  assert.ok(refusesFrames("WWW.Reddit.com"));
  // Their embeddable subdomains stay frames.
  assert.strictEqual(websiteTarget("https://maps.google.com/maps?q=paris&output=embed").kind, "frame");
});

test("height is clamped, label is short", () => {
  assert.strictEqual(clampWebsiteHeight(undefined), 420);
  assert.strictEqual(clampWebsiteHeight(20), 160);
  assert.strictEqual(clampWebsiteHeight(99999), 1600);
  assert.strictEqual(clampWebsiteHeight(500.4), 500);
  assert.strictEqual(websiteLabel("https://www.example.com/"), "example.com");
  assert.strictEqual(websiteLabel("https://example.com/a/b"), "example.com/a/b");
});

console.log(`\n${passed} website embed tests passed.`);
