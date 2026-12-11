import React, { useEffect, useRef, useState } from "react";
import { ExternalLink, Globe, RotateCw, ShieldOff } from "lucide-react";
import type { DocumentSection } from "@freewrite/core";
import {
  clampWebsiteHeight,
  normalizeWebsiteUrl,
  websiteLabel,
  websiteTarget,
  WEBSITE_MAX_HEIGHT,
  WEBSITE_MIN_HEIGHT,
} from "../../features/embeds/websiteEmbed";
import { useEmbedBlocked } from "../../features/embeds/blockedEmbeds";
import { MediaPreview } from "./markdownRenderer";
import { LinkCard } from "./LinkEmbeds";
import { useSettingsStore } from "../../stores/settingsStore";
import { RemoteField } from "../presence/RemoteField";
import type { FieldEditor } from "../../features/presence/presence";
import { toast } from "../../stores/feedbackStore";

interface WebsiteSectionProps {
  section: DocumentSection;
  /** Edit or split mode with edit rights: the address and height can change. */
  canEdit: boolean;
  /** Who else is typing in the address field. */
  who?: FieldEditor;
  onChange: (patch: Partial<DocumentSection>) => void;
}

const SANDBOX =
  "allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-presentation allow-downloads";
const ALLOW = "autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture";

/** Opens the page outside the app (the desktop app hands new windows to the system browser). */
function OpenButton({ url, big }: { url: string; big?: boolean }) {
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      onClick={(e) => e.stopPropagation()}
      className={
        big
          ? "inline-flex items-center gap-1.5 rounded bg-fw-accent px-3 py-1.5 text-xs text-white no-underline hover:bg-fw-accent-hover"
          : "inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-fw-muted no-underline hover:bg-fw-panel hover:text-fw-text"
      }
      title="Open in your browser"
    >
      <ExternalLink size={big ? 13 : 11} /> Open in browser
    </a>
  );
}

/** A page embedded in a document (#109). The URL is the section's content. */
export function WebsiteSection({ section, canEdit, who, onChange }: WebsiteSectionProps) {
  const url = normalizeWebsiteUrl(section.content);
  const target = url ? websiteTarget(url) : null;
  const reportedBlocked = useEmbedBlocked(target?.kind === "frame" ? target.src : null);
  const [forceFrame, setForceFrame] = useState(false);
  const [draft, setDraft] = useState(section.content);
  const [reloadKey, setReloadKey] = useState(0);
  const storedHeight = clampWebsiteHeight(section.metadata?.height);
  const [height, setHeight] = useState(storedHeight);
  const [resizing, setResizing] = useState(false);
  const linkPreviews = useSettingsStore((s) => s.linkPreviews);
  const focused = useRef(false);

  // Follow remote edits unless the field is being typed in here.
  useEffect(() => {
    if (!focused.current) setDraft(section.content);
  }, [section.content]);
  useEffect(() => {
    if (!resizing) setHeight(storedHeight);
  }, [storedHeight, resizing]);
  useEffect(() => setForceFrame(false), [url]);

  const commit = () => {
    const next = draft.trim();
    if (!next) {
      if (section.content) onChange({ content: "" });
      return;
    }
    const normalized = normalizeWebsiteUrl(next);
    if (!normalized) {
      toast("That doesn't look like a web address.", "error");
      setDraft(section.content);
      return;
    }
    setDraft(normalized);
    if (normalized !== section.content) onChange({ content: normalized });
  };

  const startResize = (e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const startY = e.clientY;
    const startH = height;
    let last = startH;
    setResizing(true);
    const move = (ev: PointerEvent) => {
      last = Math.round(Math.min(WEBSITE_MAX_HEIGHT, Math.max(WEBSITE_MIN_HEIGHT, startH + ev.clientY - startY)));
      setHeight(last);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      setResizing(false);
      // Readers resize for themselves only; editors save the height.
      if (canEdit && last !== storedHeight) onChange({ metadata: { ...section.metadata, height: last } });
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const blocked = !forceFrame && target?.kind === "frame" ? reportedBlocked : target?.kind === "blocked" && !forceFrame;

  let body: React.ReactNode;
  if (!target) {
    body = (
      <div className="flex flex-col items-center justify-center gap-1.5 px-4 py-10 text-center text-fw-muted">
        <Globe size={22} className="text-sky-400/70" />
        <div className="text-xs">
          {canEdit ? "Paste a web address above to show the page here." : "No website set for this section yet."}
        </div>
        <div className="text-[10px] text-fw-muted/70">YouTube, Vimeo, Spotify, SoundCloud and X post links show their players.</div>
      </div>
    );
  } else if (blocked) {
    body = (
      <div className="flex flex-col items-center justify-center gap-2 px-4 py-10 text-center">
        <span className="flex h-11 w-11 items-center justify-center rounded-full bg-sky-500/15 text-sky-400">
          <ShieldOff size={20} />
        </span>
        <div className="text-sm text-fw-text">{websiteLabel(target.url)}</div>
        <div className="max-w-sm text-[11px] text-fw-muted">
          This site doesn't allow being shown inside other apps, so it opens in your browser instead.
        </div>
        {linkPreviews && (
          <div className="text-left">
            <LinkCard url={target.url} />
          </div>
        )}
        <div className="mt-1 flex items-center gap-2">
          <OpenButton url={target.url} big />
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setForceFrame(true);
            }}
            className="rounded px-2 py-1.5 text-[11px] text-fw-muted hover:bg-fw-bg hover:text-fw-text"
            title="Show the frame anyway (it may stay blank)"
          >
            Try anyway
          </button>
        </div>
      </div>
    );
  } else if (target.kind === "media") {
    body = (
      <div className="flex justify-center p-4 [&_.fw-md-media]:max-h-[60vh]">
        <MediaPreview embed={target.embed} />
      </div>
    );
  } else {
    const src = forceFrame && target.kind === "blocked" ? target.url : target.kind === "frame" ? target.src : target.url;
    body = (
      <div className="relative" style={{ height }}>
        <iframe
          key={`${src}#${reloadKey}`}
          src={src}
          title={section.title || websiteLabel(target.url)}
          loading="lazy"
          sandbox={SANDBOX}
          allow={ALLOW}
          allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
          className="block h-full w-full border-0 bg-white"
          style={{ pointerEvents: resizing ? "none" : undefined }}
        />
      </div>
    );
  }

  const framed = !!target && !blocked && target.kind !== "media";

  return (
    <div onClick={(e) => e.stopPropagation()}>
      <div className="flex items-center gap-1.5 border-b border-fw-border/40 bg-fw-bg/50 px-3 py-1 text-[11px] text-fw-muted">
        <Globe size={12} className="shrink-0 text-sky-400" />
        {canEdit ? (
          <RemoteField field={`${section.id}:content`} who={who} className="flex min-w-0 flex-1">
            <input
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onFocus={() => {
                focused.current = true;
              }}
              onBlur={() => {
                focused.current = false;
                commit();
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                if (e.key === "Escape") {
                  setDraft(section.content);
                  focused.current = false;
                  (e.target as HTMLInputElement).blur();
                }
              }}
              placeholder="https://example.com"
              spellCheck={false}
              className="w-full min-w-0 rounded bg-transparent px-1.5 py-0.5 font-mono text-[11px] text-fw-text focus:bg-fw-bg focus:outline-none"
            />
          </RemoteField>
        ) : (
          <span className="min-w-0 flex-1 truncate px-1.5 font-mono" title={url ?? undefined}>
            {url ? websiteLabel(url) : "No address"}
          </span>
        )}
        {framed && (
          <button
            type="button"
            onClick={() => setReloadKey((k) => k + 1)}
            className="shrink-0 rounded p-1 hover:bg-fw-panel hover:text-fw-text"
            title="Reload the page"
          >
            <RotateCw size={11} />
          </button>
        )}
        {url && <OpenButton url={url} />}
      </div>
      {body}
      {framed && (
        <div
          onPointerDown={startResize}
          className="group flex h-2.5 cursor-ns-resize items-center justify-center border-t border-fw-border/40 hover:bg-fw-accent/10"
          title={canEdit ? "Drag to change the height" : "Drag to change the height (only for you)"}
        >
          <span className="h-0.5 w-10 rounded-full bg-fw-border group-hover:bg-fw-accent" />
        </div>
      )}
    </div>
  );
}
