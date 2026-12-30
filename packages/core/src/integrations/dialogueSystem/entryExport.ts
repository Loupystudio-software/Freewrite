import {
  linkPriorityRank,
  type Entry,
  type EntryConversation,
  type EntryProject,
} from "../../models/entry.js";

/** What the DS4U exporters share: options, DS4U IDs, participants and links. */

export interface EntryExportOptions {
  /** Export only these conversations. Links into the others are dropped. */
  conversationIds?: string[];
}

export interface EntryExportResult {
  content: string;
  warnings: string[];
}

export interface IdMaps {
  conversations: EntryConversation[];
  actor: Map<string, number>;
  variable: Map<string, number>;
  conv: Map<string, number>;
  /** conversation id -> entry id -> DS4U entry ID */
  entry: Map<string, Map<string, number>>;
  location: Map<string, string>;
}

/** DS4U IDs: records keep the ID they have, the others get free ones from `first`. */
function assignIds<T extends { id: string; externalId?: number | null }>(
  items: T[],
  first: number,
  reserved: Set<number> = new Set()
): Map<string, number> {
  const out = new Map<string, number>();
  const used = new Set(reserved);
  for (const it of items) {
    const ext = it.externalId;
    if (typeof ext === "number" && Number.isInteger(ext) && ext >= 0 && !used.has(ext)) {
      out.set(it.id, ext);
      used.add(ext);
    }
  }
  let next = first;
  for (const it of items) {
    if (out.has(it.id)) continue;
    while (used.has(next)) next++;
    out.set(it.id, next);
    used.add(next);
  }
  return out;
}

export function buildIdMaps(project: EntryProject, options?: EntryExportOptions): IdMaps & { item: Map<string, number>; locationId: Map<string, number> } {
  const conversations = options?.conversationIds?.length
    ? project.conversations.filter((c) => options.conversationIds!.includes(c.id))
    : project.conversations;
  const entry = new Map<string, Map<string, number>>();
  for (const conv of conversations) {
    const start = conv.entries.find((e) => e.kind === "start");
    const others = conv.entries.filter((e) => e !== start);
    const map = assignIds(others, 1, new Set([0]));
    if (start) map.set(start.id, 0);
    entry.set(conv.id, map);
  }
  return {
    conversations,
    actor: assignIds(project.actors, 1),
    variable: assignIds(project.variables, 1),
    conv: assignIds(conversations, 1),
    item: assignIds(project.items, 1),
    locationId: assignIds(project.locations, 1),
    entry,
    location: new Map(project.locations.map((l) => [l.id, l.name])),
  };
}

/** Actor and Conversant of an entry, falling back on the conversation's. */
export function participants(entry: Entry, conv: EntryConversation): { actor: string | null; conversant: string | null } {
  const actor = entry.actorId ?? conv.actorId;
  let conversant = entry.conversantId;
  if (!conversant) conversant = actor && actor !== conv.actorId ? conv.actorId : conv.conversantId;
  return { actor, conversant };
}

export interface ExportLink {
  originConv: number;
  originId: number;
  destConv: number;
  destId: number;
  isConnector: boolean;
  priority: number;
}

export function exportLinks(project: EntryProject, maps: IdMaps, conv: EntryConversation, warnings: string[]): Map<string, ExportLink[]> {
  const bySource = new Map<string, ExportLink[]>();
  const originConv = maps.conv.get(conv.id)!;
  for (const link of conv.links) {
    const destConvId = link.destConversationId ?? conv.id;
    const originId = maps.entry.get(conv.id)!.get(link.sourceEntryId);
    const destConv = maps.conv.get(destConvId);
    const destId = maps.entry.get(destConvId)?.get(link.destEntryId);
    if (originId === undefined) continue;
    if (destConv === undefined || destId === undefined) {
      const target = project.conversations.find((c) => c.id === destConvId);
      warnings.push(
        target
          ? `"${conv.title}": link into "${target.title}" left out because that conversation is not exported.`
          : `"${conv.title}": link to a missing entry left out.`
      );
      continue;
    }
    const list = bySource.get(link.sourceEntryId) ?? [];
    list.push({ originConv, originId, destConv, destId, isConnector: destConvId !== conv.id, priority: linkPriorityRank(link.priority) });
    bySource.set(link.sourceEntryId, list);
  }
  return bySource;
}
