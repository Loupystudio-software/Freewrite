import { parseRelationshipValue, isRelationshipField, type RelationshipTable } from "./relationship.js";
import type { CustomField } from "./customField.js";
import type { Conversation, Project } from "./entry.js";

// What still points at an actor or a location once it is deleted: speakers,
// places, map links and custom fields that hold its DS4U ID.

export type ReferencedKind = "actor" | "location";

/** Calls update on each item; keeps the same array (and items) when nothing changes. */
function mapSame<T>(list: T[], update: (item: T) => T): T[] {
  let changed = false;
  const next = list.map((item) => {
    const n = update(item);
    if (n !== item) changed = true;
    return n;
  });
  return changed ? next : list;
}

/** Sets keys that hold `id` to null; the same object when none does. */
function clearIds<T extends object>(record: T, id: string, keys: (keyof T)[]): T {
  const hit = keys.filter((k) => record[k] === id);
  return hit.length ? { ...record, ...Object.fromEntries(hit.map((k) => [k, null])) } : record;
}

/**
 * The project without references to one actor or location: an entry goes back
 * to its conversation's speaker, a conversation loses its actor or place, map
 * links and custom fields are cleared, and relationships with it are removed.
 * Everything untouched stays the same object. `canChange` leaves out files
 * (conversations, locations) the user may not edit.
 */
export function withoutReferencesTo(
  project: Project,
  kind: ReferencedKind,
  id: string,
  canChange: (fileId: string) => boolean = () => true
): Project {
  const list = kind === "actor" ? project.actors : project.locations ?? [];
  const externalId = list.find((x) => x.id === id)?.externalId;
  const table: RelationshipTable = kind === "actor" ? "Actor" : "Location";
  const number = typeof externalId === "number" ? String(externalId) : null;

  const cleanFields = (fields: CustomField[] | undefined): CustomField[] | undefined => {
    if (!fields?.length) return fields;
    const kept = fields.filter((f) => {
      if (!isRelationshipField(f)) return true;
      const r = parseRelationshipValue(f.value);
      return !r || !(r.table === null ? r.ref === id : r.table === table && r.ref === number);
    });
    const next = mapSame(kept, (f) => (f.type === table && f.value && (f.value === number || f.value === id) ? { ...f, value: "" } : f));
    return next.length === fields.length && next === kept ? fields : next;
  };
  const withFields = <T extends { fields?: CustomField[] }>(record: T): T => {
    const fields = cleanFields(record.fields);
    return fields === record.fields ? record : { ...record, fields };
  };

  const cleanConversation = (conv: Conversation): Conversation => {
    if (!canChange(conv.id)) return conv;
    const entries = mapSame(conv.entries, (e) =>
      withFields(clearIds(e, id, kind === "actor" ? ["actorId", "conversantId"] : ["locationId"]))
    );
    const next = withFields(clearIds(conv, id, kind === "actor" ? ["actorId", "conversantId"] : ["locationId"]));
    return entries === conv.entries ? next : { ...next, entries };
  };

  return {
    ...project,
    actors: mapSame(project.actors, withFields),
    items: mapSame(project.items ?? [], withFields),
    conversations: mapSame(project.conversations, cleanConversation),
    locations: mapSame(project.locations ?? [], (loc) => {
      if (!canChange(loc.id)) return loc;
      const elements = mapSame(loc.elements, (el) =>
        el.linkedEntityType === kind && el.linkedEntityId === id ? { ...el, linkedEntityType: "none" as const, linkedEntityId: null } : el
      );
      const next = withFields(kind === "location" ? clearIds(loc, id, ["parentId"]) : loc);
      return elements === loc.elements ? next : { ...next, elements };
    }),
  };
}

/** How many places would lose something if this actor or location were deleted. */
export function countReferencesTo(project: Project, kind: ReferencedKind, id: string): number {
  const next = withoutReferencesTo(project, kind, id);
  let count = 0;
  const differ = <T>(a: T[] | undefined, b: T[] | undefined) => (a ?? []).filter((x, i) => x !== (b ?? [])[i]).length;
  count += differ(project.actors, next.actors) + differ(project.items, next.items) + differ(project.locations, next.locations);
  project.conversations.forEach((conv, i) => {
    const after = next.conversations[i];
    if (after === conv) return;
    count += differ(conv.entries, after.entries);
    if (after.actorId !== conv.actorId || after.conversantId !== conv.conversantId || after.locationId !== conv.locationId || after.fields !== conv.fields) count++;
  });
  return count;
}
