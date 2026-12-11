import type React from "react";
import { useId, useLayoutEffect, useRef } from "react";
import { create } from "zustand";

/**
 * Shared tool menu of the center view (#165). Every editor (dialogue canvas,
 * moodboard, location map, document...) declares its tools as groups here
 * instead of laying out its own bar; one persistent EditorToolbar draws them
 * at the top center, the Dialogue editor's place, and animates between two
 * editors' tools: shared tools (same id) stay put, the others slide in or out.
 */

/** Hover/border tints of the "Add" buttons, the Dialogue editor's colors. */
export type ToolTone = "blue" | "purple" | "amber" | "yellow" | "pink" | "sky" | "rose" | "emerald" | "violet" | "teal";

export interface ToolItem {
  /** Stable across editors for a shared tool ("select", "pen", "snap"...), so it stays in place on a switch. */
  id: string;
  label: string;
  /** Tooltip; defaults to the label and shortcut. */
  title?: string;
  shortcut?: string;
  icon?: React.ReactNode;
  /** Changes whenever the icon does (the bar only redraws when the tools' description changes). */
  iconKey?: string;
  /** "tool": a square icon button for a mode (select, pen). "button": icon and name (add, toggles). */
  variant?: "tool" | "button";
  pressed?: boolean;
  disabled?: boolean;
  tone?: ToolTone;
  /** Extra classes on the button (e.g. fw-temp-pen). */
  className?: string;
  onClick?: () => void;
  /** Draws custom content (a color picker) in place of a button. */
  render?: () => React.ReactNode;
  /** Changes whenever render() would draw something different. */
  sig?: string;
}

/** Groups are always shown in this order, whichever editor declares them. */
export const GROUP_ORDER = ["view", "mode", "pointer", "add", "options", "draw"] as const;
export type ToolGroupId = (typeof GROUP_ORDER)[number];

export interface ToolGroup {
  id: ToolGroupId;
  /** Small caption before the group, like the Dialogue editor's "Add". */
  label?: string;
  items: ToolItem[];
}

export interface ToolbarSpec {
  owner: string;
  /** Distance from the top of the center view, in px (below a header or read-only badge). */
  top: number;
  /** Width of a side panel at the left of the view (layers, outline): the bar centers over the rest. */
  left: number;
  /** Docked at the right end of the editor's title bar (locations, documents) instead of floating at the top center. */
  docked: boolean;
  groups: ToolGroup[];
}

interface ToolbarState {
  spec: ToolbarSpec | null;
  sig: string;
}

export const useEditorToolbarStore = create<ToolbarState>(() => ({ spec: null, sig: "" }));

/** The newest item of each id, closures included: clicks always reach fresh handlers. */
const live = new Map<string, ToolItem>();

export function liveTool(id: string): ToolItem | undefined {
  return live.get(id);
}

function describe(top: number, groups: ToolGroup[]): string {
  return JSON.stringify([
    top,
    groups.map((g) => [
      g.id,
      g.label ?? "",
      g.items.map((t) => [t.id, t.label, t.title ?? "", t.shortcut ?? "", t.iconKey ?? "", t.variant ?? "", !!t.pressed, !!t.disabled, t.tone ?? "", t.className ?? "", !!t.render, t.sig ?? ""]),
    ]),
  ]);
}

/**
 * Puts this editor's tools in the shared bar while it is mounted. Call it on
 * every render with the current tools; the bar only redraws when something
 * visible changes. Pass null (or no groups) for an editor without tools.
 */
export function useEditorToolbar(groups: ToolGroup[] | null, place: { top?: number; left?: number; docked?: boolean } = {}): void {
  const docked = !!place.docked;
  const top = docked ? 4 : place.top ?? 12;
  const left = docked ? 0 : place.left ?? 0;
  const owner = useId();
  useLayoutEffect(() => {
    const kept = (groups ?? []).filter((g) => g.items.length > 0);
    for (const g of kept) for (const t of g.items) live.set(t.id, t);
    const sig = owner + left + (docked ? "d" : "") + describe(top, kept);
    const state = useEditorToolbarStore.getState();
    if (state.sig !== sig) useEditorToolbarStore.setState({ spec: { owner, top, left, docked, groups: kept }, sig });
  });
  const mounted = useRef(false);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      // Deferred: when one editor replaces another, the new one has claimed the
      // bar by then (and a StrictMode remount has set mounted again).
      queueMicrotask(() => {
        if (!mounted.current && useEditorToolbarStore.getState().spec?.owner === owner) {
          useEditorToolbarStore.setState({ spec: null, sig: "" });
        }
      });
    };
  }, [owner]);
}
