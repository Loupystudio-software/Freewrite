// Pages that refused to be framed. The desktop app sees the response headers
// (apps/desktop/src/main.cjs, setupEmbedWatch) and reports them, so website
// sections can swap the blank frame for a link card. Browsers hide those
// headers from the page, so the web build relies on refusesFrames() only.
import { useSyncExternalStore } from "react";
import { bareHost } from "./websiteEmbed";

const blocked = new Set<string>();
const listeners = new Set<() => void>();
let version = 0;
let watching = false;

function watch() {
  if (watching) return;
  watching = true;
  window.freewriteDesktop?.onEmbedBlocked?.(({ url }) => {
    try {
      const host = bareHost(new URL(url).hostname);
      if (blocked.has(host)) return;
      blocked.add(host);
      version++;
      listeners.forEach((l) => l());
    } catch {
      /* not a URL */
    }
  });
}

function subscribe(listener: () => void) {
  watch();
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** True once the desktop app saw this URL's site refuse a frame. */
export function useEmbedBlocked(url: string | null): boolean {
  useSyncExternalStore(subscribe, () => version);
  if (!url) return false;
  try {
    return blocked.has(bareHost(new URL(url).hostname));
  } catch {
    return false;
  }
}
