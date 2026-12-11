// Tests website link cards (#107): Open Graph parsing, private hosts, redirects
// and the cache (apps/desktop/src/linkPreview.cjs).
// Run: node scripts/test-link-preview.cjs
"use strict";

const assert = require("assert");
const { parseLinkPreview, fetchLinkPreview, createLinkPreviewCache, isPrivateHost } = require("../apps/desktop/src/linkPreview.cjs");

let passed = 0;
async function test(name, fn) {
  await fn();
  passed++;
  console.log(`  ✓ ${name}`);
}

const ARTICLE = `<!doctype html><html><head>
<meta charset="utf-8">
<title>Fallback title</title>
<meta property="og:site_name" content="The Daily Example">
<meta property="og:title" content="Indie studio ships &quot;Moonlit Hill&quot; &amp; more">
<meta name="description" content="Plain description">
<meta property="og:description" content="A branching   story
about a hill.">
<meta property="og:image" content="/img/hero.jpg">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#ff6600">
<link rel="icon" href="/favicon-16.png" sizes="16x16">
<link rel="icon" href="/favicon-32.png" sizes="32x32">
<link rel="canonical" href="https://news.example/articles/moonlit">
</head><body><meta property="og:title" content="ignored body tag"></body></html>`;

(async () => {
  await test("Open Graph tags win over HTML ones", () => {
    const card = parseLinkPreview(ARTICLE, "https://www.news.example/a?utm=1");
    assert.deepStrictEqual(card, {
      url: "https://news.example/articles/moonlit",
      siteName: "The Daily Example",
      title: 'Indie studio ships "Moonlit Hill" & more',
      description: "A branching story about a hill.",
      image: "https://www.news.example/img/hero.jpg",
      largeImage: true,
      icon: "https://www.news.example/favicon-32.png",
      color: "#ff6600",
    });
  });

  await test("a real itch.io page head (captured 2026-12-11)", () => {
    const head =
      '<!DOCTYPE HTML><html lang="en"><head><meta charset="UTF-8"/><meta name="theme-color" content="#000000"/><meta property="og:image" content="https://img.itch.zone/aW1nLzMzMjE2MDI4LnBuZw==/original/%2FEGZLU.png"/><link href="https://img.itch.zone/aW1nLzMzMjE1OTk1LnBuZw==/32x32%23/RvJaw5.png" type="image/png" rel="icon"/><meta property="og:site_name" content="itch.io"/><meta property="og:description" content="Write dialogue &amp; stories, together, for free, forever!"/><meta name="twitter:title" content="Freewrite! by Loupystudio software"/><meta name="twitter:card" content="summary_large_image"/><title>Freewrite! by Loupystudio software</title><link href="https://static.itch.io/game.css?1" rel="stylesheet"/></head><body>';
    const card = parseLinkPreview(head, "https://loupystudio-software.itch.io/freewrite");
    assert.strictEqual(card.title, "Freewrite! by Loupystudio software");
    assert.strictEqual(card.siteName, "itch.io");
    assert.strictEqual(card.description, "Write dialogue & stories, together, for free, forever!");
    assert.strictEqual(card.image, "https://img.itch.zone/aW1nLzMzMjE2MDI4LnBuZw==/original/%2FEGZLU.png");
    assert.strictEqual(card.largeImage, true);
    assert.strictEqual(card.icon, "https://img.itch.zone/aW1nLzMzMjE1OTk1LnBuZw==/32x32%23/RvJaw5.png");
    // Black would vanish on dark themes: the card keeps the app's accent.
    assert.strictEqual(card.color, "");
  });

  await test("falls back to <title>, meta description, host and /favicon.ico", () => {
    const card = parseLinkPreview(
      "<html><head><title> My  page </title><meta content='Hello &#233;t&#xE9;' name=description></head>",
      "https://www.blog.example/post"
    );
    assert.strictEqual(card.title, "My page");
    assert.strictEqual(card.description, "Hello été");
    assert.strictEqual(card.siteName, "blog.example");
    assert.strictEqual(card.icon, "https://www.blog.example/favicon.ico");
    assert.strictEqual(card.image, "");
    assert.strictEqual(card.largeImage, false);
  });

  await test("small square pictures are thumbnails; javascript: images are dropped", () => {
    const sq = parseLinkPreview(
      '<head><meta property="og:title" content="x"><meta property="og:image" content="https://a.example/i.png"><meta property="og:image:width" content="200"><meta property="og:image:height" content="200">',
      "https://a.example/"
    );
    assert.strictEqual(sq.largeImage, false);
    const wide = parseLinkPreview(
      '<head><meta property="og:title" content="x"><meta property="og:image" content="https://a.example/i.png"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">',
      "https://a.example/"
    );
    assert.strictEqual(wide.largeImage, true);
    const bad = parseLinkPreview('<head><meta property="og:title" content="x"><meta property="og:image" content="javascript:alert(1)">', "https://a.example/");
    assert.strictEqual(bad.image, "");
  });

  await test("no title means no card; long text is cut", () => {
    assert.strictEqual(parseLinkPreview("<head><meta name=description content=x></head>", "https://a.example/"), null);
    const long = parseLinkPreview(`<title>${"a".repeat(500)}</title>`, "https://a.example/");
    assert.strictEqual(long.title.length, 200);
    assert.ok(long.title.endsWith("…"));
  });

  await test("local network hosts are refused", () => {
    for (const h of ["localhost", "127.0.0.1", "10.1.2.3", "192.168.1.1", "172.20.0.1", "169.254.1.1", "[::1]", "printer.local", "router", "fd00::1"]) {
      assert.strictEqual(isPrivateHost(h), true, h);
    }
    for (const h of ["example.com", "8.8.8.8", "172.32.0.1", "news.example.co.uk"]) assert.strictEqual(isPrivateHost(h), false, h);
  });

  const page = (body, headers = {}, status = 200) => ({
    status,
    ok: status >= 200 && status < 300,
    headers: new Map(Object.entries({ "content-type": "text/html; charset=utf-8", ...headers }).map(([k, v]) => [k, v])),
    body: null,
    arrayBuffer: async () => new TextEncoder().encode(body).buffer,
  });

  await test("follows redirects, but never into the local network", async () => {
    const seen = [];
    const fetchImpl = async (url) => {
      seen.push(url);
      if (url === "https://short.example/x") return page("", { location: "https://news.example/full" }, 301);
      if (url === "https://news.example/full") return page(ARTICLE);
      if (url === "https://evil.example/") return page("", { location: "http://192.168.1.1/admin" }, 302);
      throw new Error(`unexpected ${url}`);
    };
    const card = await fetchLinkPreview("https://short.example/x#frag", { fetchImpl });
    assert.strictEqual(card.title, 'Indie studio ships "Moonlit Hill" & more');
    assert.deepStrictEqual(seen, ["https://short.example/x", "https://news.example/full"]);
    assert.strictEqual(await fetchLinkPreview("https://evil.example/", { fetchImpl }), null);
    assert.strictEqual(await fetchLinkPreview("http://localhost:3000/", { fetchImpl }), null);
    assert.strictEqual(await fetchLinkPreview("file:///etc/passwd", { fetchImpl }), null);
    assert.ok(!seen.some((u) => /192\.168|localhost|file:/.test(u)));
  });

  await test("non-HTML answers, errors and failures give no card", async () => {
    assert.strictEqual(await fetchLinkPreview("https://a.example/f.zip", { fetchImpl: async () => page("x", { "content-type": "application/zip" }) }), null);
    assert.strictEqual(await fetchLinkPreview("https://a.example/404", { fetchImpl: async () => page(ARTICLE, {}, 404) }), null);
    assert.strictEqual(await fetchLinkPreview("https://a.example/", { fetchImpl: async () => { throw new Error("offline"); } }), null);
  });

  await test("Latin-1 pages decode with their declared charset", async () => {
    const bytes = Buffer.from('<head><meta charset="iso-8859-1"><title>Caf\xe9</title></head>', "latin1");
    const card = await fetchLinkPreview("https://a.example/", {
      fetchImpl: async () => ({ status: 200, ok: true, headers: new Map([["content-type", "text/html"]]), body: null, arrayBuffer: async () => bytes }),
    });
    assert.strictEqual(card.title, "Café");
  });

  await test("the cache fetches each URL once", async () => {
    let calls = 0;
    const get = createLinkPreviewCache(async (url) => {
      calls++;
      return { title: url };
    });
    const [a, b] = await Promise.all([get("https://a.example/"), get("https://a.example/")]);
    assert.strictEqual(a, b);
    await get("https://b.example/");
    assert.strictEqual(calls, 2);
  });

  console.log(`\n${passed} link preview tests passed.`);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
