import { useEffect, useRef, useState } from "react";
import { onRemoteAction, POINT_ACTIONS } from "../../features/presence/presence";
import { safeColor } from "../../features/cursors/cursorSkins";
import { useSettingsStore } from "../../stores/settingsStore";

interface Ping {
  key: string;
  x: number;
  y: number;
  angle: number;
  color: string;
  name: string;
}

const EDGE = 16;

/**
 * When a collaborator clicks in this file somewhere you can't see, a marker
 * wiggles at the edge of your view, pointing toward it. Render it inside the
 * (positioned) view container, outside any zoomed layer.
 *
 * `toScreen` turns a point in the workspace's coordinates into a position in
 * the container, in pixels. It is read when an action arrives.
 */
export function OffscreenPings({
  workspace,
  toScreen,
}: {
  workspace: string;
  toScreen: (p: { x: number; y: number }) => { x: number; y: number };
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const toScreenRef = useRef(toScreen);
  toScreenRef.current = toScreen;
  const [pings, setPings] = useState<Ping[]>([]);

  useEffect(
    () =>
      onRemoteAction((c, a) => {
        if (a.workspace !== workspace || !POINT_ACTIONS.has(a.kind)) return;
        if (!useSettingsStore.getState().offscreenMarkers) return;
        const box = ref.current?.getBoundingClientRect();
        if (!box || box.width === 0) return;
        const p = toScreenRef.current(a);
        if (p.x >= 0 && p.y >= 0 && p.x <= box.width && p.y <= box.height) return;
        const cx = box.width / 2;
        const cy = box.height / 2;
        const ping: Ping = {
          key: `${c.clientId}:${a.seq}`,
          x: Math.min(box.width - EDGE, Math.max(EDGE, p.x)),
          y: Math.min(box.height - EDGE, Math.max(EDGE, p.y)),
          angle: (Math.atan2(p.y - cy, p.x - cx) * 180) / Math.PI,
          color: safeColor(c.color),
          name: c.name,
        };
        setPings((list) => [...list.filter((x) => !x.key.startsWith(`${c.clientId}:`)), ping]);
        setTimeout(() => setPings((list) => list.filter((x) => x.key !== ping.key)), 1400);
      }),
    [workspace]
  );

  return (
    <div ref={ref} className="absolute inset-0 pointer-events-none overflow-hidden" aria-hidden>
      {pings.map((p) => (
        <div
          key={p.key}
          className="fw-offscreen-ping"
          style={{ left: p.x, top: p.y, color: p.color }}
          title={`${p.name} clicked over here`}
        >
          <span />
          <svg width="12" height="12" viewBox="0 0 12 12" style={{ rotate: `${p.angle}deg` }}>
            <path d="M2 2 L10 6 L2 10 Z" fill="currentColor" />
          </svg>
        </div>
      ))}
    </div>
  );
}
