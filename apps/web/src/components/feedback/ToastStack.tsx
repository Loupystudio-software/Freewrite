import React from "react";
import { CheckCircle2, AlertTriangle, Info, UserPlus, UserMinus, X } from "lucide-react";
import { useFeedbackStore, type ToastKind } from "../../stores/feedbackStore";

const STYLE: Record<ToastKind, { icon: React.ReactNode; accent: string }> = {
  info: { icon: <Info size={14} />, accent: "text-fw-accent border-l-fw-accent" },
  success: { icon: <CheckCircle2 size={14} />, accent: "text-fw-success border-l-fw-success" },
  warning: { icon: <AlertTriangle size={14} />, accent: "text-fw-warning border-l-fw-warning" },
  error: { icon: <AlertTriangle size={14} />, accent: "text-fw-error border-l-fw-error" },
  join: { icon: <UserPlus size={14} />, accent: "text-sky-400 border-l-sky-400" },
  leave: { icon: <UserMinus size={14} />, accent: "text-fw-muted border-l-fw-muted" },
};

/** Stack of notifications above the bottom bar, newest at the bottom. */
export function ToastStack() {
  const toasts = useFeedbackStore((s) => s.toasts);
  const dismiss = useFeedbackStore((s) => s.dismissToast);

  return (
    <div
      className="fixed right-4 bottom-10 z-[60] flex flex-col items-end gap-2 pointer-events-none"
      role="status"
      aria-live="polite"
    >
      {toasts.map((t) => {
        const style = STYLE[t.kind];
        return (
          <div
            key={t.id}
            className={`fw-toast ${t.leaving ? "fw-toast-leave" : ""} pointer-events-auto flex items-start gap-2 min-w-[220px] max-w-sm pl-3 pr-2 py-2 rounded border border-fw-border border-l-2 bg-fw-panel/95 backdrop-blur-sm shadow-xl text-xs text-fw-text ${style.accent}`}
          >
            <span className="mt-0.5 shrink-0">{style.icon}</span>
            <span className="flex-1 text-fw-text leading-relaxed break-words">{t.message}</span>
            <button
              onClick={() => dismiss(t.id)}
              data-sound="off"
              className="p-0.5 text-fw-muted hover:text-fw-text transition-colors shrink-0"
              title="Dismiss"
            >
              <X size={12} />
            </button>
          </div>
        );
      })}
    </div>
  );
}
