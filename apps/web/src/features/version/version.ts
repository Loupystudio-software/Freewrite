// The app's Freewrite version, Major.Minor.Week with "nN" for nightly builds
// (e.g. 0.1.49n2). Stamped in by vite.config.ts from scripts/version.cjs.
declare const __FREEWRITE_VERSION__: string;

export const APP_VERSION: string =
  typeof __FREEWRITE_VERSION__ === "string" ? __FREEWRITE_VERSION__ : "unknown";

/** The warning shown when a collaboration server runs another version, or null if they match. */
export function versionMismatchWarning(serverVersion: string | undefined): string | null {
  if (serverVersion === APP_VERSION) return null;
  const server = serverVersion && serverVersion !== "unknown" ? `Freewrite ${serverVersion}` : "an older Freewrite";
  return `This server runs ${server}, but you have Freewrite ${APP_VERSION}. Some features may not work as expected.`;
}
