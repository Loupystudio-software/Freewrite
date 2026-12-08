import React, { useEffect, useRef } from "react";
import { useSettingsStore } from "../../stores/settingsStore";
import { isMotionReduced } from "../../features/motion/motion";
import { AMBIENT_EFFECTS, ambientForTheme, type Particle } from "../../features/welcome/ambientEffects";

/**
 * The welcome page's background life: a quiet, theme-dependent animation
 * (blips, bubbles, leaves...) on a canvas under everything. Paused while the
 * window is hidden, absent under reduced motion.
 */
export function AmbientBackground() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const theme = useSettingsStore((s) => s.uiTheme);
  const motion = useSettingsStore((s) => s.motion);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx || isMotionReduced()) return;
    const effect = AMBIENT_EFFECTS[ambientForTheme(theme)];
    if (!effect) return;

    const css = getComputedStyle(document.documentElement);
    const rgb = (name: string) => css.getPropertyValue(name).trim().split(/\s+/).join(", ") || "128, 128, 128";
    const palette = { accent: rgb("--fw-accent"), text: rgb("--fw-text"), muted: rgb("--fw-muted"), border: rgb("--fw-border") };

    let width = 0;
    let height = 0;
    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);

    let particles: Particle[] = [];
    // A few already on screen so the page doesn't open empty.
    for (let i = 0; i < effect.initial; i++) {
      const p = effect.spawn(width, height, palette);
      p.age = Math.random() * p.life * 0.8;
      particles.push(p);
    }
    let last = performance.now();
    let spawnIn = effect.spawnEvery * Math.random();
    let frame = 0;
    const loop = (now: number) => {
      frame = requestAnimationFrame(loop);
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (document.hidden) return;
      spawnIn -= dt * 1000;
      if (spawnIn <= 0 && particles.length < effect.max) {
        particles.push(effect.spawn(width, height, palette));
        spawnIn = effect.spawnEvery * (0.5 + Math.random());
      }
      ctx.clearRect(0, 0, width, height);
      particles = particles.filter((p) => {
        p.age += dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.rot += p.vr * dt;
        if (p.age >= p.life) return false;
        effect.draw(ctx, p, now / 1000, palette);
        return true;
      });
    };
    frame = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [theme, motion]);

  return <canvas ref={canvasRef} aria-hidden className="fw-ambient absolute inset-0 w-full h-full pointer-events-none" />;
}
