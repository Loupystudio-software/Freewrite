import React, { useState } from "react";
import { Eraser, Eye, EyeOff, Highlighter, Pencil } from "lucide-react";
import type { DrawMode } from "./DrawLayer";
import type { DrawStyle } from "../../features/drawing/drawing";
import { inkColor } from "../../features/drawing/strokePath";
import { ColorSwatches, SizePicker } from "./StylePanel";
import { playUiSound } from "../../features/audio/uiSounds";

const MODES: { mode: DrawMode; label: string; key: string; icon: React.ReactNode }[] = [
  { mode: "draw", label: "Pen", key: "D", icon: <Pencil size={14} /> },
  { mode: "highlight", label: "Highlighter", key: "Shift+D", icon: <Highlighter size={14} /> },
  { mode: "eraser", label: "Eraser", key: "E", icon: <Eraser size={14} /> },
];

/**
 * The pen on a dialogue canvas (#15): pen, highlighter and eraser, the pen's
 * color and size, and a switch to hide the background moodboard.
 */
export function PenToolbar({
  mode,
  onMode,
  style,
  onStyle,
  boardTitle,
  hidden,
  onToggleHidden,
  canDraw,
  tempPen = false,
}: {
  mode: DrawMode | null;
  onMode: (m: DrawMode | null) => void;
  style: DrawStyle;
  onStyle: (patch: Partial<DrawStyle>) => void;
  boardTitle: string | null;
  hidden: boolean;
  onToggleHidden: () => void;
  canDraw: boolean;
  /** Read-only collaborator: one temporary pen, strokes fade and are never saved. */
  tempPen?: boolean;
}) {
  const [styleOpen, setStyleOpen] = useState(false);
  const btn = (on: boolean) =>
    `h-7 w-7 rounded flex items-center justify-center transition-colors ${
      on ? "bg-fw-accent text-white shadow-inner" : "text-fw-text hover:bg-fw-bg"
    }`;
  return (
    <div className="fw-draw-ignore fw-pop-in relative flex items-center gap-0.5 rounded border border-fw-border bg-fw-panel/90 backdrop-blur p-1 shadow-lg">
      {canDraw &&
        (tempPen ? MODES.slice(0, 1) : MODES).map((m) => (
          <button
            key={m.mode}
            type="button"
            aria-pressed={mode === m.mode}
            title={
              tempPen
                ? `Temporary pen (${m.key}): others see it on "${boardTitle}" for a short while, it is never saved`
                : `${m.label} (${m.key})${boardTitle ? `: draws on "${boardTitle}"` : ": draws on a new background moodboard"}`
            }
            onClick={() => {
              playUiSound("select");
              onMode(mode === m.mode ? null : m.mode);
            }}
            className={`${btn(mode === m.mode)}${tempPen ? " fw-temp-pen" : ""}`}
          >
            {m.icon}
          </button>
        ))}
      {canDraw && (
        <div className="relative">
          <button
            type="button"
            title="Pen color and size"
            aria-expanded={styleOpen}
            onClick={() => setStyleOpen((o) => !o)}
            className={btn(false)}
          >
            <span className="block h-4 w-4 rounded-full border border-black/20" style={{ background: inkColor(style.color) }} />
          </button>
          {styleOpen && (
            <div className="fw-pop-in absolute top-full left-0 mt-2 w-44 rounded-lg border border-fw-border bg-fw-panel p-2 shadow-xl space-y-2">
              <ColorSwatches value={style.color} onChange={(color) => onStyle({ color })} />
              <SizePicker value={style.size} onChange={(size) => onStyle({ size })} />
            </div>
          )}
        </div>
      )}
      {boardTitle && (
        <>
          {canDraw && <div className="w-px self-stretch bg-fw-border mx-0.5" />}
          <button
            type="button"
            title={hidden ? `Show the background moodboard "${boardTitle}"` : `Hide the background moodboard "${boardTitle}"`}
            onClick={() => {
              playUiSound("click");
              onToggleHidden();
            }}
            className={btn(false)}
          >
            {hidden ? <EyeOff size={14} /> : <Eye size={14} />}
          </button>
        </>
      )}
    </div>
  );
}
