import React, { useEffect, useRef, useState } from "react";
import { Eraser, Eye, EyeOff, Highlighter, Pencil } from "lucide-react";
import type { DrawMode } from "./DrawLayer";
import type { DrawStyle } from "../../features/drawing/drawing";
import { inkColor } from "../../features/drawing/strokePath";
import { ColorSwatches, SizePicker } from "./StylePanel";
import { playUiSound } from "../../features/audio/uiSounds";
import type { ToolItem } from "../../features/toolbar/editorToolbar";

/** Pen, highlighter and eraser: same ids, keys and icons on the dialogue canvas and moodboards (#165). */
export const PEN_TOOLS: { id: string; mode: DrawMode; label: string; key: string; icon: React.ReactNode }[] = [
  { id: "pen", mode: "draw", label: "Pen", key: "D", icon: <Pencil size={14} /> },
  { id: "highlighter", mode: "highlight", label: "Highlighter", key: "Shift+D", icon: <Highlighter size={14} /> },
  { id: "eraser", mode: "eraser", label: "Eraser", key: "E", icon: <Eraser size={14} /> },
];

/** The pen color and size, a swatch that opens a small panel under it. */
export function PenStyleButton({ style, onStyle }: { style: DrawStyle; onStyle: (patch: Partial<DrawStyle>) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("pointerdown", close, true);
    return () => window.removeEventListener("pointerdown", close, true);
  }, [open]);
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        title="Pen color and size"
        aria-label="Pen color and size"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="h-7 w-7 rounded flex items-center justify-center transition-colors text-fw-text hover:bg-fw-bg"
      >
        <span className="block h-4 w-4 rounded-full border border-black/20" style={{ background: inkColor(style.color) }} />
      </button>
      {open && (
        <div className="fw-pop-in absolute top-full left-0 mt-2 w-44 rounded-lg border border-fw-border bg-fw-panel p-2 shadow-xl space-y-2">
          <ColorSwatches value={style.color} onChange={(color) => onStyle({ color })} />
          <SizePicker value={style.size} onChange={(size) => onStyle({ size })} />
        </div>
      )}
    </div>
  );
}

/**
 * The pen on a dialogue canvas (#15), as tools of the shared menu: pen,
 * highlighter and eraser, the pen's color and size, and a switch to hide the
 * background moodboard.
 */
export function penToolItems({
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
}): ToolItem[] {
  const items: ToolItem[] = [];
  if (canDraw) {
    for (const m of tempPen ? PEN_TOOLS.slice(0, 1) : PEN_TOOLS) {
      items.push({
        id: m.id,
        label: m.label,
        shortcut: m.key,
        title: tempPen
          ? `Temporary pen (${m.key}): others see it on "${boardTitle}" for a short while, it is never saved`
          : `${m.label} (${m.key})${boardTitle ? `: draws on "${boardTitle}"` : ": draws on a new background moodboard"}`,
        icon: m.icon,
        variant: "tool",
        pressed: mode === m.mode,
        className: tempPen ? "fw-temp-pen" : undefined,
        onClick: () => {
          playUiSound("select");
          onMode(mode === m.mode ? null : m.mode);
        },
      });
    }
    items.push({
      id: "pen-style",
      label: "Pen color and size",
      sig: `${style.color}|${style.size}`,
      render: () => <PenStyleButton style={style} onStyle={onStyle} />,
    });
  }
  if (boardTitle) {
    items.push({
      id: "board-visible",
      label: hidden ? "Show background" : "Hide background",
      title: hidden ? `Show the background moodboard "${boardTitle}"` : `Hide the background moodboard "${boardTitle}"`,
      icon: hidden ? <EyeOff size={14} /> : <Eye size={14} />,
      iconKey: hidden ? "off" : "on",
      variant: "tool",
      onClick: () => {
        playUiSound("click");
        onToggleHidden();
      },
    });
  }
  return items;
}
