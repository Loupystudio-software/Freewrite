import React, { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import { burstForTheme, type BurstParticle } from "../../features/welcome/mascotBursts";

export interface MascotBurstHandle {
  /** Plays the theme's burst from a point in window coordinates. */
  play: (x: number, y: number) => void;
}

const WAVE_MS = 950;

/**
 * Full-window layer behind the mascot: a blur wave plus themed particles.
 * Idle (nothing drawn, no animation frame) between clicks.
 */
export const MascotBurstLayer = forwardRef<MascotBurstHandle, { theme: string }>(function MascotBurstLayer({ theme }, ref) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const layerRef = useRef<HTMLDivElement>(null);
  const particles = useRef<BurstParticle[]>([]);
  const frame = useRef(0);
  const themeRef = useRef(theme);
  themeRef.current = theme;

  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  useImperativeHandle(ref, () => ({
    play(x, y) {
      const layer = layerRef.current;
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext("2d");
      if (!layer || !canvas || !ctx) return;
      const burst = burstForTheme(themeRef.current);
      const css = getComputedStyle(document.documentElement);
      const rgb = (name: string) => css.getPropertyValue(name).trim().split(/\s+/).join(", ") || "128, 128, 128";
      const palette = { accent: rgb("--fw-accent"), text: rgb("--fw-text"), muted: rgb("--fw-muted") };

      // Wave: one ring-masked element scaled up. Only transform and opacity
      // animate, so the compositor does the work.
      const w = window.innerWidth;
      const h = window.innerHeight;
      const radius = Math.hypot(Math.max(x, w - x), Math.max(y, h - y));
      const wave = document.createElement("div");
      wave.className = `fw-burst-wave${burst.steppedWave ? " fw-burst-wave-stepped" : ""}`;
      Object.assign(wave.style, {
        left: `${x - radius}px`,
        top: `${y - radius}px`,
        width: `${radius * 2}px`,
        height: `${radius * 2}px`,
        backdropFilter: burst.waveBlur ? `blur(${burst.waveBlur}px)` : "none",
        boxShadow: `inset 0 0 0 3px rgba(${burst.waveColor(palette)}, 0.7), inset 0 0 120px rgba(${burst.waveColor(palette)}, 0.35)`,
      });
      layer.insertBefore(wave, canvas); // under the particles
      const anim = wave.animate(
        [
          { transform: "scale(0.04)", opacity: 1 },
          { transform: "scale(1)", opacity: 0 },
        ],
        { duration: WAVE_MS, easing: burst.steppedWave ? "steps(8, end)" : "cubic-bezier(0.22, 1, 0.36, 1)" }
      );
      anim.onfinish = () => wave.remove();

      // Particles.
      for (let i = 0; i < burst.count; i++) particles.current.push(burst.spawn(x, y, i, burst.count));
      if (particles.current.length > 160) particles.current.splice(0, particles.current.length - 160);
      if (frame.current) return; // Already drawing.

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      let last = performance.now();
      const loop = (now: number) => {
        const dt = Math.min(0.05, (now - last) / 1000);
        last = now;
        ctx.clearRect(0, 0, w, h);
        const keep = Math.pow(burst.drag, dt);
        particles.current = particles.current.filter((p) => {
          p.age += dt;
          if (p.age >= p.life) return false;
          p.vx *= keep;
          p.vy = p.vy * keep + burst.gravity * dt;
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          p.rot += p.vr * dt;
          burst.draw(ctx, p, palette);
          return true;
        });
        frame.current = particles.current.length ? requestAnimationFrame(loop) : 0;
        if (!frame.current) ctx.clearRect(0, 0, w, h);
      };
      frame.current = requestAnimationFrame(loop);
    },
  }));

  return (
    <div ref={layerRef} aria-hidden className="fw-burst-layer">
      <canvas ref={canvasRef} className="absolute inset-0 w-full h-full" />
    </div>
  );
});
