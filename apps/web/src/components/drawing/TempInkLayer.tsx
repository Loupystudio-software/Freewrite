import React from "react";
import { useViewport } from "@xyflow/react";
import { useTempInk } from "../../features/drawing/tempInk";
import { inkColor, strokePathData } from "../../features/drawing/strokePath";

/**
 * Temporary pen strokes on a board (read-only collaborators), fading out over
 * the room's lifetime. Goes inside <ReactFlow>; never takes the pointer.
 */
export function TempInkLayer({ boardId, zIndex }: { boardId: string | null | undefined; zIndex: number }) {
  const strokes = useTempInk(boardId);
  const { x, y, zoom } = useViewport();
  if (!strokes.length) return null;
  return (
    <svg
      className="fw-temp-ink"
      aria-hidden="true"
      style={{ position: "absolute", inset: 0, width: "100%", height: "100%", pointerEvents: "none", zIndex, overflow: "visible" }}
    >
      <g transform={`translate(${x} ${y}) scale(${zoom})`}>
        {strokes.map((s) => {
          // Full strength for most of its life, then a fade over the last 40%.
          const left = 1 - s.age / s.lifetime;
          const opacity = Math.max(0, Math.min(1, left / 0.4));
          return (
            <path
              key={s.id}
              d={strokePathData(s.points, s.size)}
              fill={inkColor(s.color)}
              style={{ opacity, transition: "opacity 1s linear" }}
            />
          );
        })}
      </g>
    </svg>
  );
}
