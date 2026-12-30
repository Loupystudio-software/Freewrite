// DS4U's Localization Export files (issue #194): Dialogue_fr.csv, Actors_fr.csv
// and, when there are quests, Quests_fr.csv, for translators to fill. The manual
// doesn't give their columns; these are the ones DS4U 2.x writes. It has no file
// for items.

import type { Actor } from "../../models/actor.js";
import type { CustomField } from "../../models/customField.js";
import type { Project } from "../../models/entry.js";
import type { Item } from "../../models/item.js";
import { getTranslation, languageCodeProblem, languageName, setTranslation, translatableTexts } from "../../localization/translations.js";
import { decodeLineBreaks, escapeCSVField, formatCSVRow, parseCSVRows } from "./csvUtils.js";
import { buildIdMaps, participants } from "./entryExport.js";

const BOM = "\uFEFF";
const fileText = (lines: string[]) => BOM + lines.map((l) => l + "\r\n").join("");
const fieldValue = (record: Actor | Item, title: string) => record.fields.find((f) => f.title === title)?.value ?? "";
/** Kept exactly as they are: DS4U writes both characters of a Windows line break. */
const oneLine = (v: string) => v.replace(/\r/g, "\\r").replace(/\n/g, "\\n");

/** The quest columns with a translation, before the ones for its entries. */
const QUEST_TEXTS = ["Display Name", "Group", "Description", "Success Description", "Failure Description"];

const entryCount = (quest: Item) =>
  quest.fields.reduce((n, f) => {
    const found = f.title === "Entry Count" ? f.value : f.title.match(/^Entry (\d+)$/)?.[1];
    return Math.max(n, Number(found) || 0);
  }, 0);

/** The files a translator fills for one language, laid out like DS4U's Localization Export. */
export function exportLocalizationCsv(project: Project, code: string): { name: string; content: string }[] {
  const maps = buildIdMaps(project);
  const actorNames = new Map(project.actors.map((a) => [a.id, a.name]));
  const translated = (fields: CustomField[], base: string) => getTranslation(fields, { base, original: "" }, code)?.text ?? "";
  const row = (cells: (string | number)[]) => formatCSVRow(cells.map((c) => oneLine(String(c))));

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
    actors.push([a.name, fieldValue(a, "Display Name"), translated(a.fields, "Display Name")].map((c) => escapeCSVField(oneLine(c))).join(", "));
  }
  const files = [
    { name: `Dialogue_${code}.csv`, content: fileText(dialogue) },
    { name: `Actors_${code}.csv`, content: fileText(actors) },
  ];

  const quests = project.items.filter((i) => !i.isItem);
  if (quests.length) {
    const entries = Array.from({ length: Math.max(...quests.map(entryCount)) }, (_, i) => i + 1);
    const lines = [
      code,
      row(["Name", ...QUEST_TEXTS.flatMap((t) => [t, `Translated ${t} [${code}]`]), ...entries.flatMap((n) => [`Entry ${n}`, `Translated Entry [${n}]`])]),
    ];
    for (const q of quests) {
      const original: Record<string, string> = { Description: q.description, "Success Description": q.successDescription, "Failure Description": q.failureDescription };
      const pair = (title: string) => [original[title] ?? fieldValue(q, title), translated(q.fields, title)];
      const cells = [...QUEST_TEXTS, ...entries.map((n) => `Entry ${n}`)].flatMap(pair);
      // Without a Display Name, Freewrite translates the name itself.
      if (!cells[0] && !cells[1]) cells[1] = translated(q.fields, "Name");
      lines.push(row([q.name, ...cells]));
    }
    files.push({ name: `Quests_${code}.csv`, content: fileText(lines) });
  }
  return files;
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
  /** Name of the actor or quest. */
  name: string;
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
  const at = { conv: column("conversation"), entry: titles.indexOf("entry id"), text: column("translated text"), menu: column("translated menu"), name: titles.indexOf("name"), display: column("translated display name") };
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
        name: "",
        texts: [
          { base: "", original: cell(original), translated: cell(at.text) },
          { base: "Menu Text", original: cell(originalMenu), translated: cell(at.menu) },
        ],
      })),
    };
  }
  if (at.name < 0 || at.display < 0) return null;
  if (titles.includes("description")) {
    const columns = titles.flatMap((title, i) => {
      const n = title.match(/^translated entry \[(\d+)\]$/)?.[1];
      const base = n ? `Entry ${n}` : QUEST_TEXTS.find((t) => title.startsWith(`translated ${t.toLowerCase()}`));
      return base ? [{ base, original: titles.indexOf(base.toLowerCase()), translated: i }] : [];
    });
    return {
      kind: "quests",
      code,
      rows: body((cell) => ({
        conversation: "",
        entry: "",
        name: cell(at.name).trim(),
        texts: columns.map((c) => ({ base: c.base, original: cell(c.original), translated: cell(c.translated) })),
      })),
    };
  }
  const original = titles.indexOf("display name");
  return {
    kind: "actors",
    code,
    rows: body((cell) => ({
      conversation: "",
      entry: "",
      name: cell(at.name).trim(),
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

/** To compare texts: a line break is the same however it is written. */
const plain = (v: string) => decodeLineBreaks(v.replace(/\r\n?/g, "\n")).trim();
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
      const changed = t.original.trim() !== "" && plain(t.original) !== plain(current);
      if (changed) report.outdated++;
      fields = setTranslation(fields, { base: t.base, original: changed ? t.original : current }, code, t.translated);
    }
    return fields;
  };
  const skip = (row: FileRow, why: string) => {
    if (row.texts.some((t) => t.translated.trim())) report.skipped.push(`Row ${row.line}: ${why}`);
  };

  let next = project;
  /** Actors or quests, found by name. */
  const writeNamed = <T extends Actor | Item>(records: T[], what: string, originalsOf: (record: T) => Record<string, string>): T[] => {
    // Two may share a name: they are then told apart by their order.
    const byName = new Map<string, T[]>();
    for (const r of records) byName.set(r.name.trim(), [...(byName.get(r.name.trim()) ?? []), r]);
    const written = new Map<string, CustomField[]>();
    for (const row of file.rows) {
      const record = byName.get(row.name)?.shift();
      if (!record) {
        skip(row, `no ${what} is named "${row.name}"`);
        continue;
      }
      const originals = originalsOf(record);
      const texts = row.texts.flatMap((t) => {
        const base = t.base === "Display Name" && !("Display Name" in originals) ? "Name" : t.base;
        if (base in originals) return [{ ...t, base }];
        if (t.translated.trim()) report.skipped.push(`Row ${row.line}: "${record.name}" has no ${t.base}`);
        return [];
      });
      written.set(record.id, write(record.fields, { ...row, texts }, originals));
    }
    return records.map((r) => (written.has(r.id) && written.get(r.id) !== r.fields ? { ...r, fields: written.get(r.id)! } : r));
  };
  const originalTexts = (texts: { base: string; original: string }[]) => Object.fromEntries(texts.map((t) => [t.base, t.original]));

  if (file.kind === "actors") {
    next = { ...project, actors: writeNamed(project.actors, "actor", (record) => originalTexts(translatableTexts({ kind: "actor", record }))) };
  } else if (file.kind === "quests") {
    const quests = writeNamed(project.items.filter((i) => !i.isItem), "quest", (record) => originalTexts(translatableTexts({ kind: "item", record })));
    const byId = new Map(quests.map((q) => [q.id, q]));
    next = { ...project, items: project.items.map((i) => byId.get(i.id) ?? i) };
  } else {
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
