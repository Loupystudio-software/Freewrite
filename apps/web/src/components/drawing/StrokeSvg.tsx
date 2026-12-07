import React, { memo, useMemo } from "react";
import type { MoodboardStroke } from "@freewrite/core";
import { strokeBounds, HIGHLIGHT_SCALE, type Bounds } from "../../features/drawing/drawing";
import { inkColor, strokePathData } from "../../features/drawing/strokePath";
import { useDrawingFx } from "../../features/drawing/drawingFx";

export function strokeBox(stroke: Pick<MoodboardStroke, "points" | "size" | "highlight">): Bounds {
  return strokeBounds(stroke.points, stroke.highlight ? stroke.size * HIGHLIGHT_SCALE : stroke.size);
}

/**
 * A stroke as an SVG sized to its own box, for a parent placed at the box's
 * corner (a moodboard node, or an absolutely positioned wrapper).
 */
export const StrokeSvg = memo(function StrokeSvg({
  stroke,
  box,
  selected = false,
}: {
  stroke: MoodboardStroke;
  box?: Bounds;
  selected?: boolean;
}) {
  const b = box ?? strokeBox(stroke);
  const d = useMemo(
    () => strokePathData(stroke.points, stroke.size, { highlight: stroke.highlight }),
    [stroke.points, stroke.size, stroke.highlight]
  );
  const hovered = useDrawingFx((s) => s.hovered === stroke.id);
  const fading = useDrawingFx((s) => s.fading.has(stroke.id));
  const color = inkColor(stroke.color);
  return (
    <svg
      width={b.width}
      height={b.height}
      className={`fw-stroke${fading ? " fw-stroke-fading" : ""}${hovered ? " fw-stroke-hovered" : ""}`}
      style={{ overflow: "visible", display: "block" }}
    >
      <path
        d={d}
        transform={`translate(${-b.x} ${-b.y})`}
        fill={color}
        opacity={stroke.highlight ? 0.4 : 1}
      />
      {(selected || hovered) && (
        <rect
          x={0.5}
          y={0.5}
          width={Math.max(0, b.width - 1)}
          height={Math.max(0, b.height - 1)}
          fill="none"
          rx={3}
          className="fw-stroke-outline"
          vectorEffect="non-scaling-stroke"
        />
      )}
    </svg>
  );
});

/** A stroke placed at its own canvas position (for layers without nodes). */
export function PlacedStroke({ stroke }: { stroke: MoodboardStroke }) {
  const box = strokeBox(stroke);
  return (
    <div style={{ position: "absolute", left: box.x, top: box.y, zIndex: stroke.z }}>
      <StrokeSvg stroke={stroke} box={box} />
    </div>
  );
}
