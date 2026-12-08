import React, { useMemo, useState } from "react";
import {
  filterRelationshipGraph,
  moodboardColor,
  relationshipStylesInUse,
  type GraphEntityKind,
  type Project,
  type RelationshipGraphView,
} from "@freewrite/core";
import { ChevronDown, ChevronRight, Crosshair, Network, Search, SlidersHorizontal, X } from "lucide-react";
import { RelationshipGraphCanvas } from "./RelationshipGraphCanvas";
import { ALL_GRAPH_KINDS, PROJECT_GRAPH_ID, useRelationshipStore } from "../../stores/relationshipStore";
import { KIND_COLORS, KIND_LABELS, useRelationshipData } from "../../features/relationships/relationships";
import { useCanEditFile } from "../../features/collaboration/roles";
import { playUiSound } from "../../features/audio/uiSounds";

function Toggle({ on, onChange, label, color, count }: { on: boolean; onChange: (v: boolean) => void; label: string; color?: string; count?: number }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={() => {
        onChange(!on);
        playUiSound("click");
      }}
      className={`w-full flex items-center gap-2 rounded px-1.5 py-1 text-left transition-colors hover:bg-fw-bg ${on ? "text-fw-text" : "text-fw-muted/60"}`}
    >
      {color !== undefined && <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: color, opacity: on ? 1 : 0.35 }} />}
      <span className="flex-1 truncate">{label}</span>
      {count !== undefined && <span className="text-[10px] text-fw-muted/70">{count}</span>}
      <span className={`relative h-3.5 w-6 shrink-0 rounded-full transition-colors ${on ? "bg-fw-accent" : "bg-fw-border"}`}>
        <span className={`absolute top-0.5 h-2.5 w-2.5 rounded-full bg-white transition-all ${on ? "left-3" : "left-0.5"}`} />
      </span>
    </button>
  );
}

function Group({ title, children, defaultOpen = true }: { title: string; children: React.ReactNode; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="border-t border-fw-border/60 first:border-t-0">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="w-full flex items-center gap-1 px-2 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-fw-muted hover:text-fw-text"
      >
        {open ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
        {title}
      </button>
      {open && <div className="px-1.5 pb-2 space-y-0.5">{children}</div>}
    </div>
  );
}

/**
 * A relationship graph: the whole project's (button at the bottom of the
 * sidebar) or a saved one with its own filters.
 */
export function RelationshipGraphEditor({ graphId, project }: { graphId: string; project: Project }) {
  const isProjectGraph = graphId === PROJECT_GRAPH_ID;
  const saved = isProjectGraph ? undefined : project.relationshipGraphs?.find((g) => g.id === graphId);
  const projectView = useRelationshipStore((s) => s.projectView);
  const updateView = useRelationshipStore((s) => s.updateView);
  const selectedId = useRelationshipStore((s) => s.selectedId);
  const select = useRelationshipStore((s) => s.select);
  const canEdit = useCanEditFile(isProjectGraph ? null : graphId);
  // Readers can still play with a saved graph's filters; nothing is written.
  const [localView, setLocalView] = useState<RelationshipGraphView | null>(null);
  const view: RelationshipGraphView = localView ?? (saved ? saved : projectView);
  const setView = (patch: Partial<RelationshipGraphView>) => {
    if (!isProjectGraph && !canEdit) setLocalView({ ...view, ...patch });
    else updateView(graphId, patch);
  };
  const [panelOpen, setPanelOpen] = useState(true);
  const [search, setSearch] = useState("");
  const [labels, setLabels] = useState(() => localStorage.getItem("fw_graph_labels") !== "0");

  const data = useRelationshipData(project);
  const filtered = useMemo(() => filterRelationshipGraph(data, view), [data, view]);
  const styles = useMemo(() => relationshipStylesInUse(data, project.relationshipStyles), [data, project.relationshipStyles]);
  const hidden = new Set(view.hiddenStyles);
  const focusNode = data.nodes.find((n) => n.id === view.focusId);
  const kindCounts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const n of data.nodes) c[n.kind] = (c[n.kind] ?? 0) + 1;
    return c;
  }, [data.nodes]);

  const title = isProjectGraph ? "Project relationships" : saved?.title ?? "Relationships";

  return (
    <div className="fw-backdrop-tinted flex-1 relative overflow-hidden" style={{ background: "rgb(var(--fw-canvas))" }}>
      <RelationshipGraphCanvas
        data={filtered}
        styles={project.relationshipStyles}
        selectedId={selectedId}
        focusId={view.focusId}
        showLabels={labels}
        search={search}
        padRight={panelOpen ? 260 : 0}
        onSelect={select}
        onOpen={(n) => {
          setView({ focusId: n.id });
          select(n.id);
          playUiSound("open");
        }}
      />

      {/* Title and focus chip */}
      <div className="pointer-events-none absolute left-3 top-3 flex items-center gap-2">
        <div className="pointer-events-auto flex items-center gap-1.5 rounded border border-fw-border bg-fw-panel/90 px-2 py-1 text-xs text-fw-text shadow">
          <Network size={13} className="text-violet-400" />
          <span className="font-medium">{title}</span>
          <span className="text-fw-muted/70">
            · {filtered.nodes.length} / {data.nodes.length} · {filtered.edges.length} links
          </span>
        </div>
        {focusNode && (
          <div className="pointer-events-auto flex items-center gap-1 rounded border border-fw-accent/50 bg-fw-accent/15 px-2 py-1 text-xs text-fw-text shadow">
            <Crosshair size={12} className="text-fw-accent" />
            <span>
              Around <b>{focusNode.label}</b>, {view.depth} step{view.depth > 1 ? "s" : ""}
            </span>
            <button type="button" className="ml-1 text-fw-muted hover:text-fw-text" title="Show the whole project" onClick={() => setView({ focusId: null })}>
              <X size={12} />
            </button>
          </div>
        )}
      </div>

      {filtered.nodes.length === 0 && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="max-w-sm text-center text-xs text-fw-muted leading-relaxed">
            {data.edges.length === 0 ? (
              <>
                <div className="text-sm text-fw-text mb-1">No relationships yet</div>
                Give actors a Relationship field in the Actors window, or pick an entity here with "Show orphans" on and add relationships from the inspector.
              </>
            ) : (
              "Nothing matches these filters."
            )}
          </div>
        </div>
      )}

      {/* Filter panel, Obsidian style */}
      <div className="absolute right-3 top-3 w-60 rounded border border-fw-border bg-fw-panel/95 text-xs shadow-lg backdrop-blur-sm" onPointerDown={(e) => e.stopPropagation()}>
        <button
          type="button"
          onClick={() => setPanelOpen(!panelOpen)}
          className="w-full flex items-center gap-1.5 px-2 py-1.5 text-fw-muted hover:text-fw-text"
          title={panelOpen ? "Hide filters" : "Show filters"}
        >
          <SlidersHorizontal size={13} />
          <span className="flex-1 text-left font-medium">Filters</span>
          {panelOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
        </button>
        {panelOpen && (
          <div className="max-h-[70vh] overflow-y-auto border-t border-fw-border/60">
            <div className="p-2">
              <div className="relative">
                <Search size={12} className="absolute left-2 top-1/2 -translate-y-1/2 text-fw-muted" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search names…"
                  className="w-full rounded border border-fw-border bg-fw-bg py-1 pl-6 pr-2 text-fw-text focus:border-fw-accent focus:outline-none"
                />
              </div>
            </div>
            <Group title="Relationship styles">
              {styles.length === 0 ? (
                <div className="px-1.5 text-[11px] text-fw-muted/70">No styles yet.</div>
              ) : (
                <>
                  {styles.map((s) => (
                    <Toggle
                      key={s.key}
                      label={s.style.name}
                      color={moodboardColor(s.style.color)}
                      count={s.count}
                      on={!hidden.has(s.key)}
                      onChange={(on) =>
                        setView({ hiddenStyles: on ? view.hiddenStyles.filter((k) => k !== s.key) : [...view.hiddenStyles, s.key] })
                      }
                    />
                  ))}
                  <div className="flex gap-1 px-1.5 pt-1">
                    <button type="button" className="text-[10px] text-fw-muted hover:text-fw-text" onClick={() => setView({ hiddenStyles: [] })}>
                      All
                    </button>
                    <span className="text-fw-muted/40">·</span>
                    <button
                      type="button"
                      className="text-[10px] text-fw-muted hover:text-fw-text"
                      onClick={() => setView({ hiddenStyles: styles.map((s) => s.key) })}
                    >
                      None
                    </button>
                  </div>
                </>
              )}
            </Group>
            <Group title="Show">
              {ALL_GRAPH_KINDS.map((k: GraphEntityKind) => (
                <Toggle
                  key={k}
                  label={KIND_LABELS[k]}
                  color={KIND_COLORS[k]}
                  count={kindCounts[k] ?? 0}
                  on={!view.hiddenKinds.includes(k)}
                  onChange={(on) => setView({ hiddenKinds: on ? view.hiddenKinds.filter((x) => x !== k) : [...view.hiddenKinds, k] })}
                />
              ))}
              <Toggle label="Orphans" on={view.showOrphans} onChange={(on) => setView({ showOrphans: on })} />
              <Toggle
                label="Labels"
                on={labels}
                onChange={(on) => {
                  setLabels(on);
                  localStorage.setItem("fw_graph_labels", on ? "1" : "0");
                }}
              />
            </Group>
            <Group title="Local graph">
              <div className="px-1.5 space-y-2">
                <select
                  value={view.focusId ?? ""}
                  onChange={(e) => setView({ focusId: e.target.value || null })}
                  className="w-full rounded border border-fw-border bg-fw-bg px-1.5 py-1 text-fw-text focus:border-fw-accent focus:outline-none"
                >
                  <option value="">Whole project</option>
                  {ALL_GRAPH_KINDS.map((k) => {
                    const list = data.nodes.filter((n) => n.kind === k);
                    return list.length ? (
                      <optgroup key={k} label={KIND_LABELS[k]}>
                        {list.map((n) => (
                          <option key={n.id} value={n.id}>
                            {n.label}
                          </option>
                        ))}
                      </optgroup>
                    ) : null;
                  })}
                </select>
                <label className={`flex items-center gap-2 ${view.focusId ? "" : "opacity-40"}`}>
                  <span className="text-fw-muted">Depth</span>
                  <input
                    type="range"
                    min={1}
                    max={5}
                    value={view.depth}
                    disabled={!view.focusId}
                    onChange={(e) => setView({ depth: Number(e.target.value) })}
                    className="flex-1 accent-[rgb(var(--fw-accent))]"
                  />
                  <span className="w-3 text-right text-fw-text">{view.depth}</span>
                </label>
                <div className="text-[10px] text-fw-muted/70 leading-relaxed">Double-click a node to center the graph on it.</div>
              </div>
            </Group>
          </div>
        )}
      </div>
    </div>
  );
}
