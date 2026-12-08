// Welcome page background animations, one per visual theme. These are first
// proposals, to be tuned with Okami. Colors come from the theme's tokens.

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  rot: number;
  vr: number;
  age: number;
  life: number;
  /** Free per-effect value (variant, phase...). */
  seed: number;
  /** Optional partner point (blip links). */
  tx?: number;
  ty?: number;
}

/** "r, g, b" strings for rgba(). */
export interface AmbientPalette {
  accent: string;
  text: string;
  muted: string;
  border: string;
}

export interface AmbientEffect {
  label: string;
  description: string;
  /** Most particles at once. */
  max: number;
  /** Average ms between spawns. */
  spawnEvery: number;
  /** Already on screen when the page opens. */
  initial: number;
  spawn: (w: number, h: number, palette: AmbientPalette) => Particle;
  draw: (ctx: CanvasRenderingContext2D, p: Particle, time: number, palette: AmbientPalette) => void;
}

const rand = (a: number, b: number) => a + Math.random() * (b - a);
const base = (over: Partial<Particle>): Particle => ({
  x: 0, y: 0, vx: 0, vy: 0, size: 1, rot: 0, vr: 0, age: 0, life: 4, seed: Math.random(), ...over,
});
/** 0 → 1 → 0 over the particle's life, with soft ends. */
const envelope = (p: Particle, fadeIn = 0.2, fadeOut = 0.3) => {
  const t = p.age / p.life;
  if (t < fadeIn) return t / fadeIn;
  if (t > 1 - fadeOut) return (1 - t) / fadeOut;
  return 1;
};
const GRID = 24;
const snap = (v: number, step = GRID) => Math.round(v / step) * step;

export const AMBIENT_EFFECTS: Record<string, AmbientEffect> = {
  // Nodes lighting up on the editor grid, now and then wiring to a neighbour.
  blips: {
    label: "Blips",
    description: "Points light up on the grid and sometimes link, like dialogue nodes.",
    max: 14,
    spawnEvery: 700,
    initial: 5,
    spawn: (w, h) => {
      const x = snap(rand(0, w));
      const y = snap(rand(0, h));
      const link = Math.random() < 0.35;
      return base({
        x, y, life: rand(2.4, 4), size: rand(2, 3.2),
        tx: link ? x + GRID * Math.round(rand(-4, 4)) : undefined,
        ty: link ? y + GRID * Math.round(rand(1, 3)) : undefined,
      });
    },
    draw: (ctx, p, _t, c) => {
      const a = envelope(p, 0.15, 0.5);
      const t = p.age / p.life;
      ctx.fillStyle = `rgba(${c.accent}, ${0.75 * a})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
      // Ring that spreads once.
      if (t < 0.5) {
        ctx.strokeStyle = `rgba(${c.accent}, ${0.5 * (1 - t * 2)})`;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size + t * 2 * 14, 0, Math.PI * 2);
        ctx.stroke();
      }
      if (p.tx !== undefined && p.ty !== undefined) {
        const grow = Math.min(1, Math.max(0, (t - 0.1) / 0.35));
        ctx.strokeStyle = `rgba(${c.accent}, ${0.4 * a})`;
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x + (p.tx - p.x) * grow, p.y + (p.ty - p.y) * grow);
        ctx.stroke();
        ctx.setLineDash([]);
        if (grow >= 1) {
          ctx.fillStyle = `rgba(${c.accent}, ${0.45 * a})`;
          ctx.beginPath();
          ctx.arc(p.tx, p.ty, p.size * 0.8, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    },
  },

  // Paper dust floating in a sunbeam.
  motes: {
    label: "Dust motes",
    description: "Specks drift slowly, like dust in a sunlit room.",
    max: 26,
    spawnEvery: 500,
    initial: 14,
    spawn: (w, h) => base({ x: rand(0, w), y: rand(0, h), vx: rand(-6, 6), vy: rand(-8, -2), size: rand(0.8, 2.2), life: rand(6, 11) }),
    draw: (ctx, p, t, c) => {
      const a = envelope(p, 0.3, 0.4);
      ctx.fillStyle = `rgba(${c.muted}, ${0.35 * a})`;
      ctx.beginPath();
      ctx.arc(p.x + Math.sin(t * 0.7 + p.seed * 9) * 6, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
    },
  },

  // Glossy bubbles rising, Frutiger Aero style.
  bubbles: {
    label: "Bubbles",
    description: "Glossy bubbles float up and wobble.",
    max: 14,
    spawnEvery: 900,
    initial: 6,
    spawn: (w, h) => base({ x: rand(0, w), y: h + 30, vy: rand(-28, -14), size: rand(6, 22), life: rand(9, 16) }),
    draw: (ctx, p, t) => {
      const a = envelope(p, 0.1, 0.25);
      const x = p.x + Math.sin(t * 1.3 + p.seed * 12) * 8;
      const g = ctx.createRadialGradient(x - p.size * 0.35, p.y - p.size * 0.35, p.size * 0.1, x, p.y, p.size);
      g.addColorStop(0, `rgba(255, 255, 255, ${0.75 * a})`);
      g.addColorStop(0.5, `rgba(186, 230, 253, ${0.18 * a})`);
      g.addColorStop(1, `rgba(14, 165, 233, ${0.28 * a})`);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = `rgba(255, 255, 255, ${0.55 * a})`;
      ctx.lineWidth = 1;
      ctx.stroke();
    },
  },

  // Big soft out-of-focus lights.
  bokeh: {
    label: "Bokeh",
    description: "Large soft lights in purple and pink drift and breathe.",
    max: 9,
    spawnEvery: 1400,
    initial: 5,
    spawn: (w, h) => base({ x: rand(0, w), y: rand(0, h), vx: rand(-10, 10), vy: rand(-10, 10), size: rand(40, 110), life: rand(8, 14) }),
    draw: (ctx, p, t, c) => {
      const a = envelope(p, 0.35, 0.4) * (0.75 + 0.25 * Math.sin(t * 0.8 + p.seed * 7));
      const color = p.seed < 0.5 ? c.accent : "236, 72, 153";
      const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.size);
      g.addColorStop(0, `rgba(${color}, ${0.16 * a})`);
      g.addColorStop(1, `rgba(${color}, 0)`);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
    },
  },

  // One grid cell at a time, barely there.
  cells: {
    label: "Quiet cells",
    description: "Now and then a single grid cell tints and fades.",
    max: 3,
    spawnEvery: 2200,
    initial: 1,
    spawn: (w, h) => base({ x: snap(rand(0, w)) , y: snap(rand(0, h)), life: rand(2.5, 4) }),
    draw: (ctx, p, _t, c) => {
      ctx.fillStyle = `rgba(${c.accent}, ${0.09 * envelope(p, 0.4, 0.5)})`;
      ctx.fillRect(p.x + 1, p.y + 1, GRID - 1, GRID - 1);
    },
  },

  // Autumn leaves, warm and slow.
  leaves: {
    label: "Falling leaves",
    description: "Warm leaves fall and sway across the page.",
    max: 12,
    spawnEvery: 1100,
    initial: 5,
    spawn: (w) => base({ x: rand(-40, w), y: -20, vx: rand(4, 16), vy: rand(18, 34), size: rand(5, 9), rot: rand(0, 6.28), vr: rand(-1.2, 1.2), life: rand(14, 22) }),
    draw: (ctx, p, t) => {
      const a = envelope(p, 0.08, 0.2);
      const hues = ["208, 140, 74", "190, 96, 52", "222, 170, 90"];
      ctx.save();
      ctx.translate(p.x + Math.sin(t * 0.9 + p.seed * 10) * 22, p.y);
      ctx.rotate(p.rot + Math.sin(t * 1.4 + p.seed * 5) * 0.5);
      ctx.fillStyle = `rgba(${hues[Math.floor(p.seed * hues.length)]}, ${0.5 * a})`;
      ctx.beginPath();
      ctx.moveTo(0, -p.size);
      ctx.quadraticCurveTo(p.size * 0.9, 0, 0, p.size);
      ctx.quadraticCurveTo(-p.size * 0.9, 0, 0, -p.size);
      ctx.fill();
      ctx.strokeStyle = `rgba(60, 35, 20, ${0.35 * a})`;
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(0, -p.size);
      ctx.lineTo(0, p.size * 1.3);
      ctx.stroke();
      ctx.restore();
    },
  },

  // Pixel stars blinking on a coarse grid.
  pixels: {
    label: "Pixel stars",
    description: "Square stars blink on and off in the PC-98 palette.",
    max: 18,
    spawnEvery: 350,
    initial: 8,
    spawn: (w, h) => base({ x: snap(rand(0, w), 4), y: snap(rand(0, h), 4), life: rand(1.2, 3), size: Math.random() < 0.2 ? 4 : 2 }),
    draw: (ctx, p, _t, c) => {
      // Hard steps, no smooth fade: on, bright, on, off.
      const step = Math.floor((p.age / p.life) * 4);
      const alpha = [0.5, 0.9, 0.5, 0.2][step] ?? 0;
      const color = p.seed < 0.5 ? c.accent : "85, 255, 255";
      ctx.fillStyle = `rgba(${color}, ${alpha})`;
      ctx.fillRect(p.x, p.y, p.size, p.size);
      if (p.size > 2 && step === 1) {
        ctx.fillRect(p.x - 4, p.y + 1, 2, 2);
        ctx.fillRect(p.x + 6, p.y + 1, 2, 2);
        ctx.fillRect(p.x + 1, p.y - 4, 2, 2);
        ctx.fillRect(p.x + 1, p.y + 6, 2, 2);
      }
    },
  },
};

/** Which effect each visual theme gets. */
const BY_THEME: Record<string, keyof typeof AMBIENT_EFFECTS> = {
  default: "blips",
  daylight: "motes",
  frutiger: "bubbles",
  gradients: "bokeh",
  minimalist: "cells",
  focused: "leaves",
  pc98: "pixels",
};

export function ambientForTheme(themeId: string): string {
  return BY_THEME[themeId] ?? "blips";
}
