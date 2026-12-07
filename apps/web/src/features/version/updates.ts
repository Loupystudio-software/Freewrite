// Update check: looks at the GitHub releases of Freewrite and tells the user
// when a newer version is out on the channel they follow (Settings > Local >
// Updates), with a link to the release page.
//
// One-click update: the desktop app installed with freewrite.setup.exe, and
// freewrite.AppImage, can also download that release and install it when the
// app quits or restarts (apps/desktop/src/updater.cjs). Nothing is downloaded
// until the user clicks. macOS, the portable exe and source builds only get
// the link: getUpdateSupport() says why.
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
import type { DesktopUpdateSupport } from "../collaboration/desktopBridge";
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

/** One-click install: idle, downloading the installer, ready (installs on quit), or failed. */
export type InstallStatus = "idle" | "downloading" | "ready" | "failed";

export interface UpdateInstallState {
  status: InstallStatus;
  /** Version being downloaded or ready. */
  version: string | null;
  percent: number;
  error: string | null;
}

interface UpdateState {
  status: UpdateStatus;
  update: AvailableUpdate | null;
  /** Channel of the last check, so a result for another channel isn't shown. */
  channel: UpdateChannel | null;
  checkedAt: number | null;
  error: string | null;
  check: (channel: UpdateChannel) => Promise<AvailableUpdate | null>;
  /** What the desktop app can do about updates; null on the web or until known. */
  support: DesktopUpdateSupport | null;
  install: UpdateInstallState;
  loadSupport: () => Promise<DesktopUpdateSupport | null>;
  /** Downloads the available update; it installs when the app quits. */
  download: () => Promise<void>;
  /** Quits (asking about unsaved work first), installs and restarts. */
  restart: () => Promise<void>;
}

const IDLE_INSTALL: UpdateInstallState = { status: "idle", version: null, percent: 0, error: null };

export const useUpdateStore = create<UpdateState>((set, get) => ({
  status: "idle",
  support: null,
  install: IDLE_INSTALL,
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
  loadSupport: async () => {
    const desktop = typeof window !== "undefined" ? window.freewriteDesktop : undefined;
    if (!desktop?.getUpdateSupport) return null;
    try {
      const support = await desktop.getUpdateSupport();
      set({ support });
      return support;
    } catch {
      return null;
    }
  },
  download: async () => {
    const { update, install, support } = get();
    const desktop = window.freewriteDesktop;
    if (!update || !support?.canInstall || !desktop?.downloadUpdate) return;
    if (install.status === "downloading" || (install.status === "ready" && install.version === update.version)) return;
    set({ install: { status: "downloading", version: update.version, percent: 0, error: null } });
    const stop = desktop.onUpdateProgress?.((p) =>
      set((s) => ({ install: { ...s.install, percent: Math.max(0, Math.min(100, p.percent || 0)) } }))
    );
    try {
      await desktop.downloadUpdate(update.tag);
      set({ install: { status: "ready", version: update.version, percent: 100, error: null } });
      toast(`Freewrite ${update.version} is ready. It installs when you quit, or restart now from the bottom bar.`, "success", {
        duration: 9000,
      });
    } catch (err) {
      const raw = err instanceof Error ? err.message : String(err);
      // Electron wraps errors thrown in the main process.
      const error = raw.replace(/^Error invoking remote method '[^']+': (Error: )?/, "");
      set({ install: { status: "failed", version: update.version, percent: 0, error } });
      toast(`Couldn't download Freewrite ${update.version}: ${error}`, "error", { duration: 9000 });
    } finally {
      stop?.();
    }
  },
  restart: async () => {
    if (get().install.status !== "ready") return;
    await window.freewriteDesktop?.restartToUpdate?.();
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
    const store = useUpdateStore.getState();
    const [update, support] = await Promise.all([store.check(channel), store.loadSupport()]);
    if (update) {
      const how = support?.canInstall ? "Click the version in the bottom bar to install it." : "Click the version in the bottom bar to get it.";
      toast(`Freewrite ${update.version} is available. ${how}`, "info", { duration: 9000 });
    }
  }, 4000);
}
