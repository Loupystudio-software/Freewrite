import React, { useEffect, useRef } from "react";
import { AlertTriangle } from "lucide-react";
import { useFeedbackStore } from "../../stores/feedbackStore";

/** Renders the pending confirmAction() / chooseAction() request, if any. */
export function ConfirmDialog() {
  const request = useFeedbackStore((s) => s.confirm);
  const confirmRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!request) return;
    confirmRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        request.resolve("cancel");
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [request]);

  if (!request) return null;

  return (
    <div
      className="fw-modal-backdrop fixed inset-0 z-[70] flex items-center justify-center bg-black/65 backdrop-blur-sm p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) request.resolve("cancel");
      }}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="fw-confirm-title"
        className="fw-modal-panel w-full max-w-sm bg-fw-panel border border-fw-border rounded-lg shadow-2xl p-4 text-xs text-fw-text"
      >
        <div className="flex items-start gap-3">
          {(request.danger || request.alternateDanger) && (
            <div className="w-8 h-8 rounded-full bg-fw-error/15 text-fw-error flex items-center justify-center shrink-0">
              <AlertTriangle size={15} />
            </div>
          )}
          <div className="flex-1">
            <h2 id="fw-confirm-title" className="text-sm font-semibold mb-1">
              {request.title}
            </h2>
            <p className="text-fw-muted leading-relaxed break-words">{request.message}</p>
          </div>
        </div>
        <div className="flex justify-end gap-2 mt-4">
          <button
            onClick={() => request.resolve("cancel")}
            className="px-3 py-1.5 rounded border border-fw-border text-fw-muted hover:text-fw-text hover:border-fw-text transition-colors"
          >
            Cancel
          </button>
          {request.alternateLabel && (
            <button
              onClick={() => request.resolve("alternate")}
              className={`px-3 py-1.5 rounded font-medium transition-colors ${
                request.alternateDanger
                  ? "border border-red-600/70 text-red-400 hover:bg-red-600 hover:text-white"
                  : "border border-fw-border text-fw-text hover:border-fw-text"
              }`}
            >
              {request.alternateLabel}
            </button>
          )}
          <button
            ref={confirmRef}
            onClick={() => request.resolve("confirm")}
            className={`px-3 py-1.5 rounded text-white font-medium transition-colors ${
              request.danger
                ? "bg-red-600 hover:bg-red-500"
                : "bg-fw-accent hover:bg-fw-accent-hover"
            }`}
          >
            {request.confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
