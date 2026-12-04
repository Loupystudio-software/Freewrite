import React, { useMemo } from "react";
import type { Collaborator } from "../../features/collaboration/collaborationManager";
import { useCursorFx, type CursorFx, type RemoteRipple } from "../../features/presence/presence";
import { useSettingsStore } from "../../stores/settingsStore";
import { DEFAULT_SKIN, getSkin, nextSkinUid, safeColor } from "../../features/cursors/cursorSkins";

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
  const fx = useCursorFx();
  const scale = 1 / (zoom || 1);

  return (
    <div className="pointer-events-none" aria-hidden>
      {actionEffects &&
        ripples.map((r) => (
          <span
            key={r.key}
            className={`fw-remote-ripple fw-ripple-${r.kind}`}
            style={{
              left: r.x,
              top: r.y,
              color: cursorColorMode === "single" ? SINGLE_COLOR : safeColor(r.color),
              transform: `scale(${scale})`,
            }}
          />
        ))}
      {showCursors &&
        collaborators.map((c) => {
          if (!c.cursor || c.cursor.workspace !== workspace) return null;
          return (
            <RemoteCursor
              key={c.clientId}
              c={c}
              fx={fx.get(c.clientId)}
              scale={scale}
              color={cursorColorMode === "single" ? SINGLE_COLOR : safeColor(c.color)}
              label={cursorLabels}
              effects={actionEffects}
            />
          );
        })}
    </div>
  );
}

function RemoteCursor({
  c,
  fx,
  scale,
  color,
  label,
  effects,
}: {
  c: Collaborator;
  fx: CursorFx | undefined;
  scale: number;
  color: string;
  label: boolean;
  effects: boolean;
}) {
  const { showSkins, cursorAnimations, streakEffect } = useSettingsStore();
  const skin = showSkins ? getSkin(c.skin) : DEFAULT_SKIN;
  const uid = useMemo(nextSkinUid, []);
  const svg = useMemo(() => skin.svg(color, uid), [skin, color, uid]);
  const classes = [
    "fw-skin",
    cursorAnimations && skin.animation,
    effects && c.dragging && "fw-cursor-dragging",
    effects && fx?.shaking && "fw-cursor-shake",
    streakEffect && c.streak && "fw-cursor-streak",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div
      className="fw-remote-cursor"
      style={{
        transform: `translate(${c.cursor!.x}px, ${c.cursor!.y}px) scale(${scale})`,
        ["--fw-cursor-color" as string]: color,
      }}
      data-skin={skin.id}
    >
      <span
        className={classes}
        style={{ marginLeft: -skin.hotspot.x, marginTop: -skin.hotspot.y }}
        dangerouslySetInnerHTML={{ __html: svg }}
      />
      {(label || (effects && (fx?.typing || fx?.scrolling))) && (
        <span
          className="absolute left-3.5 top-4 flex items-center gap-1 whitespace-nowrap px-1.5 py-0.5 rounded text-[10px] font-semibold text-white shadow"
          style={{ backgroundColor: color }}
        >
          {label && c.name}
          {effects && fx?.typing && <span className="fw-typing-dots" aria-label="typing" />}
          {effects && fx?.scrolling && !fx?.typing && <span aria-label="scrolling">↕</span>}
        </span>
      )}
    </div>
  );
}
