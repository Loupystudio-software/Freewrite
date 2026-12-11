// Link cards (#107): the title, description, picture and icon of a web page,
// read from its Open Graph / Twitter / HTML tags. The page fetches nothing
// itself (CORS), so the desktop main process does it over IPC. Parsing is pure
// and tested by scripts/test-link-preview.cjs.
"use strict";

const MAX_BYTES = 768 * 1024;
const TIMEOUT_MS = 8000;
const MAX_REDIRECTS = 5;
const CACHE_LIMIT = 300;
const CACHE_MS = 60 * 60 * 1000;
const FAILED_CACHE_MS = 5 * 60 * 1000;

const NAMED_ENTITIES = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ndash: "–",
  mdash: "—",
  hellip: "…",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
  laquo: "«",
  raquo: "»",
  middot: "·",
  bull: "•",
  copy: "©",
  reg: "®",
  trade: "™",
  eacute: "é",
  egrave: "è",
  agrave: "à",
  ccedil: "ç",
};

function decodeEntities(text) {
  return String(text).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code) => {
    if (code[0] === "#") {
      const n = code[1].toLowerCase() === "x" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : whole;
    }
    const named = NAMED_ENTITIES[code.toLowerCase()];
    return named === undefined ? whole : named;
  });
}

function clean(text, max) {
  if (typeof text !== "string") return "";
  const out = decodeEntities(text).replace(/\s+/g, " ").trim();
  return out.length > max ? `${out.slice(0, max - 1).trimEnd()}…` : out;
}

/** Attributes of one start tag: `<meta property="og:title" content="x">` -> {property, content}. */
function attributes(tag) {
  const attrs = {};
  const re = /([^\s"'<>\/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  const body = tag.replace(/^<\s*[a-z]+/i, "").replace(/\/?>$/, "");
  let m;
  while ((m = re.exec(body))) {
    const name = m[1].toLowerCase();
    if (!(name in attrs)) attrs[name] = m[2] ?? m[3] ?? m[4] ?? "";
  }
  return attrs;
}

/** An http(s) URL resolved against the page, or "". */
function absolute(raw, base) {
  if (!raw) return "";
  try {
    const url = new URL(decodeEntities(raw.trim()), base);
    return url.protocol === "http:" || url.protocol === "https:" ? url.toString() : "";
  } catch {
    return "";
  }
}

/** The page's <head> (or its first part): tags after it rarely matter and bodies can be huge. */
function headOf(html) {
  const end = html.search(/<\/head\s*>|<body[\s>]/i);
  return end > 0 ? html.slice(0, end) : html.slice(0, 200000);
}

/**
 * Card data from a page's HTML. `url` is the address the page was served from
 * (after redirects), used for relative links and as the fallback site name.
 * Returns null when the page gives nothing worth a card (no title at all).
 */
function parseLinkPreview(html, url) {
  const head = headOf(String(html || "")).replace(/<!--[\s\S]*?-->/g, "").replace(/<script[\s\S]*?<\/script>/gi, "");
  const meta = {};
  for (const m of head.matchAll(/<meta\b[^>]*>/gi)) {
    const a = attributes(m[0]);
    const key = (a.property || a.name || a.itemprop || "").toLowerCase().trim();
    if (!key || a.content === undefined) continue;
    if (!(key in meta)) meta[key] = a.content;
  }
  const icons = [];
  let canonical = "";
  for (const m of head.matchAll(/<link\b[^>]*>/gi)) {
    const a = attributes(m[0]);
    const rel = (a.rel || "").toLowerCase().split(/\s+/);
    if (rel.includes("canonical") && !canonical) canonical = a.href || "";
    if (rel.includes("icon") || rel.includes("apple-touch-icon")) {
      const size = parseInt(String(a.sizes || "").split("x")[0], 10) || (rel.includes("apple-touch-icon") ? 180 : 16);
      icons.push({ href: a.href, size, svg: /svg/i.test(a.type || "") || /\.svg(\?|$)/i.test(a.href || "") });
    }
  }
  const titleTag = (head.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1];

  const title = clean(meta["og:title"] || meta["twitter:title"] || titleTag || "", 200);
  if (!title) return null;
  let host = "";
  try {
    host = new URL(url).hostname.replace(/^www\./, "");
  } catch {
    /* keep empty */
  }
  // Small icons look blurry on the card; prefer one near 32px, then any.
  icons.sort((a, b) => Math.abs(a.size - 32) - Math.abs(b.size - 32) || Number(b.svg) - Number(a.svg));
  const icon = icons.map((i) => absolute(i.href, url)).find(Boolean) || absolute("/favicon.ico", url);
  const image = absolute(meta["og:image:secure_url"] || meta["og:image"] || meta["og:image:url"] || meta["twitter:image"] || meta["twitter:image:src"] || "", url);
  const card = (meta["twitter:card"] || "").toLowerCase();
  const width = parseInt(meta["og:image:width"], 10);
  const height = parseInt(meta["og:image:height"], 10);
  const color = accentColor(meta["theme-color"]);
  return {
    url: absolute(meta["og:url"] || canonical, url) || url,
    siteName: clean(meta["og:site_name"] || meta["application-name"] || "", 80) || host,
    title,
    description: clean(meta["og:description"] || meta["twitter:description"] || meta.description || "", 400),
    image,
    // A wide picture shows big under the text; anything else is a thumbnail.
    largeImage: !!image && (card === "summary_large_image" || card === "player" || (width > 0 && height > 0 && width / height >= 1.3 && width >= 400)),
    icon,
    color,
  };
}

/** A theme-color usable as the card's edge: #rgb/#rrggbb, not near black or white (they vanish on dark or light themes). */
function accentColor(raw) {
  const text = String(raw || "").trim();
  if (!/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(text)) return "";
  const hex = text.length === 4 ? text.slice(1).replace(/./g, "$&$&") : text.slice(1);
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const lightness = (Math.max(r, g, b) + Math.min(r, g, b)) / 2;
  return lightness < 0.12 || lightness > 0.9 ? "" : text.toLowerCase();
}

/** Hosts a shared project must not make this computer fetch: itself and the local network. */
function isPrivateHost(hostname) {
  const host = String(hostname || "").toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (!host) return true;
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal") || host.endsWith(".lan") || host.endsWith(".home.arpa")) return true;
  if (!host.includes(".") && !host.includes(":")) return true; // intranet names
  const v4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  if (host.includes(":")) {
    return host === "::1" || host === "::" || /^f[cd]/.test(host) || /^fe[89ab]/.test(host) || /^::ffff:/.test(host);
  }
  return false;
}

function usableUrl(raw) {
  try {
    const url = new URL(String(raw));
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (url.username || url.password) return null;
    if (isPrivateHost(url.hostname)) return null;
    url.hash = "";
    return url;
  } catch {
    return null;
  }
}

function charsetOf(contentType, bytes) {
  const fromHeader = /charset\s*=\s*["']?([\w-]+)/i.exec(contentType || "");
  if (fromHeader) return fromHeader[1];
  const start = Buffer.from(bytes.subarray(0, 4096)).toString("latin1");
  const fromMeta = /<meta[^>]+charset\s*=\s*["']?([\w-]+)/i.exec(start);
  return fromMeta ? fromMeta[1] : "utf-8";
}

function decode(bytes, contentType) {
  try {
    return new TextDecoder(charsetOf(contentType, bytes)).decode(bytes);
  } catch {
    return new TextDecoder("utf-8").decode(bytes);
  }
}

/** Reads at most `limit` bytes of a fetch Response, stopping once </head> went by. */
async function readHead(response, limit) {
  if (!response.body || !response.body.getReader) {
    const buf = new Uint8Array(await response.arrayBuffer());
    return buf.subarray(0, limit);
  }
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (total < limit) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      total += value.length;
      if (Buffer.from(value).toString("latin1").search(/<\/head\s*>|<body[\s>]/i) >= 0) break;
    }
  } finally {
    reader.cancel().catch(() => {});
  }
  const out = new Uint8Array(Math.min(total, limit));
  let offset = 0;
  for (const c of chunks) {
    const take = Math.min(c.length, out.length - offset);
    out.set(c.subarray(0, take), offset);
    offset += take;
    if (offset >= out.length) break;
  }
  return out;
}

/**
 * Fetches a page and returns its card, or null. `fetchImpl` is Electron's
 * net.fetch (the system's proxy and certificates) or any fetch for tests.
 * Redirects are followed by hand so none can lead to the local network.
 */
async function fetchLinkPreview(raw, { fetchImpl, userAgent, language } = {}) {
  let url = usableUrl(raw);
  if (!url) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const response = await fetchImpl(url.toString(), {
        redirect: "manual",
        signal: controller.signal,
        headers: {
          Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5",
          ...(language ? { "Accept-Language": language } : {}),
          ...(userAgent ? { "User-Agent": userAgent } : {}),
        },
      });
      if (response.status >= 300 && response.status < 400) {
        const next = response.headers.get("location");
        response.body?.cancel?.().catch(() => {});
        url = next ? usableUrl(new URL(next, url).toString()) : null;
        if (!url) return null;
        continue;
      }
      if (!response.ok) return null;
      const type = response.headers.get("content-type") || "";
      if (type && !/html|xml/i.test(type)) return null;
      const bytes = await readHead(response, MAX_BYTES);
      return parseLinkPreview(decode(bytes, type), url.toString());
    }
    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** One fetch per URL at a time, remembered for an hour (failures for five minutes). */
function createLinkPreviewCache(fetchPreview) {
  const cache = new Map();
  return function get(raw) {
    const key = String(raw || "");
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < (hit.failed ? FAILED_CACHE_MS : CACHE_MS)) return hit.promise;
    const entry = { at: Date.now(), failed: false, promise: null };
    entry.promise = fetchPreview(key).then((result) => {
      if (!result) entry.failed = true;
      return result;
    });
    cache.delete(key);
    cache.set(key, entry);
    while (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value);
    return entry.promise;
  };
}

module.exports = { parseLinkPreview, fetchLinkPreview, createLinkPreviewCache, isPrivateHost, decodeEntities };
