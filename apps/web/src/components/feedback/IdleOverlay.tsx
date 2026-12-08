import React, { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { useSettingsStore } from "../../stores/settingsStore";
import { useIdle } from "../../features/idle/idle";
import { isMotionReduced } from "../../features/motion/motion";

interface Z {
  id: number;
  /** Offset from the anchor, in pixels. */
  x: number;
  size: number;
  drift: number;
  tilt: number;
}

/** Sleepy Z's drifting up from the bottom right corner. */
function SleepyZs({ still }: { still: boolean }) {
  const [zs, setZs] = useState<Z[]>([]);

  useEffect(() => {
    if (still) return;
    let next = 0;
    const spawn = () => {
      const z: Z = {
        id: next++,
        x: Math.round(Math.random() * 46),
        size: 14 + Math.round(Math.random() * 14),
        drift: Math.round(-30 - Math.random() * 40),
        tilt: Math.round(-25 + Math.random() * 30),
      };
      // Each Z lives 3.2 s (its animation); keep a few at a time.
      setZs((list) => [...list.slice(-5), z]);
    };
    spawn();
    const timer = window.setInterval(spawn, 1100);
    return () => window.clearInterval(timer);
  }, [still]);

  if (still) {
    // Reduced motion: the same Z's, standing still.
    return (
      <div className="fw-idle fw-idle-still" aria-hidden>
        <span style={{ right: 34, bottom: 4, fontSize: 14 }}>z</span>
        <span style={{ right: 18, bottom: 22, fontSize: 19 }}>z</span>
        <span style={{ right: 0, bottom: 44, fontSize: 26 }}>Z</span>
      </div>
    );
  }

  return (
    <div className="fw-idle" aria-hidden>
      {zs.map((z) => (
        <span
          key={z.id}
          className="fw-idle-z"
          style={
            {
              right: z.x,
              fontSize: z.size,
              "--fw-z-drift": `${z.drift}px`,
              "--fw-z-tilt": `${z.tilt}deg`,
            } as React.CSSProperties
          }
        >
          {z.size > 22 ? "Z" : "z"}
        </span>
      ))}
    </div>
  );
}

/**
 * Idle animations, one picked at random each time the user goes idle.
 * Only sleepy Z's for now; add more here.
 */
const IDLE_ANIMATIONS: Array<(props: { still: boolean }) => React.ReactElement> = [SleepyZs];

/** Shows a small animation after 5 minutes without input (setting "Idle animation"). */
export function IdleOverlay() {
  const enabled = useSettingsStore((s) => s.idleAnimations);
  const motion = useSettingsStore((s) => s.motion);
  const idle = useIdle(enabled);
  // A new pick each time the user goes idle.
  const Animation = useMemo(
    () => IDLE_ANIMATIONS[Math.floor(Math.random() * IDLE_ANIMATIONS.length)],
    [idle]
  );
  if (!idle) return null;
  void motion; // re-render when the motion setting changes
  return createPortal(<Animation still={isMotionReduced()} />, document.body);
}
