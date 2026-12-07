// One-click update for the desktop app, on top of the page's update check
// (apps/web/src/features/version/updates.ts). The page finds the release on
// the user's channel; this downloads that release's installer with
// electron-updater and installs it when the app quits (or right away on
// "Restart now").
//
// Where it works:
//   Windows, installed with freewrite.setup.exe   runs the new installer silently
//   Linux, freewrite.AppImage                     replaces the AppImage file
// Where it doesn't, the page links to the release instead:
//   macOS: replacing an app that isn't signed with an Apple Developer ID is
//   refused by macOS, and Freewrite has none yet.
//   freewrite.portable.exe and builds run from source: nothing to update in place.
//
// Each release carries latest.yml (Windows) / latest-linux.yml (Linux) made
// by electron-builder, with the installer's sha512 and its installer version:
// the Freewrite version mapped to a semver that grows with every release
// (scripts/version.cjs installerVersion), which is also app.getVersion().
const { app, ipcMain } = require("electron");

// FREEWRITE_UPDATE_URL points it at another server, for testing.
const RELEASE_DOWNLOADS =
  process.env.FREEWRITE_UPDATE_URL || "https://github.com/Loupystudio-software/Freewrite/releases/download";
const TAG = /^v?\d+\.\d+\.\d+(?:[a-z]|n\d+|f\d+)?$/;

let updater = null; // electron-updater's autoUpdater, loaded on first use
let downloaded = null; // version that is ready to install
let downloading = null; // promise of the running download
let relaunchAfterInstall = false;

/** How this copy of Freewrite can update itself, or why it can't. */
function support() {
  if (!app.isPackaged) return { canInstall: false, reason: "This build runs from source: update it with git or a new download." };
  if (process.platform === "darwin")
    return { canInstall: false, reason: "macOS only lets signed apps replace themselves: download the new freewrite.dmg." };
  if (process.platform === "win32") {
    if (process.env.PORTABLE_EXECUTABLE_DIR)
      return { canInstall: false, reason: "The portable version can't update itself: download the new freewrite.portable.exe." };
    return { canInstall: true, kind: "windows" };
  }
  if (process.platform === "linux") {
    if (process.env.APPIMAGE) return { canInstall: true, kind: "appimage" };
    return { canInstall: false, reason: "Only the AppImage can update itself: download the new freewrite.AppImage." };
  }
  return { canInstall: false, reason: "This system can't update Freewrite by itself." };
}

function loadUpdater() {
  if (updater) return updater;
  updater = require("electron-updater").autoUpdater;
  updater.autoDownload = false;
  // Installs on quit through our own handler below, so "Restart now" can relaunch.
  updater.autoInstallOnAppQuit = false;
  updater.allowDowngrade = false;
  // Releases don't carry .blockmap files: always download the whole installer.
  updater.disableDifferentialDownload = true;
  updater.logger = console;
  return updater;
}

async function download(win, tag) {
  if (!TAG.test(String(tag))) throw new Error(`Not a Freewrite release: ${tag}`);
  const state = support();
  if (!state.canInstall) throw new Error(state.reason);
  if (downloading) return downloading;
  const u = loadUpdater();
  u.setFeedURL({ provider: "generic", url: `${RELEASE_DOWNLOADS}/${tag}` });
  const onProgress = (p) => {
    if (!win.isDestroyed()) win.webContents.send("update:progress", { percent: p.percent, transferred: p.transferred, total: p.total });
  };
  downloading = (async () => {
    u.on("download-progress", onProgress);
    try {
      const result = await u.checkForUpdates();
      // electron-updater 6.1 gives a cancellationToken only when the release is newer.
      if (!result || !result.cancellationToken) {
        throw new Error(`Release ${tag} has no newer ${state.kind === "appimage" ? "AppImage" : "installer"} for this app.`);
      }
      await u.downloadUpdate();
      downloaded = result.updateInfo.version;
      return { version: downloaded };
    } catch (err) {
      const message = err && err.message ? err.message : String(err);
      // Releases made before one-click updates have no latest.yml.
      if (/\b404\b|latest(-linux)?\.yml/.test(message))
        throw new Error(`Release ${tag} has no update files: download it from the release page.`);
      throw new Error(message.split("\n")[0]);
    } finally {
      u.removeListener("download-progress", onProgress);
      downloading = null;
    }
  })();
  return downloading;
}

function registerUpdater({ getWindow }) {
  ipcMain.handle("update:support", () => ({ ...support(), downloaded }));
  ipcMain.handle("update:download", (event, tag) => download(getWindow(event), tag));
  // Quits through the normal path (unsaved changes prompt, server shutdown);
  // the quit handler below then installs and starts the new version.
  ipcMain.handle("update:restart", () => {
    if (!downloaded) return false;
    relaunchAfterInstall = true;
    app.quit();
    return true;
  });
  // A downloaded update installs whenever the app quits, restart or not.
  app.on("quit", (_event, exitCode) => {
    if (!downloaded || !updater || exitCode !== 0) return;
    updater.install(true, relaunchAfterInstall);
  });
}

module.exports = { registerUpdater, support };
