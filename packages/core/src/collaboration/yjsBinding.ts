import * as Y from "yjs";
import type { Actor } from "../models/actor.js";
import { LegacyProjectSchema, type AnyDialogueNode, type Connection, type LegacyConversation } from "../models/legacy.js";
import {
  ENTRY_SCHEMA_VERSION,
  type Conversation,
  type Entry,
  type Link,
  type Note,
  type Frame,
  type Project,
} from "../models/entry.js";
import { migrateProjectToEntryModel } from "../migration/toEntryModel.js";
import type { Variable } from "../models/variable.js";
import type { Item } from "../models/item.js";
import type { PictureFiles } from "../assets/actorPictures.js";
import { normalizeDocumentCategory, type NarrativeDocument } from "../models/document.js";
import type { Location, LocationElement } from "../models/location.js";
import type { Moodboard, MoodboardFrame, MoodboardItem, MoodboardLink, MoodboardStroke } from "../models/moodboard.js";
import { clearTranslations, translationReader, writeTranslatedRecord } from "./translationSync.js";
import { readShared, recordToYMap, setShared, upgradeRecords, writeRecord, writeShared } from "./recordSync.js";
import type { RelationshipGraph, RelationshipStyle } from "../models/relationship.js";

/**
 * Initializes a Y.Doc structure matching the Freewrite specification from Section 7.2.
 */
export function initYDocFromProject(project: Project, existingDoc?: Y.Doc): Y.Doc {
  const doc = existingDoc || new Y.Doc();

  doc.transact(() => {
    // Project metadata map
    const projectMap = doc.getMap("project");
    projectMap.set("id", project.project.id);
    setShared(projectMap, "name", project.project.name);
    setShared(projectMap, "description", project.project.description);
    projectMap.set("author", project.project.author);
    projectMap.set("createdAt", project.project.createdAt);
    projectMap.set("updatedAt", project.project.updatedAt);

    // Document root metadata
    const rootMetaMap = doc.getMap("metadata");
    rootMetaMap.set("format", project.format);
    rootMetaMap.set("schemaVersion", project.schemaVersion);
    rootMetaMap.set("applicationVersion", project.metadata.applicationVersion);
    rootMetaMap.set("lua", project.lua ?? { customFunctions: [], enabledPacks: [] });
    // Export settings carry what a DS4U .asset import keeps for the export.
    rootMetaMap.set("exportSettings", project.metadata.exportSettings ?? {});
    rootMetaMap.set("sequencer", project.sequencer ?? { enabledPacks: [], customCommands: [], shortcuts: [] });
    rootMetaMap.set("relationshipStyles", project.relationshipStyles ?? []);
    rootMetaMap.set("fieldPresets", project.fieldPresets ?? []);
    rootMetaMap.set("localization", project.localization ?? { mainLanguage: "", languages: [] });
    // Every record below is written whole, translations included.
    clearTranslations(doc);

    // Actors map
    const actorsMap = doc.getMap("actors");
    actorsMap.clear();
    for (const actor of project.actors) {
      actorsMap.set(actor.id, recordToYMap(actor));
    }

    writePictureFiles(doc, project.pictureFiles ?? {});

    // Variables map
    const varsMap = doc.getMap("variables");
    varsMap.clear();
    for (const variable of project.variables) {
      varsMap.set(variable.id, recordToYMap(variable));
    }

    // Items map
    const itemsMap = doc.getMap("items");
    itemsMap.clear();
    if (project.items) {
      for (const it of project.items) {
        itemsMap.set(it.id, recordToYMap(it));
      }
    }

    // Documents map
    const docsMap = doc.getMap("documents");
    docsMap.clear();
    if (project.documents) {
      for (const d of project.documents) {
        docsMap.set(d.id, recordToYMap(d));
      }
    }

    // Locations map
    // Locations map: elements sync one by one (a map image isn't resent when a pin moves).
    const locsMap = doc.getMap("locations");
    locsMap.clear();
    if (project.locations) {
      for (const loc of project.locations) {
        locsMap.set(loc.id, locationToYMap(loc));
      }
    }

    // Moodboards map: items, links and strokes sync one by one.
    const boardsMap = doc.getMap("moodboards");
    boardsMap.clear();
    for (const board of project.moodboards ?? []) {
      boardsMap.set(board.id, moodboardToYMap(board));
    }

    // Relationship graphs map: each graph is a small settings object.
    const graphsMap = doc.getMap<RelationshipGraph>("relationshipGraphs");
    graphsMap.clear();
    for (const g of project.relationshipGraphs ?? []) graphsMap.set(g.id, g);

    // Conversations map
    const convsMap = doc.getMap("conversations");
    convsMap.clear();

    for (const conv of project.conversations) {
      convsMap.set(conv.id, conversationToYMap(conv));
    }
  }, "local_client");

  return doc;
}

const CONVERSATION_META_KEYS = [
  "id",
  "externalId",
  "title",
  "description",
  "actorId",
  "conversantId",
  "locationId",
  "moodboardId",
  "fields",
  "metadata",
] as const;

function conversationMeta(conv: Conversation): Record<string, unknown> {
  return {
    id: conv.id,
    externalId: conv.externalId ?? null,
    title: conv.title,
    description: conv.description,
    actorId: conv.actorId ?? null,
    conversantId: conv.conversantId ?? null,
    locationId: conv.locationId ?? null,
    moodboardId: conv.moodboardId ?? null,
    fields: conv.fields || [],
    metadata: conv.metadata || {},
  };
}

/** Entries, links and notes are Y.Maps keyed by id, so they sync one by one. */
function conversationToYMap(conv: Conversation): Y.Map<unknown> {
  const convMap = new Y.Map<unknown>();
  const meta = conversationMeta(conv);
  for (const key of CONVERSATION_META_KEYS) setShared(convMap, key, meta[key]);
  const entries = new Y.Map<unknown>();
  for (const e of conv.entries) entries.set(e.id, recordToYMap(e));
  convMap.set("entries", entries);
  const links = new Y.Map<Link>();
  for (const l of conv.links) links.set(l.id, l);
  convMap.set("links", links);
  const notes = new Y.Map<unknown>();
  for (const n of conv.notes) notes.set(n.id, recordToYMap(n));
  convMap.set("notes", notes);
  const frames = new Y.Map<Frame>();
  for (const f of conv.frames ?? []) frames.set(f.id, f);
  convMap.set("frames", frames);
  return convMap;
}

/**
 * Adds a conversation to a shared Y.Doc, or updates the metadata (title,
 * actors...) of one that already exists. Unlike initYDocFromProject, this
 * touches only that conversation and only the keys that changed, so it
 * doesn't overwrite other people's concurrent edits. Entries, links and notes
 * of an existing conversation are left alone; they sync one by one.
 */
export function syncConversationToYDoc(doc: Y.Doc, conv: Conversation): void {
  doc.transact(() => {
    const convsMap = doc.getMap("conversations");
    const existing = convsMap.get(conv.id);
    const meta = conversationMeta(conv);
    if (existing instanceof Y.Map) {
      for (const key of CONVERSATION_META_KEYS) {
        writeShared(existing, key, meta[key]);
      }
      return;
    }
    convsMap.set(conv.id, conversationToYMap(conv));
  }, "local_client");
}

/** Removes a conversation from a shared Y.Doc. */
export function removeConversationFromYDoc(doc: Y.Doc, conversationId: string): void {
  doc.transact(() => {
    doc.getMap("conversations").delete(conversationId);
  }, "local_client");
}

/**
 * Extracts a complete Project data model from a shared Y.Doc.
 */
export function extractProjectFromYDoc(doc: Y.Doc): Project {
  const projectMap = doc.getMap("project");
  const rootMetaMap = doc.getMap("metadata");

  const projectId = (projectMap.get("id") as string) || "untitled-project";
  const name = (readShared(projectMap.get("name")) as string) || "Untitled Project";
  const description = (readShared(projectMap.get("description")) as string) || "";
  const author = (projectMap.get("author") as string) || "";
  const createdAt = (projectMap.get("createdAt") as string) || new Date().toISOString();
  const updatedAt = (projectMap.get("updatedAt") as string) || new Date().toISOString();

  const translated = translationReader(doc);

  const actorsMap = doc.getMap("actors");
  const actors: Actor[] = [];
  actorsMap.forEach((actor) => {
    actors.push(translated(readShared<Actor>(actor)));
  });

  const pictureFiles: PictureFiles = {};
  doc.getMap<PictureFiles[string]>("pictureFiles").forEach((file, key) => {
    pictureFiles[key] = file;
  });

  const varsMap = doc.getMap("variables");
  const variables: Variable[] = [];
  varsMap.forEach((variable) => {
    variables.push(readShared<Variable>(variable));
  });

  const itemsMap = doc.getMap("items");
  const items: Item[] = [];
  if (itemsMap) {
    itemsMap.forEach((item) => {
      items.push(translated(readShared<Item>(item)));
    });
  }

  const docsMap = doc.getMap("documents");
  const documents: NarrativeDocument[] = [];
  if (docsMap) {
    docsMap.forEach((raw) => {
      const d = readShared<NarrativeDocument>(raw);
      // Rooms can still hold documents with a removed category.
      const category = normalizeDocumentCategory(d.category);
      documents.push(category === d.category ? d : { ...d, category });
    });
  }

  const locations: Location[] = [];
  doc.getMap("locations").forEach((raw) => {
    // Rooms from before per-element sync hold each location as one plain object.
    locations.push(raw instanceof Y.Map ? locationFromYMap(raw) : (raw as Location));
  });

  const moodboards: Moodboard[] = [];
  doc.getMap("moodboards").forEach((raw) => {
    if (raw instanceof Y.Map) moodboards.push(moodboardFromYMap(raw));
  });

  const relationshipGraphs: RelationshipGraph[] = [];
  doc.getMap<RelationshipGraph>("relationshipGraphs").forEach((g) => relationshipGraphs.push(g));

  const convsMap = doc.getMap("conversations");
  const conversations: Conversation[] = [];
  const legacy: LegacyConversation[] = [];

  convsMap.forEach((convMapRaw) => {
    if (!(convMapRaw instanceof Y.Map)) return;
    const convMap = convMapRaw;
    const values = <T,>(key: string): T[] => {
      const out: T[] = [];
      const m = convMap.get(key);
      if (m instanceof Y.Map) m.forEach((v) => out.push(readShared<T>(v)));
      return out;
    };
    const meta = {
      id: convMap.get("id") as string,
      externalId: (convMap.get("externalId") as number) ?? null,
      title: (readShared(convMap.get("title")) as string) || "Untitled Conversation",
      description: (readShared(convMap.get("description")) as string) || "",
      actorId: (convMap.get("actorId") as string) ?? null,
      conversantId: (convMap.get("conversantId") as string) ?? null,
      locationId: (convMap.get("locationId") as string) ?? null,
      // Only conversations with a background carry the key, as in saved files.
      ...(convMap.get("moodboardId") ? { moodboardId: convMap.get("moodboardId") as string } : {}),
      fields: (readShared(convMap.get("fields")) as any) || [],
      metadata: (convMap.get("metadata") as Record<string, unknown>) || {},
    };
    if (!convMap.has("entries") && convMap.has("nodes")) {
      // A room still on schema 1.0.0.
      legacy.push({
        ...meta,
        priority: (convMap.get("priority") as any) || "Normal",
        startNodeId: (convMap.get("startNodeId") as string) ?? null,
        nodes: values<AnyDialogueNode>("nodes"),
        connections: values<Connection>("connections"),
      });
      return;
    }
    conversations.push({
      ...meta,
      entries: values<Entry>("entries").map(translated),
      links: values<Link>("links"),
      notes: values<Note>("notes"),
      frames: values<Frame>("frames"),
    });
  });

  if (legacy.length) {
    // Same migration on every client (ids it creates are derived), so a
    // reader sees what an editor will write with upgradeYDocToEntryModel.
    const legacyProject = LegacyProjectSchema.parse({
      format: "freewrite",
      schemaVersion: "1.0.0",
      project: { id: projectId, name, description, author, createdAt, updatedAt },
      actors,
      variables,
      items,
      locations,
      conversations: legacy,
      metadata: { applicationVersion: "0.1.0" },
    });
    conversations.push(...migrateProjectToEntryModel(legacyProject).project.conversations);
  }

  return {
    format: "freewrite",
    schemaVersion: ENTRY_SCHEMA_VERSION,
    project: {
      id: projectId,
      name,
      description,
      author,
      createdAt,
      updatedAt,
    },
    actors,
    pictureFiles,
    conversations,
    variables,
    items,
    locations,
    documents,
    moodboards,
    relationshipGraphs,
    relationshipStyles: (rootMetaMap.get("relationshipStyles") as RelationshipStyle[]) || [],
    lua: (rootMetaMap.get("lua") as Project["lua"]) || { customFunctions: [], enabledPacks: [] },
    fieldPresets: (rootMetaMap.get("fieldPresets") as Project["fieldPresets"]) || [],
    localization: (rootMetaMap.get("localization") as Project["localization"]) || { mainLanguage: "", languages: [] },
    sequencer: (rootMetaMap.get("sequencer") as Project["sequencer"]) || { enabledPacks: [], customCommands: [], shortcuts: [] },
    metadata: {
      applicationVersion: (rootMetaMap.get("applicationVersion") as string) || "0.1.0",
      exportSettings: (rootMetaMap.get("exportSettings") as Record<string, unknown>) || {},
    },
  };
}

function childMap(
  doc: Y.Doc,
  conversationId: string,
  key: "entries" | "links" | "notes" | "frames",
  create = false
): Y.Map<unknown> | null {
  const convMap = doc.getMap("conversations").get(conversationId);
  if (!(convMap instanceof Y.Map)) return null;
  const m = convMap.get(key);
  if (m instanceof Y.Map) return m;
  if (!create) return null;
  // Rooms created before a key existed (frames) get it on first use.
  const fresh = new Y.Map<unknown>();
  convMap.set(key, fresh);
  return fresh;
}

export function hasEntryInYDoc(doc: Y.Doc, conversationId: string, entryId: string): boolean {
  return childMap(doc, conversationId, "entries")?.has(entryId) ?? false;
}

/** Syncs one entry of a conversation into a shared Y.Doc. */
export function syncEntryToYDoc(doc: Y.Doc, conversationId: string, entry: Entry): void {
  doc.transact(() => {
    const entries = childMap(doc, conversationId, "entries");
    if (entries) writeTranslatedRecord(doc, entries, entry);
  }, "local_client");
}

export function removeEntryFromYDoc(doc: Y.Doc, conversationId: string, entryId: string): void {
  doc.transact(() => childMap(doc, conversationId, "entries")?.delete(entryId), "local_client");
}

/** Syncs one link (held by its source entry's conversation) into a shared Y.Doc. */
export function syncLinkToYDoc(doc: Y.Doc, conversationId: string, link: Link): void {
  doc.transact(() => childMap(doc, conversationId, "links")?.set(link.id, link), "local_client");
}

export function removeLinkFromYDoc(doc: Y.Doc, conversationId: string, linkId: string): void {
  doc.transact(() => childMap(doc, conversationId, "links")?.delete(linkId), "local_client");
}

export function syncNoteToYDoc(doc: Y.Doc, conversationId: string, note: Note): void {
  doc.transact(() => {
    const notes = childMap(doc, conversationId, "notes");
    if (notes) writeRecord(notes, note);
  }, "local_client");
}

export function removeNoteFromYDoc(doc: Y.Doc, conversationId: string, noteId: string): void {
  doc.transact(() => childMap(doc, conversationId, "notes")?.delete(noteId), "local_client");
}

/** Syncs one node group (canvas box) into a shared Y.Doc. */
export function syncFrameToYDoc(doc: Y.Doc, conversationId: string, frame: Frame): void {
  doc.transact(() => childMap(doc, conversationId, "frames", true)?.set(frame.id, frame), "local_client");
}

export function removeFrameFromYDoc(doc: Y.Doc, conversationId: string, frameId: string): void {
  doc.transact(() => childMap(doc, conversationId, "frames")?.delete(frameId), "local_client");
}

/**
 * Rewrites the conversations of a room still on schema 1.0.0 as DS4U
 * entries, in one transaction. Returns false when there was nothing to do.
 * Safe to run on several clients at once: they all write the same data.
 */
export function upgradeYDocToEntryModel(doc: Y.Doc): boolean {
  const convsMap = doc.getMap("conversations");
  let legacy = false;
  convsMap.forEach((c) => {
    if (c instanceof Y.Map && !c.has("entries") && c.has("nodes")) legacy = true;
  });
  if (!legacy) {
    if (doc.getMap("metadata").get("schemaVersion") === "1.0.0" && convsMap.size === 0) {
      doc.transact(() => doc.getMap("metadata").set("schemaVersion", ENTRY_SCHEMA_VERSION), "local_client");
    }
    return false;
  }
  const project = extractProjectFromYDoc(doc);
  doc.transact(() => {
    for (const conv of project.conversations) {
      const existing = convsMap.get(conv.id);
      if (existing instanceof Y.Map && existing.has("entries")) continue;
      convsMap.set(conv.id, conversationToYMap(conv));
    }
    doc.getMap("metadata").set("schemaVersion", ENTRY_SCHEMA_VERSION);
  }, "local_client");
  return true;
}

/**
 * Rewrites the records of a room saved before they synced property by
 * property, so the first two people to edit one don't replace each other's
 * work. `isLocked` leaves out files this person may not change.
 */
export function upgradeYDocRecords(doc: Y.Doc, isLocked: (fileId: string) => boolean = () => false): void {
  doc.transact(() => {
    for (const root of ["actors", "variables", "items"]) upgradeRecords(doc.getMap(root));
    upgradeRecords(doc.getMap("documents"), isLocked);
    doc.getMap("conversations").forEach((conv, id) => {
      if (!(conv instanceof Y.Map) || isLocked(id)) return;
      for (const part of ["entries", "notes"]) {
        const records = conv.get(part);
        if (records instanceof Y.Map) upgradeRecords(records);
      }
    });
  }, "local_client");
}

/**
 * Syncs a narrative document directly into a shared Y.Doc.
 */
export function syncDocumentToYDoc(
  doc: Y.Doc,
  narrativeDoc: NarrativeDocument
): void {
  doc.transact(() => {
    const docsMap = doc.getMap("documents");
    writeRecord(docsMap, narrativeDoc);
  }, "local_client");
}

/**
 * Removes a narrative document from a shared Y.Doc.
 */
export function removeDocumentFromYDoc(doc: Y.Doc, documentId: string): void {
  doc.transact(() => {
    const docsMap = doc.getMap("documents");
    docsMap.delete(documentId);
  }, "local_client");
}

// --- Locations -----------------------------------------------------------------
// A location is a Y.Map of its details plus an "elements" Y.Map keyed by id and
// an "order" list of ids. Moving or editing one element sends only that
// element, never the others (map pictures are data URLs of up to megabytes).

const LOCATION_META_KEYS = [
  "id",
  "externalId",
  "name",
  "parentId",
  "description",
  "color",
  "backgroundColor",
  "fields",
  "metadata",
] as const;

function locationToYMap(location: Location): Y.Map<unknown> {
  const map = new Y.Map<unknown>();
  for (const key of LOCATION_META_KEYS) setShared(map, key, location[key] ?? null);
  const elements = new Y.Map<LocationElement>();
  for (const el of location.elements) elements.set(el.id, el);
  map.set("elements", elements);
  map.set("order", location.elements.map((el) => el.id));
  return map;
}

function locationFromYMap(map: Y.Map<unknown>): Location {
  const elements = map.get("elements");
  const byId = new Map<string, LocationElement>();
  if (elements instanceof Y.Map) elements.forEach((el, id) => byId.set(id, el as LocationElement));
  const ordered: LocationElement[] = [];
  for (const id of (map.get("order") as string[] | undefined) ?? []) {
    const el = byId.get(id);
    if (el) {
      ordered.push(el);
      byId.delete(id);
    }
  }
  // Added by someone whose order list hasn't arrived yet: by depth.
  ordered.push(...[...byId.values()].sort((a, b) => a.zIndex - b.zIndex));
  const location = { elements: ordered } as Location;
  for (const key of LOCATION_META_KEYS) {
    const value = readShared(map.get(key));
    if (value !== null && value !== undefined) (location as Record<string, unknown>)[key] = value;
  }
  return {
    ...location,
    name: location.name || "Untitled Location",
    parentId: location.parentId ?? null,
    description: location.description ?? "",
    fields: location.fields ?? [],
    metadata: location.metadata ?? {},
  };
}

const sameJson = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);

/** Same element, field by field (the picture compared as a string, never serialized). */
function sameElement(a: LocationElement | undefined, b: LocationElement): boolean {
  if (!a) return false;
  if (a === b) return true;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)] as (keyof LocationElement)[]);
  for (const k of keys) {
    const x = a[k];
    const y = b[k];
    if (x === y) continue;
    if (typeof x === "object" && typeof y === "object" && sameJson(x, y)) continue;
    return false;
  }
  return true;
}

/**
 * Adds a location to a shared Y.Doc, or writes what changed in one that
 * exists: its details, and only the elements that were added, changed or removed.
 */
export function syncLocationToYDoc(doc: Y.Doc, location: Location): void {
  doc.transact(() => {
    const locsMap = doc.getMap("locations");
    const existing = locsMap.get(location.id);
    if (!(existing instanceof Y.Map)) {
      locsMap.set(location.id, locationToYMap(location));
      return;
    }
    for (const key of LOCATION_META_KEYS) {
      writeShared(existing, key, location[key] ?? null);
    }
    let elements = existing.get("elements");
    if (!(elements instanceof Y.Map)) {
      elements = new Y.Map<LocationElement>();
      existing.set("elements", elements);
    }
    const shared = elements as Y.Map<LocationElement>;
    const ids = new Set<string>();
    for (const el of location.elements) {
      ids.add(el.id);
      if (!sameElement(shared.get(el.id), el)) shared.set(el.id, el);
    }
    for (const id of Array.from(shared.keys())) if (!ids.has(id)) shared.delete(id);
    const order = location.elements.map((el) => el.id);
    if (!sameJson(existing.get("order"), order)) existing.set("order", order);
  }, "local_client");
}

/**
 * Removes a location from a shared Y.Doc.
 */
export function removeLocationFromYDoc(doc: Y.Doc, locationId: string): void {
  doc.transact(() => {
    const locsMap = doc.getMap<Location>("locations");
    locsMap.delete(locationId);
  }, "local_client");
}

/**
 * Writes only the records that changed, so two people editing different actors
 * at the same moment don't undo each other.
 */
function writeRecords(doc: Y.Doc, map: Y.Map<unknown>, records: { id: string }[]): void {
  const ids = new Set(records.map((r) => r.id));
  for (const id of Array.from(map.keys())) if (!ids.has(id)) map.delete(id);
  for (const r of records) writeTranslatedRecord(doc, map, r);
}

/**
 * Syncs project metadata, actors, variables, and items into a shared Y.Doc.
 */
export function syncProjectGlobalsToYDoc(doc: Y.Doc, project: Project): void {
  doc.transact(() => {
    // Only what changed: writing the rest would undo what others changed meanwhile.
    const projectMap = doc.getMap("project");
    const settings = doc.getMap("metadata");
    writeShared(projectMap, "id", project.project.id);
    writeShared(projectMap, "name", project.project.name);
    writeShared(projectMap, "description", project.project.description);
    writeShared(projectMap, "author", project.project.author);
    writeShared(projectMap, "createdAt", project.project.createdAt);
    writeShared(projectMap, "updatedAt", project.project.updatedAt);
    writeShared(settings, "lua", project.lua ?? { customFunctions: [], enabledPacks: [] });
    writeShared(settings, "exportSettings", project.metadata.exportSettings ?? {});
    writeShared(settings, "sequencer", project.sequencer ?? { enabledPacks: [], customCommands: [], shortcuts: [] });
    writeShared(settings, "relationshipStyles", project.relationshipStyles ?? []);
    writeShared(settings, "fieldPresets", project.fieldPresets ?? []);
    writeShared(settings, "localization", project.localization ?? { mainLanguage: "", languages: [] });

    writeRecords(doc, doc.getMap("actors"), project.actors);
    writeRecords(doc, doc.getMap("variables"), project.variables);
    writeRecords(doc, doc.getMap("items"), project.items ?? []);
  }, "local_client");
}

// --- Actor pictures (issue #189) ------------------------------------------------
// Kept apart from the actors, which are sent again on every keystroke in the
// actor window: a picture is only sent when it changes.

function writePictureFiles(doc: Y.Doc, files: PictureFiles): void {
  const map = doc.getMap<PictureFiles[string]>("pictureFiles");
  for (const key of Array.from(map.keys())) if (!files[key]) map.delete(key);
  for (const [key, file] of Object.entries(files)) {
    const old = map.get(key);
    if (old?.url !== file.url || old.name !== file.name) map.set(key, file);
  }
}

export function syncPictureFilesToYDoc(doc: Y.Doc, files: PictureFiles): void {
  doc.transact(() => writePictureFiles(doc, files), "local_client");
}

// --- Relationship graphs --------------------------------------------------------

export function syncRelationshipGraphToYDoc(doc: Y.Doc, graph: RelationshipGraph): void {
  doc.transact(() => {
    doc.getMap<RelationshipGraph>("relationshipGraphs").set(graph.id, graph);
  }, "local_client");
}

export function removeRelationshipGraphFromYDoc(doc: Y.Doc, graphId: string): void {
  doc.transact(() => {
    doc.getMap<RelationshipGraph>("relationshipGraphs").delete(graphId);
  }, "local_client");
}

// --- Moodboards (issue #22) ---------------------------------------------------

const MOODBOARD_META_KEYS = ["id", "title", "description", "createdAt", "updatedAt", "metadata"] as const;
type MoodboardPart = "items" | "links" | "strokes" | "frames";

function moodboardMeta(board: Moodboard): Record<string, unknown> {
  return {
    id: board.id,
    title: board.title,
    description: board.description ?? "",
    createdAt: board.createdAt ?? null,
    updatedAt: board.updatedAt ?? null,
    metadata: board.metadata ?? {},
  };
}

function moodboardToYMap(board: Moodboard): Y.Map<unknown> {
  const map = new Y.Map<unknown>();
  const meta = moodboardMeta(board);
  for (const key of MOODBOARD_META_KEYS) map.set(key, meta[key]);
  const items = new Y.Map<MoodboardItem>();
  for (const i of board.items) items.set(i.id, i);
  map.set("items", items);
  const links = new Y.Map<MoodboardLink>();
  for (const l of board.links) links.set(l.id, l);
  map.set("links", links);
  const strokes = new Y.Map<MoodboardStroke>();
  for (const s of board.strokes) strokes.set(s.id, s);
  map.set("strokes", strokes);
  const frames = new Y.Map<MoodboardFrame>();
  for (const f of board.frames ?? []) frames.set(f.id, f);
  map.set("frames", frames);
  return map;
}

function moodboardFromYMap(map: Y.Map<unknown>): Moodboard {
  const values = <T,>(key: MoodboardPart): T[] => {
    const out: T[] = [];
    const m = map.get(key);
    if (m instanceof Y.Map) m.forEach((v) => out.push(v as T));
    return out;
  };
  return {
    id: map.get("id") as string,
    title: (map.get("title") as string) || "Untitled Moodboard",
    description: (map.get("description") as string) || "",
    createdAt: (map.get("createdAt") as string) || undefined,
    updatedAt: (map.get("updatedAt") as string) || undefined,
    metadata: (map.get("metadata") as Record<string, unknown>) || {},
    items: values<MoodboardItem>("items"),
    links: values<MoodboardLink>("links"),
    strokes: values<MoodboardStroke>("strokes"),
    frames: values<MoodboardFrame>("frames"),
  };
}

/**
 * Adds a moodboard to a shared Y.Doc, or updates the title and other details
 * of one that exists. Items, links and strokes of an existing board are left
 * alone: they sync one by one, so two people can draw on it at once.
 */
export function syncMoodboardToYDoc(doc: Y.Doc, board: Moodboard): void {
  doc.transact(() => {
    const boards = doc.getMap("moodboards");
    const existing = boards.get(board.id);
    if (existing instanceof Y.Map) {
      const meta = moodboardMeta(board);
      for (const key of MOODBOARD_META_KEYS) {
        if (JSON.stringify(existing.get(key)) !== JSON.stringify(meta[key])) existing.set(key, meta[key]);
      }
      return;
    }
    boards.set(board.id, moodboardToYMap(board));
  }, "local_client");
}

export function removeMoodboardFromYDoc(doc: Y.Doc, boardId: string): void {
  doc.transact(() => {
    doc.getMap("moodboards").delete(boardId);
  }, "local_client");
}

function moodboardPart(doc: Y.Doc, boardId: string, part: MoodboardPart): Y.Map<unknown> | null {
  const board = doc.getMap("moodboards").get(boardId);
  if (!(board instanceof Y.Map)) return null;
  const m = board.get(part);
  if (m instanceof Y.Map) return m;
  // A board shared by an older version has no map for newer parts (frames).
  const created = new Y.Map<unknown>();
  board.set(part, created);
  return created;
}

/** Writes or deletes (value null) items, links or strokes of a moodboard, in one transaction. */
export function syncMoodboardPartsToYDoc(
  doc: Y.Doc,
  boardId: string,
  part: MoodboardPart,
  changes: ReadonlyArray<{ id: string; value: MoodboardItem | MoodboardLink | MoodboardStroke | MoodboardFrame | null }>
): void {
  doc.transact(() => {
    const m = moodboardPart(doc, boardId, part);
    if (!m) return;
    for (const { id, value } of changes) {
      if (value) m.set(id, value);
      else m.delete(id);
    }
  }, "local_client");
}
