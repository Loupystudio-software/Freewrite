import React, { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { ArtSlot } from "./ArtSlot";
import { isMotionReduced } from "../../features/motion/motion";

/** Seconds the welcome page's own entrances wait for the intro. */
export const INTRO_DELAY_S = 1.1;

let played = false;

/** True once per launch (never under reduced motion): play the opening intro. */
export function takeIntro(): boolean {
  if (played) return false;
  played = true;
  return !isMotionReduced();
}

/**
 * Opening intro: the logo appears large in the middle of the window, then
 * flies to its place on the welcome page while the page fades in around it.
 * About 1.8 s; a click or key press skips it.
 */
export function WelcomeIntro({ theme, onDone }: { theme: string; onDone: () => void }) {
  const overlayRef = useRef<HTMLDivElement>(null);
  const logoRef = useRef<HTMLDivElement>(null);
  const doneRef = useRef(onDone);
  doneRef.current = onDone;

  useEffect(() => {
    const overlay = overlayRef.current;
    const logo = logoRef.current;
    if (!overlay || !logo) return;
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      doneRef.current();
    };
    const appear = logo.animate(
      [
        { opacity: 0, transform: "scale(0.7)", filter: "blur(10px)" },
        { opacity: 1, transform: "scale(1.04)", filter: "blur(0)", offset: 0.7 },
        { opacity: 1, transform: "scale(1)", filter: "blur(0)" },
      ],
      { duration: 550, easing: "ease-out", fill: "forwards" }
    );
    const backdrop = overlay.animate([{ opacity: 1 }, { opacity: 0 }], {
      duration: 650,
      delay: INTRO_DELAY_S * 1000,
      easing: "ease-in-out",
      fill: "forwards",
    });
    let fly: Animation | null = null;
    const flyTimer = window.setTimeout(() => {
      // Land on the real logo mark (hidden until then).
      const target = document.querySelector(".fw-welcome .fw-logo-mark")?.getBoundingClientRect();
      const from = logo.getBoundingClientRect();
      if (!target || !target.width || !from.width) {
        finish();
        return;
      }
      const dx = target.left + target.width / 2 - (from.left + from.width / 2);
      const dy = target.top + target.height / 2 - (from.top + from.height / 2);
      const scale = target.width / from.width;
      fly = logo.animate(
        [
          { transform: "translate(0, 0) scale(1)" },
          { transform: `translate(${dx}px, ${dy}px) scale(${scale})` },
        ],
        { duration: 650, easing: "cubic-bezier(0.65, 0, 0.35, 1)", fill: "forwards" }
      );
      fly.onfinish = finish;
    }, INTRO_DELAY_S * 1000 - 100);

    const skip = () => finish();
    window.addEventListener("pointerdown", skip);
    window.addEventListener("keydown", skip);
    return () => {
      window.clearTimeout(flyTimer);
      appear.cancel();
      backdrop.cancel();
      fly?.cancel();
      window.removeEventListener("pointerdown", skip);
      window.removeEventListener("keydown", skip);
    };
  }, []);

  return createPortal(
    <div className="fw-intro" aria-hidden>
      <div ref={overlayRef} className="fw-intro-backdrop" />
      <div ref={logoRef} className="fw-intro-logo">
        <ArtSlot
          sources={[`./welcome/logo-${theme}.png`, "./welcome/logo.png"]}
          alt=""
          className="w-full h-full object-contain"
          fallback={<img src="./freewrite.png" alt="" className="w-full h-full object-contain" draggable={false} />}
        />
      </div>
    </div>,
    document.body
  );
}
