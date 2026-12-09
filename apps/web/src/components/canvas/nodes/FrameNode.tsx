import React, { createContext, useContext, useState } from "react";
import { NodeResizer, type NodeProps } from "@xyflow/react";
import type { Frame } from "@freewrite/core";
import { BoxSelect } from "lucide-react";
import { ReadOnlyContext } from "../../../features/collaboration/roles";
import { useConversationStore } from "../../../stores/conversationStore";
import type { CanvasNodeData } from "../DialogueCanvas";

/** Colors a node group can take (Tailwind hues, themed through CSS variables). */
export const FRAME_COLORS = ["slate", "blue", "teal", "green", "amber", "rose", "purple"] as const;
export type FrameColor = (typeof FRAME_COLORS)[number];

export function frameHue(frame: Pick<Frame, "color"> | null | undefined): FrameColor {
  return (FRAME_COLORS as readonly string[]).includes(frame?.color ?? "") ? (frame!.color as FrameColor) : "slate";
}

/** rgb() of a node group's color, with optional alpha. */
export function frameRgb(frame: Pick<Frame, "color"> | null | undefined, shade = 400, alpha = 1): string {
  return `rgb(var(--c-${frameHue(frame)}-${shade}) / ${alpha})`;
}

export const FRAME_MIN = { width: 160, height: 90 };

/**
 * Where a group box saves its edits, and what its members are called. The
 * dialogue canvas uses the conversation store; a moodboard provides its own
 * (#113).
 */
export interface FrameHost {
  update: (id: string, patch: Partial<Frame>) => void;
  noun: string;
}
export const FrameHostContext = createContext<FrameHost | null>(null);

/**
 * A node group: a titled box (Ctrl-drag on the canvas) that keeps related
 * nodes together. Dragged by its title bar, it carries the nodes inside it.
 * Its body lets clicks through to the canvas, so panning, selecting and
 * drawing a group inside a group still work there.
 */
export function FrameNodeComponent({ id, data, selected }: NodeProps) {
  const frame = (data as CanvasNodeData).coreNode as Frame;
  const memberCount = (data as CanvasNodeData).memberCount ?? 0;
  const updateConversationFrame = useConversationStore((s) => s.updateFrame);
  const host = useContext(FrameHostContext);
  const updateFrame = host?.update ?? updateConversationFrame;
  const noun = host?.noun ?? "node";
  const readOnly = useContext(ReadOnlyContext);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(frame?.title ?? "");

  const commit = () => {
    setEditing(false);
    const title = draft.trim() || "Group";
    if (title !== frame.title) updateFrame(id, { title });
  };

  return (
    <div
      className="fw-frame relative h-full w-full rounded-lg"
      style={{
        border: `2px ${selected ? "solid" : "dashed"} ${frameRgb(frame, 400, selected ? 0.9 : 0.55)}`,
        background: frameRgb(frame, 500, 0.07),
        boxShadow: selected ? `0 0 0 3px ${frameRgb(frame, 400, 0.18)}` : undefined,
      }}
    >
      <NodeResizer
        isVisible={selected && !readOnly}
        minWidth={FRAME_MIN.width}
        minHeight={FRAME_MIN.height}
        color={frameRgb(frame, 400)}
        handleClassName="fw-frame-resize"
        lineClassName="fw-frame-resize"
        onResizeEnd={(_, p) =>
          updateFrame(id, {
            position: { x: Math.round(p.x), y: Math.round(p.y) },
            size: { width: Math.round(p.width), height: Math.round(p.height) },
          })
        }
      />
      <div
        className="fw-frame-handle flex h-7 max-w-full items-center gap-1.5 rounded-t-md px-2 text-xs font-semibold"
        style={{ background: frameRgb(frame, 500, selected ? 0.22 : 0.14), color: frameRgb(frame, 300) }}
        title={readOnly ? undefined : `Drag to move the group and its ${noun}s. Double-click to rename.`}
        onDoubleClick={(e) => {
          e.stopPropagation();
          if (readOnly) return;
          setDraft(frame.title);
          setEditing(true);
        }}
      >
        <BoxSelect size={12} className="shrink-0" />
        {editing ? (
          <input
            autoFocus
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === "Enter") commit();
              if (e.key === "Escape") setEditing(false);
            }}
            className="nodrag min-w-0 flex-1 rounded border border-fw-border bg-fw-bg px-1 py-0.5 text-xs font-normal text-fw-text focus:outline-none"
          />
        ) : (
          <span className="truncate">{frame?.title || "Group"}</span>
        )}
        {!editing && (
          <span className="ml-auto shrink-0 text-[10px] font-normal opacity-70">
            {memberCount} {noun}{memberCount === 1 ? "" : "s"}
          </span>
        )}
      </div>
    </div>
  );
}
