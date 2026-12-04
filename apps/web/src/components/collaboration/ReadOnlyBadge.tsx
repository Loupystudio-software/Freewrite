import { Eye, Lock } from "lucide-react";

/**
 * Small notice at the top of a file view the local user can't change: either
 * the file is locked, or their role is read-only.
 */
export function ReadOnlyBadge({ locked, className = "" }: { locked: boolean; className?: string }) {
  return (
    <div
      className={`fw-pop-in absolute top-2 left-1/2 -translate-x-1/2 z-10 flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-fw-border bg-fw-panel/95 text-[11px] text-fw-muted shadow pointer-events-none select-none ${className}`}
      role="status"
    >
      {locked ? <Lock size={11} className="text-amber-400" /> : <Eye size={11} />}
      <span>{locked ? "Locked: only managers and the host can edit" : "Read-only: you can view but not edit"}</span>
    </div>
  );
}
