// A small force-directed layout (relationship graphs), in the manner of
// d3-force: many-body repulsion, link springs and a pull to the center, with
// a cooling "alpha". Deterministic: the same graph always settles the same
// way, so GDD previews and screenshots don't jump around.

export interface ForceNode {
  id: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Held in place (being dragged). */
  fx: number | null;
  fy: number | null;
  /** Bigger nodes push harder. */
  weight: number;
}

export interface ForceLink {
  source: string;
  target: string;
}

export interface ForceOptions {
  /** Rest length of a link. */
  linkDistance: number;
  linkStrength: number;
  /** Repulsion between every pair of nodes. */
  repel: number;
  /** Pull of every node towards (0, 0). */
  center: number;
  /** Velocity kept each tick (0-1). */
  damping: number;
  /** Alpha lost each tick (fraction). */
  alphaDecay: number;
  alphaMin: number;
}

export const DEFAULT_FORCE_OPTIONS: ForceOptions = {
  linkDistance: 90,
  linkStrength: 0.5,
  repel: 120,
  center: 0.03,
  damping: 0.6,
  alphaDecay: 0.0228, // ~300 ticks from 1 to 0.001, as d3
  alphaMin: 0.001,
};

export class ForceLayout {
  nodes: ForceNode[] = [];
  links: ForceLink[] = [];
  alpha = 1;
  options: ForceOptions;
  private index = new Map<string, ForceNode>();

  constructor(options: Partial<ForceOptions> = {}) {
    this.options = { ...DEFAULT_FORCE_OPTIONS, ...options };
  }

  /**
   * Replaces the graph. Nodes that were already there keep their place;
   * new ones start next to a neighbor that has one, or on a spiral.
   */
  setGraph(nodes: { id: string; weight?: number }[], links: ForceLink[]): void {
    const old = this.index;
    this.index = new Map();
    this.nodes = [];
    const ids = new Set(nodes.map((n) => n.id));
    this.links = links.filter((l) => ids.has(l.source) && ids.has(l.target) && l.source !== l.target);
    const placed: ForceNode[] = [];
    nodes.forEach((n, i) => {
      const prev = old.get(n.id);
      const node: ForceNode = prev
        ? { ...prev, weight: n.weight ?? 1 }
        : { id: n.id, x: NaN, y: NaN, vx: 0, vy: 0, fx: null, fy: null, weight: n.weight ?? 1 };
      if (!prev) {
        // Phyllotaxis spiral, as d3 seeds its nodes.
        const r = 30 * Math.sqrt(0.5 + i);
        const a = i * Math.PI * (3 - Math.sqrt(5));
        node.x = r * Math.cos(a);
        node.y = r * Math.sin(a);
      }
      this.index.set(n.id, node);
      this.nodes.push(node);
      if (prev) placed.push(node);
    });
    // A new node joining a settled graph starts beside a placed neighbor.
    if (placed.length) {
      for (const n of this.nodes) {
        if (old.has(n.id)) continue;
        const link = this.links.find((l) => (l.source === n.id && old.has(l.target)) || (l.target === n.id && old.has(l.source)));
        if (!link) continue;
        const other = this.index.get(link.source === n.id ? link.target : link.source)!;
        const a = hashAngle(n.id);
        n.x = other.x + Math.cos(a) * 40;
        n.y = other.y + Math.sin(a) * 40;
      }
    }
  }

  get(id: string): ForceNode | undefined {
    return this.index.get(id);
  }

  /** Wakes the simulation (graph changed, node dragged). */
  reheat(alpha = 0.6): void {
    this.alpha = Math.max(this.alpha, alpha);
  }

  get settled(): boolean {
    return this.alpha < this.options.alphaMin;
  }

  /** Holds a node at a point, or lets it go (null). */
  pin(id: string, x: number | null, y: number | null): void {
    const n = this.index.get(id);
    if (!n) return;
    n.fx = x;
    n.fy = y;
    if (x !== null && y !== null) {
      n.x = x;
      n.y = y;
      n.vx = n.vy = 0;
    }
  }

  tick(): void {
    const { linkDistance, linkStrength, repel, center, damping, alphaDecay } = this.options;
    const alpha = this.alpha;
    const ns = this.nodes;
    // Many-body repulsion (O(n²): graphs here are hundreds of nodes at most).
    for (let i = 0; i < ns.length; i++) {
      const a = ns[i];
      for (let j = i + 1; j < ns.length; j++) {
        const b = ns[j];
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        let d2 = dx * dx + dy * dy;
        if (d2 < 1e-6) {
          // Same spot: nudge apart in a fixed direction.
          const ang = hashAngle(a.id + b.id);
          dx = Math.cos(ang) * 0.1;
          dy = Math.sin(ang) * 0.1;
          d2 = 0.01;
        }
        const d = Math.sqrt(d2);
        // Falls off with distance, as d3's many-body force.
        const f = (repel * alpha) / Math.max(d, 10);
        const fx = (dx / d) * f;
        const fy = (dy / d) * f;
        a.vx -= fx * b.weight;
        a.vy -= fy * b.weight;
        b.vx += fx * a.weight;
        b.vy += fy * a.weight;
      }
    }
    // Link springs.
    for (const l of this.links) {
      const s = this.index.get(l.source)!;
      const t = this.index.get(l.target)!;
      const dx = t.x - s.x;
      const dy = t.y - s.y;
      const d = Math.sqrt(dx * dx + dy * dy) || 0.01;
      const k = (((d - linkDistance) / d) * linkStrength * alpha) / 2;
      s.vx += dx * k;
      s.vy += dy * k;
      t.vx -= dx * k;
      t.vy -= dy * k;
    }
    for (const n of ns) {
      n.vx -= n.x * center * alpha;
      n.vy -= n.y * center * alpha;
      if (n.fx !== null && n.fy !== null) {
        n.x = n.fx;
        n.y = n.fy;
        n.vx = n.vy = 0;
        continue;
      }
      n.vx *= damping;
      n.vy *= damping;
      n.x += n.vx;
      n.y += n.vy;
    }
    this.alpha += (0 - this.alpha) * alphaDecay;
  }

  /** Ticks until settled (or max ticks): for previews with no animation. */
  run(maxTicks = 400): void {
    for (let i = 0; i < maxTicks && !this.settled; i++) this.tick();
  }

  bounds(): { x: number; y: number; width: number; height: number } | null {
    if (!this.nodes.length) return null;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const n of this.nodes) {
      x0 = Math.min(x0, n.x);
      y0 = Math.min(y0, n.y);
      x1 = Math.max(x1, n.x);
      y1 = Math.max(y1, n.y);
    }
    return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
  }
}

function hashAngle(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return ((h >>> 0) / 4294967296) * Math.PI * 2;
}
