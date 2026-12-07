// Freewrite release versions and channels, without any app state, so
// scripts/test-updates.cjs can test them on their own. See updates.ts.
export type UpdateChannel = "stable" | "beta" | "nightly" | "off";

export const RELEASES_URL = "https://github.com/Loupystudio-software/Freewrite/releases";
export const RELEASES_API = "https://api.github.com/repos/Loupystudio-software/Freewrite/releases?per_page=50";

export interface ParsedVersion {
  major: number;
  minor: number;
  week: number;
  /** Order inside a week: nightlies, then the weekly release, then old letters, then fixes. */
  rank: number;
  /** Nightly number, letter code or fix number. */
  sub: number;
}

/** Parses "0.1.49", "v0.1.49n2", "0.1.49b" or "0.1.49f2"; null for anything else. */
export function parseVersion(text: string): ParsedVersion | null {
  const m = /^v?(\d+)\.(\d+)\.(\d+)(?:n(\d+)|f(\d+)|([a-eg-mo-z]))?$/.exec(text.trim());
  if (!m) return null;
  const [, major, minor, week, nightly, fix, letter] = m;
  const base = { major: Number(major), minor: Number(minor), week: Number(week) };
  if (nightly) return { ...base, rank: 0, sub: Number(nightly) };
  if (fix) return { ...base, rank: 3, sub: Number(fix) };
  if (letter) return { ...base, rank: 2, sub: letter.charCodeAt(0) };
  return { ...base, rank: 1, sub: 0 };
}

/** Negative when a is older than b, 0 when equal, positive when newer. */
export function compareVersions(a: ParsedVersion, b: ParsedVersion): number {
  return a.major - b.major || a.minor - b.minor || a.week - b.week || a.rank - b.rank || a.sub - b.sub;
}

export interface GithubRelease {
  tag_name: string;
  name: string | null;
  body: string | null;
  html_url: string;
  draft: boolean;
  prerelease: boolean;
  published_at: string | null;
}

export type ReleaseChannel = "stable" | "beta" | "nightly";

/** Which channel a release belongs to, or null if it isn't a Freewrite version. */
export function releaseChannel(release: GithubRelease): ReleaseChannel | null {
  if (release.draft) return null;
  const version = parseVersion(release.tag_name);
  if (!version) return null;
  if (release.prerelease || version.rank === 0) return "nightly";
  const firstLine = (release.body || "").split("\n")[0];
  if (/\bbeta\b/i.test(release.name || "") || /\bbeta\b/i.test(firstLine)) return "beta";
  return "stable";
}

const CHANNELS_SEEN: Record<Exclude<UpdateChannel, "off">, ReleaseChannel[]> = {
  stable: ["stable"],
  beta: ["stable", "beta"],
  nightly: ["stable", "beta", "nightly"],
};

export interface AvailableUpdate {
  version: string;
  /** Git tag of the release, e.g. "v0.1.49f2" (where its files are). */
  tag: string;
  channel: ReleaseChannel;
  url: string;
  publishedAt: string | null;
}

/** The newest release on the channel that is newer than current, or null. */
export function findUpdate(
  releases: GithubRelease[],
  current: string,
  channel: Exclude<UpdateChannel, "off">
): AvailableUpdate | null {
  const mine = parseVersion(current);
  let best: { parsed: ParsedVersion; release: GithubRelease; channel: ReleaseChannel } | null = null;
  for (const release of releases) {
    const kind = releaseChannel(release);
    if (!kind || !CHANNELS_SEEN[channel].includes(kind)) continue;
    const parsed = parseVersion(release.tag_name)!;
    if (mine && compareVersions(parsed, mine) <= 0) continue;
    if (!best || compareVersions(parsed, best.parsed) > 0) best = { parsed, release, channel: kind };
  }
  if (!best) return null;
  return {
    version: best.release.tag_name.replace(/^v/, ""),
    tag: best.release.tag_name,
    channel: best.channel,
    url: best.release.html_url,
    publishedAt: best.release.published_at,
  };
}

