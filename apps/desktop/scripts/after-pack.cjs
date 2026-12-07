// electron-builder afterPack hook.
//
// Linux (AppImage): Chromium's sandbox needs either a setuid chrome-sandbox
// (impossible in an AppImage, which is mounted nosuid) or unprivileged user
// namespaces. Ubuntu 24.04 and later block those for unconfined apps, and
// Electron then quits at start with a sandbox error. So the "freewrite"
// executable becomes a small script that starts the real binary
// (freewrite-bin) with --no-sandbox only on systems where that sandbox cannot
// work. FREEWRITE_NO_SANDBOX=1 forces it.
//
// macOS: Freewrite has no Apple Developer ID, so the app is not signed by
// electron-builder (mac.identity is null). Apple Silicon Macs refuse to run
// arm64 code with no signature at all ("Freewrite is damaged"), so the finished
// app gets an ad-hoc signature here, before it goes into the .dmg. Users still
// have to allow it once (System Settings > Privacy & Security > Open Anyway),
// as for any app from outside the App Store that Apple has not notarized.
//
// A universal build packs x64 and arm64 apps in "-temp" folders first and
// merges them; only the merged app is signed (signing the halves would make
// their files differ and the merge fail).
const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const LINUX_LAUNCHER = `#!/bin/sh
# Starts Freewrite. See apps/desktop/scripts/after-pack.cjs in the source.
HERE="$(dirname "$(readlink -f "$0")")"
flag=""
if [ "$FREEWRITE_NO_SANDBOX" = "1" ] \\
  || [ "$(cat /proc/sys/kernel/apparmor_restrict_unprivileged_userns 2>/dev/null)" = "1" ] \\
  || [ "$(cat /proc/sys/kernel/unprivileged_userns_clone 2>/dev/null)" = "0" ]; then
  flag="--no-sandbox"
fi
exec "$HERE/freewrite-bin" $flag "$@"
`;

function wrapLinuxExecutable(context) {
  const name = context.packager.executableName;
  const exe = path.join(context.appOutDir, name);
  fs.renameSync(exe, path.join(context.appOutDir, `${name}-bin`));
  fs.writeFileSync(exe, LINUX_LAUNCHER.replace("freewrite-bin", `${name}-bin`), { mode: 0o755 });
  console.log(`  • ${name} starts ${name}-bin (sandbox check)`);
}

exports.default = async function afterPack(context) {
  if (context.electronPlatformName === "linux") return wrapLinuxExecutable(context);
  if (context.electronPlatformName !== "darwin") return;
  if (context.appOutDir.endsWith("-temp")) return;
  const app = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`);
  console.log(`  • ad-hoc signing ${app}`);
  execFileSync("codesign", ["--force", "--deep", "--sign", "-", app], { stdio: "inherit" });
  execFileSync("codesign", ["--verify", "--deep", "--strict", "--verbose=2", app], { stdio: "inherit" });
};
