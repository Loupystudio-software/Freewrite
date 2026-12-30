// Translations (issue #194), stored the way DS4U reads them: as extra fields
// named after the text and the language ("Menu Text fr"; just "fr" for the
// Dialogue Text), with the field type Localization. A missing or empty one
// falls back to the original.
// https://www.pixelcrushers.com/dialogue_system/manual2x/html/localization.html

import type { Actor } from "../models/actor.js";
import type { CustomField } from "../models/customField.js";
import type { Entry, Project } from "../models/entry.js";
import type { Item } from "../models/item.js";
import type { ProjectLanguage } from "../models/localizationSettings.js";

/** A text of a record that can be translated. */
export interface TranslatableText {
  /** DS4U field it belongs to; "" for an entry's Dialogue Text. */
  base: string;
  label: string;
  original: string;
  /** Only translated when a language needs its own (sequences). */
  optional?: boolean;
}

export type TranslatableRecord =
  | { kind: "entry"; record: Entry }
  | { kind: "actor"; record: Actor }
  | { kind: "item"; record: Item };

const ENTRY_BASES = ["Menu Text", "Response Menu Sequence", "Sequence"];
const ACTOR_BASES = ["Display Name"];
const ITEM_BASES = ["Display Name", "Name", "Group", "Description", "Success Description", "Failure Description"];
const QUEST_ENTRY = /^Entry \d+$/;

/** Text of an existing field, "" when there is none. */
const fieldText = (fields: CustomField[] | undefined, title: string) => fields?.find((f) => f.title === title)?.value ?? "";

const lastPart = (name: string) => name.split("/").pop()!.trim() || name;

/** The texts of a record a translator works on, in the order they are shown. */
export function translatableTexts({ kind, record }: TranslatableRecord): TranslatableText[] {
  if (kind === "entry") {
    if (record.kind === "group") return [];
    const out: TranslatableText[] = [];
    if (record.kind !== "start") {
      out.push({ base: "Menu Text", label: "Menu text", original: record.menuText });
      out.push({ base: "", label: "Dialogue text", original: record.dialogueText });
    }
    out.push({ base: "Sequence", label: "Sequence", original: record.sequence, optional: true });
    const response = fieldText(record.fields, "Response Menu Sequence");
    if (response) out.push({ base: "Response Menu Sequence", label: "Response menu sequence", original: response, optional: true });
    return out;
  }
  if (kind === "actor") {
    return [{ base: "Display Name", label: "Display name", original: fieldText(record.fields, "Display Name") || lastPart(record.name) }];
  }
  const display = fieldText(record.fields, "Display Name");
  const out: TranslatableText[] = [
    display ? { base: "Display Name", label: "Display name", original: display } : { base: "Name", label: "Name", original: lastPart(record.name) },
    { base: "Description", label: "Description", original: record.description },
  ];
  if (!record.isItem) {
    const group = fieldText(record.fields, "Group");
    if (group) out.splice(1, 0, { base: "Group", label: "Group", original: group });
    out.push({ base: "Success Description", label: "Success description", original: record.successDescription });
    out.push({ base: "Failure Description", label: "Failure description", original: record.failureDescription });
    for (const f of record.fields) if (QUEST_ENTRY.test(f.title)) out.push({ base: f.title, label: f.title, original: f.value });
  }
  return out;
}

export function translationFieldTitle(base: string, code: string): string {
  return base ? `${base} ${code}` : code;
}

export interface Translation {
  text: string;
  /** The original has changed since this was written. Unknown (false) for imported translations. */
  outdated: boolean;
  /** The original it was written for, when known. */
  source?: string;
}

/** The translation of one text, or null when there is none. */
export function getTranslation(fields: CustomField[] | undefined, text: Pick<TranslatableText, "base" | "original">, code: string): Translation | null {
  const title = translationFieldTitle(text.base, code);
  const f = fields?.find((x) => x.title === title);
  if (!f || !f.value.trim()) return null;
  return { text: f.value, outdated: f.source !== undefined && f.source !== text.original, source: f.source };
}

/**
 * Fields with one translation written, remembering the original it belongs to.
 * An empty text removes the translation.
 */
export function setTranslation(
  fields: CustomField[] | undefined,
  text: Pick<TranslatableText, "base" | "original">,
  code: string,
  value: string
): CustomField[] {
  const list = fields ?? [];
  const title = translationFieldTitle(text.base, code);
  const at = list.findIndex((f) => f.title === title);
  if (value === "") return at < 0 ? list : list.filter((_, i) => i !== at);
  const field: CustomField = { title, type: "Localization", value, source: text.original };
  return at < 0 ? [...list, field] : list.map((f, i) => (i === at ? field : f));
}

/** Titles of a record's fields that hold translations into the project's languages. */
export function translationTitles(owner: TranslatableRecord, languages: readonly ProjectLanguage[]): Set<string> {
  const out = new Set<string>();
  for (const t of translatableTexts(owner)) for (const l of languages) out.add(translationFieldTitle(t.base, l.code));
  return out;
}

// --- Languages ------------------------------------------------------------------

/** Words DS4U already uses where a language code would go ("Entry 1 State"), or as field names. */
const RESERVED = new Set(
  ["state", "count", "id", "title", "name", "actor", "conversant", "sequence", "description", "parenthetical", "audio", "video", "pictures", "location", "text"]
);

/** Why a code can't be used, or null when it can. */
export function languageCodeProblem(code: string, languages: readonly ProjectLanguage[] = []): string | null {
  if (!code) return "Type a language or its code.";
  if (!/^[\p{L}\p{N}_-]+$/u.test(code)) return "A code has only letters, digits and dashes, like fr or pt-BR.";
  if (RESERVED.has(code.toLowerCase())) return `"${code}" is already the name of a DS4U field.`;
  const same = languages.find((l) => l.code.toLowerCase() === code.toLowerCase());
  return same ? `${same.name || same.code} is already in the list.` : null;
}

/** ISO style: "fr", "pt-BR", "zh-Hans". */
const ISO_CODE = /^[a-z]{2,3}([-_][A-Za-z0-9]{2,8})*$/;

function codeOf(field: CustomField, bases: readonly string[], bare: boolean): string | null {
  const localized = field.type === "Localization";
  const accept = (code: string) => (localized ? !languageCodeProblem(code) : ISO_CODE.test(code) && !languageCodeProblem(code));
  const base = bases.find((b) => field.title.startsWith(`${b} `)) ?? field.title.match(/^Entry \d+(?= )/)?.[0];
  if (base) {
    const code = field.title.slice(base.length + 1);
    return accept(code) ? code : null;
  }
  // A field that is just a code means nothing unless it is typed as a translation.
  return bare && localized && accept(field.title) ? field.title : null;
}

/** Languages the project has translations in, most used first. */
export function detectLanguages(project: Pick<Project, "actors" | "items" | "conversations">): { code: string; count: number }[] {
  const counts = new Map<string, number>();
  const scan = (fields: CustomField[] | undefined, bases: readonly string[], bare: boolean) => {
    for (const f of fields ?? []) {
      const code = codeOf(f, bases, bare);
      if (code) counts.set(code, (counts.get(code) ?? 0) + (f.value.trim() ? 1 : 0));
    }
  };
  for (const a of project.actors) scan(a.fields, ACTOR_BASES, false);
  for (const i of project.items) scan(i.fields, ITEM_BASES, false);
  for (const c of project.conversations) for (const e of c.entries) scan(e.fields, ENTRY_BASES, true);
  return [...counts].map(([code, count]) => ({ code, count })).sort((a, b) => b.count - a.count || a.code.localeCompare(b.code));
}

/** English name of a language code, or the code when it isn't a known one. */
export function languageName(code: string): string {
  try {
    return new Intl.DisplayNames(["en"], { type: "language", fallback: "none" }).of(code.replace(/_/g, "-")) ?? code;
  } catch {
    return code;
  }
}

/** An imported project with the languages found in it set up. */
export function withDetectedLanguages<T extends Project>(project: T): T {
  const languages = detectLanguages(project).map(({ code }) => ({ code, name: languageName(code) }));
  if (languages.length) project.localization = { ...project.localization, languages };
  return project;
}

// --- Playing in a language --------------------------------------------------------

/**
 * The project as a player using this language sees it: lines, menu texts,
 * sequences and actor names translated, the original where there is no
 * translation. For the simulator and exports to read, never to save.
 */
export function localizeProject(project: Project, code: string | null): Project {
  if (!code) return project;
  const text = (fields: CustomField[], base: string, original: string) => getTranslation(fields, { base, original }, code)?.text ?? original;
  return {
    ...project,
    actors: project.actors.map((a) => {
      const name = getTranslation(a.fields, { base: "Display Name", original: "" }, code)?.text;
      if (!name) return a;
      return { ...a, fields: [...a.fields.filter((f) => f.title !== "Display Name"), { title: "Display Name", type: "Text" as const, value: name }] };
    }),
    conversations: project.conversations.map((c) => ({
      ...c,
      entries: c.entries.map((e) =>
        e.fields.length === 0 || e.kind === "group"
          ? e
          : {
              ...e,
              dialogueText: text(e.fields, "", e.dialogueText),
              menuText: text(e.fields, "Menu Text", e.menuText),
              sequence: text(e.fields, "Sequence", e.sequence),
            }
      ),
    })),
  };
}
