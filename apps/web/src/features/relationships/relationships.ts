import { useMemo } from "react";
import {
  buildRelationshipGraph,
  type CustomField,
  type GraphEntityKind,
  type Project,
  type RelationshipGraphData,
} from "@freewrite/core";
import { useProjectStore } from "../../stores/projectStore";
import { useLocationStore } from "../../stores/locationStore";
import { useDocumentStore } from "../../stores/documentStore";

/** The project's relationships, rebuilt only when an entity list changes. */
export function useRelationshipData(project: Project | null): RelationshipGraphData {
  const actors = project?.actors;
  const items = project?.items;
  const locations = project?.locations;
  const documents = project?.documents;
  return useMemo(
    () => buildRelationshipGraph({ actors: actors ?? [], items, locations, documents }),
    [actors, items, locations, documents]
  );
}

export interface EntityRef {
  kind: GraphEntityKind;
  id: string;
  name: string;
  externalId?: number | null;
  fields: CustomField[];
}

/** Every entity a relationship can point to, by kind. */
export function listEntities(project: Project): EntityRef[] {
  return [
    ...project.actors.map((a) => ({ kind: "actor" as const, id: a.id, name: a.name, externalId: a.externalId, fields: a.fields })),
    ...(project.items ?? []).map((i) => ({ kind: "item" as const, id: i.id, name: i.name, externalId: i.externalId, fields: i.fields })),
    ...(project.locations ?? []).map((l) => ({ kind: "location" as const, id: l.id, name: l.name, externalId: l.externalId, fields: l.fields })),
    ...(project.documents ?? []).map((d) => ({ kind: "document" as const, id: d.id, name: d.title, externalId: d.externalId, fields: d.fields })),
  ];
}

export function findEntity(project: Project, id: string | null | undefined): EntityRef | undefined {
  if (!id) return undefined;
  return listEntities(project).find((e) => e.id === id);
}

/** Saves an entity's custom fields through the store that owns it. */
export function setEntityFields(kind: GraphEntityKind, id: string, fields: CustomField[]): void {
  const store = useProjectStore.getState();
  if (kind === "actor") store.updateActor(id, { fields });
  else if (kind === "item") store.updateItem(id, { fields });
  else if (kind === "location") useLocationStore.getState().updateLocation(id, { fields });
  else useDocumentStore.getState().updateDocument(id, { fields });
}

export const KIND_LABELS: Record<GraphEntityKind, string> = {
  actor: "Actors",
  item: "Quests & items",
  location: "Locations",
  document: "Documents",
};

/** Node fill for entities without a color of their own. */
export const KIND_COLORS: Record<GraphEntityKind, string> = {
  actor: "#3b82f6",
  item: "#f59e0b",
  location: "#10b981",
  document: "#38bdf8",
};
