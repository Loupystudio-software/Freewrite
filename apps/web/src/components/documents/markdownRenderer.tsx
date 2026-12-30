import React, { useState } from "react";
import { ExternalLink, Play, Sparkles } from "lucide-react";
import type { Project } from "@freewrite/core";
import {
  klipyTitle,
  lineEmbeds,
  onlyEmbeds,
  tokenizeInline,
  type EmbedOptions,
  type MediaEmbed,
} from "../../features/richtext/markdownInline";
import { findActorByName, shownActorName } from "../../features/naming/actorNames";
import { useSettingsStore } from "../../stores/settingsStore";
import { canPreviewWebsites } from "../../features/embeds/linkPreviews";
import { LinkCard, TweetEmbed } from "./LinkEmbeds";

export interface EntityLinkTarget {
  kind: "actor" | "conv" | "node" | "item" | "var" | "loc" | "rel";
  id: string;
  secondaryId?: string; // e.g., nodeId when kind === "node" and id === convId
  label: string;
}

interface MarkdownRendererProps {
  content: string;
  sectionType?: "text" | "todo" | "table" | "screenplay" | "callout";
  project: Project;
  onToggleTodo?: (lineIndex: number) => void;
  onEntityClick?: (target: EntityLinkTarget) => void;
}

/** Bullet glyph per nesting level, like most editors. */
const BULLETS = ["•", "◦", "▪"];

const ENTITY_TOKEN_RE = /\[\[(actor|conv|node|item|var|loc|rel):([^|\]]+)\|([^\]]+)\]\]/g;

function renderInline(
  text: string,
  project: Project,
  onEntityClick?: (target: EntityLinkTarget) => void
): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  let lastIndex = 0;
  let keyCounter = 0;

  // First split by entity tokens [[kind:id|label]]
  const matches = Array.from(text.matchAll(ENTITY_TOKEN_RE));
  for (const m of matches) {
    const idx = m.index ?? 0;
    if (idx > lastIndex) {
      nodes.push(
        ...renderFormattedText(text.slice(lastIndex, idx), `t-${keyCounter++}`)
      );
    }

    const kind = m[1] as EntityLinkTarget["kind"];
    const rawId = m[2];
    const label = m[3];

    let id = rawId;
    let secondaryId: string | undefined;
    if (kind === "node" && rawId.includes(":")) {
      const [cId, nId] = rawId.split(":");
      id = cId;
      secondaryId = nId;
    }

    let badgeColor = "bg-blue-950/60 text-blue-300 border-blue-700/50 hover:bg-blue-900/70";
    let prefix = "@";
    if (kind === "actor") {
      const actor = project.actors.find((a) => a.id === id);
      badgeColor = "bg-emerald-950/60 text-emerald-300 border-emerald-700/50 hover:bg-emerald-900/70";
      prefix = actor?.isPlayer ? "PC" : "Actor";
    } else if (kind === "conv") {
      badgeColor = "bg-purple-950/60 text-purple-300 border-purple-700/50 hover:bg-purple-900/70";
      prefix = "Flow";
    } else if (kind === "node") {
      badgeColor = "bg-indigo-950/60 text-indigo-300 border-indigo-700/50 hover:bg-indigo-900/70";
      prefix = "Node";
    } else if (kind === "item") {
      badgeColor = "bg-amber-950/60 text-amber-300 border-amber-700/50 hover:bg-amber-900/70";
      prefix = "Quest/Item";
    } else if (kind === "var") {
      badgeColor = "bg-cyan-950/60 text-cyan-300 border-cyan-700/50 hover:bg-cyan-900/70";
      prefix = "Var";
    } else if (kind === "loc") {
      badgeColor = "bg-teal-950/60 text-teal-300 border-teal-700/50 hover:bg-teal-900/70";
      prefix = "Location";
    } else if (kind === "rel") {
      badgeColor = "bg-violet-950/60 text-violet-300 border-violet-700/50 hover:bg-violet-900/70";
      prefix = "Graph";
    }

    nodes.push(
      <button
        key={`ent-${keyCounter++}`}
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onEntityClick?.({ kind, id, secondaryId, label });
        }}
        className={`inline-flex items-center gap-1 px-1.5 py-0.5 mx-0.5 rounded text-[11px] font-medium border transition-colors align-baseline ${badgeColor}`}
        title={`Jump to ${prefix}: ${label}`}
      >
        <span className="opacity-65 text-[9px] uppercase tracking-wider">{prefix}</span>
        <span>{label}</span>
      </button>
    );

    lastIndex = idx + m[0].length;
  }

  if (lastIndex < text.length) {
    nodes.push(...renderFormattedText(text.slice(lastIndex), `t-${keyCounter++}`));
  }

  // Bare links to pictures and videos show them under the line, like Discord;
  // X posts and website cards too, unless turned off in Settings.
  const tokens = tokenizeInline(matches.length ? text.replace(ENTITY_TOKEN_RE, " ") : text);
  const embeds = lineEmbeds(tokens, embedOptions());
  if (!embeds.length) return nodes;
  const previews = (
    <span key={`embeds-${keyCounter++}`} className="fw-md-embeds mt-1 flex flex-col gap-1.5">
      {embeds.map((embed) => (
        <MediaPreview key={embed.url} embed={embed} />
      ))}
    </span>
  );
  if (!matches.length && onlyEmbeds(tokens, embeds)) return [previews];
  return [...nodes, previews];
}

/** Which link previews this reader allows (Settings > Local > Links). */
function embedOptions(): EmbedOptions {
  const on = useSettingsStore.getState().linkPreviews;
  return { tweets: on, websites: on && canPreviewWebsites() };
}

function renderFormattedText(text: string, keyPrefix: string): React.ReactNode[] {
  // Inline `code`, **bold**, *italic*, [links](url), ![pictures](url) and bare URLs
  return tokenizeInline(text).map((t, i) => {
    const key = `${keyPrefix}-${i}`;
    switch (t.kind) {
      case "text":
        return t.text;
      case "code":
        return (
          <code key={key} className="px-1 py-0.5 rounded bg-black/40 text-amber-300 font-mono text-[12px]">
            {t.text}
          </code>
        );
      case "bold":
        return (
          <strong key={key} className="font-semibold text-fw-strong">
            {t.text}
          </strong>
        );
      case "italic":
        return (
          <em key={key} className="italic text-fw-text/90">
            {t.text}
          </em>
        );
      case "link":
        return <MarkdownLink key={key} url={t.url} label={t.label} bare={t.bare} />;
      case "image":
        return <InlineImage key={key} url={t.url} alt={t.alt} />;
    }
  });
}

function MarkdownLink({ url, label, bare }: { url: string; label: string; bare: boolean }) {
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      className={`fw-md-link nodrag text-fw-accent underline decoration-fw-accent/40 underline-offset-2 hover:decoration-fw-accent ${
        bare ? "break-all" : ""
      }`}
      title={url}
    >
      {label}
    </a>
  );
}

/** ![alt](url): the picture in place; the link text if it does not load. */
function InlineImage({ url, alt }: { url: string; alt: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <MarkdownLink url={url} label={alt || url} bare={!alt} />;
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      className="nodrag inline-block align-middle max-w-full"
      title={alt || url}
    >
      <img
        src={url}
        alt={alt}
        loading="lazy"
        draggable={false}
        onError={() => setFailed(true)}
        className="fw-md-media inline-block max-w-full max-h-60 rounded border border-fw-border/60"
      />
    </a>
  );
}

/** Discord-like preview of a bare link to a picture, video, sound, GIF page or YouTube video. */
export function MediaPreview({ embed }: { embed: MediaEmbed }) {
  const [failed, setFailed] = useState(false);
  const [playing, setPlaying] = useState(false);
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();
  if (failed) return <MarkdownLink url={embed.url} label={embed.url} bare />;
  if (embed.kind === "website") return <LinkCard url={embed.url} />;
  if (embed.kind === "tweet") {
    return <TweetEmbed url={embed.url} tweetId={embed.tweetId} fallback={<MarkdownLink url={embed.url} label={embed.url} bare />} />;
  }
  if (embed.kind === "video") {
    // A looping clip (Imgur .gifv) plays like the GIF it stands for.
    return (
      <video
        src={embed.src ?? embed.url}
        controls={!embed.loop}
        autoPlay={embed.loop}
        loop={embed.loop}
        muted={embed.loop}
        playsInline
        preload="metadata"
        onError={() => setFailed(true)}
        onClick={stop}
        onDoubleClick={stop}
        className="fw-md-media nodrag nowheel block max-w-full max-h-60 rounded border border-fw-border/60 bg-black"
      />
    );
  }
  if (embed.kind === "audio") {
    return (
      <audio
        src={embed.url}
        controls
        preload="metadata"
        onError={() => setFailed(true)}
        onClick={stop}
        onDoubleClick={stop}
        onPointerDown={stop}
        className="fw-md-audio nodrag nowheel block w-80 max-w-full h-9"
        title={embed.url}
      />
    );
  }
  if (embed.kind === "tenor") {
    // Tenor has no public way to turn a page link into its GIF file, but its
    // own embed player takes the post id.
    return (
      <iframe
        src={`https://tenor.com/embed/${embed.postId}`}
        title="Tenor GIF"
        loading="lazy"
        referrerPolicy="strict-origin-when-cross-origin"
        onClick={stop}
        className="fw-md-media fw-md-frame nodrag nowheel block w-64 max-w-full aspect-square rounded border border-fw-border/60 bg-black/20"
      />
    );
  }
  if (embed.kind === "klipy") {
    // Klipy's files have hashed names and its pages sit behind a bot check, so
    // a page link can't be turned into its GIF here: show a card that opens it.
    // A direct static.klipy.com link (Copy GIF address on Klipy) plays in place.
    const what = embed.type === "clips" ? "Clip" : embed.type === "stickers" ? "Sticker" : "GIF";
    return (
      <a
        href={embed.url}
        target="_blank"
        rel="noopener noreferrer"
        onClick={stop}
        onDoubleClick={stop}
        className="fw-md-media nodrag group flex w-72 max-w-full items-center gap-2.5 rounded-lg border border-fw-border/60 border-l-4 border-l-pink-500 bg-fw-panel/80 px-3 py-2 no-underline transition-colors hover:border-fw-accent/60"
        title={`Open on Klipy (copy the GIF's own address there to show it here): ${embed.url}`}
      >
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-pink-500/15 text-pink-400">
          <Sparkles size={16} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[10px] font-semibold uppercase tracking-wider text-pink-400">Klipy {what}</span>
          <span className="block truncate text-xs text-fw-text">{klipyTitle(embed.slug)}</span>
        </span>
        <ExternalLink size={13} className="shrink-0 text-fw-muted group-hover:text-fw-accent" />
      </a>
    );
  }
  if (embed.kind === "youtube" && playing) {
    return (
      <iframe
        src={`https://www.youtube-nocookie.com/embed/${embed.videoId}?autoplay=1&rel=0`}
        title="YouTube video"
        allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
        allowFullScreen
        referrerPolicy="strict-origin-when-cross-origin"
        onClick={stop}
        onDoubleClick={stop}
        className="fw-md-media fw-md-frame nodrag nowheel block w-[400px] max-w-full aspect-video rounded border border-fw-border/60 bg-black"
      />
    );
  }
  const thumb =
    embed.kind === "youtube" ? `https://i.ytimg.com/vi/${embed.videoId}/hqdefault.jpg` : embed.src ?? embed.url;
  return (
    <a
      href={embed.url}
      target="_blank"
      rel="noopener noreferrer"
      onClick={(e) => {
        stop(e);
        // A YouTube preview plays in place; Ctrl/Cmd-click still opens YouTube.
        if (embed.kind === "youtube" && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
          e.preventDefault();
          setPlaying(true);
        }
      }}
      onDoubleClick={stop}
      className="nodrag relative block w-fit max-w-full"
      title={embed.kind === "youtube" ? `Play here (Ctrl+click to open on YouTube): ${embed.url}` : embed.url}
    >
      <img
        src={thumb}
        alt=""
        loading="lazy"
        draggable={false}
        onError={() => setFailed(true)}
        className="fw-md-media block max-w-full max-h-60 rounded border border-fw-border/60"
      />
      {embed.kind === "youtube" && (
        <span className="absolute inset-0 flex items-center justify-center">
          <span className="flex h-9 w-12 items-center justify-center rounded-lg bg-red-600/90 text-white shadow">
            <Play size={16} fill="currentColor" />
          </span>
        </span>
      )}
    </a>
  );
}

export function extractEntityReferences(content: string): EntityLinkTarget[] {
  const results: EntityLinkTarget[] = [];
  const seen = new Set<string>();
  for (const m of content.matchAll(ENTITY_TOKEN_RE)) {
    const kind = m[1] as EntityLinkTarget["kind"];
    const rawId = m[2];
    const label = m[3];
    const key = `${kind}:${rawId}`;
    if (seen.has(key)) continue;
    seen.add(key);

    if (kind === "node" && rawId.includes(":")) {
      const [cId, nId] = rawId.split(":");
      results.push({ kind, id: cId, secondaryId: nId, label });
    } else {
      results.push({ kind, id: rawId, label });
    }
  }
  return results;
}

export function MarkdownRenderer({
  content,
  sectionType = "text",
  project,
  onToggleTodo,
  onEntityClick,
}: MarkdownRendererProps) {
  // Re-render when link previews are turned on or off.
  useSettingsStore((s) => s.linkPreviews);
  if (!content.trim()) {
    return (
      <div className="text-xs text-fw-muted/50 italic py-2">
        Empty section. Click Edit to start writing...
      </div>
    );
  }

  const lines = content.split("\n");

  if (sectionType === "screenplay") {
    return (
      <div className="space-y-2.5 font-sans">
        {lines.map((line, idx) => {
          const trimmed = line.trim();
          if (!trimmed) return <div key={idx} className="h-1" />;

          // Stage direction: (text)
          if (trimmed.startsWith("(") && trimmed.endsWith(")")) {
            return (
              <div
                key={idx}
                className="text-xs italic text-fw-muted pl-6 border-l-2 border-fw-border/60 py-0.5"
              >
                {renderInline(trimmed, project, onEntityClick)}
              </div>
            );
          }

          // Speaker line: NAME: dialogue
          const colonIdx = trimmed.indexOf(":");
          if (colonIdx > 0 && colonIdx < 32) {
            const speakerName = trimmed.slice(0, colonIdx).trim();
            const dialogue = trimmed.slice(colonIdx + 1).trim();
            const matchedActor = findActorByName(project.actors, speakerName);
            const isPlayer =
              speakerName.toUpperCase() === "PLAYER" || matchedActor?.isPlayer;
            const speakerColor =
              matchedActor?.color || (isPlayer ? "#34d399" : "#60a5fa");

            return (
              <div
                key={idx}
                className="bg-fw-bg/70 border border-fw-border/60 rounded px-3 py-2"
              >
                <div
                  className="text-[11px] font-bold uppercase tracking-wider mb-0.5"
                  style={{ color: speakerColor }}
                >
                  {matchedActor ? shownActorName(matchedActor) : speakerName}
                  {isPlayer && (
                    <span className="ml-1.5 text-[9px] px-1 py-0.2 bg-emerald-950 text-emerald-300 rounded">
                      PLAYER
                    </span>
                  )}
                </div>
                <div className="text-sm text-fw-text leading-relaxed">
                  {renderInline(dialogue, project, onEntityClick)}
                </div>
              </div>
            );
          }

          return (
            <p key={idx} className="text-sm text-fw-text leading-relaxed">
              {renderInline(trimmed, project, onEntityClick)}
            </p>
          );
        })}
      </div>
    );
  }

  // Standard block parser for Markdown (paragraphs, headings, lists, todos, tables, code blocks, blockquotes)
  const blocks: React.ReactNode[] = [];
  let i = 0;
  // Indent widths of the open list levels, so nested items (two spaces, four
  // spaces or a tab deeper than their parent) get one level each.
  let listIndents: number[] = [];
  const listLevel = (raw: string): number => {
    const width = (raw.match(/^[ \t]*/)?.[0] ?? "").replace(/\t/g, "    ").length;
    while (listIndents.length && listIndents[listIndents.length - 1] > width) listIndents.pop();
    if (!listIndents.length || listIndents[listIndents.length - 1] < width) listIndents.push(width);
    return listIndents.length - 1;
  };
  const LIST_LINE_RE = /^([-*+]\s|\d+[.)]\s)/;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }
    if (!LIST_LINE_RE.test(trimmed)) listIndents = [];

    // Fenced code block
    if (trimmed.startsWith("```")) {
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith("```")) {
        codeLines.push(lines[i]);
        i++;
      }
      i++; // skip closing ```
      blocks.push(
        <pre
          key={`pre-${i}`}
          className="bg-black/50 border border-fw-border rounded p-2.5 text-xs font-mono text-emerald-300 overflow-x-auto my-2"
        >
          <code>{codeLines.join("\n")}</code>
        </pre>
      );
      continue;
    }

    // Markdown table
    if (trimmed.startsWith("|") && i + 1 < lines.length && lines[i + 1].trim().startsWith("|")) {
      const tableLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith("|")) {
        tableLines.push(lines[i].trim());
        i++;
      }
      const parseRow = (row: string) =>
        row
          .replace(/^\|/, "")
          .replace(/\|$/, "")
          .split("|")
          .map((c) => c.trim());

      const headers = parseRow(tableLines[0]);
      const isSeparator = (row: string) => /^\|?[\s:-]+\|/.test(row);
      const bodyStart = tableLines.length > 1 && isSeparator(tableLines[1]) ? 2 : 1;
      const bodyRows = tableLines.slice(bodyStart).map(parseRow);

      blocks.push(
        <div key={`tbl-${i}`} className="overflow-x-auto my-2 rounded border border-fw-border">
          <table className="w-full text-xs text-left border-collapse">
            <thead className="bg-fw-bg/90 text-fw-muted uppercase text-[11px]">
              <tr>
                {headers.map((h, hIdx) => (
                  <th key={hIdx} className="px-3 py-1.5 border-b border-fw-border font-semibold">
                    {renderInline(h, project, onEntityClick)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-fw-border/60">
              {bodyRows.map((row, rIdx) => (
                <tr key={rIdx} className="hover:bg-fw-bg/40">
                  {headers.map((_, cIdx) => (
                    <td key={cIdx} className="px-3 py-1.5 text-fw-text">
                      {renderInline(row[cIdx] ?? "", project, onEntityClick)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    // Headings
    if (trimmed.startsWith("### ")) {
      blocks.push(
        <h4 key={`h3-${i}`} className="text-sm font-semibold text-fw-text mt-3 mb-1">
          {renderInline(trimmed.slice(4), project, onEntityClick)}
        </h4>
      );
      i++;
      continue;
    }
    if (trimmed.startsWith("## ")) {
      blocks.push(
        <h3 key={`h2-${i}`} className="text-base font-semibold text-fw-strong mt-3 mb-1">
          {renderInline(trimmed.slice(3), project, onEntityClick)}
        </h3>
      );
      i++;
      continue;
    }
    if (trimmed.startsWith("# ")) {
      blocks.push(
        <h2 key={`h1-${i}`} className="text-lg font-bold text-fw-strong mt-3 mb-1.5">
          {renderInline(trimmed.slice(2), project, onEntityClick)}
        </h2>
      );
      i++;
      continue;
    }

    // Horizontal rule
    if (trimmed === "---" || trimmed === "***") {
      blocks.push(<hr key={`hr-${i}`} className="border-fw-border my-3" />);
      i++;
      continue;
    }

    // Blockquote
    if (trimmed.startsWith("> ")) {
      blocks.push(
        <blockquote
          key={`bq-${i}`}
          className="border-l-2 border-fw-accent pl-3 py-0.5 text-sm text-fw-muted italic my-1.5"
        >
          {renderInline(trimmed.slice(2), project, onEntityClick)}
        </blockquote>
      );
      i++;
      continue;
    }

    // Todo list item (- [ ] or - [x])
    const todoMatch = trimmed.match(/^[-*+]\s+\[( |x|X)\](?:\s+(.*))?$/);
    if (todoMatch) {
      const lineIdx = i;
      const level = listLevel(line);
      const checked = todoMatch[1].toLowerCase() === "x";
      const label = todoMatch[2] ?? "";
      blocks.push(
        <label
          key={`todo-${i}`}
          onDoubleClick={(e) => e.stopPropagation()}
          className={`fw-md-todo nodrag flex items-start gap-2 py-0.5 text-sm group select-none ${
            onToggleTodo ? "cursor-pointer" : ""
          }`}
          style={level ? { marginLeft: `${level * 1.25}rem` } : undefined}
        >
          <input
            type="checkbox"
            checked={checked}
            disabled={!onToggleTodo}
            onChange={() => onToggleTodo?.(lineIdx)}
            onClick={(e) => e.stopPropagation()}
            className="mt-1 rounded border-fw-border bg-fw-bg text-fw-accent focus:ring-0 cursor-pointer disabled:cursor-default"
          />
          <span
            className={
              checked
                ? "line-through text-fw-muted/70"
                : "text-fw-text group-hover:text-fw-strong"
            }
          >
            {renderInline(label, project, onEntityClick)}
          </span>
        </label>
      );
      i++;
      continue;
    }

    // Bullet list item
    if (/^[-*+]\s/.test(trimmed)) {
      const level = listLevel(line);
      blocks.push(
        <div
          key={`ul-${i}`}
          className="fw-md-li flex items-start gap-2 text-sm text-fw-text pl-2 py-0.5"
          style={level ? { marginLeft: `${level * 1.25}rem` } : undefined}
        >
          <span className="text-fw-accent mt-0.5 w-2 shrink-0 text-center">{BULLETS[level % BULLETS.length]}</span>
          <span className="leading-relaxed">
            {renderInline(trimmed.slice(2), project, onEntityClick)}
          </span>
        </div>
      );
      i++;
      continue;
    }

    // Numbered list item
    const numMatch = trimmed.match(/^(\d+[.)])\s+(.*)$/);
    if (numMatch) {
      const level = listLevel(line);
      blocks.push(
        <div
          key={`ol-${i}`}
          className="fw-md-li flex items-start gap-2 text-sm text-fw-text pl-2 py-0.5"
          style={level ? { marginLeft: `${level * 1.25}rem` } : undefined}
        >
          <span className="text-fw-muted font-mono text-xs mt-0.5">{numMatch[1]}</span>
          <span className="leading-relaxed">
            {renderInline(numMatch[2], project, onEntityClick)}
          </span>
        </div>
      );
      i++;
      continue;
    }

    // Default paragraph
    blocks.push(
      <p key={`p-${i}`} className="text-sm text-fw-text leading-relaxed my-1">
        {renderInline(trimmed, project, onEntityClick)}
      </p>
    );
    i++;
  }

  return <div className="space-y-1">{blocks}</div>;
}
