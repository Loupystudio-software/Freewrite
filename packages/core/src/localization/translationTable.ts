// Every text of a project to translate, for the translation window (issue #194).

import type { Actor } from "../models/actor.js";
import type { CustomField } from "../models/customField.js";
import { entryActorId, type Conversation, type Project } from "../models/entry.js";
import { getTranslation, translatableTexts, type TranslatableText } from "./translations.js";

export interface TranslationRow {
  /** Stable while the text's owner exists. */
  key: string;
  /** The conversation it is in. All actors are one file, and so are all quests and items. */
  file: { type: "conversation" | "actors" | "items"; id: string; title: string };
  kind: "entry" | "actor" | "item";
  recordId: string;
  /** Where in the file: "#2", or the name of the actor or quest. */
  where: string;
  /** Who says it. */
  speaker: string;
  text: TranslatableText;
  /** Fields of its owner, translations included. */
  fields: CustomField[];
}

export type TranslationState = "missing" | "outdated" | "done";

export function translationState(row: Pick<TranslationRow, "text" | "fields">, code: string): TranslationState {
  const t = getTranslation(row.fields, row.text, code);
  return !t ? "missing" : t.outdated ? "outdated" : "done";
}

// Editing one line replaces its conversation only: the others keep their rows.
const known = new WeakMap<Conversation, { actors: Actor[]; rows: TranslationRow[] }>();

function conversationRows(c: Conversation, actors: Actor[], names: Map<string, string>): TranslationRow[] {
  const cached = known.get(c);
  if (cached?.actors === actors) return cached.rows;
  const file = { type: "conversation" as const, id: c.id, title: c.title };
  const rows: TranslationRow[] = [];
  for (const e of c.entries) {
    for (const text of translatableTexts({ kind: "entry", record: e })) {
      if (!text.original.trim()) continue;
      rows.push({
        key: `${e.id}/${text.base}`,
        file,
        kind: "entry",
        recordId: e.id,
        where: e.kind === "start" ? "START" : e.externalId != null ? `#${e.externalId}` : "Entry",
        speaker: e.kind === "start" ? "" : names.get(entryActorId(e, c) ?? "") ?? "",
        text,
        fields: e.fields,
      });
    }
  }
  known.set(c, { actors, rows });
  return rows;
}

/** The texts with something to translate, by conversation, then actors, then quests and items. */
export function collectTranslationRows(project: Pick<Project, "actors" | "items" | "conversations">): TranslationRow[] {
  const names = new Map(project.actors.map((a) => [a.id, translatableTexts({ kind: "actor", record: a })[0].original]));
  const out: TranslationRow[] = [];
  for (const c of project.conversations) for (const row of conversationRows(c, project.actors, names)) out.push(row);
  for (const record of project.actors) {
    for (const text of translatableTexts({ kind: "actor", record })) {
      if (!text.original.trim()) continue;
      out.push({ key: `${record.id}/${text.base}`, file: { type: "actors", id: "actors", title: "Actors" }, kind: "actor", recordId: record.id, where: record.name, speaker: "", text, fields: record.fields });
    }
  }
  for (const record of project.items) {
    for (const text of translatableTexts({ kind: "item", record })) {
      if (!text.original.trim()) continue;
      out.push({ key: `${record.id}/${text.base}`, file: { type: "items", id: "items", title: "Quests & items" }, kind: "item", recordId: record.id, where: record.name, speaker: "", text, fields: record.fields });
    }
  }
  return out;
}
