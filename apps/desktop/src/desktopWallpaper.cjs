// Finds the picture on the user's desktop, so the glass setting can show it
// blurred behind the canvases where the window can't blur for real (Windows 10,
// Linux). Every lookup fails quietly: the page then paints its own stand-in.
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFile } = require("child_process");

function run(cmd, args) {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout: 3000, windowsHide: true }, (err, stdout) => resolve(err ? "" : String(stdout)));
  });
}

/** "file:///a%20b.jpg" or "'/a b.jpg'" (gsettings output) -> "/a b.jpg". */
function cleanPath(raw) {
  let p = String(raw || "").trim().replace(/^'(.*)'$/, "$1").trim();
  if (p.startsWith("file://")) {
    try {
      p = decodeURIComponent(new URL(p).pathname);
    } catch {
      return "";
    }
  }
  if (p.startsWith("~/")) p = path.join(os.homedir(), p.slice(2));
  return p;
}

function usable(p) {
  try {
    return p && fs.statSync(p).isFile() ? p : "";
  } catch {
    return "";
  }
}

async function windowsWallpaper() {
  // The path the user picked, then the copy Windows keeps of the current
  // picture (also kept up to date by slideshows).
  const out = await run("reg", ["query", "HKCU\\Control Panel\\Desktop", "/v", "WallPaper"]);
  const m = out.match(/WallPaper\s+REG_SZ\s+(.+)/i);
  const picked = usable(m ? m[1].trim() : "");
  if (picked) return picked;
  const appData = process.env.APPDATA || path.join(os.homedir(), "AppData", "Roaming");
  return usable(path.join(appData, "Microsoft", "Windows", "Themes", "TranscodedWallpaper"));
}

async function gsettingsPicture(schema, keys) {
  for (const key of keys) {
    const p = usable(cleanPath(await run("gsettings", ["get", schema, key])));
    if (p) return p;
  }
  return "";
}

async function linuxWallpaper() {
  const desktop = (process.env.XDG_CURRENT_DESKTOP || "").toLowerCase();

  if (desktop.includes("kde")) {
    // Plasma keeps it in the desktop applet config: the last Image= wins.
    try {
      const conf = fs.readFileSync(path.join(os.homedir(), ".config", "plasma-org.kde.plasma.desktop-appletsrc"), "utf8");
      const images = [...conf.matchAll(/^Image=(.+)$/gm)].map((x) => usable(cleanPath(x[1]))).filter(Boolean);
      if (images.length) return images[images.length - 1];
    } catch {
      // fall through
    }
  }

  if (desktop.includes("xfce")) {
    const list = await run("xfconf-query", ["-c", "xfce4-desktop", "-l"]);
    const prop = list.split("\n").find((l) => l.trim().endsWith("/last-image"));
    if (prop) {
      const p = usable(cleanPath(await run("xfconf-query", ["-c", "xfce4-desktop", "-p", prop.trim()])));
      if (p) return p;
    }
  }

  if (desktop.includes("cinnamon")) {
    const p = await gsettingsPicture("org.cinnamon.desktop.background", ["picture-uri"]);
    if (p) return p;
  }
  if (desktop.includes("mate")) {
    const p = await gsettingsPicture("org.mate.background", ["picture-filename"]);
    if (p) return p;
  }

  // GNOME and its relatives (Unity, Budgie, Pantheon...). Dark mode has its own picture.
  const scheme = await run("gsettings", ["get", "org.gnome.desktop.interface", "color-scheme"]);
  const keys = scheme.includes("dark") ? ["picture-uri-dark", "picture-uri"] : ["picture-uri", "picture-uri-dark"];
  return gsettingsPicture("org.gnome.desktop.background", keys);
}

/** Path of the current desktop picture, or "" when it can't be found. */
async function findDesktopWallpaper() {
  try {
    if (process.platform === "win32") return await windowsWallpaper();
    if (process.platform === "linux") return await linuxWallpaper();
  } catch {
    // ignore
  }
  // macOS draws real glass (vibrancy), so it never needs this.
  return "";
}

const MAX_BYTES = 40 * 1024 * 1024;

/**
 * The picture's path, when it last changed and its bytes (null when the
 * caller already has this version), or null when there is none.
 */
async function readDesktopWallpaper(knownPath, knownMtime) {
  const file = await findDesktopWallpaper();
  if (!file) return null;
  try {
    const stat = fs.statSync(file);
    if (stat.size > MAX_BYTES) return null;
    const unchanged = file === knownPath && stat.mtimeMs === knownMtime;
    return { path: file, mtimeMs: stat.mtimeMs, data: unchanged ? null : fs.readFileSync(file) };
  } catch {
    return null;
  }
}

module.exports = { readDesktopWallpaper, findDesktopWallpaper, cleanPath };
