// Update check: looks at the GitHub releases of Freewrite and tells the user
// when a newer version is out on the channel they follow (Settings > Local >
// Updates). It only checks and links to the release page; it never downloads
// or installs anything.
//
// Versions (scripts/version.cjs, scripts/release.cjs):
//   0.1.49n2   second nightly of ISO week 49 (GitHub pre-release)
//   0.1.49     weekly beta of week 49, released at the end of that week
//   0.1.49f2   second fix release of that beta
//   0.1.49b    older releases used letters for a second release of a week
// Channels: Nightly sees every release, Beta every full release, Stable only
// full releases the weekly workflow did not mark as a beta.
import { create } from "zustand";
import { APP_VERSION } from "./version";
import { toast } from "../../stores/feedbackStore";
import {
  findUpdate,
  RELEASES_API,
  type AvailableUpdate,
  type GithubRelease,
  type UpdateChannel,
} from "./releases";

export { RELEASES_URL, type UpdateChannel } from "./releases";

/**
 * The hosted web app (GitHub Pages) is always the latest build, so it has
 * nothing to update. Desktop builds and the web build run from a release
 * archive do.
 */
export function canUpdate(): boolean {
  if (typeof window === "undefined") return false;
  if (window.freewriteDesktop?.isDesktop) return true;
  return !window.location.hostname.endsWith("github.io");
}

export type UpdateStatus = "idle" | "checking" | "up-to-date" | "available" | "failed";

interface UpdateState {
  status: UpdateStatus;
  update: AvailableUpdate | null;
  /** Channel of the last check, so a result for another channel isn't shown. */
  channel: UpdateChannel | null;
  checkedAt: number | null;
  error: string | null;
  check: (channel: UpdateChannel) => Promise<AvailableUpdate | null>;
}

export const useUpdateStore = create<UpdateState>((set) => ({
  status: "idle",
  update: null,
  channel: null,
  checkedAt: null,
  error: null,
  check: async (channel) => {
    if (channel === "off") {
      set({ status: "idle", update: null, channel, error: null });
      return null;
    }
    set({ status: "checking", channel, error: null });
    try {
      const res = await fetch(RELEASES_API, { headers: { Accept: "application/vnd.github+json" } });
      if (!res.ok) throw new Error(res.status === 403 ? "GitHub rate limit reached, try again later" : `GitHub answered ${res.status}`);
      const releases = (await res.json()) as GithubRelease[];
      const update = findUpdate(releases, APP_VERSION, channel);
      set({ status: update ? "available" : "up-to-date", update, checkedAt: Date.now() });
      return update;
    } catch (err) {
      set({ status: "failed", update: null, error: err instanceof Error ? err.message : String(err), checkedAt: Date.now() });
      return null;
    }
  },
}));

/**
 * Startup check, a few seconds after launch so it doesn't compete with loading
 * the project. Quiet unless there is an update: then a toast, and the version
 * in the bottom bar becomes a link to the release.
 */
export function initUpdateCheck(channel: UpdateChannel): void {
  if (channel === "off" || !canUpdate()) return;
  window.setTimeout(async () => {
    const update = await useUpdateStore.getState().check(channel);
    if (update) {
      toast(`Freewrite ${update.version} is available. Click the version in the bottom bar to get it.`, "info", {
        duration: 9000,
      });
    }
  }, 4000);
}
