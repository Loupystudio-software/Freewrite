import type { CustomField } from "../models/customField.js";
import type { Entry, Project } from "../models/entry.js";

/**
 * An entry that does nothing at all: no line, no menu text, no sequence,
 * no condition and no script. Any one of them gives it a purpose.
 */
export function isEmptyEntry(entry: Pick<Entry, "dialogueText" | "menuText" | "sequence" | "conditions" | "script">): boolean {
  return ![entry.dialogueText, entry.menuText, entry.sequence, entry.conditions, entry.script].some((v) => (v ?? "").trim());
}

export interface ValidationIssue {
  code: string;
  message: string;
  entityId?: string;
  entityType?: string;
}

export interface ValidationResult {
  valid: boolean;
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
}

export function validateProject(project: Project): ValidationResult {
  const errors: ValidationIssue[] = [];
  const warnings: ValidationIssue[] = [];

  // Project metadata checks
  if (!project.project.id) {
    errors.push({ code: "MISSING_PROJECT_ID", message: "Project is missing an ID." });
  }
  if (!project.project.name || project.project.name.trim() === "") {
    errors.push({ code: "EMPTY_PROJECT_NAME", message: "Project name must not be empty.", entityType: "project" });
  }

  // Actor checks
  const actorIds = new Set<string>();
  for (const actor of project.actors) {
    if (actorIds.has(actor.id)) {
      errors.push({ code: "DUPLICATE_ACTOR_ID", message: `Duplicate actor ID: ${actor.id}`, entityId: actor.id, entityType: "actor" });
    }
    actorIds.add(actor.id);
    if (!actor.name || actor.name.trim() === "") {
      warnings.push({ code: "EMPTY_ACTOR_NAME", message: `Actor ${actor.id} has no name.`, entityId: actor.id, entityType: "actor" });
    }
  }

  for (const [items, code, kind, entityType] of [
    [project.items ?? [], "EMPTY_ITEM_NAME", "A quest or item", "item"],
    [project.locations ?? [], "EMPTY_LOCATION_NAME", "A location", "location"],
    [project.variables ?? [], "EMPTY_VARIABLE_NAME", "A variable", "variable"],
  ] as const) {
    for (const it of items) if (!it.name.trim()) warnings.push({ code, message: `${kind} has no name.`, entityId: it.id, entityType });
  }

  // Custom fields can only be read by name, so a blank one is not exported.
  const checkFields = (fields: CustomField[] | undefined, owner: string, entityId: string, entityType: string) => {
    if (fields?.some((f) => !f.title.trim()))
      warnings.push({ code: "EMPTY_FIELD_NAME", message: `A custom field of ${owner} has no name.`, entityId, entityType });
  };
  for (const a of project.actors) checkFields(a.fields, `"${a.name}"`, a.id, "actor");
  for (const i of project.items ?? []) checkFields(i.fields, `"${i.name}"`, i.id, "item");
  for (const l of project.locations ?? []) checkFields(l.fields, `"${l.name}"`, l.id, "location");

  // Speakers and places that were deleted.
  const locationIds = new Set((project.locations ?? []).map((l) => l.id));
  const checkRefs = (r: { actorId?: string | null; conversantId?: string | null; locationId?: string | null }, owner: string, entityId: string, entityType: string) => {
    if ([r.actorId, r.conversantId].some((id) => id && !actorIds.has(id)))
      warnings.push({ code: "MISSING_ACTOR", message: `${owner} uses an actor that no longer exists.`, entityId, entityType });
    if (r.locationId && !locationIds.has(r.locationId))
      warnings.push({ code: "MISSING_LOCATION", message: `${owner} uses a location that no longer exists.`, entityId, entityType });
  };
  for (const l of project.locations ?? []) {
    if (l.parentId && !locationIds.has(l.parentId))
      warnings.push({ code: "MISSING_LOCATION", message: `"${l.name}" is inside a location that no longer exists.`, entityId: l.id, entityType: "location" });
  }

  // Conversation checks
  const convIds = new Set<string>();
  const entriesByConv = new Map(project.conversations.map((c) => [c.id, new Set(c.entries.map((e) => e.id))] as const));
  // Entries reached by links from other conversations, gathered in one pass
  // (looking them up per conversation made validation quadratic).
  const incomingByConv = new Map<string, string[]>();
  for (const other of project.conversations) {
    for (const l of other.links) {
      if (!l.destConversationId || l.destConversationId === other.id) continue;
      const list = incomingByConv.get(l.destConversationId);
      if (list) list.push(l.destEntryId);
      else incomingByConv.set(l.destConversationId, [l.destEntryId]);
    }
  }
  for (const conv of project.conversations) {
    if (convIds.has(conv.id)) {
      errors.push({ code: "DUPLICATE_CONVERSATION_ID", message: `Duplicate conversation ID: ${conv.id}`, entityId: conv.id, entityType: "conversation" });
    }
    convIds.add(conv.id);
    if (!conv.title.trim()) {
      warnings.push({ code: "EMPTY_CONVERSATION_TITLE", message: "A conversation has no title.", entityId: conv.id, entityType: "conversation" });
    }
    checkFields(conv.fields, `"${conv.title}"`, conv.id, "conversation");
    checkRefs(conv, `"${conv.title}"`, conv.id, "conversation");

    const starts = conv.entries.filter((e) => e.kind === "start");
    if (starts.length === 0) {
      errors.push({ code: "CONVERSATION_NO_START", message: `Conversation "${conv.title}" has no START entry.`, entityId: conv.id, entityType: "conversation" });
    } else if (starts.length > 1) {
      errors.push({ code: "CONVERSATION_MULTIPLE_STARTS", message: `Conversation "${conv.title}" has ${starts.length} START entries.`, entityId: conv.id, entityType: "conversation" });
    }

    const entryIds = new Set<string>();
    const numbers = new Set<number>();
    for (const entry of conv.entries) {
      if (entryIds.has(entry.id)) {
        errors.push({ code: "DUPLICATE_NODE_ID", message: `Duplicate entry ID ${entry.id} in conversation "${conv.title}"`, entityId: entry.id, entityType: "node" });
      }
      entryIds.add(entry.id);
      checkRefs(entry, `An entry in "${conv.title}"`, entry.id, "node");
      if (typeof entry.externalId === "number") {
        // Dialogue System for Unity finds entries by number: links would lead to the wrong one.
        if (numbers.has(entry.externalId)) {
          errors.push({ code: "DUPLICATE_ENTRY_NUMBER", message: `Two entries in "${conv.title}" have the number ${entry.externalId}.`, entityId: entry.id, entityType: "node" });
        }
        numbers.add(entry.externalId);
      }
      checkFields(entry.fields, `an entry in "${conv.title}"`, entry.id, "node");
      if (entry.kind === "entry" && isEmptyEntry(entry)) {
        warnings.push({ code: "EMPTY_DIALOGUE_TEXT", message: `An entry in "${conv.title}" has no text, sequence or script.`, entityId: entry.id, entityType: "node" });
      }
    }

    const linkIds = new Set<string>();
    const adjacency = new Map<string, string[]>();
    for (const link of conv.links) {
      if (linkIds.has(link.id)) {
        errors.push({ code: "DUPLICATE_CONNECTION_ID", message: `Duplicate link ID ${link.id} in conversation "${conv.title}"`, entityId: link.id, entityType: "connection" });
      }
      linkIds.add(link.id);
      if (!entryIds.has(link.sourceEntryId)) {
        errors.push({ code: "BROKEN_CONNECTION_SOURCE", message: `A link in "${conv.title}" starts from a missing entry.`, entityId: link.id, entityType: "connection" });
      }
      const destConv = link.destConversationId ?? conv.id;
      if (!entriesByConv.get(destConv)?.has(link.destEntryId)) {
        warnings.push({
          code: "BROKEN_CONNECTION_TARGET",
          message: link.destConversationId && link.destConversationId !== conv.id
            ? `A link in "${conv.title}" leads to an entry or conversation that no longer exists.`
            : `A link in "${conv.title}" leads to a missing entry.`,
          entityId: link.id,
          entityType: "connection",
        });
      }
      if (!link.destConversationId || link.destConversationId === conv.id) {
        const list = adjacency.get(link.sourceEntryId) ?? [];
        list.push(link.destEntryId);
        adjacency.set(link.sourceEntryId, list);
      }
    }

    // Reachability from START (entries reached from other conversations count too).
    const start = starts[0];
    if (start) {
      const visited = new Set<string>([start.id, ...(incomingByConv.get(conv.id) ?? [])]);
      const queue = [...visited];
      for (let i = 0; i < queue.length; i++) {
        const current = queue[i];
        for (const next of adjacency.get(current) ?? []) {
          if (!visited.has(next) && entryIds.has(next)) {
            visited.add(next);
            queue.push(next);
          }
        }
      }
      for (const entry of conv.entries) {
        if (!visited.has(entry.id)) {
          warnings.push({
            code: "UNREACHABLE_NODE",
            message: `An entry in "${conv.title}" can't be reached from START.`,
            entityId: entry.id,
            entityType: "node",
          });
        }
      }
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  };
}
