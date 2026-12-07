import { create } from "zustand";
import { v4 as uuidv4 } from "uuid";
import {
  DEFAULT_GRAPH_VIEW,
  type GraphEntityKind,
  type RelationshipGraph,
  type RelationshipGraphView,
  type RelationshipStyle,
} from "@freewrite/core";
import { useProjectStore } from "./projectStore";
import { useDocumentStore } from "./documentStore";
import { collaborationManager } from "../features/collaboration/collaborationManager";

/** Id of the project-wide graph (not a file: its filters are local). */
export const PROJECT_GRAPH_ID = "project";

interface RelationshipStoreState {
  /** Open graph: a saved graph's id, or PROJECT_GRAPH_ID. */
  activeGraphId: string | null;
  /** Entity selected in the open graph. */
  selectedId: string | null;
  /** Filters of the project-wide graph, kept on this computer. */
  projectView: RelationshipGraphView;

  openGraph: (id: string) => void;
  closeGraph: () => void;
  select: (id: string | null) => void;
  createGraph: (title: string, opts?: { open?: boolean; view?: Partial<RelationshipGraphView> }) => string;
  updateGraph: (id: string, patch: Partial<Omit<RelationshipGraph, "id">>) => void;
  deleteGraph: (id: string) => void;
  /** Changes the filters of a saved graph, or of the project-wide one. */
  updateView: (id: string, patch: Partial<RelationshipGraphView>) => void;
  /** Adds or changes a style's look, by name. */
  upsertStyle: (style: RelationshipStyle, previousName?: string) => void;
}

export function getRelationshipGraph(id: string | null | undefined): RelationshipGraph | undefined {
  if (!id) return undefined;
  return useProjectStore.getState().project?.relationshipGraphs?.find((g) => g.id === id);
}

function loadProjectView(): RelationshipGraphView {
  try {
    const raw = localStorage.getItem("fw_project_graph_view");
    if (raw) return { ...DEFAULT_GRAPH_VIEW, ...JSON.parse(raw) };
  } catch {
    // ignore
  }
  return DEFAULT_GRAPH_VIEW;
}

export const ALL_GRAPH_KINDS: GraphEntityKind[] = ["actor", "item", "location", "document"];

export const useRelationshipStore = create<RelationshipStoreState>((set, get) => ({
  activeGraphId: null,
  selectedId: null,
  projectView: loadProjectView(),

  openGraph: (id) => {
    useDocumentStore.getState().setViewMode("relationships");
    if (get().activeGraphId !== id) set({ activeGraphId: id, selectedId: null });
  },

  closeGraph: () => {
    useDocumentStore.getState().setViewMode("canvas");
    set({ activeGraphId: null, selectedId: null });
  },

  select: (id) => set({ selectedId: id }),

  createGraph: (title, opts = {}) => {
    const now = new Date().toISOString();
    const graph: RelationshipGraph = {
      id: uuidv4(),
      title: title.trim() || "Relationships",
      description: "",
      ...DEFAULT_GRAPH_VIEW,
      ...opts.view,
      createdAt: now,
      updatedAt: now,
      metadata: {},
    };
    useProjectStore.getState().setRelationshipGraphs((gs) => [...gs, graph]);
    collaborationManager.syncRelationshipGraph(graph);
    if (opts.open !== false) get().openGraph(graph.id);
    return graph.id;
  },

  updateGraph: (id, patch) => {
    useProjectStore.getState().setRelationshipGraphs((gs) =>
      gs.map((g) => (g.id === id ? { ...g, ...patch, updatedAt: new Date().toISOString() } : g))
    );
    const graph = getRelationshipGraph(id);
    if (graph) collaborationManager.syncRelationshipGraph(graph);
  },

  deleteGraph: (id) => {
    useProjectStore.getState().setRelationshipGraphs((gs) => gs.filter((g) => g.id !== id));
    collaborationManager.removeRelationshipGraph(id);
    if (get().activeGraphId === id) get().closeGraph();
  },

  updateView: (id, patch) => {
    if (id === PROJECT_GRAPH_ID) {
      const projectView = { ...get().projectView, ...patch };
      try {
        localStorage.setItem("fw_project_graph_view", JSON.stringify(projectView));
      } catch {
        // ignore
      }
      set({ projectView });
      return;
    }
    get().updateGraph(id, patch);
  },

  upsertStyle: (style, previousName) => {
    const key = (previousName ?? style.name).trim().toLowerCase();
    useProjectStore.getState().setRelationshipStyles((list) => {
      const at = list.findIndex((s) => s.name.trim().toLowerCase() === key);
      if (at < 0) return [...list, style];
      const next = list.slice();
      next[at] = style;
      return next;
    });
  },
}));
