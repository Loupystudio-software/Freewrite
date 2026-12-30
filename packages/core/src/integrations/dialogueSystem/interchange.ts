import { v4 as uuidv4 } from "uuid";
import type { Actor } from "../../models/actor.js";
import type { CustomField, CustomFieldType } from "../../models/customField.js";
import { CustomFieldTypeSchema } from "../../models/customField.js";
import { ItemQuestStateEnum, type Item } from "../../models/item.js";
import { LocationSchema, type Location } from "../../models/location.js";
import type { Variable } from "../../models/variable.js";
import {
  ENTRY_SCHEMA_VERSION,
  EntryProjectSchema,
  LINK_PRIORITIES,
  linkPriorityRank,
  type Entry,
  type EntryConversation,
  type EntryProject,
  type FalseConditionAction,
  type LinkPriority,
} from "../../models/entry.js";
import { isEmptyDs4uDefault } from "../../models/fieldPreset.js";
import { withDetectedLanguages } from "../../localization/translations.js";
import { autoLayoutEntryProject, exportPosition } from "../../layout/autoLayout.js";
import { buildIdMaps, exportLinks, participants, type EntryExportOptions } from "./entryExport.js";

/**
 * A dialogue database as DS4U's text formats hold it: records that are lists
 * of titled fields. The CSV and Chat Mapper XML files are two ways to write
 * this one structure, so a field only has to be mapped here to survive both.
 */
export interface DbRecord {
  /** Null when the file gives none (Chat Mapper variables). */
  id: number | null;
  fields: CustomField[];
}

export interface DbEntry extends DbRecord {
  id: number;
  conv: number;
  isRoot: boolean;
  isGroup: boolean;
  falseConditionAction: FalseConditionAction;
  /** Chat Mapper keeps priority on the entry a link leads to. */
  priority: LinkPriority;
  conditions: string;
  script: string;
  /** "x;y" on DS4U's canvas, or "". */
  canvasRect: string;
}

export interface DbLink {
  originConv: number;
  originId: number;
  destConv: number;
  destId: number;
  isConnector: boolean;
  /** Null = the priority of the destination entry. */
  priority: LinkPriority | null;
}

/** Database settings Freewrite does not show, kept in exportSettings.ds4uText. */
export interface DbSettings {
  version?: string;
  globalUserScript?: string;
  /** CSV Emphasis1-4 cells. */
  emphasis?: string[];
  /** Chat Mapper root attributes (emphasis colors, language). */
  xmlAttributes?: Record<string, string>;
}

export interface DialogueDb {
  name: string;
  author: string;
  description: string;
  settings: DbSettings;
  actors: DbRecord[];
  items: DbRecord[];
  locations: DbRecord[];
  variables: DbRecord[];
  conversations: (DbRecord & { id: number })[];
  entries: DbEntry[];
  links: DbLink[];
}

/** Actor picture columns of a DS4U CSV that Freewrite does not show. */
export const CSV_PICTURE_COLUMNS = ["AltPortraits", "SpritePortrait", "AltSpritePortraits"];

export const field = (title: string, value: string, type: CustomFieldType = "Text"): CustomField => ({ title, type, value });
export const fieldType = (v: unknown): CustomFieldType => CustomFieldTypeSchema.catch("Text").parse(v);
export const truthy = (v: unknown): boolean => /^(true|1)$/i.test(String(v ?? "").trim());
export const toInt = (v: unknown): number | null => {
  const n = parseInt(String(v ?? ""), 10);
  return Number.isNaN(n) ? null : n;
};
/** DS4U priority by name or as a number (0..4); null when there is none. */
export function toPriority(v: unknown): LinkPriority | null {
  const s = String(v ?? "").trim();
  const n = toInt(s);
  if (n !== null) return LINK_PRIORITIES[Math.max(0, Math.min(4, n))];
  return LINK_PRIORITIES.find((p) => p.toLowerCase() === s.toLowerCase()) ?? null;
}
export const toFalseConditionAction = (v: unknown): FalseConditionAction =>
  /^(passthrough|1)$/i.test(String(v ?? "").trim()) ? "Passthrough" : "Block";

const bool = (b: boolean) => (b ? "True" : "False");

// ---------------------------------------------------------------------------
// Project -> database

/** Fields an .asset import kept aside (a variable's custom fields, an entry's Title). */
function hiddenFields(metadata: Record<string, unknown> | undefined): CustomField[] {
  const list = (metadata?.ds4u as { hiddenFields?: { title: string; value: string; typeString?: string }[] } | undefined)?.hiddenFields;
  return (Array.isArray(list) ? list : [])
    .filter((h) => h.title && h.value && !isEmptyDs4uDefault(h))
    .map((h) => field(h.title, h.value, fieldType(String(h.typeString ?? "").replace("CustomFieldType_", ""))));
}

export function projectToDb(project: EntryProject, options?: EntryExportOptions): { db: DialogueDb; warnings: string[] } {
  const warnings: string[] = [];
  const maps = buildIdMaps(project, options);
  const actorNum = (id: string | null | undefined) => String((id && maps.actor.get(id)) ?? 0);

  /** Freewrite's own fields first, then the custom ones. */
  const merge = (owner: string, owned: (CustomField | null)[], custom: CustomField[], metadata?: Record<string, unknown>): CustomField[] => {
    const out = owned.filter((f): f is CustomField => !!f);
    const ownedTitles = new Set(out.map((f) => f.title));
    for (const f of custom) {
      if (!f.title.trim()) continue; // can't be looked up in Unity
      if (ownedTitles.has(f.title)) warnings.push(`${owner}: the custom field "${f.title}" was left out, DS4U already uses that name.`);
      else out.push(f);
    }
    for (const h of hiddenFields(metadata)) if (!out.some((f) => f.title === h.title)) out.push(h);
    return out;
  };
  const locationField = (id: string | null | undefined) =>
    id && maps.locationId.has(id) ? field("Location", String(maps.locationId.get(id)), "Location") : null;

  const db: DialogueDb = {
    name: project.project.name || "Dialogue Database",
    author: project.project.author,
    description: project.project.description,
    settings: readSettings(project),
    actors: project.actors.map((a) => ({
      id: maps.actor.get(a.id)!,
      fields: merge(
        `"${a.name}"`,
        [
          ...(a.portrait ? [field("Portrait", a.portrait)] : []),
          field("Name", a.name),
          field("Pictures", `[${a.pictures.join(";")}]`, "Files"),
          field("Description", a.description),
          field("IsPlayer", bool(a.isPlayer), "Boolean"),
        ],
        [...a.fields, ...csvPictures(a)]
      ),
    })),
    items: project.items.map((it) => {
      const quest = !it.isItem;
      const customState = it.fields.some((f) => f.title === "State");
      return {
        id: maps.item.get(it.id)!,
        fields: merge(
          `"${it.name}"`,
          [
            field("Name", it.name),
            field("Description", it.description),
            quest || it.successDescription ? field("Success Description", it.successDescription) : null,
            quest || it.failureDescription ? field("Failure Description", it.failureDescription) : null,
            quest && !customState ? field("State", it.state) : null,
            field("Is Item", bool(it.isItem), "Boolean"),
          ],
          it.fields
        ),
      };
    }),
    locations: project.locations.map((l) => ({
      id: maps.locationId.get(l.id)!,
      fields: merge(`"${l.name}"`, [field("Name", l.name), field("Description", l.description)], l.fields),
    })),
    variables: project.variables.map((v) => ({
      id: maps.variable.get(v.id)!,
      fields: merge(
        `"${v.name}"`,
        [
          field("Name", v.name),
          v.type === "boolean"
            ? field("Initial Value", bool(truthy(v.initialValue)), "Boolean")
            : field("Initial Value", String(v.initialValue), v.type === "number" ? "Number" : "Text"),
          field("Description", v.description),
        ],
        [],
        v.metadata
      ),
    })),
    conversations: maps.conversations.map((c) => ({
      id: maps.conv.get(c.id)!,
      fields: merge(
        `"${c.title}"`,
        [
          field("Title", c.title),
          field("Description", c.description),
          field("Actor", actorNum(c.actorId), "Actor"),
          field("Conversant", actorNum(c.conversantId), "Actor"),
          locationField(c.locationId),
        ],
        c.fields
      ),
    })),
    entries: [],
    links: [],
  };

  for (const conv of maps.conversations) {
    const cId = maps.conv.get(conv.id)!;
    const ids = maps.entry.get(conv.id)!;
    const links = exportLinks(project, maps, conv, warnings);
    const ordered = [...conv.entries].sort((a, b) => ids.get(a.id)! - ids.get(b.id)!);
    if (!ordered.some((e) => e.kind === "start")) warnings.push(`"${conv.title}" has no START entry.`);
    for (const e of ordered) {
      const p = participants(e, conv);
      const pos = exportPosition(e);
      const id = ids.get(e.id)!;
      const start = e.kind === "start";
      db.entries.push({
        conv: cId,
        id,
        isRoot: start,
        isGroup: e.kind === "group",
        falseConditionAction: e.falseConditionAction,
        priority: "Normal",
        conditions: e.conditions,
        script: e.script,
        canvasRect: `${Math.round(pos.x)};${Math.round(pos.y)}`,
        fields: merge(
          `"${conv.title}" entry ${id}`,
          [
            field("Actor", actorNum(p.actor), "Actor"),
            field("Conversant", actorNum(p.conversant), "Actor"),
            field("Menu Text", e.menuText),
            field("Dialogue Text", e.dialogueText),
            field("Sequence", e.sequence),
            e.description ? field("Description", e.description) : null,
            locationField(e.locationId),
          ],
          start && !e.fields.some((f) => f.title === "Title") ? [field("Title", "START"), ...e.fields] : e.fields,
          e.metadata
        ),
      });
      for (const l of links.get(e.id) ?? []) db.links.push({ ...l, priority: LINK_PRIORITIES[l.priority] });
    }
  }

  // An entry takes the priority its links agree on, else the highest one.
  const byEntry = new Map(db.entries.map((e) => [`${e.conv}:${e.id}`, e]));
  const reached = new Set<DbEntry>();
  for (const l of db.links) {
    const e = byEntry.get(`${l.destConv}:${l.destId}`);
    if (!e) continue;
    if (!reached.has(e) || linkPriorityRank(l.priority!) > linkPriorityRank(e.priority)) e.priority = l.priority!;
    reached.add(e);
  }
  return { db, warnings };
}

function csvPictures(actor: Actor): CustomField[] {
  const kept = actor.metadata?.ds4uCsv as Record<string, string> | undefined;
  return kept ? CSV_PICTURE_COLUMNS.filter((c) => kept[c]).map((c) => field(c, kept[c])) : [];
}

function readSettings(project: EntryProject): DbSettings {
  const settings = project.metadata.exportSettings ?? {};
  const kept = settings.ds4uText as DbSettings | undefined;
  if (kept) return kept;
  const root = (settings.ds4uAsset as { root?: Record<string, unknown> } | undefined)?.root;
  const text = (v: unknown) => (typeof v === "string" && v ? v : undefined);
  return { version: text(root?.version), globalUserScript: text(root?.globalUserScript) };
}

// ---------------------------------------------------------------------------
// Database -> project

/** Takes fields out of a record by title; what is left is custom. */
class FieldReader {
  readonly rest: CustomField[];
  constructor(fields: CustomField[]) {
    this.rest = fields.filter((f) => f.title && !isEmptyDs4uDefault(f));
  }
  take(...titles: string[]): CustomField | undefined {
    for (const t of titles) {
      const i = this.rest.findIndex((f) => f.title.toLowerCase() === t.toLowerCase());
      if (i >= 0) return this.rest.splice(i, 1)[0];
    }
    return undefined;
  }
  text(...titles: string[]): string {
    return this.take(...titles)?.value ?? "";
  }
}

const files = (v: string): string[] => {
  const inner = v.trim().replace(/^\[/, "").replace(/\]$/, "");
  return inner ? inner.split(";").filter(Boolean) : [];
};

export function dbToProject(db: DialogueDb, source: string): { project: EntryProject; warnings: string[] } {
  const warnings: string[] = [];

  const actorByExt = new Map<number, string>();
  const actors: Actor[] = db.actors.map((rec) => {
    const r = new FieldReader(rec.fields);
    const isPlayer = truthy(r.text("IsPlayer"));
    const pictures: Record<string, string> = {};
    for (const c of CSV_PICTURE_COLUMNS) {
      const v = r.text(c);
      if (v && v !== "[]") pictures[c] = v;
    }
    const actor: Actor = {
      id: uuidv4(),
      externalId: rec.id,
      name: r.text("Name") || `Actor ${rec.id}`,
      description: r.text("Description"),
      isPlayer,
      pictures: files(r.text("Pictures")),
      portrait: r.text("Portrait") || null,
      color: isPlayer ? "#10b981" : "#3b82f6",
      fields: r.rest,
      metadata: Object.keys(pictures).length ? { ds4uCsv: pictures } : {},
    };
    if (rec.id !== null) actorByExt.set(rec.id, actor.id);
    return actor;
  });

  const items: Item[] = db.items.map((rec) => {
    const r = new FieldReader(rec.fields);
    const isItem = truthy(r.text("Is Item"));
    const rawState = r.take("State");
    const state = ItemQuestStateEnum.safeParse(rawState?.value || "unassigned");
    if (!state.success && rawState) r.rest.push(rawState);
    return {
      id: uuidv4(),
      externalId: rec.id,
      name: r.text("Name") || `Item ${rec.id}`,
      isItem,
      state: state.success ? state.data : "unassigned",
      description: r.text("Description"),
      successDescription: r.text("Success Description"),
      failureDescription: r.text("Failure Description"),
      fields: r.rest,
      metadata: {},
    };
  });

  const locationByExt = new Map<number, string>();
  const locations: Location[] = db.locations.map((rec) => {
    const r = new FieldReader(rec.fields);
    const loc = LocationSchema.parse({
      id: uuidv4(),
      externalId: rec.id,
      name: r.text("Name") || `Location ${rec.id}`,
      description: r.text("Description"),
      fields: r.rest,
    });
    if (rec.id !== null) locationByExt.set(rec.id, loc.id);
    return loc;
  });
  const locationByName = new Map(locations.map((l) => [l.name, l.id]));
  /** DS4U writes a location's ID; older Freewrite files wrote its name. */
  const takeLocation = (r: FieldReader): string | null => {
    const i = r.rest.findIndex((f) => f.title === "Location");
    if (i < 0) return null;
    const f = r.rest[i];
    const value = f.value.trim();
    const id = (/^\d+$/.test(value) && f.type === "Location" && locationByExt.get(Number(value))) || locationByName.get(value);
    if (id || !value) r.rest.splice(i, 1);
    return id || null;
  };

  const variables: Variable[] = db.variables.map((rec, i) => {
    const r = new FieldReader(rec.fields);
    const init = r.take("Initial Value");
    const raw = init?.value ?? "";
    let type: Variable["type"] = "string";
    let initialValue: Variable["initialValue"] = raw;
    if (init?.type === "Boolean") {
      type = "boolean";
      initialValue = truthy(raw);
    } else if (init?.type === "Number") {
      type = "number";
      initialValue = Number(raw) || 0;
    }
    const variable: Variable = {
      id: uuidv4(),
      externalId: rec.id ?? i + 1,
      name: r.text("Name") || `Variable_${rec.id ?? i + 1}`,
      type,
      initialValue,
      description: r.text("Description"),
    };
    // Variables show no custom fields; keep them where .asset imports do.
    if (r.rest.length)
      variable.metadata = {
        ds4u: {
          keys: ["id", "fields"],
          extra: {},
          fieldOrder: ["Name", "Initial Value", "Description", ...r.rest.map((f) => f.title)],
          fieldTypes: {},
          hiddenFields: r.rest.map((f) => ({
            title: f.title,
            value: f.value,
            type: String(["Text", "Number", "Boolean", "Files", "Localization", "Actor", "Item", "Location"].indexOf(f.type)),
            typeString: `CustomFieldType_${f.type}`,
          })),
        },
      };
    return variable;
  });

  const convByExt = new Map<number, EntryConversation>();
  const actorOf = (v: string) => actorByExt.get(toInt(v) ?? -1) ?? null;
  const conversations: EntryConversation[] = [];
  for (const rec of db.conversations) {
    if (convByExt.has(rec.id)) {
      warnings.push(`Conversation ID ${rec.id} is used twice; only the first one was read.`);
      continue;
    }
    const r = new FieldReader(rec.fields);
    const conv: EntryConversation = {
      id: uuidv4(),
      externalId: rec.id,
      title: r.text("Title") || `Conversation ${rec.id}`,
      description: r.text("Description"),
      actorId: actorOf(r.text("Actor")),
      conversantId: actorOf(r.text("Conversant")),
      locationId: takeLocation(r),
      entries: [],
      links: [],
      notes: [],
      frames: [],
      fields: r.rest,
      metadata: {},
    };
    convByExt.set(rec.id, conv);
    conversations.push(conv);
  }

  const entryIds = new Map<string, { uuid: string; priority: LinkPriority }>(); // "conv:id"
  for (const raw of db.entries) {
    const conv = convByExt.get(raw.conv);
    if (!conv) {
      warnings.push(`Entry ${raw.id} belongs to unknown conversation ${raw.conv}.`);
      continue;
    }
    const r = new FieldReader(raw.fields);
    const start = raw.id === 0 || raw.isRoot;
    const actorId = actorOf(r.text("Actor"));
    let conversantId = actorOf(r.text("Conversant"));
    // DS4U writes the conversant on every entry; keep it only when it is not
    // what Freewrite would infer from the conversation.
    const inferred = actorId && actorId !== conv.actorId ? conv.actorId : conv.conversantId;
    if (conversantId === inferred) conversantId = null;
    const dialogueText = r.text("Dialogue Text");
    if (start) {
      const i = r.rest.findIndex((f) => f.title === "Title" && f.value === "START");
      if (i >= 0) r.rest.splice(i, 1);
    }
    const [x, y] = raw.canvasRect.split(";").map((p) => parseFloat(p));
    const entry: Entry = {
      id: uuidv4(),
      externalId: raw.id,
      kind: start ? "start" : raw.isGroup ? "group" : "entry",
      actorId: start ? null : actorId,
      conversantId: start ? null : conversantId,
      menuText: r.text("Menu Text"),
      dialogueText: start && dialogueText === "START" ? "" : dialogueText,
      sequence: r.text("Sequence"),
      conditions: raw.conditions,
      script: raw.script,
      falseConditionAction: raw.falseConditionAction,
      description: r.text("Description"),
      locationId: takeLocation(r),
      fields: r.rest,
      position: { x: Number.isFinite(x) ? Math.round(x) : 100, y: Number.isFinite(y) ? Math.round(y) : 100 + raw.id * 120 },
      metadata: {},
    };
    conv.entries.push(entry);
    entryIds.set(`${raw.conv}:${raw.id}`, { uuid: entry.id, priority: raw.priority });
  }

  for (const conv of conversations) {
    if (conv.entries.some((e) => e.kind === "start")) continue;
    warnings.push(`"${conv.title}" had no START entry (ID 0); one was added.`);
    conv.entries.unshift({
      id: uuidv4(), externalId: 0, kind: "start", actorId: null, conversantId: null, menuText: "", dialogueText: "",
      sequence: "", conditions: "", script: "", falseConditionAction: "Block", description: "", fields: [],
      position: { x: 0, y: 0 }, metadata: {},
    });
  }

  for (const l of db.links) {
    const conv = convByExt.get(l.originConv);
    const destConv = convByExt.get(l.destConv);
    const from = entryIds.get(`${l.originConv}:${l.originId}`);
    const to = entryIds.get(`${l.destConv}:${l.destId}`);
    if (!conv || !destConv || !from || !to) {
      warnings.push(`Could not resolve link: Conv ${l.originConv} Entry ${l.originId} -> Conv ${l.destConv} Entry ${l.destId}`);
      continue;
    }
    conv.links.push({
      id: uuidv4(),
      sourceEntryId: from.uuid,
      destConversationId: destConv === conv ? null : destConv.id,
      destEntryId: to.uuid,
      priority: l.priority ?? to.priority,
      metadata: {},
    });
  }

  const now = new Date().toISOString();
  const settings = Object.fromEntries(Object.entries(db.settings).filter(([, v]) => v !== undefined && v !== ""));
  const project = EntryProjectSchema.parse({
    format: "freewrite",
    schemaVersion: ENTRY_SCHEMA_VERSION,
    project: { id: uuidv4(), name: db.name, description: db.description, author: db.author, createdAt: now, updatedAt: now },
    actors,
    conversations,
    variables,
    items,
    locations,
    metadata: {
      applicationVersion: "0.1.0",
      exportSettings: { source, ...(Object.keys(settings).length ? { ds4uText: settings } : {}) },
    },
  });
  // DS4U positions are for 160x30 boxes; lay the conversations out for Freewrite.
  return { project: withDetectedLanguages(autoLayoutEntryProject(project)), warnings };
}
