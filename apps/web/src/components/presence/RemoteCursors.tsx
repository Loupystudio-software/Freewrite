import React from "react";
import type { Collaborator } from "../../features/collaboration/collaborationManager";
import type { RemoteRipple } from "../../features/presence/presence";
import { useSettingsStore } from "../../stores/settingsStore";

/** Shared color for every remote cursor in "single" display mode. */
const SINGLE_COLOR = "#94a3b8";

interface Props {
  /** Collaborators in this workspace; only those with a cursor here are drawn. */
  collaborators: Collaborator[];
  workspace: string;
  ripples: RemoteRipple[];
  /** Current zoom, so cursors keep the same on-screen size at any zoom. */
  zoom: number;
}

/**
 * Remote pointers and click ripples, positioned in the workspace's own
 * coordinates. Render it inside the zoomed/panned layer of a workspace.
 * Positions glide between updates (CSS transition), which smooths the
 * deliberately low update rate.
 */
export function RemoteCursors({ collaborators, workspace, ripples, zoom }: Props) {
  const { showCursors, cursorLabels, cursorColorMode, actionEffects } = useSettingsStore();
  const scale = 1 / (zoom || 1);

  return (
    <div className="pointer-events-none" aria-hidden>
      {actionEffects &&
        ripples.map((r) => (
          <span
            key={r.key}
            className="fw-remote-ripple"
            style={{
              left: r.x,
              top: r.y,
              color: cursorColorMode === "single" ? SINGLE_COLOR : r.color,
              transform: `scale(${scale})`,
            }}
          />
        ))}
      {showCursors &&
        collaborators.map((c) => {
          if (!c.cursor || c.cursor.workspace !== workspace) return null;
          const color = cursorColorMode === "single" ? SINGLE_COLOR : c.color;
          return (
            <div
              key={c.clientId}
              className="fw-remote-cursor"
              style={{
                transform: `translate(${c.cursor.x}px, ${c.cursor.y}px) scale(${scale})`,
              }}
            >
              <svg width="18" height="20" viewBox="0 0 18 20" className="drop-shadow">
                <path
                  d="M2 1.5 L2 16.5 L6.2 12.6 L9 18.5 L11.6 17.3 L8.9 11.5 L14.8 11.5 Z"
                  fill={color}
                  stroke="white"
                  strokeWidth="1.3"
                  strokeLinejoin="round"
                />
              </svg>
              {cursorLabels && (
                <span
                  className="absolute left-3.5 top-4 whitespace-nowrap px-1.5 py-0.5 rounded text-[10px] font-semibold text-white shadow"
                  style={{ backgroundColor: color }}
                >
                  {c.name}
                </span>
              )}
            </div>
          );
        })}
    </div>
  );
}
