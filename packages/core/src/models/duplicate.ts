import { v4 as uuidv4 } from "uuid";
import type { Conversation, Entry, Frame, Link, Note } from "./entry.js";
import type { DocumentSection, NarrativeDocument } from "./document.js";
import type { Location, LocationElement } from "./location.js";
import type { Moodboard, MoodboardFrame, MoodboardItem, MoodboardLink, MoodboardStroke } from "./moodboard.js";

// Copies made with Ctrl+D. A copy gets ids of its own all the way down, so
// editing it never touches the original; what it points at outside of itself
// (actors, locations, other conversations...) stays the same.

/**
 * Name for a copy: a number at the end, the first free one. "Quest" gives
 * "Quest 1", then "Quest 2"; a copy of "Quest 2" counts on from there. A
 * longer number ("Winter 1999") is part of the name, and a blank name stays blank.
 */
export function nextCopyName(name: string, taken: Iterable<string>): string {
  const trimmed = name.trim();
  if (!trimmed) return name;
  const used = new Set<string>();
  for (const t of taken) used.add(t.trim().toLowerCase());
  const numbered = /^(.*\S)\s+([1-9]\d{0,2})$/.exec(trimmed);
  const base = numbered ? numbered[1] : trimmed;
  let n = numbered ? Number(numbered[2]) + 1 : 1;
  while (used.has(`${base} ${n}`.toLowerCase())) n++;
  return `${base} ${n}`;
}

/** Next free DS4U ID in a list. */
export function nextExternalIdIn(list: readonly { externalId?: number | null }[]): number {
  return list.reduce((max, r) => Math.max(max, r.externalId ?? 0), 0) + 1;
}

/** Copy of an actor, quest or item: a new id, DS4U ID and name. */
export function duplicateNamedRecord<T extends { id: string; name: string; externalId?: number | null }>(record: T, all: readonly T[]): T {
  return {
    ...record,
    id: uuidv4(),
    externalId: nextExternalIdIn(all),
    name: nextCopyName(record.name, all.map((r) => r.name)),
  };
}

type Offset = { x: number; y: number };
const shift = (p: Offset, by: Offset): Offset => ({ x: p.x + by.x, y: p.y + by.y });

export interface ConversationParts {
  entries: Entry[];
  links: Link[];
  notes: Note[];
  frames: Frame[];
}

/**
 * Copies some entries, notes and node groups of a conversation, moved by
 * `offset`. Links between copied entries are copied too, and so are the links
 * into other conversations listed in `linkIds`. START is never copied.
 */
export function duplicateConversationParts(
  conv: Conversation,
  ids: ReadonlySet<string>,
  offset: Offset,
  linkIds: ReadonlySet<string> = new Set()
): ConversationParts {
  let externalId = nextExternalIdIn(conv.entries);
  const newIds = new Map<string, string>();
  const entries = conv.entries
    .filter((e) => ids.has(e.id) && e.kind !== "start")
    .map((e): Entry => {
      const id = uuidv4();
      newIds.set(e.id, id);
      // Where the import found the original and where the layout put it say nothing about the copy.
      const { autoLayout: _laid, ds4uPosition: _imported, ...metadata } = e.metadata ?? {};
      return { ...e, id, externalId: externalId++, position: shift(e.position, offset), metadata };
    });
  const links: Link[] = [];
  for (const l of conv.links) {
    const sourceEntryId = newIds.get(l.sourceEntryId);
    if (!sourceEntryId) continue;
    if (l.destConversationId && l.destConversationId !== conv.id) {
      if (!linkIds.has(l.id)) continue;
      // A stub someone moved keeps its place beside the copy.
      const at = l.metadata?.canvasPosition as Partial<Offset> | null | undefined;
      const metadata =
        at && Number.isFinite(at.x) && Number.isFinite(at.y)
          ? { ...l.metadata, canvasPosition: shift(at as Offset, offset) }
          : l.metadata;
      links.push({ ...l, id: uuidv4(), sourceEntryId, metadata });
      continue;
    }
    const destEntryId = newIds.get(l.destEntryId);
    if (destEntryId) links.push({ ...l, id: uuidv4(), sourceEntryId, destEntryId });
  }
  const moved = <T extends { id: string; position: Offset }>(list: readonly T[] | undefined): T[] =>
    (list ?? []).filter((x) => ids.has(x.id)).map((x) => ({ ...x, id: uuidv4(), position: shift(x.position, offset) }));
  return { entries, links, notes: moved(conv.notes), frames: moved(conv.frames) };
}

/** Copy of a whole conversation. Links from other conversations keep leading to the original. */
export function duplicateConversation(conv: Conversation, all: readonly Conversation[]): Conversation {
  const id = uuidv4();
  const newIds = new Map(conv.entries.map((e) => [e.id, uuidv4()]));
  const fresh = <T extends { id: string }>(list: readonly T[] | undefined): T[] => (list ?? []).map((x) => ({ ...x, id: uuidv4() }));
  return {
    ...conv,
    id,
    // Exports give it a free DS4U ID, like a new conversation.
    externalId: undefined,
    title: nextCopyName(conv.title, all.map((c) => c.title)),
    entries: conv.entries.map((e) => ({ ...e, id: newIds.get(e.id)! })),
    links: conv.links.flatMap((l) => {
      const sourceEntryId = newIds.get(l.sourceEntryId);
      if (!sourceEntryId) return [];
      const link = { ...l, id: uuidv4(), sourceEntryId };
      if (l.destConversationId && l.destConversationId !== conv.id) return [link];
      const destEntryId = newIds.get(l.destEntryId);
      return destEntryId ? [{ ...link, destConversationId: null, destEntryId }] : [];
    }),
    notes: fresh(conv.notes),
    frames: fresh(conv.frames),
  };
}

/** Copy of a document section, numbered among the titles of its document. */
export function duplicateSection(section: DocumentSection, all: readonly DocumentSection[]): DocumentSection {
  return { ...section, id: uuidv4(), title: nextCopyName(section.title, all.map((s) => s.title)) };
}

/** `titles`: those already used in the Documents list. */
export function duplicateDocument(doc: NarrativeDocument, all: readonly NarrativeDocument[], titles: Iterable<string>): NarrativeDocument {
  const now = new Date().toISOString();
  return {
    ...doc,
    id: uuidv4(),
    externalId: nextExternalIdIn(all),
    title: nextCopyName(doc.title, titles),
    sections: doc.sections.map((s) => ({ ...s, id: uuidv4() })),
    createdAt: now,
    updatedAt: now,
  };
}

/** Copy of a map. The locations inside it stay with the original. */
export function duplicateLocation(location: Location, all: readonly Location[]): Location {
  return { ...duplicateNamedRecord(location, all), elements: location.elements.map((e) => ({ ...e, id: uuidv4() })) };
}

/** Copy of a shape on a map, on top of the others. Unlocked, so it can be moved away. */
export function duplicateLocationElement(element: LocationElement, all: readonly LocationElement[], offset: Offset): LocationElement {
  return {
    ...element,
    id: uuidv4(),
    name: nextCopyName(element.name, all.map((e) => e.name)),
    x: element.x + offset.x,
    y: element.y + offset.y,
    points: element.points.map((p) => shift(p, offset)),
    locked: false,
    zIndex: all.reduce((max, e) => Math.max(max, e.zIndex), 0) + 1,
  };
}

export interface MoodboardParts {
  items: MoodboardItem[];
  links: MoodboardLink[];
  strokes: MoodboardStroke[];
  frames: MoodboardFrame[];
}

/** Copies some items, drawings and group boxes of a board in front of the rest, with the links between copied items. */
export function duplicateMoodboardParts(board: Moodboard, ids: ReadonlySet<string>, offset: Offset): MoodboardParts {
  const newIds = new Map<string, string>();
  const fresh = (id: string) => {
    const next = uuidv4();
    newIds.set(id, next);
    return next;
  };
  const items = board.items.filter((i) => ids.has(i.id));
  const strokes = board.strokes.filter((s) => ids.has(s.id));
  // Lifted together, so the copies keep their order among themselves.
  const top = [...board.items, ...board.strokes].reduce((max, x) => Math.max(max, x.z), 0);
  const low = [...items, ...strokes].reduce((min, x) => Math.min(min, x.z), Infinity);
  const lift = top + 1 - low;
  return {
    items: items.map((i) => ({ ...i, id: fresh(i.id), position: shift(i.position, offset), z: i.z + lift })),
    strokes: strokes.map((s) => ({
      ...s,
      id: fresh(s.id),
      points: s.points.map(([x, y, p]): [number, number, number] => [x + offset.x, y + offset.y, p]),
      z: s.z + lift,
    })),
    frames: (board.frames ?? [])
      .filter((f) => ids.has(f.id))
      .map((f) => ({ ...f, id: fresh(f.id), position: shift(f.position, offset) })),
    links: board.links.flatMap((l) => {
      const sourceId = newIds.get(l.sourceId);
      const targetId = newIds.get(l.targetId);
      return sourceId && targetId ? [{ ...l, id: uuidv4(), sourceId, targetId }] : [];
    }),
  };
}

export function duplicateMoodboard(board: Moodboard, titles: Iterable<string>): Moodboard {
  const now = new Date().toISOString();
  const all = new Set([...board.items, ...board.strokes, ...(board.frames ?? [])].map((x) => x.id));
  const parts = duplicateMoodboardParts(board, all, { x: 0, y: 0 });
  return { ...board, ...parts, id: uuidv4(), title: nextCopyName(board.title, titles), createdAt: now, updatedAt: now };
}
