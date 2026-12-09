import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Collaborator } from "../../features/collaboration/collaborationManager";
import { useCursorFx, type CursorFx, type RemoteRipple } from "../../features/presence/presence";
import { useSettingsStore, type CursorColorMode } from "../../stores/settingsStore";
import { ROLE_COLORS, ROLE_LABELS, roleOfCollaborator, useRoomInfo } from "../../features/collaboration/roles";
import type { RoomInfo } from "../../features/collaboration/collaborationManager";
import { DEFAULT_SKIN, getSkin, nextSkinUid, safeColor } from "../../features/cursors/cursorSkins";
import {
  TrailRenderer,
  isMotionReducedNow,
  resolveTrail,
  type TrailKind,
} from "../../features/cursors/cursorTrails";
import { useShallow } from "zustand/react/shallow";

/** Shared color for every remote cursor in "single" display mode. */
const SINGLE_COLOR = "#94a3b8";

/** A remote cursor's color in the chosen display mode. "By role" falls back to the person's color offline. */
function cursorColor(mode: CursorColorMode, room: RoomInfo | null, c: Collaborator | undefined, own: string): string {
  if (mode === "single") return SINGLE_COLOR;
  if (mode === "role" && c) {
    const role = roleOfCollaborator(room, c);
    if (role) return ROLE_COLORS[role];
  }
  return safeColor(own);
}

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
  const { showCursors, cursorLabels, cursorRoleTags, cursorColorMode, actionEffects, showTrails, showSkins } = useSettingsStore(
    useShallow((s) => ({ showCursors: s.showCursors, cursorLabels: s.cursorLabels, cursorRoleTags: s.cursorRoleTags, cursorColorMode: s.cursorColorMode, actionEffects: s.actionEffects, showTrails: s.showTrails, showSkins: s.showSkins }))
  );
  const fx = useCursorFx();
  const room = useRoomInfo();
  const colorOf = (c: Collaborator) => cursorColor(cursorColorMode, room, c, c.color);
  const roleTag = (c: Collaborator) => {
    if (!cursorRoleTags) return null;
    const role = roleOfCollaborator(room, c);
    return role ? ROLE_LABELS[role] : null;
  };
  const scale = 1 / (zoom || 1);
  /** Each drawn cursor's element, so the trail layer can follow it on screen. */
  const cursorEls = useRef(new Map<number, HTMLElement>());
  const trails = new Map<number, TrailTarget>();
  if (showCursors && showTrails) {
    for (const c of collaborators) {
      if (!c.cursor || c.cursor.workspace !== workspace) continue;
      const kind = resolveTrail(c.trail, showSkins ? c.skin : DEFAULT_SKIN.id);
      if (!kind) continue;
      trails.set(c.clientId, {
        kind,
        color: colorOf(c),
        at: `${c.cursor.x},${c.cursor.y}`,
      });
    }
  }

  return (
    <div className="pointer-events-none" aria-hidden>
      {trails.size > 0 && <RemoteTrails targets={trails} elements={cursorEls.current} />}
      {actionEffects &&
        ripples.map((r) => (
          <span
            key={r.key}
            className={`fw-remote-ripple fw-ripple-${r.kind}`}
            style={{
              left: r.x,
              top: r.y,
              color: cursorColor(
                cursorColorMode,
                room,
                collaborators.find((c) => c.clientId === r.clientId),
                r.color
              ),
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
              color={colorOf(c)}
              roleTag={roleTag(c)}
              label={cursorLabels}
              effects={actionEffects}
              elRef={(el) => {
                if (el) cursorEls.current.set(c.clientId, el);
                else cursorEls.current.delete(c.clientId);
              }}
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
  roleTag,
  effects,
  elRef,
}: {
  roleTag: string | null;
  elRef: (el: HTMLDivElement | null) => void;
  c: Collaborator;
  fx: CursorFx | undefined;
  scale: number;
  color: string;
  label: boolean;
  effects: boolean;
}) {
  const { showSkins, cursorAnimations, streakEffect } = useSettingsStore(
    useShallow((s) => ({ showSkins: s.showSkins, cursorAnimations: s.cursorAnimations, streakEffect: s.streakEffect }))
  );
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
      ref={elRef}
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
          {label && roleTag && <span className="font-normal opacity-80">· {roleTag}</span>}
          {effects && fx?.typing && <span className="fw-typing-dots" aria-label="typing" />}
          {effects && fx?.scrolling && !fx?.typing && <span aria-label="scrolling">↕</span>}
        </span>
      )}
    </div>
  );
}

interface TrailTarget {
  kind: TrailKind;
  color: string;
  /** The cursor's workspace position; a change means the person moved. */
  at: string;
}

/** How long after a cursor update its on-screen glide still counts as moving. */
const MOVE_WINDOW_MS = 320;

/**
 * Trails behind collaborators' cursors. The canvas sits over the whole
 * workspace view (the element with data-fw-trail-bounds, or the React Flow
 * pane) in screen pixels, outside the zoomed layer, so trails keep their size
 * at any zoom. It follows each cursor's rendered position, glide included, but
 * only leaves a trail while that person is actually moving: panning your own
 * view doesn't draw one.
 */
function RemoteTrails({
  targets,
  elements,
}: {
  targets: Map<number, TrailTarget>;
  elements: Map<number, HTMLElement>;
}) {
  const anchor = useRef<HTMLSpanElement>(null);
  const [host, setHost] = useState<HTMLElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const latest = useRef(targets);
  latest.current = targets;
  const moved = useRef(new Map<number, { at: string; t: number }>());

  useLayoutEffect(() => {
    setHost(anchor.current?.closest<HTMLElement>("[data-fw-trail-bounds], .react-flow") ?? null);
  }, []);

  // Note when each cursor's shared position changes.
  const now = performance.now();
  targets.forEach((t, id) => {
    const prev = moved.current.get(id);
    if (!prev || prev.at !== t.at) moved.current.set(id, { at: t.at, t: prev ? now : -Infinity });
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!host || !canvas) return;
    const renderer = new TrailRenderer(canvas);
    const fit = () => renderer.resize(host.clientWidth, host.clientHeight);
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(host);
    let frame = 0;
    const loop = () => {
      frame = requestAnimationFrame(loop);
      if (isMotionReducedNow()) return;
      const t = performance.now();
      const box = host.getBoundingClientRect();
      latest.current.forEach((target, id) => {
        const m = moved.current.get(id);
        const el = elements.get(id);
        if (!m || !el || t - m.t > MOVE_WINDOW_MS) return;
        const r = el.getBoundingClientRect();
        renderer.feed(String(id), r.left - box.left, r.top - box.top, target.kind, target.color);
      });
    };
    frame = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(frame);
      ro.disconnect();
      renderer.destroy();
    };
  }, [host, elements]);

  return (
    <>
      <span ref={anchor} hidden />
      {host &&
        createPortal(<canvas ref={canvasRef} className="fw-trail-canvas fw-remote-trails" aria-hidden />, host)}
    </>
  );
}
