// DS4U's Localization Export files (issue #194): Dialogue_fr.csv and
// Actors_fr.csv, one of each per language, for translators to fill. The manual
// doesn't give their columns; these are the ones DS4U 2.x writes. Quests_fr.csv
// is left out until its columns are known: DS4U could read a wrong one into the
// wrong fields.

import type { Actor } from "../../models/actor.js";
import type { CustomField } from "../../models/customField.js";
import type { Project } from "../../models/entry.js";
import { getTranslation, languageCodeProblem, languageName, setTranslation } from "../../localization/translations.js";
import { decodeLineBreaks, encodeLineBreaks, escapeCSVField, formatCSVRow, parseCSVRows } from "./csvUtils.js";
import { buildIdMaps, participants } from "./entryExport.js";

const BOM = "\uFEFF";
const fileText = (lines: string[]) => BOM + lines.map((l) => l + "\r\n").join("");
const displayName = (a: Actor) => a.fields.find((f) => f.title === "Display Name")?.value ?? "";

/** The files a translator fills for one language, laid out like DS4U's Localization Export. */
export function exportLocalizationCsv(project: Project, code: string): { name: string; content: string }[] {
  const maps = buildIdMaps(project);
  const actorNames = new Map(project.actors.map((a) => [a.id, a.name]));
  const translated = (fields: CustomField[], base: string) => getTranslation(fields, { base, original: "" }, code)?.text ?? "";
  const row = (cells: (string | number)[]) => formatCSVRow(cells.map((c) => encodeLineBreaks(String(c))));

  const dialogue = [
    code,
    row(["Conversation ID", "Entry ID", "Actor", "Original Text", `Translated Text [${code}]`, "Original Menu", `Translated Menu [${code}]`, "Description"]),
  ];
  for (const conv of maps.conversations) {
    const ids = maps.entry.get(conv.id)!;
    for (const e of [...conv.entries].sort((a, b) => ids.get(a.id)! - ids.get(b.id)!)) {
      const actor = actorNames.get(participants(e, conv).actor ?? "") ?? "";
      dialogue.push(
        row([maps.conv.get(conv.id)!, ids.get(e.id)!, actor, e.dialogueText, translated(e.fields, ""), e.menuText, translated(e.fields, "Menu Text"), e.description])
      );
    }
  }

  // DS4U puts a space after the commas in this file only.
  const actors = [code, "Name, Display Name, Translated Display Name"];
  for (const a of project.actors) {
    actors.push([a.name, displayName(a), translated(a.fields, "Display Name")].map((c) => escapeCSVField(encodeLineBreaks(c))).join(", "));
  }
  return [
    { name: `Dialogue_${code}.csv`, content: fileText(dialogue) },
    { name: `Actors_${code}.csv`, content: fileText(actors) },
  ];
}

/**
 * The project with an ID on every conversation. The files name conversations by
 * ID, so it has to stay the same until they come back.
 */
export function withConversationIds(project: Project): Project {
  const { conv } = buildIdMaps(project);
  if (project.conversations.every((c) => c.externalId === conv.get(c.id))) return project;
  return { ...project, conversations: project.conversations.map((c) => (c.externalId === conv.get(c.id) ? c : { ...c, externalId: conv.get(c.id) })) };
}

interface FileRow {
  /** Row number in the file, for messages. */
  line: number;
  conversation: string;
  entry: string;
  actor: string;
  texts: { base: string; original: string; translated: string }[];
}

export interface LocalizationFile {
  kind: "dialogue" | "actors" | "quests";
  code: string;
  rows: FileRow[];
}

/** Reads a language file, or returns null when the text is something else (a whole database, say). */
export function readLocalizationCsv(text: string): LocalizationFile | null {
  const clean = text.replace(/^\uFEFF/, "");
  // A spreadsheet may save with its own separator: ";" where the comma is the decimal sign.
  const header = clean.split(/\r\n?|\n/, 2)[1] ?? "";
  const delimiter = [",", ";", "\t"].reduce((best, d) => (header.split(d).length > header.split(best).length ? d : best));
  const rows = parseCSVRows(clean, delimiter);
  if (rows.length < 2) return null;
  const code = rows[0][0].trim();
  if (languageCodeProblem(code) || rows[0].slice(1).some((c) => c.trim())) return null;
  const titles = rows[1].map((c) => c.trim().toLowerCase());
  const column = (start: string) => titles.findIndex((t) => t.startsWith(start));
  const at = { conv: column("conversation"), entry: titles.indexOf("entry id"), text: column("translated text"), menu: column("translated menu"), name: titles.indexOf("name"), display: titles.indexOf("translated display name") };
  const body = (read: (cell: (i: number) => string) => Omit<FileRow, "line">): FileRow[] =>
    rows.slice(2).flatMap((r, i) => (r.some((c) => c.trim()) ? [{ line: i + 3, ...read((c) => decodeLineBreaks(r[c] ?? "")) }] : []));

  if (at.conv >= 0 && at.entry >= 0 && at.text >= 0) {
    const original = titles.indexOf("original text");
    const originalMenu = titles.indexOf("original menu");
    return {
      kind: "dialogue",
      code,
      rows: body((cell) => ({
        conversation: cell(at.conv).trim(),
        entry: cell(at.entry).trim(),
        actor: "",
        texts: [
          { base: "", original: cell(original), translated: cell(at.text) },
          { base: "Menu Text", original: cell(originalMenu), translated: cell(at.menu) },
        ],
      })),
    };
  }
  if (at.name < 0 || !titles.some((t) => t.startsWith("translated "))) return null;
  if (at.display < 0 || titles.some((t) => t.includes("description"))) return { kind: "quests", code, rows: [] };
  const original = titles.indexOf("display name");
  return {
    kind: "actors",
    code,
    rows: body((cell) => ({
      conversation: "",
      entry: "",
      actor: cell(at.name).trim(),
      texts: [{ base: "Display Name", original: cell(original).trim(), translated: cell(at.display).trim() }],
    })),
  };
}

export interface LocalizationReport {
  /** Translations written where there was none. */
  added: number;
  /** Translations that replaced a different one. */
  replaced: number;
  /** Already in the project, word for word. */
  same: number;
  /** Texts the file leaves untranslated. The project keeps what it has. */
  empty: number;
  /** Of those written, how many belong to an original that has changed since the export. */
  outdated: number;
  /** Translations left out: where they were for, and why. */
  skipped: string[];
}

const wholeNumber = (v: string) => (/^\d+$/.test(v) ? Number(v) : null);

/** The project with the translations of a language file in it. Nothing is ever removed. */
export function applyLocalizationFile(
  project: Project,
  file: LocalizationFile,
  canEdit: (conversationId: string) => boolean = () => true
): { project: Project; report: LocalizationReport } {
  const report: LocalizationReport = { added: 0, replaced: 0, same: 0, empty: 0, outdated: 0, skipped: [] };
  const languages = project.localization?.languages ?? [];
  const known = languages.find((l) => l.code.toLowerCase() === file.code.toLowerCase());
  const code = known?.code ?? file.code;

  const write = (fields: CustomField[], row: FileRow, originals: Record<string, string>): CustomField[] => {
    for (const t of row.texts) {
      if (!t.translated.trim()) {
        if (t.original.trim()) report.empty++;
        continue;
      }
      const current = originals[t.base];
      const old = getTranslation(fields, { base: t.base, original: current }, code);
      if (old?.text === t.translated) {
        report.same++;
        continue;
      }
      report[old ? "replaced" : "added"]++;
      // The translator worked from the file's original: if ours has changed since, the translation is outdated.
      const changed = t.original.trim() !== "" && encodeLineBreaks(t.original).trim() !== encodeLineBreaks(current).trim();
      if (changed) report.outdated++;
      fields = setTranslation(fields, { base: t.base, original: changed ? t.original : current }, code, t.translated);
    }
    return fields;
  };
  const skip = (row: FileRow, why: string) => {
    if (row.texts.some((t) => t.translated.trim())) report.skipped.push(`Row ${row.line}: ${why}`);
  };

  let next = project;
  if (file.kind === "actors") {
    // Two actors may share a name: they are then told apart by their order.
    const byName = new Map<string, Actor[]>();
    for (const a of project.actors) byName.set(a.name.trim(), [...(byName.get(a.name.trim()) ?? []), a]);
    const written = new Map<string, CustomField[]>();
    for (const row of file.rows) {
      const actor = byName.get(row.actor)?.shift();
      if (!actor) {
        skip(row, `no actor is named "${row.actor}"`);
        continue;
      }
      written.set(actor.id, write(actor.fields, row, { "Display Name": displayName(actor) || (actor.name.split("/").pop()!.trim() || actor.name) }));
    }
    next = { ...project, actors: project.actors.map((a) => (written.has(a.id) && written.get(a.id) !== a.fields ? { ...a, fields: written.get(a.id)! } : a)) };
  } else if (file.kind === "dialogue") {
    const maps = buildIdMaps(project);
    const byId = new Map(project.conversations.map((c) => [maps.conv.get(c.id)!, c]));
    const byTitle = new Map(project.conversations.map((c) => [c.title.trim(), c]));
    const entryIds = new Map([...maps.entry].map(([conv, ids]) => [conv, new Map([...ids].map(([id, n]) => [n, id]))]));
    const entries = new Map(project.conversations.flatMap((c) => c.entries.map((e) => [e.id, e] as const)));
    const written = new Map<string, CustomField[]>();
    for (const row of file.rows) {
      // DS4U can write titles instead of IDs ("Export Conversation Title").
      const conv = byId.get(wholeNumber(row.conversation) ?? -1) ?? byTitle.get(row.conversation);
      if (!conv) {
        skip(row, `there is no conversation ${row.conversation}`);
        continue;
      }
      const entry = entries.get(entryIds.get(conv.id)?.get(wholeNumber(row.entry) ?? -1) ?? "");
      if (!entry) {
        skip(row, `"${conv.title}" has no entry ${row.entry}`);
        continue;
      }
      if (!canEdit(conv.id)) {
        skip(row, `"${conv.title}" is locked`);
        continue;
      }
      written.set(entry.id, write(written.get(entry.id) ?? entry.fields, row, { "": entry.dialogueText, "Menu Text": entry.menuText }));
    }
    next = {
      ...project,
      conversations: project.conversations.map((c) => {
        const changed = (e: (typeof c.entries)[number]) => written.has(e.id) && written.get(e.id) !== e.fields;
        return c.entries.some(changed) ? { ...c, entries: c.entries.map((e) => (changed(e) ? { ...e, fields: written.get(e.id)! } : e)) } : c;
      }),
    };
  }

  if (report.added + report.replaced === 0) return { project, report };
  if (!known) {
    next = { ...next, localization: { mainLanguage: project.localization?.mainLanguage ?? "", languages: [...languages, { code, name: languageName(code) }] } };
  }
  return { project: next, report };
}
