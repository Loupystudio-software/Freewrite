// Website sections (#109): what a URL becomes inside a document. Pure, so it is
// tested by scripts/test-website-embed.cjs.
import { mediaEmbed, safeUrl, type MediaEmbed } from "../richtext/markdownInline";

export const WEBSITE_DEFAULT_HEIGHT = 420;
export const WEBSITE_MIN_HEIGHT = 160;
export const WEBSITE_MAX_HEIGHT = 1600;

export type WebsiteTarget =
  /** A page shown in a frame (src may be the site's own embed player). */
  | { kind: "frame"; url: string; src: string }
  /** An image, video, sound or GIF card, shown like a Markdown preview. */
  | { kind: "media"; url: string; embed: MediaEmbed }
  /** A site known to refuse being framed: shown as a link card. */
  | { kind: "blocked"; url: string };

/**
 * Sites that send X-Frame-Options or CSP frame-ancestors on their pages, so a
 * frame would only show the browser's "refused to connect" page. Matched on the
 * host itself or its www. form: their embed subdomains (maps, gists...) differ.
 */
const NO_FRAME_HOSTS = new Set([
  "x.com",
  "twitter.com",
  "mobile.twitter.com",
  "facebook.com",
  "m.facebook.com",
  "instagram.com",
  "threads.net",
  "linkedin.com",
  "github.com",
  "gitlab.com",
  "google.com",
  "reddit.com",
  "old.reddit.com",
  "discord.com",
  "tiktok.com",
  "amazon.com",
  "pinterest.com",
  "store.steampowered.com",
  "steamcommunity.com",
  "patreon.com",
  "bsky.app",
]);

/** The host without its www. prefix, lower case. */
export function bareHost(host: string): string {
  return host.toLowerCase().replace(/^www\./, "");
}

/** Turns typed text into an http(s) URL: "example.com/page" gets https://. */
export function normalizeWebsiteUrl(raw: string): string | null {
  let text = raw.trim();
  if (!text) return null;
  if (/^\/\//.test(text)) text = `https:${text}`;
  else if (!/^[a-z][a-z0-9+.-]*:(?!\d)/i.test(text)) {
    // A bare domain (with an optional path): something.tld or localhost:port.
    if (!/^(localhost|[\w-]+(\.[\w-]+)+)(:\d+)?([/?#]|$)/i.test(text)) return null;
    text = `${/^localhost\b/i.test(text) ? "http" : "https"}://${text}`;
  }
  const url = safeUrl(text);
  if (!url || !/^https?:/i.test(url)) return null;
  try {
    return new URL(url).toString();
  } catch {
    return null;
  }
}

/** Whether a site is known to refuse frames. */
export function refusesFrames(host: string): boolean {
  return NO_FRAME_HOSTS.has(bareHost(host));
}

/** Players that sites offer for framing, for page URLs that can't be framed themselves. */
function embedPlayer(url: URL): string | null {
  const host = bareHost(url.hostname);
  const parts = url.pathname.split("/").filter(Boolean);
  // vimeo.com/<id>
  if (host === "vimeo.com" && /^\d+$/.test(parts[0] ?? "")) return `https://player.vimeo.com/video/${parts[0]}`;
  // open.spotify.com/<type>/<id> (also /intl-xx/<type>/<id>)
  if (host === "open.spotify.com") {
    const rest = /^intl-/.test(parts[0] ?? "") ? parts.slice(1) : parts;
    if (rest[0] !== "embed" && /^(track|album|playlist|episode|show|artist)$/.test(rest[0] ?? "") && rest[1]) {
      return `https://open.spotify.com/embed/${rest[0]}/${rest[1]}`;
    }
  }
  // soundcloud.com/<artist>/<track>
  if (host === "soundcloud.com" && parts.length >= 2) {
    return `https://w.soundcloud.com/player/?url=${encodeURIComponent(url.toString())}`;
  }
  // <game>.itch.io pages can't be framed, but itch's widget can; it needs the
  // numeric id, which the URL doesn't hold, so those stay link cards.
  return null;
}

/** What a website section shows for a URL; null when the URL is not usable. */
export function websiteTarget(raw: string): WebsiteTarget | null {
  const url = normalizeWebsiteUrl(raw);
  if (!url) return null;
  const parsed = new URL(url);
  const media = mediaEmbed(url);
  if (media?.kind === "youtube") {
    return { kind: "frame", url, src: `https://www.youtube-nocookie.com/embed/${media.videoId}?rel=0` };
  }
  if (media?.kind === "tenor") return { kind: "frame", url, src: `https://tenor.com/embed/${media.postId}` };
  if (media) return { kind: "media", url, embed: media };
  const player = embedPlayer(parsed);
  if (player) return { kind: "frame", url, src: player };
  if (refusesFrames(parsed.hostname)) return { kind: "blocked", url };
  return { kind: "frame", url, src: url };
}

/** Short label for a URL: its host and the start of its path. */
export function websiteLabel(raw: string): string {
  try {
    const u = new URL(raw);
    const path = u.pathname === "/" ? "" : u.pathname;
    const label = bareHost(u.hostname) + path;
    return label.length > 60 ? `${label.slice(0, 57)}...` : label;
  } catch {
    return raw;
  }
}

/** Keeps a stored height usable. */
export function clampWebsiteHeight(value: unknown): number {
  const n = typeof value === "number" && Number.isFinite(value) ? value : WEBSITE_DEFAULT_HEIGHT;
  return Math.round(Math.min(WEBSITE_MAX_HEIGHT, Math.max(WEBSITE_MIN_HEIGHT, n)));
}
