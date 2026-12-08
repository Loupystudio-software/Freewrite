import { useEffect, useState } from "react";

/** How long without any input before an idle animation may start. */
export const IDLE_AFTER_MS = 5 * 60 * 1000;

const EVENTS = ["pointermove", "pointerdown", "keydown", "wheel", "touchstart"] as const;

/**
 * True once the user has not moved, clicked, scrolled or typed for
 * IDLE_AFTER_MS, back to false on the next input. Only runs while `enabled`.
 */
export function useIdle(enabled: boolean): boolean {
  const [idle, setIdle] = useState(false);

  useEffect(() => {
    if (!enabled) {
      setIdle(false);
      return;
    }
    let timer = window.setTimeout(() => setIdle(true), IDLE_AFTER_MS);
    let lastReset = Date.now();
    const onInput = () => {
      setIdle(false);
      // Pointer moves come in bursts: restarting the timer once a second is plenty.
      const now = Date.now();
      if (now - lastReset < 1000) return;
      lastReset = now;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setIdle(true), IDLE_AFTER_MS);
    };
    for (const name of EVENTS) window.addEventListener(name, onInput, { passive: true, capture: true });
    return () => {
      window.clearTimeout(timer);
      for (const name of EVENTS) window.removeEventListener(name, onInput, { capture: true });
    };
  }, [enabled]);

  return idle;
}
