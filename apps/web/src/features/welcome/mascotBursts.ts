// What happens behind Freewrite-chan when she is clicked: a blur wave that
// sweeps the window from her, plus a short burst of themed particles. One per
// visual theme. Runs about 1.4 s, then the canvas stops drawing.

export interface BurstParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  rot: number;
  vr: number;
  age: number;
  life: number;
  seed: number;
}

/** "r, g, b" strings for rgba(). */
export interface BurstPalette {
  accent: string;
  text: string;
  muted: string;
}

export interface MascotBurst {
  /** Color of the wave's rim. */
  waveColor: (p: BurstPalette) => string;
  /** Blur behind the wave, px. 0 for none (PC-98). */
  waveBlur: number;
  /** Stepped (pixel) wave instead of a smooth one. */
  steppedWave?: boolean;
  count: number;
  /** Pull down, px/s². */
  gravity: number;
  /** Velocity kept per second (0..1). */
  drag: number;
  spawn: (x: number, y: number, i: number, count: number) => BurstParticle;
  draw: (ctx: CanvasRenderingContext2D, p: BurstParticle, palette: BurstPalette) => void;
}

const rand = (a: number, b: number) => a + Math.random() * (b - a);
const fade = (p: BurstParticle) => Math.max(0, 1 - p.age / p.life);

/** Evenly around a circle, with some jitter, at a random speed in range. */
function radial(x: number, y: number, i: number, count: number, speed: [number, number], extra: Partial<BurstParticle> = {}): BurstParticle {
  const angle = (i / count) * Math.PI * 2 + rand(-0.25, 0.25);
  const v = rand(speed[0], speed[1]);
  return {
    x, y, vx: Math.cos(angle) * v, vy: Math.sin(angle) * v,
    size: 3, rot: rand(0, 6.28), vr: rand(-4, 4), age: 0, life: rand(0.8, 1.3), seed: Math.random(),
    ...extra,
  };
}

export const MASCOT_BURSTS: Record<string, MascotBurst> = {
  // Ink sparks in the accent color, with streaks.
  sparks: {
    waveColor: (c) => c.accent,
    waveBlur: 6,
    count: 46,
    gravity: 120,
    drag: 0.25,
    spawn: (x, y, i, n) => radial(x, y, i, n, [380, 900], { size: rand(1.5, 3.5) }),
    draw: (ctx, p, c) => {
      const a = fade(p);
      ctx.strokeStyle = `rgba(${c.accent}, ${0.85 * a})`;
      ctx.lineWidth = p.size;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x - p.vx * 0.04, p.y - p.vy * 0.04);
      ctx.stroke();
    },
  },

  // Paper scraps fluttering out.
  paper: {
    waveColor: (c) => c.muted,
    waveBlur: 5,
    count: 26,
    gravity: 260,
    drag: 0.2,
    spawn: (x, y, i, n) => radial(x, y, i, n, [300, 700], { size: rand(8, 14), life: rand(1.1, 1.5) }),
    draw: (ctx, p, c) => {
      const a = fade(p);
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.scale(1, Math.cos(p.rot * 2)); // flutter
      ctx.fillStyle = `rgba(255, 255, 255, ${0.95 * a})`;
      ctx.strokeStyle = `rgba(${c.muted}, ${0.6 * a})`;
      ctx.lineWidth = 1;
      ctx.fillRect(-p.size / 2, -p.size * 0.65, p.size, p.size * 1.3);
      ctx.strokeRect(-p.size / 2, -p.size * 0.65, p.size, p.size * 1.3);
      ctx.beginPath();
      for (let k = -1; k <= 1; k++) {
        ctx.moveTo(-p.size * 0.3, k * p.size * 0.3);
        ctx.lineTo(p.size * 0.3, k * p.size * 0.3);
      }
      ctx.stroke();
      ctx.restore();
    },
  },

  // Bubbles fly out and pop into rings.
  bubbles: {
    waveColor: () => "255, 255, 255",
    waveBlur: 10,
    count: 22,
    gravity: -80,
    drag: 0.3,
    spawn: (x, y, i, n) => radial(x, y, i, n, [250, 650], { size: rand(8, 20), life: rand(0.9, 1.4) }),
    draw: (ctx, p) => {
      const t = p.age / p.life;
      if (t > 0.8) {
        // Pop.
        const k = (t - 0.8) / 0.2;
        ctx.strokeStyle = `rgba(255, 255, 255, ${0.8 * (1 - k)})`;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (1 + k * 0.8), 0, Math.PI * 2);
        ctx.stroke();
        return;
      }
      const g = ctx.createRadialGradient(p.x - p.size * 0.35, p.y - p.size * 0.35, p.size * 0.1, p.x, p.y, p.size);
      g.addColorStop(0, "rgba(255, 255, 255, 0.85)");
      g.addColorStop(0.55, "rgba(186, 230, 253, 0.25)");
      g.addColorStop(1, "rgba(14, 165, 233, 0.4)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
    },
  },

  // Four-point stars cycling purple to pink.
  stars: {
    waveColor: () => "236, 72, 153",
    waveBlur: 8,
    count: 34,
    gravity: 60,
    drag: 0.2,
    spawn: (x, y, i, n) => radial(x, y, i, n, [300, 800], { size: rand(4, 9) }),
    draw: (ctx, p) => {
      const a = fade(p);
      const hue = 265 + 60 * ((p.seed + p.age) % 1);
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = `hsla(${hue}, 90%, 70%, ${a})`;
      const s = p.size;
      ctx.beginPath();
      ctx.moveTo(0, -s);
      ctx.quadraticCurveTo(0, 0, s, 0);
      ctx.quadraticCurveTo(0, 0, 0, s);
      ctx.quadraticCurveTo(0, 0, -s, 0);
      ctx.quadraticCurveTo(0, 0, 0, -s);
      ctx.fill();
      ctx.restore();
    },
  },

  // Nothing but the wave.
  quiet: {
    waveColor: (c) => c.accent,
    waveBlur: 4,
    count: 0,
    gravity: 0,
    drag: 1,
    spawn: (x, y, i, n) => radial(x, y, i, n, [0, 0]),
    draw: () => {},
  },

  // Leaves thrown out, then drifting down.
  leaves: {
    waveColor: () => "208, 140, 74",
    waveBlur: 6,
    count: 24,
    gravity: 300,
    drag: 0.12,
    spawn: (x, y, i, n) => radial(x, y, i, n, [300, 750], { size: rand(6, 11), life: rand(1.1, 1.5) }),
    draw: (ctx, p) => {
      const a = fade(p);
      const hues = ["208, 140, 74", "190, 96, 52", "222, 170, 90"];
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = `rgba(${hues[Math.floor(p.seed * hues.length)]}, ${0.9 * a})`;
      ctx.beginPath();
      ctx.moveTo(0, -p.size);
      ctx.quadraticCurveTo(p.size * 0.9, 0, 0, p.size);
      ctx.quadraticCurveTo(-p.size * 0.9, 0, 0, -p.size);
      ctx.fill();
      ctx.restore();
    },
  },

  // Square pixels on an 8 px grid, blinking out in steps.
  pixels: {
    waveColor: (c) => c.accent,
    waveBlur: 0,
    steppedWave: true,
    count: 40,
    gravity: 0,
    drag: 0.3,
    spawn: (x, y, i, n) => radial(x, y, i, n, [250, 700], { size: Math.random() < 0.3 ? 8 : 4 }),
    draw: (ctx, p, c) => {
      const step = Math.floor((p.age / p.life) * 4);
      if (step === 3 && Math.floor(p.age * 20) % 2) return; // blink before vanishing
      ctx.fillStyle = p.seed < 0.5 ? `rgb(${c.accent})` : "rgb(85, 255, 255)";
      ctx.fillRect(Math.round(p.x / 4) * 4, Math.round(p.y / 4) * 4, p.size, p.size);
    },
  },
};

const BY_THEME: Record<string, keyof typeof MASCOT_BURSTS> = {
  default: "sparks",
  daylight: "paper",
  frutiger: "bubbles",
  gradients: "stars",
  minimalist: "quiet",
  focused: "leaves",
  pc98: "pixels",
};

export function burstForTheme(themeId: string): MascotBurst {
  return MASCOT_BURSTS[BY_THEME[themeId] ?? "sparks"];
}
