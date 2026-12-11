// Bundles the installer page (ui/) into ui-dist/, which Tauri embeds.
// main.js imports the app's cursor skins and trails straight from apps/web.
const esbuild = require("esbuild");
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const out = path.join(root, "ui-dist");
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

esbuild.buildSync({
  entryPoints: [path.join(root, "ui/main.js")],
  bundle: true,
  format: "iife",
  target: "es2020",
  minify: true,
  outfile: path.join(out, "main.js"),
});
for (const f of ["index.html", "style.css"]) fs.copyFileSync(path.join(root, "ui", f), path.join(out, f));
fs.cpSync(path.join(root, "ui/assets"), path.join(out, "assets"), { recursive: true });
fs.copyFileSync(path.join(root, "../../LICENSE"), path.join(out, "LICENSE.txt"));
console.log("installer page built in", path.relative(process.cwd(), out));
