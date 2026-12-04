// Bundles the Electron main process, stamping in the Freewrite version
// (scripts/version.cjs) so the built-in collaboration server can report it.
const path = require("path");
const esbuild = require("esbuild");
const { getVersion } = require("../../scripts/version.cjs");

const version = getVersion();

esbuild
  .build({
    entryPoints: [path.join(__dirname, "src/main.cjs")],
    bundle: true,
    platform: "node",
    format: "cjs",
    external: ["electron"],
    outfile: path.join(__dirname, "dist/main.cjs"),
    define: { __FREEWRITE_VERSION__: JSON.stringify(version) },
    logLevel: "info",
  })
  .then(() => console.log(`[desktop] built Freewrite ${version}`))
  .catch(() => process.exit(1));
