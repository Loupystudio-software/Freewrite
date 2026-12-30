import { z } from "zod";
import { NameSchema } from "./name.js";
import { ActorSchema } from "./actor.js";
import { CustomFieldSchema } from "./customField.js";
import { ProjectBaseSchema } from "./project.js";

/**
 * Schema 2.0.0: the DS4U entry model.
 *
 * Every node of a conversation is a DS4U dialogue entry (START, a regular
 * entry or a group), every edge is a DS4U link, and writer notes live in a
 * separate list that is never exported. Whether an entry is a player
 * response comes from its actor's `isPlayer`, not from a node type.
 * Files and rooms on schema 1.0.0 are migrated when they load.
 */

export const ENTRY_SCHEMA_VERSION = "2.0.0" as const;

/** DS4U FalseConditionAction: Block hides the link, Passthrough skips the entry. */
export const FalseConditionActionSchema = z.enum(["Block", "Passthrough"]);
export type FalseConditionAction = z.infer<typeof FalseConditionActionSchema>;

/** start = entry 0 (IsRoot), group = IsGroup, entry = everything else. */
export const EntryKindSchema = z.enum(["start", "entry", "group"]);
export type EntryKind = z.infer<typeof EntryKindSchema>;

export const EntrySchema = z.object({
  id: z.string().uuid(),
  externalId: z.number().int().optional().nullable(),
  kind: EntryKindSchema.default("entry"),
  /** Empty = the conversation's actor / conversant. */
  actorId: z.string().uuid().nullable().default(null),
  conversantId: z.string().uuid().nullable().default(null),
  menuText: z.string().default(""),
  dialogueText: z.string().default(""),
  sequence: z.string().default(""),
  /** Lua condition (DS4U Conditions). */
  conditions: z.string().default(""),
  /** Lua script (DS4U Script). */
  script: z.string().default(""),
  falseConditionAction: FalseConditionActionSchema.default("Block"),
  description: z.string().default(""),
  /** Exported as a "Location" custom field. */
  locationId: z.string().uuid().nullable().optional(),
  fields: z.array(CustomFieldSchema).default([]),
  position: z.object({ x: z.number(), y: z.number() }),
  metadata: z.record(z.unknown()).default({}),
});
export type Entry = z.infer<typeof EntrySchema>;

/** DS4U ConditionPriority, highest first when links are evaluated. */
export const LINK_PRIORITIES = ["Low", "BelowNormal", "Normal", "AboveNormal", "High"] as const;
export const LinkPrioritySchema = z.enum(LINK_PRIORITIES);
export type LinkPriority = z.infer<typeof LinkPrioritySchema>;

export const LinkSchema = z.object({
  id: z.string().uuid(),
  /** Origin entry, in the conversation that holds the link. */
  sourceEntryId: z.string().uuid(),
  /** Destination conversation; null = the conversation that holds the link. */
  destConversationId: z.string().uuid().nullable().default(null),
  destEntryId: z.string().uuid(),
  priority: LinkPrioritySchema.default("Normal"),
  metadata: z.record(z.unknown()).default({}),
});
export type Link = z.infer<typeof LinkSchema>;

/** Canvas note for the team. Never exported. */
export const NoteSchema = z.object({
  id: z.string().uuid(),
  position: z.object({ x: z.number(), y: z.number() }),
  /** Optional title shown in the note's header (#114). Empty = "Note". */
  title: z.string().default(""),
  text: z.string().default(""),
  color: z.string().nullable().default(null),
});
export type Note = z.infer<typeof NoteSchema>;

/**
 * Node group: a titled box drawn on the canvas (Ctrl-drag) to keep related
 * nodes together. Moving it moves the nodes inside it. Purely visual, like
 * the node groups of the DS4U editor: unlike a group entry (IsGroup) it has
 * no effect on the dialogue and is never exported.
 */
export const FrameSchema = z.object({
  id: z.string().uuid(),
  title: z.string().default("Group"),
  /** Accent name from FRAME_COLORS. */
  color: z.string().nullable().default(null),
  position: z.object({ x: z.number(), y: z.number() }),
  size: z.object({ width: z.number().positive(), height: z.number().positive() }),
});
export type Frame = z.infer<typeof FrameSchema>;

export const EntryConversationSchema = z.object({
  id: z.string().uuid(),
  externalId: z.number().int().optional().nullable(),
  title: NameSchema,
  description: z.string().default(""),
  actorId: z.string().uuid().nullable().default(null),
  conversantId: z.string().uuid().nullable().default(null),
  locationId: z.string().uuid().nullable().optional(),
  /** Moodboard shown behind the nodes, also where the canvas pen draws (#15). Never exported. */
  moodboardId: z.string().uuid().nullable().optional(),
  entries: z.array(EntrySchema).default([]),
  links: z.array(LinkSchema).default([]),
  notes: z.array(NoteSchema).default([]),
  /** Node groups (canvas only, never exported). */
  frames: z.array(FrameSchema).default([]),
  fields: z.array(CustomFieldSchema).default([]),
  metadata: z.record(z.unknown()).default({}),
});
export type EntryConversation = z.infer<typeof EntryConversationSchema>;

export const EntryProjectSchema = ProjectBaseSchema.extend({
  schemaVersion: z.literal(ENTRY_SCHEMA_VERSION),
  conversations: z.array(EntryConversationSchema).default([]),
});
export type EntryProject = z.infer<typeof EntryProjectSchema>;

/** The current project model (schema 2.0.0). */
export const ProjectSchema = EntryProjectSchema;
export type Project = EntryProject;
export const ConversationSchema = EntryConversationSchema;
export type Conversation = EntryConversation;

// ---------------------------------------------------------------------------
// Helpers

export function getStartEntry(conv: EntryConversation): Entry | undefined {
  return conv.entries.find((e) => e.kind === "start");
}

/** DS4U IsConnector: the link leaves its conversation. */
export function isConnectorLink(link: Link, ownerConversationId: string): boolean {
  return link.destConversationId !== null && link.destConversationId !== ownerConversationId;
}

/** Index of a priority in LINK_PRIORITIES (Low = 0, High = 4). */
export function linkPriorityRank(p: LinkPriority): number {
  return LINK_PRIORITIES.indexOf(p);
}

type Actors = z.infer<typeof ActorSchema>[];

/** Actor that speaks an entry: its own, else the conversation's actor. */
export function entryActorId(entry: Entry, conv: EntryConversation): string | null {
  return entry.actorId ?? conv.actorId ?? null;
}

/** True when the entry is spoken by a player actor (a response menu item). */
export function isPlayerEntry(entry: Entry, conv: EntryConversation, actors: Actors): boolean {
  if (entry.kind !== "entry") return false;
  const actorId = entryActorId(entry, conv);
  return !!actorId && !!actors.find((a) => a.id === actorId)?.isPlayer;
}

export interface EntryModelIssue {
  code: string;
  message: string;
  conversationId: string;
  entityId?: string;
}

/**
 * Structural rules of the entry model: one START entry with ID 0, unique
 * entry ids, and links between existing entries (across conversations too).
 */
export function checkEntryProject(project: EntryProject): EntryModelIssue[] {
  const issues: EntryModelIssue[] = [];
  const entriesByConv = new Map<string, Set<string>>();
  for (const conv of project.conversations) {
    entriesByConv.set(conv.id, new Set(conv.entries.map((e) => e.id)));
  }

  for (const conv of project.conversations) {
    const push = (code: string, message: string, entityId?: string) =>
      issues.push({ code, message, conversationId: conv.id, entityId });

    const starts = conv.entries.filter((e) => e.kind === "start");
    if (starts.length !== 1) {
      push("START_COUNT", `"${conv.title}" has ${starts.length} START entries; exactly one is required.`);
    } else if (starts[0].externalId !== 0) {
      push("START_ID", `"${conv.title}": the START entry must have ID 0.`, starts[0].id);
    }

    const ids = new Set<string>();
    const externalIds = new Set<number>();
    for (const e of conv.entries) {
      if (ids.has(e.id)) push("DUPLICATE_ENTRY", `"${conv.title}": duplicate entry ${e.id}.`, e.id);
      ids.add(e.id);
      if (typeof e.externalId === "number") {
        if (externalIds.has(e.externalId))
          push("DUPLICATE_ENTRY_ID", `"${conv.title}": entry ID ${e.externalId} is used twice.`, e.id);
        externalIds.add(e.externalId);
      }
    }

    for (const l of conv.links) {
      if (!ids.has(l.sourceEntryId)) push("LINK_SOURCE_MISSING", `"${conv.title}": link from a missing entry.`, l.id);
      const destConv = l.destConversationId ?? conv.id;
      const destEntries = entriesByConv.get(destConv);
      if (!destEntries) push("LINK_DEST_CONVERSATION_MISSING", `"${conv.title}": link to a missing conversation.`, l.id);
      else if (!destEntries.has(l.destEntryId))
        push("LINK_DEST_MISSING", `"${conv.title}": link to a missing entry.`, l.id);
    }
  }
  return issues;
}
