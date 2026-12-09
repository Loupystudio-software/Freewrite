import React, { useMemo, useState } from "react";
import {
  MOODBOARD_COLORS,
  moodboardColor,
  relationshipStylesInUse,
  toLoveHateDatabase,
  type Project,
  type RelationshipLine,
} from "@freewrite/core";
import { ArrowLeft, ArrowRight, Crosshair, ExternalLink, Save } from "lucide-react";
import { PROJECT_GRAPH_ID, useRelationshipStore } from "../../stores/relationshipStore";
import { findEntity, KIND_LABELS, setEntityFields, useRelationshipData } from "../../features/relationships/relationships";
import { RelationshipFieldsEditor } from "../relationships/RelationshipFieldsEditor";
import { useLocationStore } from "../../stores/locationStore";
import { useDocumentStore } from "../../stores/documentStore";
import { playUiSound } from "../../features/audio/uiSounds";
import { useShallow } from "zustand/react/shallow";

const COLOR_NAMES = Object.keys(MOODBOARD_COLORS).filter((c) => c !== "white");

/** Details of the open relationship graph, the selected entity's relationships, and the styles. */
export function RelationshipInspector({ graphId, project }: { graphId: string; project: Project }) {
  const isProjectGraph = graphId === PROJECT_GRAPH_ID;
  const graph = project.relationshipGraphs?.find((g) => g.id === graphId);
  const { selectedId, select, updateGraph, updateView, createGraph, projectView, upsertStyle } = useRelationshipStore(
    useShallow((s) => ({ selectedId: s.selectedId, select: s.select, updateGraph: s.updateGraph, updateView: s.updateView, createGraph: s.createGraph, projectView: s.projectView, upsertStyle: s.upsertStyle }))
  );
  const data = useRelationshipData(project);
  const selected = findEntity(project, selectedId);
  const styles = useMemo(() => relationshipStylesInUse(data, project.relationshipStyles), [data, project.relationshipStyles]);
  const loveHate = useMemo(() => toLoveHateDatabase(project), [project]);
  const [openStyle, setOpenStyle] = useState<string | null>(null);
  const label = (id: string) => data.nodes.find((n) => n.id === id)?.label ?? "?";
  const incoming = selected ? data.edges.filter((e) => e.targetId === selected.id) : [];

  return (
    <div className="flex-1 overflow-y-auto p-3 space-y-3 text-xs">
      {isProjectGraph ? (
        <div className="space-y-2">
          <div className="text-[11px] text-fw-muted leading-relaxed">
            Every relationship in the project. Its filters stay on this computer. Save it as a graph to share a view with the team or show it in a GDD.
          </div>
          <button
            type="button"
            onClick={() => {
              const focus = findEntity(project, projectView.focusId);
              createGraph(focus ? `${focus.name} relationships` : "Relationships", { view: projectView });
              playUiSound("create");
            }}
            className="flex items-center gap-1.5 rounded border border-fw-border px-2 py-1 text-fw-text hover:border-fw-accent"
          >
            <Save size={12} /> Save as graph
          </button>
        </div>
      ) : graph ? (
        <>
          <div>
            <label className="text-fw-muted block mb-1">Title</label>
            <input
              className="w-full bg-fw-bg border border-fw-border rounded-sm px-2 py-1 text-fw-text focus:outline-none focus:border-fw-accent"
              value={graph.title}
              onChange={(e) => e.target.value.trim() && updateGraph(graph.id, { title: e.target.value })}
            />
          </div>
          <div>
            <label className="text-fw-muted block mb-1">Description</label>
            <textarea
              className="w-full bg-fw-bg border border-fw-border rounded-sm px-2 py-1 text-fw-text focus:outline-none focus:border-fw-accent resize-none leading-relaxed"
              rows={2}
              value={graph.description}
              onChange={(e) => updateGraph(graph.id, { description: e.target.value })}
            />
          </div>
        </>
      ) : null}

      <hr className="border-fw-border" />

      {selected ? (
        <div className="space-y-2" data-selected-entity={selected.name}>
          <div className="flex items-center gap-1.5">
            <div className="min-w-0 flex-1">
              <div className="text-sm font-medium text-fw-text truncate">{selected.name}</div>
              <div className="text-[10px] text-fw-muted">{KIND_LABELS[selected.kind].replace(/s$/, "")}</div>
            </div>
            <button
              type="button"
              title="Center the graph on it"
              onClick={() => updateView(graphId, { focusId: selected.id })}
              className="p-1 rounded border border-fw-border text-fw-muted hover:text-fw-text hover:border-fw-accent"
            >
              <Crosshair size={12} />
            </button>
            {(selected.kind === "location" || selected.kind === "document") && (
              <button
                type="button"
                title="Open it"
                onClick={() =>
                  selected.kind === "location"
                    ? useLocationStore.getState().openLocation(selected.id)
                    : useDocumentStore.getState().openDocument(selected.id)
                }
                className="p-1 rounded border border-fw-border text-fw-muted hover:text-fw-text hover:border-fw-accent"
              >
                <ExternalLink size={12} />
              </button>
            )}
          </div>
          <div>
            <div className="text-fw-muted mb-1 flex items-center gap-1">
              <ArrowRight size={11} /> Relationships
            </div>
            <RelationshipFieldsEditor
              project={project}
              ownerId={selected.id}
              fields={selected.fields}
              compact
              onChange={(fields) => setEntityFields(selected.kind, selected.id, fields)}
            />
          </div>
          {incoming.length > 0 && (
            <div>
              <div className="text-fw-muted mb-1 flex items-center gap-1">
                <ArrowLeft size={11} /> Related to it by
              </div>
              <ul className="space-y-0.5">
                {incoming.map((e) => (
                  <li key={e.id}>
                    <button
                      type="button"
                      onClick={() => select(e.sourceId)}
                      className="w-full flex items-center gap-1.5 rounded px-1.5 py-1 text-left hover:bg-fw-bg"
                    >
                      <span className="h-2 w-2 rounded-full shrink-0" style={{ background: moodboardColor(styles.find((s) => s.key === e.styleKey)?.style.color) }} />
                      <span className="truncate text-fw-text">{label(e.sourceId)}</span>
                      <span className="ml-auto truncate text-fw-muted">
                        {e.style}
                        {e.affinity !== null ? ` ${e.affinity > 0 ? "+" : ""}${e.affinity}` : ""}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      ) : (
        <div className="text-[11px] text-fw-muted/80 leading-relaxed">
          Click a node to see and edit its relationships. Hover to light up its neighbors, drag to pull the graph, double-click to center on it.
        </div>
      )}

      <hr className="border-fw-border" />

      <div>
        <div className="text-fw-muted mb-1.5">Styles</div>
        {styles.length === 0 && <div className="text-[11px] text-fw-muted/70">Styles appear here once a relationship uses them.</div>}
        <ul className="space-y-0.5">
          {styles.map(({ key, style, count }) => (
            <li key={key} className="rounded hover:bg-fw-bg/60">
              <button
                type="button"
                className="w-full flex items-center gap-1.5 px-1.5 py-1 text-left"
                onClick={() => setOpenStyle(openStyle === key ? null : key)}
              >
                <svg width="22" height="8" className="shrink-0">
                  <line
                    x1="1"
                    y1="4"
                    x2="21"
                    y2="4"
                    stroke={moodboardColor(style.color)}
                    strokeWidth="2.5"
                    strokeDasharray={style.line === "dashed" ? "5 3" : style.line === "dotted" ? "1.5 3" : undefined}
                  />
                </svg>
                <span className="flex-1 truncate text-fw-text">{style.name}</span>
                {style.membership && <span className="text-[9px] uppercase tracking-wider text-violet-300">member</span>}
                <span className="text-[10px] text-fw-muted/70">{count}</span>
              </button>
              {openStyle === key && (
                <div className="px-1.5 pb-2 space-y-1.5" data-style-editor={style.name}>
                  <div className="flex flex-wrap gap-1">
                    {COLOR_NAMES.map((c) => (
                      <button
                        key={c}
                        type="button"
                        title={c}
                        onClick={() => upsertStyle({ ...style, color: c })}
                        className={`h-4 w-4 rounded-full border ${style.color === c ? "border-fw-text" : "border-transparent"}`}
                        style={{ background: moodboardColor(c) }}
                      />
                    ))}
                  </div>
                  <div className="flex gap-1">
                    {(["solid", "dashed", "dotted"] as RelationshipLine[]).map((l) => (
                      <button
                        key={l}
                        type="button"
                        onClick={() => upsertStyle({ ...style, line: l })}
                        className={`flex-1 rounded border px-1 py-0.5 text-[10px] capitalize ${
                          style.line === l ? "border-fw-accent text-fw-text" : "border-fw-border text-fw-muted"
                        }`}
                      >
                        {l}
                      </button>
                    ))}
                  </div>
                  <label className="flex items-start gap-1.5 text-[11px] text-fw-muted leading-snug">
                    <input
                      type="checkbox"
                      checked={style.membership}
                      onChange={(e) => upsertStyle({ ...style, membership: e.target.checked })}
                      className="mt-0.5"
                    />
                    <span>Membership: in Love/Hate the target becomes a parent faction (e.g. "Member of" a guild).</span>
                  </label>
                </div>
              )}
            </li>
          ))}
        </ul>
      </div>

      <hr className="border-fw-border" />

      <div className="text-[11px] text-fw-muted leading-relaxed space-y-1" data-love-hate-summary="">
        <div className="font-semibold text-fw-muted">Love/Hate</div>
        <div>
          {loveHate.factions.length} factions, {loveHate.factions.reduce((n, f) => n + f.relationships.length, 0)} relationships,{" "}
          {loveHate.factions.reduce((n, f) => n + f.parents.length, 0)} memberships.
        </div>
        {loveHate.warnings.length > 0 && (
          <details>
            <summary className="cursor-pointer text-amber-400">
              {loveHate.warnings.length} left out
            </summary>
            <ul className="mt-1 space-y-0.5 list-disc pl-4">
              {loveHate.warnings.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          </details>
        )}
      </div>
    </div>
  );
}
