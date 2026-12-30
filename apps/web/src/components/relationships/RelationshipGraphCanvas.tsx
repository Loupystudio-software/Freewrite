import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ForceLayout,
  moodboardColor,
  nodeDegrees,
  resolveStyle,
  type GraphNode,
  type RelationshipGraphData,
  type RelationshipStyle,
} from "@freewrite/core";
import { isMotionReduced } from "../../features/motion/motion";
import { ViewControls, zoomControls } from "../toolbar/ViewControls";
import { leafName } from "../../features/naming/pathTree";
import { KIND_COLORS } from "../../features/relationships/relationships";

// Obsidian-style graph: nodes pushed apart, links pulling them together,
// sized by how connected they are. Hover lights up a node and its neighbors;
// drag a node to pull the graph around; wheel zooms, dragging space pans.

interface Props {
  data: RelationshipGraphData;
  styles: RelationshipStyle[] | undefined;
  selectedId?: string | null;
  focusId?: string | null;
  /** Static preview (GDD sections): settles at once, no interaction. */
  preview?: boolean;
  showLabels?: boolean;
  /** Text typed in the search box: matching nodes stand out. */
  search?: string;
  onSelect?: (id: string | null) => void;
  /** Double-click on a node. */
  onOpen?: (node: GraphNode) => void;
  height?: number;
  /** Room kept free on the right (a panel over the canvas), in pixels. */
  padRight?: number;
}

interface View {
  x: number;
  y: number;
  k: number;
}

const DASH: Record<string, string | undefined> = { solid: undefined, dashed: "7 5", dotted: "1.5 4" };

function nodeRadius(degree: number): number {
  return 7 + Math.sqrt(degree) * 3.2;
}

/** The node's shape, centered on 0,0: actors round, quests diamonds, locations square, documents a page. */
function NodeShape({ node, r, fill, stroke, strokeWidth }: { node: GraphNode; r: number; fill: string; stroke: string; strokeWidth: number }) {
  const common = { fill, stroke, strokeWidth };
  if (node.kind === "item") {
    const d = r * 1.25;
    return <polygon points={`0,${-d} ${d},0 0,${d} ${-d},0`} {...common} />;
  }
  if (node.kind === "location") return <rect x={-r} y={-r} width={r * 2} height={r * 2} rx={2} {...common} />;
  if (node.kind === "document") return <rect x={-r * 0.8} y={-r * 1.05} width={r * 1.6} height={r * 2.1} rx={1.5} {...common} />;
  return <circle r={r} {...common} />;
}

export function RelationshipGraphCanvas({
  data,
  styles,
  selectedId = null,
  focusId = null,
  preview = false,
  showLabels = true,
  search = "",
  onSelect,
  onOpen,
  height,
  padRight = 0,
}: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const layoutRef = useRef<ForceLayout | null>(null);
  if (!layoutRef.current) layoutRef.current = new ForceLayout();
  const layout = layoutRef.current;
  const [, setFrame] = useState(0);
  const [size, setSize] = useState({ w: 800, h: height ?? 600 });
  const [view, setView] = useState<View>({ x: 0, y: 0, k: 1 });
  const [hover, setHover] = useState<string | null>(null);
  /** The view follows the graph while it settles, until the user moves it. */
  const autoFit = useRef(true);
  const drag = useRef<
    | { kind: "node"; id: string; moved: boolean; startX: number; startY: number }
    | { kind: "pan"; startX: number; startY: number; view: View; moved: boolean }
    | null
  >(null);

  const degrees = useMemo(() => nodeDegrees(data.edges), [data.edges]);

  // Feed the layout the graph; nodes already placed keep their place.
  const graphKey = useMemo(
    () => data.nodes.map((n) => n.id).join(",") + "|" + data.edges.map((e) => `${e.sourceId}>${e.targetId}`).join(","),
    [data]
  );
  useEffect(() => {
    const fresh = layout.nodes.length === 0;
    layout.setGraph(
      data.nodes.map((n) => ({ id: n.id, weight: 1 + Math.sqrt(degrees.get(n.id) ?? 0) * 0.4 })),
      data.edges.map((e) => ({ source: e.sourceId, target: e.targetId }))
    );
    layout.reheat(fresh ? 1 : 0.5);
    if (preview || isMotionReduced()) layout.run(500);
    autoFit.current = autoFit.current || fresh;
    setFrame((f) => f + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [graphKey]);

  // Size of the box.
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: height ?? el.clientHeight }));
    ro.observe(el);
    setSize({ w: el.clientWidth, h: height ?? el.clientHeight });
    return () => ro.disconnect();
  }, [height]);

  const fit = useCallback(() => {
    const b = layout.bounds();
    if (!b) return setView({ x: size.w / 2, y: size.h / 2, k: 1 });
    const pad = preview ? 40 : 60;
    const w = Math.max(size.w - padRight, 200);
    const k = Math.min((w - pad * 2) / Math.max(b.width, 1), (size.h - pad * 2) / Math.max(b.height, 1), preview ? 1.4 : 1.6);
    setView({ k, x: w / 2 - (b.x + b.width / 2) * k, y: size.h / 2 - (b.y + b.height / 2) * k });
  }, [layout, size.w, size.h, preview, padRight]);

  // Animation loop while the simulation is warm.
  useEffect(() => {
    if (preview) {
      fit();
      return;
    }
    let raf = 0;
    const loop = () => {
      if (!layout.settled) {
        layout.tick();
        if (autoFit.current) fit();
        setFrame((f) => f + 1);
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [layout, preview, fit]);

  useEffect(() => {
    if (autoFit.current || preview) fit();
  }, [size.w, size.h, fit, preview]);

  const toWorld = (clientX: number, clientY: number) => {
    const rect = wrapRef.current!.getBoundingClientRect();
    return { x: (clientX - rect.left - view.x) / view.k, y: (clientY - rect.top - view.y) / view.k };
  };

  // Wheel zoom around the pointer (non-passive, so the page doesn't scroll).
  useEffect(() => {
    const el = wrapRef.current;
    if (!el || preview) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      autoFit.current = false;
      const rect = el.getBoundingClientRect();
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;
      setView((v) => {
        const k = Math.min(4, Math.max(0.15, v.k * Math.exp(-e.deltaY * 0.0015)));
        return { k, x: px - ((px - v.x) / v.k) * k, y: py - ((py - v.y) / v.k) * k };
      });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [preview]);

  // Zoom buttons (#165): around the view's center, like the dialogue canvas's.
  const zoomBy = (f: number) => {
    autoFit.current = false;
    const cx = size.w / 2;
    const cy = size.h / 2;
    setView((v) => {
      const k = Math.min(4, Math.max(0.15, v.k * f));
      return { k, x: cx - ((cx - v.x) / v.k) * k, y: cy - ((cy - v.y) / v.k) * k };
    });
  };

  const neighbors = useMemo(() => {
    const out = new Map<string, Set<string>>();
    for (const e of data.edges) {
      if (!out.has(e.sourceId)) out.set(e.sourceId, new Set());
      if (!out.has(e.targetId)) out.set(e.targetId, new Set());
      out.get(e.sourceId)!.add(e.targetId);
      out.get(e.targetId)!.add(e.sourceId);
    }
    return out;
  }, [data.edges]);

  const lit = hover ?? (preview ? null : selectedId);
  const litSet = lit ? new Set([lit, ...(neighbors.get(lit) ?? [])]) : null;
  const q = search.trim().toLowerCase();
  const matches = q ? new Set(data.nodes.filter((n) => n.label.toLowerCase().includes(q)).map((n) => n.id)) : null;

  // Several links between the same two nodes bend apart.
  const bends = useMemo(() => {
    const groups = new Map<string, string[]>();
    for (const e of data.edges) {
      const key = [e.sourceId, e.targetId].sort().join("|");
      groups.set(key, [...(groups.get(key) ?? []), e.id]);
    }
    const out = new Map<string, number>();
    for (const ids of groups.values()) {
      if (ids.length === 1) continue;
      ids.forEach((id, i) => out.set(id, (i - (ids.length - 1) / 2) * 26));
    }
    return out;
  }, [data.edges]);

  const styleOf = (name: string) => resolveStyle(styles, name);
  const usedColors = useMemo(() => {
    const set = new Set<string>();
    for (const e of data.edges) set.add(moodboardColor(styleOf(e.style).color));
    return [...set];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.edges, styles]);
  const markerId = (color: string) => `fw-rel-arrow-${color.replace(/[^a-z0-9]/gi, "")}`;

  const onPointerDownNode = (e: React.PointerEvent, id: string) => {
    if (preview) return;
    e.stopPropagation();
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    drag.current = { kind: "node", id, moved: false, startX: e.clientX, startY: e.clientY };
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (preview || e.button !== 0) return;
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    drag.current = { kind: "pan", startX: e.clientX, startY: e.clientY, view, moved: false };
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const far = Math.hypot(e.clientX - d.startX, e.clientY - d.startY) > 3;
    if (d.kind === "node") {
      if (!d.moved && !far) return;
      d.moved = true;
      const p = toWorld(e.clientX, e.clientY);
      layout.pin(d.id, p.x, p.y);
      layout.reheat(0.3);
      autoFit.current = false;
      setFrame((f) => f + 1);
    } else {
      if (!d.moved && !far) return;
      d.moved = true;
      autoFit.current = false;
      setView({ ...d.view, x: d.view.x + e.clientX - d.startX, y: d.view.y + e.clientY - d.startY });
    }
  };

  const onPointerUp = () => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (d.kind === "node") {
      if (d.moved) {
        layout.pin(d.id, null, null);
        layout.reheat(0.2);
      } else onSelect?.(d.id);
    } else if (!d.moved) onSelect?.(null);
  };

  const zoomLabels = view.k > 0.55 || preview;
  /** World units for a size in screen pixels: previews keep text readable at any scale. */
  const px = (n: number, floor: number) => n / (preview ? view.k : Math.max(view.k, floor));
  const textColor = "rgb(var(--fw-text))";
  const mutedColor = "rgb(var(--fw-muted))";

  return (
    <div
      ref={wrapRef}
      className={`relative w-full overflow-hidden select-none ${preview ? "" : "h-full cursor-grab active:cursor-grabbing"}`}
      style={height ? { height } : undefined}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      data-graph-canvas=""
    >
      <svg width={size.w} height={size.h} className="block">
        <defs>
          {usedColors.map((c) => (
            <marker key={c} id={markerId(c)} viewBox="0 0 10 10" refX={9} refY={5} markerWidth={7} markerHeight={7} orient="auto-start-reverse">
              <path d="M0,1 L9,5 L0,9 z" fill={c} />
            </marker>
          ))}
        </defs>
        <g transform={`translate(${view.x},${view.y}) scale(${view.k})`}>
          {data.edges.map((e) => {
            const s = layout.get(e.sourceId);
            const t = layout.get(e.targetId);
            if (!s || !t) return null;
            const style = styleOf(e.style);
            const color = moodboardColor(style.color);
            const dim = litSet ? !(litSet.has(e.sourceId) && litSet.has(e.targetId) && (e.sourceId === lit || e.targetId === lit)) : false;
            const bend = bends.get(e.id) ?? 0;
            const dx = t.x - s.x;
            const dy = t.y - s.y;
            const len = Math.hypot(dx, dy) || 1;
            const nx = -dy / len;
            const ny = dx / len;
            const flip = e.sourceId < e.targetId ? 1 : -1;
            const cx = (s.x + t.x) / 2 + nx * bend * flip;
            const cy = (s.y + t.y) / 2 + ny * bend * flip;
            // Stop the arrow at the target's edge.
            const rT = nodeRadius(degrees.get(e.targetId) ?? 0) * (preview ? Math.max(1, 0.8 / view.k) : 1) + 3;
            const tx = t.x - ((t.x - cx) / (Math.hypot(t.x - cx, t.y - cy) || 1)) * rT;
            const ty = t.y - ((t.y - cy) / (Math.hypot(t.x - cx, t.y - cy) || 1)) * rT;
            const showLabel = !preview && litSet && !dim;
            return (
              <g key={e.id} style={{ opacity: dim ? 0.12 : 1, transition: "opacity 150ms" }}>
                <path
                  d={`M${s.x},${s.y} Q${cx},${cy} ${tx},${ty}`}
                  fill="none"
                  stroke={color}
                  strokeWidth={px(litSet && !dim ? 2.4 : 1.6, 0.6)}
                  strokeDasharray={DASH[style.line]}
                  markerEnd={`url(#${markerId(color)})`}
                  strokeOpacity={0.85}
                />
                {showLabel && (
                  <text
                    x={(s.x + 2 * cx + t.x) / 4}
                    y={(s.y + 2 * cy + t.y) / 4 - 4}
                    textAnchor="middle"
                    fontSize={px(11, 0.8)}
                    fill={color}
                    stroke="rgb(var(--fw-canvas))"
                    strokeWidth={px(3, 0.8)}
                    paintOrder="stroke"
                    style={{ pointerEvents: "none", fontWeight: 600 }}
                  >
                    {e.style}
                    {e.affinity !== null ? ` ${e.affinity > 0 ? "+" : ""}${e.affinity}` : ""}
                  </text>
                )}
              </g>
            );
          })}
          {data.nodes.map((n) => {
            const p = layout.get(n.id);
            if (!p) return null;
            const r = nodeRadius(degrees.get(n.id) ?? 0) * (preview ? Math.max(1, 0.8 / view.k) : 1);
            const dim = (litSet && !litSet.has(n.id)) || (matches && !matches.has(n.id));
            const fill = n.color && n.kind !== "item" && n.kind !== "document" ? n.color : KIND_COLORS[n.kind];
            const selected = n.id === selectedId;
            const focused = n.id === focusId;
            const showText = showLabels && (zoomLabels || n.id === lit || (litSet?.has(n.id) ?? false));
            return (
              <g
                key={n.id}
                transform={`translate(${p.x},${p.y})`}
                style={{ opacity: dim ? 0.18 : 1, transition: "opacity 150ms", cursor: preview ? undefined : "pointer" }}
                onPointerDown={(e) => onPointerDownNode(e, n.id)}
                onPointerEnter={() => !preview && setHover(n.id)}
                onPointerLeave={() => setHover((h) => (h === n.id ? null : h))}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  onOpen?.(n);
                }}
                data-node-id={n.id}
                data-node-label={n.label}
              >
                <title>{n.label}</title>
                {(selected || focused) && <circle r={r + 6} fill="none" stroke="rgb(var(--fw-accent))" strokeWidth={2} strokeDasharray={focused && !selected ? "3 3" : undefined} />}
                <NodeShape
                  node={n}
                  r={r}
                  fill={fill}
                  stroke={n.id === lit ? textColor : "rgb(var(--fw-canvas))"}
                  strokeWidth={n.id === lit ? 2 : 1.5}
                />
                {n.isPlayer && <circle r={r * 0.38} fill="rgb(var(--fw-canvas))" opacity={0.85} />}
                {showText && (
                  <text
                    y={r + 13}
                    textAnchor="middle"
                    fontSize={px(n.id === lit ? 12.5 : 11.5, 0.75)}
                    fill={n.id === lit ? textColor : mutedColor}
                    stroke="rgb(var(--fw-canvas))"
                    strokeWidth={px(3, 0.75)}
                    paintOrder="stroke"
                    style={{ pointerEvents: "none", fontWeight: n.id === lit || selected ? 600 : 500 }}
                  >
                    {leafName(n.label)}
                  </text>
                )}
              </g>
            );
          })}
        </g>
      </svg>
      {!preview && (
        <ViewControls
          controls={zoomControls(
            () => zoomBy(1.2),
            () => zoomBy(1 / 1.2),
            () => {
              autoFit.current = true;
              fit();
            },
            "Fit the graph in view"
          )}
        />
      )}
    </div>
  );
}
