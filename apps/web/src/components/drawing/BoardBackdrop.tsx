import React, { memo } from "react";
import { useViewport } from "@xyflow/react";
import { moodboardColor, type Moodboard, type MoodboardItem } from "@freewrite/core";
import { Film, Globe } from "lucide-react";
import { PlacedStroke, strokeBox } from "./StrokeSvg";
import { boxEdgePoint, dashArray, itemDisplaySize, mediaKind, type Bounds } from "../../features/drawing/drawing";
import { inkColor } from "../../features/drawing/strokePath";
import { youTubeThumbnail } from "../../features/drawing/mediaFiles";
import { useProjectStore } from "../../stores/projectStore";
import { MarkdownRenderer } from "../documents/markdownRenderer";
import { websiteLabel } from "../../features/embeds/websiteEmbed";

// Same box the editor shows (videos saved tiny by an early build are repaired).
const box = (i: MoodboardItem): Bounds => ({ x: i.position.x, y: i.position.y, ...itemDisplaySize(i.type, i.size) });

function BackdropItem({ item }: { item: MoodboardItem }) {
  const project = useProjectStore((s) => s.project);
  const b = box(item);
  const style: React.CSSProperties = {
    position: "absolute",
    left: b.x,
    top: b.y,
    width: b.width,
    height: b.height,
    zIndex: item.z,
  };
  if (item.type === "note") {
    return (
      <div
        className="fw-mb-note fw-note-markdown rounded-md p-3 text-[13px] leading-relaxed text-fw-text overflow-hidden break-words"
        style={{ ...style, ["--note" as string]: moodboardColor(item.color, "yellow") }}
      >
        {project && item.text.trim() ? <MarkdownRenderer content={item.text} project={project} /> : null}
      </div>
    );
  }
  if (item.type === "image") {
    return item.url ? <img src={item.url} alt="" draggable={false} className="rounded-md object-cover max-w-none" style={style} /> : null;
  }
  if (item.type === "website") {
    // A card, not the live page: a background never takes the pointer, and
    // a page per board behind every dialogue would be heavy.
    return (
      <div className="fw-mb-media rounded-md border border-fw-border bg-fw-panel overflow-hidden flex flex-col items-center justify-center gap-1.5 text-fw-muted" style={style}>
        <Globe size={22} className="text-sky-400/80" />
        <div className="max-w-full truncate px-3 font-mono text-[12px]">{item.url ? websiteLabel(item.url) : "Website"}</div>
      </div>
    );
  }
  if (item.type !== "video") return null;
  const thumb = mediaKind(item.url) === "youtube" ? youTubeThumbnail(item.url) : null;
  return (
    <div className="rounded-md bg-black overflow-hidden flex items-center justify-center" style={style}>
      {thumb ? (
        <img src={thumb} alt="" draggable={false} className="h-full w-full max-w-none object-cover" />
      ) : item.url ? (
        <video src={item.url} preload="metadata" muted playsInline className="block h-full w-full max-w-none object-contain" />
      ) : null}
      <Film size={20} className="absolute text-white/70" />
    </div>
  );
}

/** A board's links, items and strokes, in canvas coordinates. */
export const BoardScene = memo(function BoardScene({ board }: { board: Moodboard }) {
  const items = new Map(board.items.map((i) => [i.id, i]));
  return (
    <>
      <svg style={{ position: "absolute", left: 0, top: 0, overflow: "visible", zIndex: 0 }} width={1} height={1}>
        {board.links.map((l) => {
          const a = items.get(l.sourceId);
          const b = items.get(l.targetId);
          if (!a || !b) return null;
          const ba = box(a);
          const bb = box(b);
          const p = boxEdgePoint(ba, { x: bb.x + bb.width / 2, y: bb.y + bb.height / 2 });
          const q = boxEdgePoint(bb, { x: ba.x + ba.width / 2, y: ba.y + ba.height / 2 });
          return (
            <line
              key={l.id}
              x1={p.x}
              y1={p.y}
              x2={q.x}
              y2={q.y}
              stroke={inkColor(l.color, "grey")}
              strokeWidth={l.width}
              strokeLinecap="round"
              strokeDasharray={dashArray(l.style, l.width)}
            />
          );
        })}
      </svg>
      {board.items.map((i) => (
        <BackdropItem key={i.id} item={i} />
      ))}
      {board.strokes.map((s) => (
        <PlacedStroke key={s.id} stroke={s} />
      ))}
    </>
  );
});

/** The box around everything on a board, or null when it is empty. */
export function boardBounds(board: Moodboard): Bounds | null {
  const boxes = [...board.items.map(box), ...board.strokes.map((s) => strokeBox(s))];
  if (!boxes.length) return null;
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  const r = Math.max(...boxes.map((b) => b.x + b.width));
  const bt = Math.max(...boxes.map((b) => b.y + b.height));
  return { x, y, width: r - x, height: bt - y };
}

/**
 * A moodboard shown behind a conversation's nodes (issue #15): drawings,
 * notes, pictures, videos and links, at the canvas's pan and zoom, never
 * taking the pointer. Goes inside <ReactFlow>, which puts it above the dot
 * grid and below the nodes.
 */
export const BoardBackdrop = memo(function BoardBackdrop({ board, dimmed }: { board: Moodboard; dimmed: boolean }) {
  const { x, y, zoom } = useViewport();
  return (
    <div className={`fw-board-backdrop${dimmed ? " fw-board-backdrop-dim" : ""}`} aria-hidden="true">
      <div style={{ position: "absolute", left: 0, top: 0, transformOrigin: "0 0", transform: `translate(${x}px, ${y}px) scale(${zoom})` }}>
        <BoardScene board={board} />
      </div>
    </div>
  );
});
