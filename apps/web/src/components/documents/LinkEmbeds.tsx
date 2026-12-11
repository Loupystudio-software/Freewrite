// X posts and website cards under Markdown lines (#107).
import React, { useEffect, useRef, useState } from "react";
import { ExternalLink, Globe } from "lucide-react";
import { useLinkPreview } from "../../features/embeds/linkPreviews";

const stop = (e: React.SyntheticEvent) => e.stopPropagation();

/** Height before X's player reports its own (or when it never does). */
const TWEET_DEFAULT_HEIGHT = 320;
const TWEET_MIN_HEIGHT = 120;
const TWEET_MAX_HEIGHT = 900;
let tweetFrames = 0;

/**
 * An X / Twitter post in X's own player (platform.twitter.com, with Do Not
 * Track on). The player tells its parent its height over postMessage when it
 * can; until then it keeps a default height and scrolls, and the reader can
 * drag its bottom edge. A deleted or private post falls back to the link.
 */
export function TweetEmbed({ url, tweetId, fallback }: { url: string; tweetId: string; fallback: React.ReactNode }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(TWEET_DEFAULT_HEIGHT);
  const [failed, setFailed] = useState(false);
  const [embedId] = useState(() => `fw-tweet-${++tweetFrames}`);
  const theme = typeof document !== "undefined" && document.documentElement.dataset.themeMode === "light" ? "light" : "dark";

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== "https://platform.twitter.com" || event.source !== frame.current?.contentWindow) return;
      let data: unknown = event.data;
      if (typeof data === "string") {
        try {
          data = JSON.parse(data);
        } catch {
          return;
        }
      }
      const rpc = (data as Record<string, unknown> | null)?.["twttr.embed"] as
        | { method?: string; params?: Array<{ height?: number | string }> }
        | undefined;
      if (!rpc?.method) return;
      if (rpc.method === "twttr.private.no_results") setFailed(true);
      if (rpc.method === "twttr.private.resize") {
        const h = Number(rpc.params?.[0]?.height);
        if (Number.isFinite(h) && h > 0) setHeight(Math.min(TWEET_MAX_HEIGHT, Math.max(TWEET_MIN_HEIGHT, Math.ceil(h))));
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  if (failed) return <>{fallback}</>;
  const src = `https://platform.twitter.com/embed/Tweet.html?id=${tweetId}&dnt=true&theme=${theme}&embedId=${embedId}`;
  return (
    <div
      className="fw-md-media fw-md-tweet nodrag nowheel relative w-[420px] max-w-full overflow-hidden rounded-xl"
      style={{ height, resize: "vertical", minHeight: TWEET_MIN_HEIGHT, maxHeight: TWEET_MAX_HEIGHT }}
      onClick={stop}
      onDoubleClick={stop}
      title={url}
    >
      <iframe
        ref={frame}
        src={src}
        title="Post on X"
        loading="lazy"
        allow="autoplay; encrypted-media; fullscreen"
        allowFullScreen
        referrerPolicy="strict-origin-when-cross-origin"
        className="block h-full w-full border-0"
        style={{ colorScheme: "normal" }}
      />
    </div>
  );
}

/**
 * Discord-like card for a web page: site, title, description and picture from
 * its Open Graph tags. Shows nothing while loading or when the page gives
 * nothing (or this is the web build): the link above it is still there.
 */
export function LinkCard({ url }: { url: string }) {
  const preview = useLinkPreview(url);
  const [imageFailed, setImageFailed] = useState(false);
  const [iconFailed, setIconFailed] = useState(false);
  if (!preview) return null;
  const image = !imageFailed && preview.image ? preview.image : "";
  const large = !!image && preview.largeImage;
  return (
    <span
      className="fw-md-media fw-md-card nodrag nowheel flex w-[432px] max-w-full gap-3 rounded-md border border-fw-border/60 border-l-4 bg-fw-panel/80 px-3 py-2.5"
      style={{ borderLeftColor: preview.color || "var(--fw-accent)" }}
      onClick={stop}
      onDoubleClick={stop}
    >
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="flex min-w-0 items-center gap-1.5 text-[10px] text-fw-muted">
          {preview.icon && !iconFailed ? (
            <img
              src={preview.icon}
              alt=""
              draggable={false}
              onError={() => setIconFailed(true)}
              className="h-3.5 w-3.5 shrink-0 rounded-sm object-contain"
            />
          ) : (
            <Globe size={12} className="shrink-0" />
          )}
          <span className="truncate">{preview.siteName}</span>
        </span>
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          className="group line-clamp-2 text-[13px] font-semibold leading-snug text-fw-accent hover:underline"
          title={url}
        >
          {preview.title}
          <ExternalLink size={11} className="ml-1 inline align-baseline opacity-0 transition-opacity group-hover:opacity-70" />
        </a>
        {preview.description && (
          <span className="line-clamp-3 text-xs leading-snug text-fw-text/80">{preview.description}</span>
        )}
        {large && (
          <a href={url} target="_blank" rel="noopener noreferrer" className="mt-1 block" tabIndex={-1}>
            <img
              src={image}
              alt=""
              loading="lazy"
              draggable={false}
              onError={() => setImageFailed(true)}
              className="block max-h-56 w-full rounded object-cover"
            />
          </a>
        )}
      </span>
      {image && !large && (
        <a href={url} target="_blank" rel="noopener noreferrer" className="shrink-0" tabIndex={-1}>
          <img
            src={image}
            alt=""
            loading="lazy"
            draggable={false}
            onError={() => setImageFailed(true)}
            className="h-20 w-20 rounded object-cover"
          />
        </a>
      )}
    </span>
  );
}
