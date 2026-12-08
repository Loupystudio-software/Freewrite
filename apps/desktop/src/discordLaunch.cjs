// Tells Discord how to start Freewrite, so that clicking Join (or accepting an
// invite) on Discord opens the app when it isn't running yet. Discord then
// hands the join secret over the IPC socket once the app connects
// (ACTIVITY_JOIN, see discordRpc.cjs).
//
// Same places the official discord-rpc library registers in:
//   Windows  HKCU\Software\Classes\discord-<client id>   (URL protocol)
//   Linux    ~/.local/share/applications/discord-<client id>.desktop + xdg-mime
//   macOS    ~/Library/Application Support/discord/games/<client id>.json
"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFile } = require("child_process");

/** The file to start: the portable exe or AppImage itself, not their unpacked copy. */
function launchCommand(env = process.env, execPath = process.execPath) {
  return env.PORTABLE_EXECUTABLE_FILE || env.APPIMAGE || execPath;
}

function run(cmd, args) {
  return new Promise((resolve) => execFile(cmd, args, { windowsHide: true }, (err) => resolve(!err)));
}

/** The .desktop entry for Linux; exported for tests. */
function desktopEntry(clientId, command) {
  const quoted = `"${command.replace(/(["`$\\])/g, "\\$1")}"`;
  return [
    "[Desktop Entry]",
    "Name=Freewrite",
    `Exec=${quoted} %u`,
    "Type=Application",
    "NoDisplay=true",
    "Categories=Discord;Games;",
    `MimeType=x-scheme-handler/discord-${clientId};`,
    "",
  ].join("\n");
}

async function registerDiscordLaunch(clientId, options = {}) {
  if (!/^\d+$/.test(String(clientId))) return false;
  const platform = options.platform || process.platform;
  const home = options.home || os.homedir();
  const command = options.command || launchCommand();
  try {
    if (platform === "win32") {
      const key = `HKCU\\Software\\Classes\\discord-${clientId}`;
      const steps = [
        ["add", key, "/ve", "/d", `URL:Run game ${clientId} protocol`, "/f"],
        ["add", key, "/v", "URL Protocol", "/d", "", "/f"],
        ["add", `${key}\\DefaultIcon`, "/ve", "/d", command, "/f"],
        ["add", `${key}\\shell\\open\\command`, "/ve", "/d", `"${command}"`, "/f"],
      ];
      for (const args of steps) if (!(await run("reg", args))) return false;
      return true;
    }
    if (platform === "darwin") {
      const dir = path.join(home, "Library", "Application Support", "discord", "games");
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, `${clientId}.json`), JSON.stringify({ command }));
      return true;
    }
    const dataHome = process.env.XDG_DATA_HOME || path.join(home, ".local", "share");
    const dir = path.join(dataHome, "applications");
    fs.mkdirSync(dir, { recursive: true });
    const name = `discord-${clientId}.desktop`;
    const file = path.join(dir, name);
    const entry = desktopEntry(clientId, command);
    const current = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null;
    if (current === entry) return true;
    fs.writeFileSync(file, entry);
    return await run("xdg-mime", ["default", name, `x-scheme-handler/discord-${clientId}`]);
  } catch {
    return false;
  }
}

module.exports = { registerDiscordLaunch, launchCommand, desktopEntry };
