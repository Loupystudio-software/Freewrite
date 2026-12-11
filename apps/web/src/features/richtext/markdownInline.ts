// Inline Markdown for notes and documents: code, bold, italic, links and media.
// Links work like Discord: [label](url) is a link on the text, a bare URL to a
// picture, video, sound, GIF page or YouTube video also shows it under the text, and
// <url> keeps a bare link without its preview. Pure, tested by
// scripts/test-markdown-inline.cjs.

export type InlineToken =
  | { kind: "text"; text: string }
  | { kind: "code"; text: string }
  | { kind: "bold"; text: string }
  | { kind: "italic"; text: string }
  /**
   * [label](url), or a bare URL (label === url). `embed`: the URL is media that
   * previews under the line. `noPreview`: written as <url>, so no card either.
   */
  | { kind: "link"; label: string; url: string; bare: boolean; embed: boolean; noPreview?: boolean }
  /** ![alt](url): the picture itself, in place. */
  | { kind: "image"; alt: string; url: string };

/**
 * `url` is the link as written (what a click opens); `src`, when given, is the
 * media file it resolves to (a Giphy page's GIF, an Imgur .gifv's MP4).
 */
export type MediaEmbed =
  | { kind: "image"; url: string; src?: string }
  | { kind: "video"; url: string; src?: string; loop?: boolean }
  | { kind: "audio"; url: string }
  | { kind: "youtube"; url: string; videoId: string }
  | { kind: "tenor"; url: string; postId: string }
  /** A Klipy page link: its GIF is only known to Klipy's keyed API, so it shows as a card. */
  | { kind: "klipy"; url: string; type: KlipyItemType; slug: string }
  /** An X / Twitter post (also fxtwitter-style mirrors), shown with X's own embed (#107). */
  | { kind: "tweet"; url: string; tweetId: string }
  /** Any other web page: a card from its Open Graph tags (#107, desktop app only). */
  | { kind: "website"; url: string };

/** What a line may preview beyond pictures, videos and sounds (Settings > Links). */
export interface EmbedOptions {
  /** X / Twitter posts (loads X's player). */
  tweets?: boolean;
  /** Link cards for other pages (the desktop app reads the page). */
  websites?: boolean;
}

/** Website cards under one line, at most (Discord shows up to five per message). */
export const MAX_WEBSITE_CARDS = 3;

export type KlipyItemType = "gifs" | "stickers" | "clips";

const IMAGE_EXT = /\.(png|jpe?g|gif|webp|avif|svg|bmp|ico)$/i;
const VIDEO_EXT = /\.(mp4|webm|mov|m4v|ogv)$/i;
const AUDIO_EXT = /\.(mp3|wav|ogg|oga|opus|flac|m4a|aac|weba)$/i;

/** Only web and mail links: never javascript:, data: or file: from a shared project. */
export function safeUrl(raw: string): string | null {
  const url = raw.trim();
  if (!/^(https?:\/\/|mailto:)/i.test(url)) return null;
  try {
    const parsed = new URL(url);
    if (!["http:", "https:", "mailto:"].includes(parsed.protocol)) return null;
    return url;
  } catch {
    return null;
  }
}

function youtubeId(url: URL): string | null {
  const host = url.hostname.replace(/^(www\.|m\.)/, "");
  let id: string | null = null;
  if (host === "youtu.be") id = url.pathname.slice(1).split("/")[0];
  else if (host === "youtube.com" || host === "youtube-nocookie.com") {
    if (url.pathname === "/watch") id = url.searchParams.get("v");
    else {
      const m = url.pathname.match(/^\/(shorts|embed|live)\/([^/]+)/);
      if (m) id = m[2];
    }
  }
  return id && /^[\w-]{6,20}$/.test(id) ? id : null;
}

/**
 * The GIF behind a Giphy page link (giphy.com/gifs/<slug>-<id>, /stickers/…,
 * /embed/<id>), or null. Giphy serves every GIF at media.giphy.com/media/<id>/.
 */
export function giphyMediaUrl(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.hostname.replace(/^www\./, "") !== "giphy.com") return null;
  const m = url.pathname.match(/^\/(?:gifs|stickers|embed)\/(?:[^/]*-)?([A-Za-z0-9]{6,40})\/?$/);
  return m ? `https://media.giphy.com/media/${m[1]}/giphy.gif` : null;
}

/** Post id of a Tenor page link (tenor.com/view/<slug>-<id>, /fr/view/…, /embed/<id>), or null. */
export function tenorPostId(url: URL): string | null {
  if (url.hostname.replace(/^www\./, "") !== "tenor.com") return null;
  const m = url.pathname.match(/^\/(?:[a-z]{2}(?:-[A-Za-z]{2})?\/)?(?:view\/(?:[^/]*-)?|embed\/)(\d{4,24})\/?$/);
  return m ? m[1] : null;
}

/**
 * Type and slug of a Klipy page link (klipy.com/gifs/<slug>, /stickers/…,
 * /clips/…, optionally after a locale such as /fr/), or null. Klipy's media
 * files live at static.klipy.com under hashed names, so the slug alone can't
 * be turned into a file offline.
 */
export function klipyPage(url: URL): { type: KlipyItemType; slug: string } | null {
  if (url.hostname.replace(/^www\./, "") !== "klipy.com") return null;
  const m = url.pathname.match(/^\/(?:[a-z]{2}(?:-[A-Za-z]{2})?\/)?(gifs|stickers|clips)\/([A-Za-z0-9][\w-]{0,120})\/?$/);
  return m ? { type: m[1] as KlipyItemType, slug: m[2] } : null;
}

/** A readable title from a Klipy slug: "hello-hi-662" -> "Hello hi". */
export function klipyTitle(slug: string): string {
  const words = slug.split(/[-_]+/).filter(Boolean);
  if (words.length > 1 && /^\d+$/.test(words[words.length - 1])) words.pop();
  const text = words.join(" ");
  return text ? text[0].toUpperCase() + text.slice(1) : slug;
}

/** X, Twitter and the mirrors people paste to get better Discord embeds. */
const TWEET_HOSTS = new Set([
  "x.com",
  "twitter.com",
  "mobile.twitter.com",
  "mobile.x.com",
  "fxtwitter.com",
  "vxtwitter.com",
  "fixupx.com",
  "fixvx.com",
  "twittpr.com",
  "nitter.net",
]);

/**
 * Post id of an X / Twitter link (x.com/<user>/status/<id>, /i/status/<id>,
 * /i/web/status/<id>, also with /photo/1 or /video/1 after it), or null.
 */
export function tweetId(url: URL): string | null {
  if (!TWEET_HOSTS.has(url.hostname.toLowerCase().replace(/^www\./, ""))) return null;
  const m = url.pathname.match(/^\/(?:i\/web|i|[A-Za-z0-9_]{1,15})\/status(?:es)?\/(\d{1,20})(?:\/(?:photo|video)\/\d+)?\/?$/);
  return m ? m[1] : null;
}

/** What a link shows under the text, if anything: picture, video, audio, YouTube, Tenor or Klipy GIF, X post. */
export function mediaEmbed(raw: string): MediaEmbed | null {
  const url = safeUrl(raw);
  if (!url || /^mailto:/i.test(url)) return null;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  const tweet = tweetId(parsed);
  if (tweet) return { kind: "tweet", url, tweetId: tweet };
  const videoId = youtubeId(parsed);
  if (videoId) return { kind: "youtube", url, videoId };
  // GIF sites link to a page, not the file: resolve what can be resolved offline.
  const giphy = giphyMediaUrl(url);
  if (giphy) return { kind: "image", url, src: giphy };
  const postId = tenorPostId(parsed);
  if (postId) return { kind: "tenor", url, postId };
  const klipy = klipyPage(parsed);
  if (klipy) return { kind: "klipy", url, ...klipy };
  // Imgur's .gifv is a page around an MP4 of the same name.
  if (/(^|\.)imgur\.com$/i.test(parsed.hostname) && /\.gifv$/i.test(parsed.pathname)) {
    const mp4 = new URL(url);
    mp4.pathname = mp4.pathname.replace(/\.gifv$/i, ".mp4");
    return { kind: "video", url, src: mp4.toString(), loop: true };
  }
  // Klipy's MP4/WebM renditions are GIFs without the weight: loop them silently.
  if (/^static\d*\.klipy\.com$/i.test(parsed.hostname) && VIDEO_EXT.test(parsed.pathname)) {
    return { kind: "video", url, loop: true };
  }
  if (IMAGE_EXT.test(parsed.pathname)) return { kind: "image", url };
  if (VIDEO_EXT.test(parsed.pathname)) return { kind: "video", url };
  if (AUDIO_EXT.test(parsed.pathname)) return { kind: "audio", url };
  // Discord CDN style links keep the extension in the path; some hosts only say it in ?format=
  const format = parsed.searchParams.get("format");
  if (format && IMAGE_EXT.test(`.${format}`)) return { kind: "image", url };
  return null;
}

/** A bare URL ends before trailing punctuation and before an unmatched ")". */
function trimBareUrl(url: string): string {
  let out = url.replace(/[.,;:!?'"]+$/, "");
  while (out.endsWith(")")) {
    const open = (out.match(/\(/g) || []).length;
    const close = (out.match(/\)/g) || []).length;
    if (close <= open) break;
    out = out.slice(0, -1).replace(/[.,;:!?'"]+$/, "");
  }
  return out;
}

const TOKEN_RE =
  /(`[^`]+`|!\[[^\]]*\]\([^)\s]+\)|\[[^\]]+\]\(<?[^)\s>]+>?\)|<https?:\/\/[^\s>]+>|https?:\/\/[^\s<>]+|\*\*[^*]+\*\*|\*[^*]+\*)/g;

export function tokenizeInline(text: string): InlineToken[] {
  const out: InlineToken[] = [];
  const pushText = (t: string) => {
    if (!t) return;
    const prev = out[out.length - 1];
    if (prev && prev.kind === "text") prev.text += t;
    else out.push({ kind: "text", text: t });
  };
  let last = 0;
  for (const m of text.matchAll(TOKEN_RE)) {
    const idx = m.index ?? 0;
    let token = m[0];
    pushText(text.slice(last, idx));
    last = idx + token.length;

    if (token.startsWith("`")) {
      out.push({ kind: "code", text: token.slice(1, -1) });
    } else if (token.startsWith("![")) {
      const mm = token.match(/^!\[([^\]]*)\]\(([^)\s]+)\)$/)!;
      const url = safeUrl(mm[2]);
      if (url) out.push({ kind: "image", alt: mm[1], url });
      else pushText(token);
    } else if (token.startsWith("[")) {
      const mm = token.match(/^\[([^\]]+)\]\(<?([^)\s>]+)>?\)$/)!;
      const url = safeUrl(mm[2]);
      if (url) out.push({ kind: "link", label: mm[1], url, bare: false, embed: false });
      else pushText(token);
    } else if (token.startsWith("<")) {
      const url = safeUrl(token.slice(1, -1));
      if (url) out.push({ kind: "link", label: url, url, bare: true, embed: false, noPreview: true });
      else pushText(token);
    } else if (/^https?:/i.test(token)) {
      const trimmed = trimBareUrl(token);
      // Give back what the URL did not keep (closing punctuation) to the text.
      last = idx + trimmed.length;
      const url = safeUrl(trimmed);
      if (url) out.push({ kind: "link", label: url, url, bare: true, embed: mediaEmbed(url) !== null });
      else pushText(trimmed);
    } else if (token.startsWith("**")) {
      out.push({ kind: "bold", text: token.slice(2, -2) });
    } else {
      out.push({ kind: "italic", text: token.slice(1, -1) });
    }
  }
  pushText(text.slice(last));
  return out;
}

/**
 * Previews to show under a line: every bare link to a picture, video, sound,
 * GIF or YouTube video, once. With `options`, also X posts and (up to
 * MAX_WEBSITE_CARDS) cards for other web pages.
 */
export function lineEmbeds(tokens: InlineToken[], options: EmbedOptions = {}): MediaEmbed[] {
  const seen = new Set<string>();
  const out: MediaEmbed[] = [];
  let websites = 0;
  for (const t of tokens) {
    if (t.kind !== "link" || !t.bare || seen.has(t.url)) continue;
    // <url> keeps the link bare: no preview at all.
    if (t.noPreview) continue;
    const embed = t.embed ? mediaEmbed(t.url) : null;
    if (embed) {
      if (embed.kind === "tweet" && !options.tweets) continue;
      seen.add(t.url);
      out.push(embed);
    } else if (options.websites && /^https?:/i.test(t.url) && websites < MAX_WEBSITE_CARDS) {
      seen.add(t.url);
      websites++;
      out.push({ kind: "website", url: t.url });
    }
  }
  return out;
}

/**
 * Like Discord, a line that is nothing but media links shows only the media.
 * Website cards keep their link above them, so a line with one never counts.
 */
export function onlyEmbeds(tokens: InlineToken[], embeds: MediaEmbed[] = lineEmbeds(tokens)): boolean {
  const shown = new Set(embeds.filter((e) => e.kind !== "website").map((e) => e.url));
  let any = false;
  for (const t of tokens) {
    if (t.kind === "text" && !t.text.trim()) continue;
    if (t.kind === "link" && t.bare && shown.has(t.url)) {
      any = true;
      continue;
    }
    return false;
  }
  return any;
}

const TODO_RE = /^(\s*[-*+]\s+)\[( |x|X)\]/;

/** Ticks or unticks the to-do on line `lineIndex` of a Markdown text; other text is untouched. */
export function toggleTodoLine(content: string, lineIndex: number): string {
  const lines = content.split("\n");
  const target = lines[lineIndex];
  if (target === undefined) return content;
  const m = target.match(TODO_RE);
  if (!m) return content;
  const next = m[2] === " " ? "x" : " ";
  lines[lineIndex] = target.replace(TODO_RE, `$1[${next}]`);
  return lines.join("\n");
}
