import React from "react";
import { AlertTriangle, Check } from "lucide-react";
import type { Translation } from "@freewrite/core";

/** Shown on a translation whose original has changed since it was written. */
export function OutdatedNotice({ translation, onKeep }: { translation: Translation; onKeep: () => void }) {
  return (
    <div className="mt-1 flex items-start gap-1.5 text-[10px] text-amber-400 leading-relaxed">
      <AlertTriangle size={11} className="shrink-0 mt-px" />
      <span className="min-w-0 flex-1 break-words">
        The original has changed. This was written for: <span className="text-fw-muted">{translation.source || "(no text)"}</span>
      </span>
      <button
        type="button"
        onClick={onKeep}
        title="Keep this translation for the new original"
        className="shrink-0 flex items-center gap-1 px-1.5 py-0.5 border border-fw-border rounded text-fw-text hover:bg-fw-panel transition-colors"
      >
        <Check size={10} /> Still right
      </button>
    </div>
  );
}
