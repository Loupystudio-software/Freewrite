import React, { useEffect, useMemo, useRef, useState } from "react";
import { useReactFlow, useViewport } from "@xyflow/react";
import type { MoodboardStroke } from "@freewrite/core";
import { appendPoint, compactPoints, strokeAt, type DrawStyle, type StrokePoint } from "../../features/drawing/drawing";
import { inkColor, strokePathData } from "../../features/drawing/strokePath";
import { useDrawingFx } from "../../features/drawing/drawingFx";
import { DRAW_TICK_MS, playUiSound } from "../../features/audio/uiSounds";
import { reportDrawing } from "../../features/presence/presence";
import { useSettingsStore } from "../../stores/settingsStore";

export type DrawMode = "draw" | "highlight" | "eraser";

export interface NewStroke {
  points: StrokePoint[];
  color: string;
  size: number;
  highlight: boolean;
}

interface Props {
  /** The element that receives pointer input: the canvas wrapper. */
  target: React.RefObject<HTMLElement>;
  /** null = not drawing; the layer only tracks hover for Delete. */
  mode: DrawMode | null;
  style: DrawStyle;
  /** Strokes that can be erased or hovered, in paint order. */
  strokes: MoodboardStroke[];
  onCommit: (stroke: NewStroke) => void;
  onErase: (ids: string[]) => void;
  /** Hover + Delete erases a stroke even outside the pen tools (issue #15). */
  hoverDelete?: boolean;
}

/** Whether a keyboard event is meant for a text field rather than the canvas. */
function typingInField(e: KeyboardEvent): boolean {
  const t = e.target as HTMLElement | null;
  return !!t && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName));
}

/**
 * Freehand input shared by moodboards and dialogue canvases. Lives inside a
 * React Flow canvas: it takes the primary button away from the canvas while a
 * pen tool is on (middle button and wheel still pan and zoom), draws the
 * stroke in progress, and erases what the eraser passes over.
 */
export function DrawLayer({ target, mode, style, strokes, onCommit, onErase, hoverDelete = true }: Props) {
  const { screenToFlowPosition } = useReactFlow();
  const { x, y, zoom } = useViewport();
  const [live, setLive] = useState<StrokePoint[] | null>(null);
  const setHovered = useDrawingFx((s) => s.setHovered);
  const setFading = useDrawingFx((s) => s.setFading);

  // Latest values for the native listeners below.
  const ref = useRef({ mode, style, strokes, zoom, onCommit, onErase, hoverDelete });
  ref.current = { mode, style, strokes, zoom, onCommit, onErase, hoverDelete };

  useEffect(() => {
    const el = target.current;
    if (!el) return;
    let points: StrokePoint[] | null = null;
    let erasing: Set<string> | null = null;
    let hovered: string | null = null;
    let lastPointer: { x: number; y: number } | null = null;

    const toFlow = (e: PointerEvent): StrokePoint => {
      const p = screenToFlowPosition({ x: e.clientX, y: e.clientY });
      // Mouse and touch report 0.5 or 0 while pressed: treat both as "no pressure".
      const pressure = e.pointerType === "pen" && e.pressure > 0 ? e.pressure : 0.5;
      return [p.x, p.y, pressure];
    };
    const tolerance = () => 6 / ref.current.zoom;

    const eraseAt = (p: StrokePoint) => {
      const hit = strokeAt(ref.current.strokes.filter((s) => !erasing!.has(s.id)), p[0], p[1], tolerance());
      if (!hit) return;
      erasing!.add(hit.id);
      setFading(new Set(erasing!));
      playUiSound("delete");
    };

    // Pencil sound while the stroke moves (Drag, scroll and menus setting), throttled.
    let lastScratch = 0;
    let scratchFrom: StrokePoint | null = null;
    const scratch = (p: StrokePoint) => {
      const now = performance.now();
      if (now - lastScratch < DRAW_TICK_MS) return;
      // Only when the pen really moved, not while it rests pressed.
      if (scratchFrom && Math.hypot(p[0] - scratchFrom[0], p[1] - scratchFrom[1]) * ref.current.zoom < 3) return;
      lastScratch = now;
      scratchFrom = p;
      if (useSettingsStore.getState().motionSounds) playUiSound("draw");
    };

    const onDown = (e: PointerEvent) => {
      const m = ref.current.mode;
      if (!m || e.button !== 0) return;
      const t = e.target as HTMLElement | null;
      // Panels, toolbars and popovers keep working.
      if (t?.closest(".react-flow__panel, .fw-draw-ignore")) return;
      e.stopPropagation();
      e.preventDefault();
      el.setPointerCapture?.(e.pointerId);
      const p = toFlow(e);
      if (m === "eraser") {
        erasing = new Set();
        eraseAt(p);
      } else {
        points = [p];
        setLive(points);
      }
      window.addEventListener("pointermove", onDrag);
      window.addEventListener("pointerup", onUp);
      window.addEventListener("pointercancel", onUp);
    };

    const onDrag = (e: PointerEvent) => {
      const events = typeof e.getCoalescedEvents === "function" ? e.getCoalescedEvents() : [];
      for (const ev of events.length ? events : [e]) {
        const p = toFlow(ev);
        if (erasing) eraseAt(p);
        else if (points) points = appendPoint(points, p, 1.5 / ref.current.zoom);
      }
      if (points) {
        setLive(points);
        const last = points[points.length - 1];
        scratch(last);
        reportDrawing({ x: last[0], y: last[1] });
      }
    };

    const onUp = () => {
      window.removeEventListener("pointermove", onDrag);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      if (erasing) {
        if (erasing.size) ref.current.onErase([...erasing]);
        erasing = null;
        setFading(new Set());
      }
      if (points) {
        const { style: st, mode: m } = ref.current;
        ref.current.onCommit({
          points: compactPoints(points),
          color: st.color,
          size: st.size,
          highlight: m === "highlight",
        });
        points = null;
        setLive(null);
        playUiSound("drop");
      }
    };

    // Hover, so Delete can erase the stroke under the pointer.
    const onHover = (e: PointerEvent) => {
      lastPointer = { x: e.clientX, y: e.clientY };
      if (points || erasing || !(ref.current.mode || ref.current.hoverDelete)) return;
      const p = screenToFlowPosition(lastPointer);
      const hit = strokeAt(ref.current.strokes, p.x, p.y, tolerance());
      // Outside the pen tools, only strokes in the open (not under a node) count.
      const onNode = !ref.current.mode && (e.target as HTMLElement | null)?.closest(".react-flow__node:not(.fw-stroke-node)");
      const id = hit && !onNode ? hit.id : null;
      if (id !== hovered) {
        hovered = id;
        setHovered(id);
      }
    };
    const onLeave = () => {
      lastPointer = null;
      hovered = null;
      setHovered(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (!hovered || (e.key !== "Delete" && e.key !== "Backspace") || typingInField(e)) return;
      e.preventDefault();
      e.stopPropagation();
      ref.current.onErase([hovered]);
      playUiSound("delete");
      hovered = null;
      setHovered(null);
    };

    el.addEventListener("pointerdown", onDown, true);
    el.addEventListener("pointermove", onHover);
    el.addEventListener("pointerleave", onLeave);
    window.addEventListener("keydown", onKey, true);
    return () => {
      el.removeEventListener("pointerdown", onDown, true);
      el.removeEventListener("pointermove", onHover);
      el.removeEventListener("pointerleave", onLeave);
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("pointermove", onDrag);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      setHovered(null);
      setFading(new Set());
    };
  }, [target, screenToFlowPosition, setHovered, setFading]);

  // The pen cursor shows the pen's size and color.
  useEffect(() => {
    const el = target.current;
    if (!el) return;
    el.classList.toggle("fw-drawing", mode === "draw" || mode === "highlight");
    el.classList.toggle("fw-erasing", mode === "eraser");
    return () => el.classList.remove("fw-drawing", "fw-erasing");
  }, [target, mode]);

  const d = useMemo(
    () => (live ? strokePathData(live, style.size, { highlight: mode === "highlight", complete: false }) : ""),
    [live, style.size, mode]
  );
  if (!live) return null;
  return (
    <svg
      className="fw-draw-live"
      style={{ position: "absolute", inset: 0, width: "100%", height: "100%", pointerEvents: "none", zIndex: 6, overflow: "visible" }}
    >
      <g transform={`translate(${x} ${y}) scale(${zoom})`}>
        <path d={d} fill={inkColor(style.color)} opacity={mode === "highlight" ? 0.4 : 1} />
      </g>
    </svg>
  );
}
