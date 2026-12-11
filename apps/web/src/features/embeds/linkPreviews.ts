// Website link cards (#107). Pages can't read other sites (CORS), so the desktop
// app's main process reads the page's tags (apps/desktop/src/linkPreview.cjs);
// the web build shows the bare link only. One request per URL per session.
import { useEffect, useState } from "react";
import type { LinkPreview } from "../collaboration/desktopBridge";

const cache = new Map<string, Promise<LinkPreview | null>>();

/** Whether this build can show website cards. */
export function canPreviewWebsites(): boolean {
  return typeof window !== "undefined" && typeof window.freewriteDesktop?.getLinkPreview === "function";
}

export function loadLinkPreview(url: string): Promise<LinkPreview | null> {
  let hit = cache.get(url);
  if (!hit) {
    const get = window.freewriteDesktop?.getLinkPreview;
    hit = get ? get(url).catch(() => null) : Promise.resolve(null);
    cache.set(url, hit);
  }
  return hit;
}

/** The card for a URL: undefined while loading, null when there is none. */
export function useLinkPreview(url: string | null): LinkPreview | null | undefined {
  const [state, setState] = useState<{ url: string | null; preview: LinkPreview | null | undefined }>({ url, preview: undefined });
  useEffect(() => {
    if (!url || !canPreviewWebsites()) {
      setState({ url, preview: null });
      return;
    }
    let live = true;
    setState({ url, preview: undefined });
    loadLinkPreview(url).then((preview) => {
      if (live) setState({ url, preview });
    });
    return () => {
      live = false;
    };
  }, [url]);
  return state.url === url ? state.preview : undefined;
}
