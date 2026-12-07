import type { CustomField } from "../models/customField.js";
import {
  isRelationshipField,
  parseRelationshipValue,
  resolveStyle,
  type GraphEntityKind,
  type RelationshipGraphView,
  type RelationshipStyle,
  type RelationshipTable,
} from "../models/relationship.js";

// Builds the relationship graph of a project from its relationship fields,
// and applies a graph's filters. Pure: shared by the editor, GDD previews
// and the Love/Hate mapping.

interface Entity {
  id: string;
  externalId?: number | null;
  fields?: CustomField[];
}

/** The parts of a project the graph reads. */
export interface RelationshipSource {
  actors: (Entity & { name: string; isPlayer?: boolean; color?: string })[];
  items?: (Entity & { name: string; isItem?: boolean })[];
  locations?: (Entity & { name: string; color?: string })[];
  documents?: (Entity & { title: string })[];
  relationshipStyles?: RelationshipStyle[];
}

export interface GraphNode {
  id: string;
  kind: GraphEntityKind;
  label: string;
  /** Actor or location color, if any. */
  color: string | null;
  isPlayer: boolean;
  /** Quests and items share a kind; this tells them apart. */
  isQuest: boolean;
}

export interface GraphEdge {
  /** "<source id>:<field index>": stable while fields keep their order. */
  id: string;
  sourceId: string;
  targetId: string;
  /** Style name as written in the field. */
  style: string;
  /** Lower-case style name, the filter key. */
  styleKey: string;
  affinity: number | null;
  traits: Record<string, number>;
  /** Title of the field it comes from. */
  fieldTitle: string;
}

export interface RelationshipGraphData {
  nodes: GraphNode[];
  edges: GraphEdge[];
  /** Fields whose target is missing, for warnings. */
  broken: { sourceId: string; fieldTitle: string; value: string }[];
}

const kindOfTable: Record<RelationshipTable, GraphEntityKind> = { Actor: "actor", Item: "item", Location: "location" };

/** Every entity of the project as a node, in a stable order. */
function allNodes(project: RelationshipSource): GraphNode[] {
  return [
    ...project.actors.map((a) => ({ id: a.id, kind: "actor" as const, label: a.name, color: a.color ?? null, isPlayer: !!a.isPlayer, isQuest: false })),
    ...(project.items ?? []).map((i) => ({ id: i.id, kind: "item" as const, label: i.name, color: null, isPlayer: false, isQuest: i.isItem === false })),
    ...(project.locations ?? []).map((l) => ({ id: l.id, kind: "location" as const, label: l.name, color: l.color ?? null, isPlayer: false, isQuest: false })),
    ...(project.documents ?? []).map((d) => ({ id: d.id, kind: "document" as const, label: d.title, color: null, isPlayer: false, isQuest: false })),
  ];
}

function sources(project: RelationshipSource): Entity[] {
  return [...project.actors, ...(project.items ?? []), ...(project.locations ?? []), ...(project.documents ?? [])];
}

/** Finds what a relationship field points to: DS4U ID in its table, or a GUID anywhere. */
export function makeTargetResolver(project: RelationshipSource): (table: RelationshipTable | null, ref: string) => string | null {
  const byExt: Record<RelationshipTable, Map<string, string>> = { Actor: new Map(), Item: new Map(), Location: new Map() };
  const add = (t: RelationshipTable, list: Entity[] | undefined) => {
    for (const e of list ?? []) {
      if (e.externalId === null || e.externalId === undefined) continue;
      const key = String(e.externalId);
      if (!byExt[t].has(key)) byExt[t].set(key, e.id);
    }
  };
  add("Actor", project.actors);
  add("Item", project.items);
  add("Location", project.locations);
  const ids = new Set(sources(project).map((e) => e.id));
  return (table, ref) => {
    if (table) return byExt[table].get(ref) ?? (ids.has(ref) ? ref : null);
    return ids.has(ref) ? ref : null;
  };
}

/** How a field should name a target: its DS4U ID when it has one, else its GUID. */
export function relationshipTargetRef(
  kind: GraphEntityKind,
  entity: { id: string; externalId?: number | null }
): { table: RelationshipTable | null; ref: string } {
  const table: RelationshipTable | null = kind === "actor" ? "Actor" : kind === "item" ? "Item" : kind === "location" ? "Location" : null;
  if (table && typeof entity.externalId === "number") return { table, ref: String(entity.externalId) };
  return { table: null, ref: entity.id };
}

export function buildRelationshipGraph(project: RelationshipSource): RelationshipGraphData {
  const nodes = allNodes(project);
  const resolve = makeTargetResolver(project);
  const edges: GraphEdge[] = [];
  const broken: RelationshipGraphData["broken"] = [];
  for (const src of sources(project)) {
    (src.fields ?? []).forEach((f, i) => {
      if (!isRelationshipField(f)) return;
      const v = parseRelationshipValue(f.value);
      if (!v) return;
      const targetId = resolve(v.table, v.ref);
      if (!targetId) {
        broken.push({ sourceId: src.id, fieldTitle: f.title, value: f.value });
        return;
      }
      const style = v.style || "Related";
      edges.push({
        id: `${src.id}:${i}`,
        sourceId: src.id,
        targetId,
        style,
        styleKey: style.trim().toLowerCase(),
        affinity: v.affinity,
        traits: v.traits,
        fieldTitle: f.title,
      });
    });
  }
  return { nodes, edges, broken };
}

export interface StyleSummary {
  key: string;
  style: RelationshipStyle;
  count: number;
}

/** Styles in use (with their look), plus defined ones nobody uses yet. */
export function relationshipStylesInUse(data: RelationshipGraphData, styles: RelationshipStyle[] | undefined): StyleSummary[] {
  const out = new Map<string, StyleSummary>();
  for (const e of data.edges) {
    const cur = out.get(e.styleKey);
    if (cur) cur.count++;
    else out.set(e.styleKey, { key: e.styleKey, style: resolveStyle(styles, e.style), count: 1 });
  }
  for (const s of styles ?? []) {
    const key = s.name.trim().toLowerCase();
    if (!out.has(key)) out.set(key, { key, style: s, count: 0 });
  }
  return [...out.values()].sort((a, b) => b.count - a.count || a.style.name.localeCompare(b.style.name));
}

/**
 * What a graph shows: edges of visible styles between visible kinds, around
 * the focus up to its depth (both directions), and the nodes they touch.
 * Orphans (no visible edge) only show when asked, and never in a local graph.
 */
export function filterRelationshipGraph(data: RelationshipGraphData, view: RelationshipGraphView): RelationshipGraphData {
  const hiddenStyles = new Set(view.hiddenStyles.map((s) => s.toLowerCase()));
  const hiddenKinds = new Set(view.hiddenKinds);
  const nodeById = new Map(data.nodes.map((n) => [n.id, n]));
  const kindOk = (id: string) => {
    const n = nodeById.get(id);
    return !!n && !hiddenKinds.has(n.kind);
  };
  let edges = data.edges.filter((e) => !hiddenStyles.has(e.styleKey) && kindOk(e.sourceId) && kindOk(e.targetId));
  let keep: Set<string>;
  if (view.focusId && nodeById.has(view.focusId)) {
    keep = new Set([view.focusId]);
    let frontier = new Set([view.focusId]);
    for (let d = 0; d < view.depth && frontier.size; d++) {
      const next = new Set<string>();
      for (const e of edges) {
        if (frontier.has(e.sourceId) && !keep.has(e.targetId)) next.add(e.targetId);
        if (frontier.has(e.targetId) && !keep.has(e.sourceId)) next.add(e.sourceId);
      }
      for (const id of next) keep.add(id);
      frontier = next;
    }
    edges = edges.filter((e) => keep.has(e.sourceId) && keep.has(e.targetId));
  } else {
    keep = new Set<string>();
    for (const e of edges) {
      keep.add(e.sourceId);
      keep.add(e.targetId);
    }
    if (view.showOrphans) for (const n of data.nodes) if (!hiddenKinds.has(n.kind)) keep.add(n.id);
  }
  return { nodes: data.nodes.filter((n) => keep.has(n.id)), edges, broken: data.broken };
}

/** Number of edges touching each node (both directions). */
export function nodeDegrees(edges: GraphEdge[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const e of edges) {
    out.set(e.sourceId, (out.get(e.sourceId) ?? 0) + 1);
    out.set(e.targetId, (out.get(e.targetId) ?? 0) + 1);
  }
  return out;
}
