import type { CustomField } from "../../models/customField.js";
import type { EntryProject } from "../../models/entry.js";
import { decodeLineBreaks, encodeLineBreaks, formatCSVRow, parseCSVRows } from "./csvUtils.js";
import type { EntryExportOptions, EntryExportResult } from "./entryExport.js";
import type { EntryImportResult } from "./entryImport.js";
import {
  CSV_PICTURE_COLUMNS,
  dbToProject,
  field,
  fieldType,
  projectToDb,
  toFalseConditionAction,
  toInt,
  toPriority,
  truthy,
  type DbRecord,
  type DialogueDb,
} from "./interchange.js";

/**
 * DS4U's CSV layout (manual2x/html/csv.html). Each section is its name on a
 * row of its own, a row of column names, a row of column types, then one row
 * per record. A record without a column's field holds {{omit}}, and line
 * breaks are written as \n.
 */

const OMIT = "{{omit}}";
const EMPHASIS = ["#ffffffff b--", "#ff0000ff ---", "#00ff00ff ---", "#0000ffff ---"];
const ASSET_SECTIONS = ["Actors", "Items", "Locations", "Variables", "Conversations"] as const;
const SECTIONS = ["Database", "Global User Script", ...ASSET_SECTIONS, "DialogueEntries", "OutgoingLinks"] as const;
type Section = (typeof SECTIONS)[number];

/** In Lua, a \n inside a string belongs to the string; elsewhere it is a line break. */
const decodeLua = (v: string) => v.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\\n/g, (m) => (m === "\\n" ? "\n" : m));

// ---------------------------------------------------------------------------
// Export

/** Columns that are not fields. A custom field with one of these names can't be told apart. */
const RESERVED = new Set(["ID", "InitialValueType"]);
const RESERVED_ENTRY = new Set([
  "entrytag", "ConvID", "ID", "MenuText", "DialogueText", "IsGroup", "FalseConditionAction", "ConditionPriority", "Conditions", "Script", "canvasRect",
]);

/** Column name and type of every field the records hold, `first` in front and `last` at the end. */
function columnsOf(records: DbRecord[], first: [string, string][], last: string[] = []): [string, string][] {
  const columns = new Map<string, string>(first);
  for (const r of records) for (const f of r.fields) if (!columns.has(f.title) && !last.includes(f.title)) columns.set(f.title, f.type);
  for (const title of last) columns.set(title, records.flatMap((r) => r.fields).find((f) => f.title === title)?.type ?? "Text");
  return [...columns];
}

export function exportEntryProjectToDialogueSystemCSV(project: EntryProject, options?: EntryExportOptions): EntryExportResult {
  const { db, warnings } = projectToDb(project, options);
  const rows: unknown[][] = [];

  /** A column holds one field per record; a repeated name can't be written twice. */
  const values = (owner: string, fields: CustomField[], columns: [string, string][], blank: Record<string, string> = {}) => {
    const byTitle = new Map<string, CustomField>();
    for (const f of fields) {
      if (byTitle.has(f.title)) warnings.push(`${owner} has several "${f.title}" fields; a CSV keeps only the first.`);
      else byTitle.set(f.title, f);
    }
    return columns.map(([title]) => {
      const f = byTitle.get(title);
      return f ? encodeLineBreaks(f.value) : blank[title] ?? OMIT;
    });
  };

  rows.push(["Database"], ["Name", "Version", "Author", "Description", "Emphasis1", "Emphasis2", "Emphasis3", "Emphasis4"]);
  rows.push([db.name, db.settings.version ?? "1.0", db.author, encodeLineBreaks(db.description), ...EMPHASIS.map((e, i) => db.settings.emphasis?.[i] || e)]);
  rows.push(["Global User Script"], [encodeLineBreaks(db.settings.globalUserScript ?? "")]);

  const withoutReserved = <R extends DbRecord>(list: R[], reserved: Set<string>): R[] =>
    list.map((r) => {
      const taken = r.fields.find((f) => reserved.has(f.title));
      if (!taken) return r;
      warnings.push(`A custom field named "${taken.title}" was left out: the CSV has a column of its own with that name.`);
      return { ...r, fields: r.fields.filter((f) => !reserved.has(f.title)) };
    });

  const section = (name: string, records: DbRecord[], first: [string, string][], last: string[] = [], blank: Record<string, string> = {}) => {
    if (!records.length) return;
    if (name !== "Variables") records = withoutReserved(records, RESERVED);
    const columns = columnsOf(records, first, last);
    rows.push([], [name], ["ID", ...columns.map((c) => c[0])], ["Number", ...columns.map((c) => c[1])]);
    for (const r of records) rows.push([r.id, ...values(`${name} ${r.id}`, r.fields, columns, blank)]);
  };
  section(
    "Actors",
    db.actors,
    [["Portrait", "Special"], ...CSV_PICTURE_COLUMNS.map((c): [string, string] => [c, "Special"]), ["Name", "Text"], ["Pictures", "Files"], ["Description", "Text"], ["IsPlayer", "Boolean"]],
    [],
    { Portrait: "", AltPortraits: "[]", SpritePortrait: "", AltSpritePortraits: "[]" }
  );
  section(
    "Items",
    db.items,
    [["Name", "Text"], ["Description", "Text"], ["Success Description", "Text"], ["Failure Description", "Text"], ["State", "Text"]],
    ["Is Item"]
  );
  section("Locations", db.locations, [["Name", "Text"], ["Description", "Text"]]);
  // The type of a variable goes in a column of its own.
  section(
    "Variables",
    withoutReserved(db.variables, RESERVED).map((v) => ({
      ...v,
      fields: v.fields.flatMap((f) => (f.title === "Initial Value" ? [{ ...f, type: "Text" as const }, field("InitialValueType", f.type)] : [f])),
    })),
    [["Name", "Text"], ["Initial Value", "Text"], ["Description", "Text"], ["InitialValueType", "Text"]]
  );
  section("Conversations", db.conversations, [["Title", "Text"], ["Description", "Text"], ["Actor", "Actor"], ["Conversant", "Actor"]]);

  // Dialogue entries: fixed columns, then every other field.
  const FIXED = ["Actor", "Conversant", "Menu Text", "Dialogue Text", "Sequence"];
  const entries = withoutReserved(db.entries, RESERVED_ENTRY);
  const extra = columnsOf(entries.map((e) => ({ ...e, fields: e.fields.filter((f) => !FIXED.includes(f.title)) })), []);
  rows.push([], ["DialogueEntries"]);
  rows.push(["entrytag", "ConvID", "ID", "Actor", "Conversant", "MenuText", "DialogueText", "IsGroup", "FalseConditionAction", "ConditionPriority", "Conditions", "Script", "Sequence", ...extra.map((c) => c[0]), "canvasRect"]);
  rows.push(["Text", "Number", "Number", "Number", "Number", "Text", "Text", "Boolean", "Special", "Special", "Text", "Text", "Text", ...extra.map((c) => c[1]), "Text"]);
  const actorNames = new Map(db.actors.map((a) => [String(a.id), a.fields.find((f) => f.title === "Name")?.value ?? ""]));
  for (const e of entries) {
    const get = (title: string) => e.fields.find((f) => f.title === title)?.value ?? "";
    const speaker = (actorNames.get(get("Actor")) ?? "").replace(/[^\p{L}\p{N}]+/gu, "_");
    rows.push([
      `${speaker}_${e.conv}_${e.id}`,
      e.conv,
      e.id,
      get("Actor"),
      get("Conversant"),
      encodeLineBreaks(get("Menu Text")),
      encodeLineBreaks(get("Dialogue Text")),
      e.isGroup ? "True" : "False",
      e.falseConditionAction,
      e.priority,
      encodeLineBreaks(e.conditions),
      encodeLineBreaks(e.script),
      encodeLineBreaks(get("Sequence")),
      ...values(`Conversation ${e.conv} entry ${e.id}`, e.fields, extra),
      e.canvasRect,
    ]);
  }

  rows.push([], ["OutgoingLinks"], ["OriginConvID", "OriginID", "DestConvID", "DestID", "ConditionPriority"], ["Number", "Number", "Number", "Number", "Special"]);
  for (const l of db.links) rows.push([l.originConv, l.originId, l.destConv, l.destId, l.priority]);

  return { content: rows.map(formatCSVRow).join("\n") + "\n", warnings };
}

// ---------------------------------------------------------------------------
// Import

/**
 * The section a row starts, if any. Freewrite 0.1 wrote the name in front of
 * the first column name ("Actors ID,Portrait,..."); `header` is then that row
 * with the name taken off.
 */
function sectionStart(row: string[]): { name: Section; header?: string[] } | null {
  const first = row[0].trim();
  const alone = row.slice(1).every((c) => !c.trim());
  if (alone) {
    const name = SECTIONS.find((s) => s === first);
    if (name) return { name };
  }
  if (first === "Global User Script (luacode)") return { name: "Global User Script" };
  if (alone) return null;
  if (first === "OutgoingLinks" && row[1].trim() === "OriginConvID") return { name: "OutgoingLinks", header: row };
  const old = /^(Database|Actors|Items|Locations|Variables|Conversations|DialogueEntries) (Name|ID|entrytag)$/.exec(first);
  return old ? { name: old[1] as Section, header: [old[2], ...row.slice(1)] } : null;
}

const isTypeRow = (row: string[]) => /^(number|text|boolean|special)$/i.test(row[0].trim()) && !/^-?\d+$/.test((row[1] ?? "").trim());

export function importEntryProjectFromDialogueSystemCSV(csvText: string): EntryImportResult {
  const db: DialogueDb = {
    name: "Imported Dialogue System", author: "", description: "", settings: {},
    actors: [], items: [], locations: [], variables: [], conversations: [], entries: [], links: [],
  };
  const records: Record<string, DbRecord[]> = {
    Actors: db.actors, Items: db.items, Locations: db.locations, Variables: db.variables, Conversations: db.conversations,
  };
  const warnings: string[] = [];
  const script: string[] = [];

  let section: Section | null = null;
  let header: string[] | null = null;
  let types: string[] = [];
  let found = false;

  for (const row of parseCSVRows(csvText.replace(/^\uFEFF/, ""))) {
    if (row.every((c) => !c.trim())) continue;
    const start = sectionStart(row);
    if (start) {
      found = true;
      section = start.name;
      header = start.header?.map((h) => h.trim()) ?? null;
      types = [];
      continue;
    }
    if (!section) continue;
    if (section === "Global User Script") {
      script.push(row.join(","));
      continue;
    }
    if (!header) {
      header = row.map((h) => h.trim());
      continue;
    }
    if (isTypeRow(row)) {
      types = row.map((t) => t.trim());
      continue;
    }
    const cells = header;
    const cell = (...names: string[]) => {
      const i = cells.findIndex((h) => names.some((n) => n.toLowerCase() === h.toLowerCase()));
      const v = i < 0 ? "" : row[i] ?? "";
      return v.trim() === OMIT ? "" : v;
    };
    /** Every column but `skip` as a field, leaving out what the record doesn't have. */
    const fields = (skip: string[]): CustomField[] =>
      cells.flatMap((title, i) => {
        const value = row[i];
        if (!title || skip.includes(title.toLowerCase()) || value === undefined || value.trim() === OMIT) return [];
        return [field(title, decodeLineBreaks(value), fieldType(types[i]))];
      });

    if (section === "Database") {
      db.name = cell("Name") || db.name;
      db.author = cell("Author");
      db.description = decodeLineBreaks(cell("Description"));
      db.settings.version = cell("Version");
      const emphasis = [1, 2, 3, 4].map((n) => cell(`Emphasis${n}`));
      if (emphasis.some(Boolean)) db.settings.emphasis = emphasis;
    } else if (section === "DialogueEntries") {
      const conv = toInt(cell("ConvID"));
      const id = toInt(cell("ID"));
      if (conv === null || id === null) continue;
      db.entries.push({
        conv,
        id,
        isRoot: id === 0,
        isGroup: truthy(cell("IsGroup")),
        falseConditionAction: toFalseConditionAction(cell("FalseConditionAction")),
        priority: toPriority(cell("ConditionPriority")) ?? "Normal",
        conditions: decodeLua(cell("Conditions")),
        script: decodeLua(cell("Script")),
        canvasRect: cell("canvasRect"),
        fields: [
          field("Menu Text", decodeLineBreaks(cell("MenuText", "Menu Text"))),
          field("Dialogue Text", decodeLineBreaks(cell("DialogueText", "Dialogue Text"))),
          ...fields(["entrytag", "convid", "id", "menutext", "menu text", "dialoguetext", "dialogue text", "isgroup", "falseconditionaction", "conditionpriority", "conditions", "script", "canvasrect"]),
        ],
      });
    } else if (section === "OutgoingLinks") {
      const ids = ["OriginConvID", "OriginID", "DestConvID", "DestID"].map((c) => toInt(cell(c)));
      if (ids.some((n) => n === null)) continue;
      const [originConv, originId, destConv, destId] = ids as number[];
      db.links.push({ originConv, originId, destConv, destId, isConnector: originConv !== destConv, priority: toPriority(cell("ConditionPriority", "Priority")) });
    } else {
      const id = toInt(row[0]);
      if (id === null) {
        warnings.push(`${section}: a row without an ID was skipped.`);
        continue;
      }
      if (section === "Variables") {
        const type = fieldType(cell("InitialValueType", "Type"));
        const list = fields(["id", "initialvaluetype", "type"]).map((f) => (f.title === "Initial Value" ? { ...f, type } : f));
        records.Variables.push({ id, fields: list });
      } else records[section].push({ id, fields: fields(["id"]) });
    }
  }
  if (!found) throw new Error("This is not a Dialogue System CSV: no section such as Actors or DialogueEntries was found.");
  db.settings.globalUserScript = decodeLua(script.join("\n")).trim();

  const res = dbToProject(db, "PixelCrushers_CSV");
  return { project: res.project, warnings: [...warnings, ...res.warnings] };
}
