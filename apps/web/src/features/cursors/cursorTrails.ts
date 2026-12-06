// Cursor trails: a short effect left behind a pointer while it moves (glowing
// line, plexus, sparkles, butterflies, binary code...). Each cursor style has
// a matching trail; a person can pick another one, or none, and it travels to
// collaborators over awareness with their cursor style (user.trail).
//
// Trails are drawn on a 2D canvas in screen pixels by TrailRenderer. Nothing
// is drawn while motion is reduced (html[data-reduced-motion]).

export type TrailKind =
  | "glow"
  | "comet"
  | "plexus"
  | "sparkles"
  | "hearts"
  | "bubbles"
  | "binary"
  | "sparks"
  | "butterflies"
  | "smoke";

/** A person's trail choice: a kind, "auto" (the one of their cursor style) or "none". */
export type TrailChoice = TrailKind | "auto" | "none";

export const TRAILS: { id: TrailKind; label: string }[] = [
  { id: "glow", label: "Glowing line" },
  { id: "comet", label: "Thin line" },
  { id: "plexus", label: "Plexus" },
  { id: "sparkles", label: "Sparkles" },
  { id: "hearts", label: "Hearts" },
  { id: "bubbles", label: "Bubbles" },
  { id: "binary", label: "Binary code" },
  { id: "sparks", label: "Sparks" },
  { id: "butterflies", label: "Butterflies" },
  { id: "smoke", label: "Smoke" },
];

/** The trail that goes with each cursor style (features/cursors/cursorSkins.ts). */
export const SKIN_TRAILS: Record<string, TrailKind> = {
  modern: "glow",
  minimal: "comet",
  focused: "plexus",
  anime: "sparkles",
  cute: "hearts",
  gem: "sparkles",
  frutiger: "bubbles",
  pc98: "binary",
  industrial: "sparks",
  nature: "butterflies",
  creepy: "smoke",
};

const KINDS = new Set<string>(TRAILS.map((t) => t.id));

/** Reads a stored or received trail choice; anything unknown means "auto". */
export function parseTrailChoice(value: unknown): TrailChoice {
  if (value === "none" || value === "auto") return value;
  return typeof value === "string" && KINDS.has(value) ? (value as TrailKind) : "auto";
}

/** The trail to draw for a choice and cursor style, or null for none. */
export function resolveTrail(choice: unknown, skinId: string | null | undefined): TrailKind | null {
  const c = parseTrailChoice(choice);
  if (c === "none") return null;
  if (c === "auto") return SKIN_TRAILS[skinId ?? ""] ?? "glow";
  return c;
}

export const isMotionReducedNow = () =>
  typeof document !== "undefined" && document.documentElement.hasAttribute("data-reduced-motion");

// --- Renderer ------------------------------------------------------------------

interface Particle {
  kind: TrailKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  born: number;
  life: number;
  size: number;
  rot: number;
  spin: number;
  color: string;
  /** Kind-specific: the digit of "binary", the wing phase of "butterflies". */
  extra: number;
}

interface HistoryPoint {
  x: number;
  y: number;
  t: number;
}

interface Emitter {
  x: number;
  y: number;
  /** Distance moved since the last particle. */
  acc: number;
  history: HistoryPoint[];
  kind: TrailKind;
  color: string;
  seen: number;
}

/** How far (px) the pointer moves between two particles, per kind. */
const SPACING: Record<TrailKind, number> = {
  glow: 0,
  comet: 0,
  plexus: 9,
  sparkles: 11,
  hearts: 22,
  bubbles: 16,
  binary: 13,
  sparks: 7,
  butterflies: 46,
  smoke: 9,
};

/** How long (ms) a line trail keeps its points. */
const LINE_LIFE: Partial<Record<TrailKind, number>> = { glow: 520, comet: 420, plexus: 700 };

const MAX_PARTICLES = 400;
const rand = (a: number, b: number) => a + Math.random() * (b - a);

/** "#rrggbb" + alpha as an rgba() string. */
function rgba(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${Math.max(0, Math.min(1, a))})`;
}

/**
 * Draws the trails of any number of pointers on one canvas. Call feed() with
 * each pointer's position (canvas pixels) every frame it moves; the renderer
 * runs its own animation loop until the last particle is gone.
 */
export class TrailRenderer {
  private ctx: CanvasRenderingContext2D | null;
  private particles: Particle[] = [];
  private emitters = new Map<string, Emitter>();
  private frame = 0;
  private width = 0;
  private height = 0;

  constructor(private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext("2d");
  }

  /** Matches the canvas buffer to its CSS size and the screen's pixel ratio. */
  resize(width: number, height: number): void {
    const dpr = window.devicePixelRatio || 1;
    this.width = width;
    this.height = height;
    this.canvas.width = Math.max(1, Math.round(width * dpr));
    this.canvas.height = Math.max(1, Math.round(height * dpr));
    this.ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  /** The pointer `key` is at (x, y); leaves its trail behind if it moved. */
  feed(key: string, x: number, y: number, kind: TrailKind, color: string): void {
    const now = performance.now();
    let e = this.emitters.get(key);
    if (!e || e.kind !== kind || now - e.seen > 400) {
      e = { x, y, acc: 0, history: [], kind, color, seen: now };
      this.emitters.set(key, e);
    }
    e.color = color;
    e.seen = now;
    const dx = x - e.x;
    const dy = y - e.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 0.5) return;
    if (dist > 400) {
      // A jump (pan, new file): start over instead of a streak across the view.
      e.x = x;
      e.y = y;
      e.acc = 0;
      e.history = [];
      return;
    }

    if (LINE_LIFE[kind] && kind !== "plexus") {
      e.history.push({ x, y, t: now });
    } else {
      const spacing = SPACING[kind];
      e.acc += dist;
      let n = 0;
      while (e.acc >= spacing && n < 6) {
        e.acc -= spacing;
        const f = 1 - e.acc / dist;
        const px = e.x + dx * f;
        const py = e.y + dy * f;
        if (kind === "plexus") e.history.push({ x: px + rand(-5, 5), y: py + rand(-5, 5), t: now });
        else this.spawn(kind, px, py, dx / dist, dy / dist, color, now);
        n++;
      }
      if (e.acc > spacing) e.acc = 0;
    }
    e.x = x;
    e.y = y;
    this.start();
  }

  /** Forgets a pointer that is gone; its particles fade out on their own. */
  drop(key: string): void {
    this.emitters.delete(key);
  }

  clear(): void {
    this.particles = [];
    this.emitters.forEach((e) => (e.history = []));
    this.ctx?.clearRect(0, 0, this.width, this.height);
  }

  destroy(): void {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.particles = [];
    this.emitters.clear();
  }

  private spawn(kind: TrailKind, x: number, y: number, ux: number, uy: number, color: string, now: number) {
    if (this.particles.length >= MAX_PARTICLES) this.particles.shift();
    const p: Particle = {
      kind, x, y, vx: 0, vy: 0, born: now, life: 600, size: 4, rot: 0, spin: 0, color, extra: 0,
    };
    switch (kind) {
      case "sparkles":
        p.vx = rand(-0.03, 0.03) - ux * 0.02;
        p.vy = rand(-0.03, 0.03) - uy * 0.02;
        p.size = rand(3, 6.5);
        p.life = rand(450, 750);
        p.rot = rand(0, Math.PI);
        p.spin = rand(-0.004, 0.004);
        break;
      case "hearts":
        p.vx = rand(-0.02, 0.02);
        p.vy = rand(-0.06, -0.03);
        p.size = rand(4, 6.5);
        p.life = rand(700, 1000);
        p.rot = rand(-0.4, 0.4);
        break;
      case "bubbles":
        p.vx = rand(-0.015, 0.015);
        p.vy = rand(-0.05, -0.025);
        p.size = rand(2.5, 5.5);
        p.life = rand(700, 1100);
        break;
      case "binary":
        p.x += rand(-4, 4);
        p.vy = rand(0.02, 0.05);
        p.size = rand(9, 12);
        p.life = rand(600, 900);
        p.extra = Math.random() < 0.5 ? 0 : 1;
        break;
      case "sparks": {
        const a = Math.atan2(-uy, -ux) + rand(-0.9, 0.9);
        const speed = rand(0.08, 0.22);
        p.vx = Math.cos(a) * speed;
        p.vy = Math.sin(a) * speed;
        p.size = rand(2, 4);
        p.life = rand(260, 480);
        break;
      }
      case "butterflies":
        p.vx = rand(-0.04, 0.04);
        p.vy = rand(-0.05, -0.02);
        p.size = rand(4.5, 6.5);
        p.life = rand(1100, 1500);
        p.extra = rand(0, Math.PI * 2);
        p.spin = rand(-0.002, 0.002);
        break;
      case "smoke":
        p.vx = rand(-0.01, 0.01);
        p.vy = rand(-0.03, -0.012);
        p.size = rand(6, 10);
        p.life = rand(700, 1100);
        break;
    }
    this.particles.push(p);
  }

  private start(): void {
    if (this.frame || !this.ctx) return;
    let last = performance.now();
    const tick = () => {
      const now = performance.now();
      const dt = Math.min(50, now - last);
      last = now;
      const alive = this.draw(now, dt);
      this.frame = alive ? requestAnimationFrame(tick) : 0;
    };
    this.frame = requestAnimationFrame(tick);
  }

  /** Draws one frame; false once there is nothing left to draw. */
  private draw(now: number, dt: number): boolean {
    const ctx = this.ctx!;
    ctx.clearRect(0, 0, this.width, this.height);
    if (isMotionReducedNow()) {
      this.particles = [];
      this.emitters.forEach((e) => (e.history = []));
      return false;
    }
    let busy = false;

    this.emitters.forEach((e) => {
      const life = LINE_LIFE[e.kind];
      if (!life) return;
      e.history = e.history.filter((h) => now - h.t < life);
      if (e.history.length === 0) return;
      busy = true;
      if (e.kind === "plexus") drawPlexus(ctx, e, now, life);
      else drawLine(ctx, e, now, life);
    });

    if (this.particles.length) {
      busy = true;
      this.particles = this.particles.filter((p) => now - p.born < p.life);
      for (const p of this.particles) {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.rot += p.spin * dt;
        if (p.kind === "sparks") p.vy += 0.0006 * dt;
        if (p.kind === "butterflies") {
          p.vx += Math.sin(now / 180 + p.extra) * 0.0012 * dt;
        }
        drawParticle(ctx, p, (now - p.born) / p.life, now);
      }
    }
    return busy;
  }
}

/** Glowing or thin line along the recent path, thick and bright at the head. */
function drawLine(ctx: CanvasRenderingContext2D, e: Emitter, now: number, life: number) {
  const pts = [...e.history, { x: e.x, y: e.y, t: now }];
  if (pts.length < 2) return;
  const glow = e.kind === "glow";
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  if (glow) {
    ctx.shadowColor = e.color;
    ctx.shadowBlur = 10;
  }
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const k = 1 - (now - a.t) / life;
    if (k <= 0) continue;
    ctx.strokeStyle = rgba(e.color, (glow ? 0.9 : 0.85) * k);
    ctx.lineWidth = (glow ? 4 : 2.4) * k + 0.6;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }
  if (glow) {
    // White core on the newest part, like a lit filament.
    ctx.shadowBlur = 0;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1];
      const b = pts[i];
      const k = 1 - (now - a.t) / (life * 0.5);
      if (k <= 0) continue;
      ctx.strokeStyle = `rgba(255,255,255,${0.75 * k})`;
      ctx.lineWidth = 1.4 * k;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
  }
  ctx.restore();
}

/** Points of the recent path, linked to their neighbours within reach. */
function drawPlexus(ctx: CanvasRenderingContext2D, e: Emitter, now: number, life: number) {
  const pts = e.history;
  const reach = 46;
  ctx.save();
  ctx.lineWidth = 0.8;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const ka = 1 - (now - a.t) / life;
    for (let j = i + 1; j < pts.length && j < i + 8; j++) {
      const b = pts[j];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (d > reach) continue;
      const kb = 1 - (now - b.t) / life;
      ctx.strokeStyle = rgba(e.color, 0.7 * Math.min(ka, kb) * (1 - d / reach));
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
    ctx.fillStyle = rgba(e.color, 0.95 * ka);
    ctx.beginPath();
    ctx.arc(a.x, a.y, 1.2 + ka * 1.3, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawParticle(ctx: CanvasRenderingContext2D, p: Particle, age: number, now: number) {
  const k = 1 - age;
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(p.rot);
  switch (p.kind) {
    case "sparkles": {
      const s = p.size * (0.4 + 0.6 * k);
      ctx.fillStyle = rgba(p.color, k);
      star(ctx, s);
      ctx.fill();
      ctx.fillStyle = `rgba(255,255,255,${0.9 * k})`;
      star(ctx, s * 0.45);
      ctx.fill();
      break;
    }
    case "hearts": {
      const s = p.size * (0.7 + 0.3 * k);
      ctx.globalAlpha = Math.min(1, k * 1.4);
      ctx.fillStyle = p.color;
      ctx.strokeStyle = "rgba(255,255,255,0.85)";
      ctx.lineWidth = 0.9;
      heart(ctx, s);
      ctx.fill();
      ctx.stroke();
      break;
    }
    case "bubbles": {
      const r = p.size * (1 + 0.4 * age);
      ctx.globalAlpha = Math.min(1, k * 1.5);
      ctx.fillStyle = rgba(p.color, 0.18);
      ctx.strokeStyle = rgba(p.color, 0.85);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "rgba(255,255,255,0.85)";
      ctx.beginPath();
      ctx.arc(-r * 0.35, -r * 0.35, r * 0.28, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case "binary": {
      ctx.globalAlpha = k;
      ctx.font = `bold ${p.size}px ui-monospace, SFMono-Regular, Menlo, monospace`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.shadowColor = p.color;
      ctx.shadowBlur = 4;
      ctx.fillStyle = age < 0.15 ? "#ffffff" : p.color;
      ctx.fillText(String(p.extra), 0, 0);
      break;
    }
    case "sparks": {
      const len = 3 + p.size * 2 * k;
      const a = Math.atan2(p.vy, p.vx);
      ctx.rotate(a - p.rot);
      ctx.strokeStyle = age < 0.3 ? `rgba(255,240,200,${k})` : rgba(p.color, k);
      ctx.lineWidth = 1.4;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(-len, 0);
      ctx.stroke();
      break;
    }
    case "butterflies": {
      const flap = Math.abs(Math.sin(now / 70 + p.extra));
      const s = p.size;
      ctx.globalAlpha = Math.min(1, k * 2);
      ctx.rotate(Math.sin(now / 300 + p.extra) * 0.3);
      ctx.fillStyle = p.color;
      ctx.strokeStyle = "rgba(255,255,255,0.8)";
      ctx.lineWidth = 0.7;
      for (const side of [-1, 1]) {
        ctx.save();
        ctx.scale(side * (0.25 + 0.75 * flap), 1);
        ctx.beginPath();
        ctx.ellipse(s * 0.55, -s * 0.35, s * 0.6, s * 0.45, -0.5, 0, Math.PI * 2);
        ctx.ellipse(s * 0.4, s * 0.35, s * 0.4, s * 0.3, 0.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
      ctx.fillStyle = "rgba(20,20,20,0.85)";
      ctx.fillRect(-0.6, -s * 0.6, 1.2, s * 1.2);
      break;
    }
    case "smoke": {
      const r = p.size * (1 + 1.8 * age);
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
      g.addColorStop(0, rgba(p.color, 0.55 * k));
      g.addColorStop(0.45, rgba(p.color, 0.22 * k));
      g.addColorStop(1, rgba(p.color, 0));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    default:
      break;
  }
  ctx.restore();
}

function star(ctx: CanvasRenderingContext2D, r: number) {
  const i = r * 0.28;
  ctx.beginPath();
  ctx.moveTo(0, -r);
  ctx.quadraticCurveTo(i, -i, r, 0);
  ctx.quadraticCurveTo(i, i, 0, r);
  ctx.quadraticCurveTo(-i, i, -r, 0);
  ctx.quadraticCurveTo(-i, -i, 0, -r);
  ctx.closePath();
}

function heart(ctx: CanvasRenderingContext2D, s: number) {
  ctx.beginPath();
  ctx.moveTo(0, s * 0.9);
  ctx.bezierCurveTo(-s * 1.4, -s * 0.1, -s * 0.6, -s * 1.1, 0, -s * 0.35);
  ctx.bezierCurveTo(s * 0.6, -s * 1.1, s * 1.4, -s * 0.1, 0, s * 0.9);
  ctx.closePath();
}

// --- Own pointer -------------------------------------------------------------------

/**
 * A trail behind the local mouse pointer, on a fixed canvas over the page.
 * `enabled` is asked on every move, so settings changes apply at once.
 */
export function attachOwnTrail(enabled: () => { kind: TrailKind; color: string } | null): void {
  const canvas = document.createElement("canvas");
  canvas.className = "fw-trail-canvas fw-own-trail";
  canvas.setAttribute("aria-hidden", "true");
  document.body.appendChild(canvas);
  const renderer = new TrailRenderer(canvas);
  const fit = () => renderer.resize(window.innerWidth, window.innerHeight);
  fit();
  window.addEventListener("resize", fit);
  document.addEventListener(
    "pointermove",
    (e) => {
      if (e.pointerType !== "mouse" || isMotionReducedNow()) return;
      const on = enabled();
      if (!on) return;
      renderer.feed("own", e.clientX, e.clientY, on.kind, on.color);
    },
    { capture: true, passive: true }
  );
  document.documentElement.addEventListener("pointerleave", () => renderer.drop("own"));
}
