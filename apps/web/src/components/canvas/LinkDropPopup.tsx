import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link2 } from "lucide-react";
import type { Conversation, Entry } from "@freewrite/core";
import { NewLinkForm, entryLabel } from "../inspector/NodeInspector";

/**
 * "Link to…" form at the point where a link was dropped with Ctrl held: picks
 * an existing entry, here or in another conversation, instead of creating one.
 */
export function LinkDropPopup({
  x,
  y,
  source,
  conversation,
  position,
  onClose,
}: {
  /** Drop point on screen. */
  x: number;
  y: number;
  source: Entry;
  conversation: Conversation;
  /** Canvas position for the node of a link into another conversation. */
  position: { x: number; y: number };
  /** Called with the new link's id, or nothing when cancelled. */
  onClose: (linkId?: string) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState({ left: x, top: y });

  // Keep the whole form on screen, and put the keyboard in it.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setAt({
      left: Math.max(8, Math.min(x, window.innerWidth - el.offsetWidth - 8)),
      top: Math.max(8, Math.min(y, window.innerHeight - el.offsetHeight - 8)),
    });
    el.querySelector<HTMLElement>("button")?.focus();
  }, [x, y]);

  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement;
      // The conversation menu opens outside the form.
      if (ref.current?.contains(target) || target.closest?.('[role="menu"]')) return;
      close.current();
    };
    document.addEventListener("pointerdown", onDown, true);
    return () => document.removeEventListener("pointerdown", onDown, true);
  }, []);

  return createPortal(
    <div
      ref={ref}
      role="dialog"
      aria-label="Link to"
      className="fw-pop-in fixed z-50 w-64 rounded border border-fw-border bg-fw-panel p-2 text-xs text-fw-text shadow-xl"
      style={at}
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        // Canvas shortcuts (Delete, N, D...) stay quiet while picking.
        e.stopPropagation();
        if (e.key === "Escape" && !e.defaultPrevented) onClose();
      }}
    >
      <div className="mb-2 flex items-center gap-1.5">
        <Link2 size={12} className="shrink-0 text-fw-accent" />
        <span className="shrink-0 font-semibold">Link to…</span>
        <span className="truncate text-[10px] text-fw-muted">
          from {source.kind === "start" ? "START" : entryLabel(source)}
        </span>
      </div>
      <NewLinkForm node={source} conversation={conversation} position={position} onDone={onClose} bare />
    </div>,
    document.body
  );
}
