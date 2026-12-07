import React from "react";
import { MOODBOARD_COLORS } from "@freewrite/core";
import { PEN_SIZES } from "../../features/drawing/drawing";
import { inkColor } from "../../features/drawing/strokePath";
import { playUiSound } from "../../features/audio/uiSounds";

const COLOR_LABELS: Record<string, string> = {
  black: "Ink (follows the theme)",
  grey: "Grey",
  white: "White",
  red: "Red",
  orange: "Orange",
  yellow: "Yellow",
  green: "Green",
  "light-green": "Light green",
  blue: "Blue",
  "light-blue": "Light blue",
  violet: "Violet",
  "light-violet": "Light violet",
};

/** The 12 shared colors as round swatches, tldraw style. */
export function ColorSwatches({
  value,
  onChange,
  columns = 4,
}: {
  value: string | null;
  onChange: (color: string) => void;
  columns?: number;
}) {
  return (
    <div className="grid gap-1" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
      {Object.keys(MOODBOARD_COLORS).map((name) => (
        <button
          key={name}
          type="button"
          title={COLOR_LABELS[name] ?? name}
          aria-label={COLOR_LABELS[name] ?? name}
          aria-pressed={value === name}
          onClick={() => {
            playUiSound("click");
            onChange(name);
          }}
          className={`fw-swatch h-7 w-7 rounded-md flex items-center justify-center transition-colors hover:bg-fw-bg ${
            value === name ? "bg-fw-bg ring-1 ring-fw-accent" : ""
          }`}
        >
          <span className="block h-4 w-4 rounded-full border border-black/20" style={{ background: inkColor(name) }} />
        </button>
      ))}
    </div>
  );
}

/** S / M / L / XL pen sizes. */
export function SizePicker({ value, onChange }: { value: number; onChange: (size: number) => void }) {
  return (
    <div className="flex gap-1">
      {PEN_SIZES.map((s) => (
        <button
          key={s.label}
          type="button"
          aria-pressed={value === s.size}
          title={`Size ${s.label}`}
          onClick={() => {
            playUiSound("click");
            onChange(s.size);
          }}
          className={`flex-1 h-7 rounded-md text-[11px] font-semibold transition-colors ${
            value === s.size ? "bg-fw-accent/20 text-fw-accent" : "text-fw-muted hover:bg-fw-bg hover:text-fw-text"
          }`}
        >
          {s.label}
        </button>
      ))}
    </div>
  );
}
