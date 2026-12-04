import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { createRequire } from "module";

// Freewrite version (Major.Minor.Week[nN]), shared with the server and desktop builds.
const { getVersion } = createRequire(import.meta.url)("../../scripts/version.cjs");

export default defineConfig({
  plugins: [react()],
  base: "./",
  define: {
    __FREEWRITE_VERSION__: JSON.stringify(getVersion()),
  },
  resolve: {
    alias: {
      // `fengari` is the Node build of the Lua VM: at load time it reads
      // `process.versions.node` (liolib.js), which doesn't exist in a browser
      // and crashes the whole app before React mounts (blank page).
      // `fengari-web` is the browser build with the Node-specific code stripped.
      // Node scripts/tests keep using plain `fengari` via @freewrite/core.
      fengari: "fengari-web",
    },
  },
});
