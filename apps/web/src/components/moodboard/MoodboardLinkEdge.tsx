import React, { memo, useContext, useEffect, useState } from "react";
import { EdgeLabelRenderer, useInternalNode, type EdgeProps, type InternalNode } from "@xyflow/react";
import type { MoodboardArrow, MoodboardLink, MoodboardLinkStyle } from "@freewrite/core";
import { ArrowLeftRight, ArrowRight, Minus, Trash2 } from "lucide-react";
import { boxEdgePoint, dashArray, type Bounds } from "../../features/drawing/drawing";
import { inkColor } from "../../features/drawing/strokePath";
import { useMoodboardStore } from "../../stores/moodboardStore";
import { BoardContext } from "./MoodboardNodes";
import { ColorSwatches } from "../drawing/StylePanel";
import { playUiSound } from "../../features/audio/uiSounds";

export interface LinkEdgeData {
  [key: string]: unknown;
  link: MoodboardLink;
}

function nodeBox(n: InternalNode | undefined): Bounds | null {
  if (!n) return null;
  const w = n.measured?.width ?? n.width ?? 0;
  const h = n.measured?.height ?? n.height ?? 0;
  if (!w || !h) return null;
  return { x: n.internals.positionAbsolute.x, y: n.internals.positionAbsolute.y, width: w, height: h };
}

const center = (b: Bounds) => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 });

/** Gap left between a line's end and the item it points at. */
const END_GAP = 6;

function pull(from: { x: number; y: number }, to: { x: number; y: number }, by: number) {
  const len = Math.hypot(to.x - from.x, to.y - from.y) || 1;
  return { x: from.x + ((to.x - from.x) / len) * by, y: from.y + ((to.y - from.y) / len) * by };
}

const WIDTHS = [
  { label: "S", width: 1.5 },
  { label: "M", width: 2.5 },
  { label: "L", width: 4 },
];

const STYLES: { style: MoodboardLinkStyle; label: string }[] = [
  { style: "solid", label: "Solid" },
  { style: "dashed", label: "Dashed" },
  { style: "dotted", label: "Dotted" },
];

const ARROWS: { arrow: MoodboardArrow; label: string; icon: React.ReactNode }[] = [
  { arrow: "none", label: "No arrow", icon: <Minus size={13} /> },
  { arrow: "end", label: "Arrow at the end", icon: <ArrowRight size={13} /> },
  { arrow: "both", label: "Arrows at both ends", icon: <ArrowLeftRight size={13} /> },
];

/**
 * A relationship line between two moodboard items. It runs between the
 * items' borders whichever way they sit, and a click opens its style panel:
 * color, line style, arrows, width and label.
 */
export const MoodboardLinkEdge = memo(function MoodboardLinkEdge({ id, source, target, data, selected }: EdgeProps) {
  const { link } = data as LinkEdgeData;
  const a = nodeBox(useInternalNode(source));
  const b = nodeBox(useInternalNode(target));
  if (!a || !b) return null;
  const ca = center(a);
  const cb = center(b);
  const start = pull(boxEdgePoint(a, cb), cb, link.arrow === "both" ? END_GAP : 2);
  const end = pull(boxEdgePoint(b, ca), ca, link.arrow === "none" ? 2 : END_GAP);
  const path = `M${start.x},${start.y} L${end.x},${end.y}`;
  const color = inkColor(link.color, "grey");
  const marker = `fw-mb-arrow-${id}`;
  const mid = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
  return (
    <>
      <defs>
        <marker
          id={marker}
          viewBox="0 0 10 10"
          refX="8"
          refY="5"
          markerWidth={Math.max(4, 9 - link.width)}
          markerHeight={Math.max(4, 9 - link.width)}
          orient="auto-start-reverse"
        >
          <path d="M0,0 L10,5 L0,10 L2.5,5 Z" fill={color} />
        </marker>
      </defs>
      {/* Wide invisible line, so a thin link is easy to click. */}
      <path d={path} fill="none" stroke="transparent" strokeWidth={Math.max(16, link.width + 12)} className="react-flow__edge-interaction" />
      <path
        d={path}
        fill="none"
        stroke={color}
        strokeWidth={link.width}
        strokeLinecap="round"
        strokeDasharray={dashArray(link.style, link.width)}
        markerEnd={link.arrow !== "none" ? `url(#${marker})` : undefined}
        markerStart={link.arrow === "both" ? `url(#${marker})` : undefined}
        className={`fw-mb-link${selected ? " fw-mb-link-selected" : ""}`}
      />
      <EdgeLabelRenderer>
        {link.label && (
          <div
            className="absolute"
            style={{ transform: `translate(-50%, -50%) translate(${mid.x}px, ${mid.y}px)`, pointerEvents: "none" }}
          >
            <div
              className="fw-mb-link-label rounded px-1.5 py-0.5 text-[11px] font-medium bg-fw-canvas text-fw-text"
              style={{ borderColor: color }}
            >
              {link.label}
            </div>
          </div>
        )}
      </EdgeLabelRenderer>
    </>
  );
});

/** Style panel of the selected link, placed under the middle of the line. */
export function LinkStylePopover({ link, at }: { link: MoodboardLink; at: { x: number; y: number } }) {
  const { boardId, readOnly } = useContext(BoardContext);
  const patchParts = useMoodboardStore((s) => s.patch);
  const remove = useMoodboardStore((s) => s.remove);
  const [label, setLabel] = useState(link.label);
  useEffect(() => setLabel(link.label), [link.label]);
  if (readOnly) return null;
  const patch = (p: Partial<MoodboardLink>) => patchParts(boardId, "links", { [link.id]: p });
  const option = (on: boolean) =>
    `h-7 flex-1 rounded-md flex items-center justify-center text-[11px] transition-colors ${
      on ? "bg-fw-accent/20 text-fw-accent" : "text-fw-muted hover:bg-fw-bg hover:text-fw-text"
    }`;
  return (
    <div
      className="fw-pop-in fw-draw-ignore fw-mb-link-popover absolute z-20 w-52 rounded-lg border border-fw-border bg-fw-panel p-2 shadow-xl space-y-2 cursor-default"
      style={{ left: at.x - 104, top: at.y + 18, transformOrigin: "top center" }}
      onPointerDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      <ColorSwatches value={link.color} onChange={(color) => patch({ color })} columns={6} />
      <div className="flex gap-1">
        {STYLES.map((s) => (
          <button key={s.style} type="button" title={s.label} aria-pressed={link.style === s.style} className={option(link.style === s.style)} onClick={() => { playUiSound("click"); patch({ style: s.style }); }}>
            <svg width="30" height="6" aria-hidden="true">
              <line x1="2" y1="3" x2="28" y2="3" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeDasharray={dashArray(s.style, 2)} />
            </svg>
          </button>
        ))}
      </div>
      <div className="flex gap-1">
        {ARROWS.map((a) => (
          <button key={a.arrow} type="button" title={a.label} aria-pressed={link.arrow === a.arrow} className={option(link.arrow === a.arrow)} onClick={() => { playUiSound("click"); patch({ arrow: a.arrow }); }}>
            {a.icon}
          </button>
        ))}
        <div className="w-px bg-fw-border mx-0.5" />
        {WIDTHS.map((w) => (
          <button key={w.label} type="button" title={`Width ${w.label}`} aria-pressed={link.width === w.width} className={option(link.width === w.width)} onClick={() => { playUiSound("click"); patch({ width: w.width }); }}>
            {w.label}
          </button>
        ))}
      </div>
      <div className="flex gap-1">
        <input
          value={label}
          placeholder="Label"
          onChange={(e) => setLabel(e.target.value)}
          onBlur={() => label !== link.label && patch({ label })}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          }}
          className="nodrag min-w-0 flex-1 rounded-md border border-fw-border bg-fw-bg px-2 py-1 text-[11px] text-fw-text focus:outline-none focus:border-fw-accent"
        />
        <button
          type="button"
          title="Delete link"
          onClick={() => {
            playUiSound("delete");
            remove(boardId, "links", [link.id]);
          }}
          className="h-7 w-7 rounded-md flex items-center justify-center text-fw-muted hover:bg-red-500/15 hover:text-red-400"
        >
          <Trash2 size={13} />
        </button>
      </div>
    </div>
  );
}

export const moodboardEdgeTypes = { mbLink: MoodboardLinkEdge };
