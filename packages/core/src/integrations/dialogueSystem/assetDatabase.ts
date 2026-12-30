import { v4 as uuidv4 } from "uuid";
import type { Actor } from "../../models/actor.js";
import { CustomFieldTypeSchema, type CustomField, type CustomFieldType } from "../../models/customField.js";
import type { Item } from "../../models/item.js";
import { ItemQuestStateEnum } from "../../models/item.js";
import { LocationSchema, type Location } from "../../models/location.js";
import type { Variable } from "../../models/variable.js";
import {
  ENTRY_SCHEMA_VERSION,
  EntryProjectSchema,
  FalseConditionActionSchema,
  LINK_PRIORITIES,
  type Entry,
  type EntryConversation,
  type EntryProject,
  type Link,
} from "../../models/entry.js";
import { exportLinks, type EntryExportOptions, type EntryExportResult, type IdMaps } from "./entryExport.js";
import type { EntryImportResult } from "./entryImport.js";
import type { DbSettings } from "./interchange.js";
import { isEmptyDs4uDefault } from "../../models/fieldPreset.js";
import { withDetectedLanguages } from "../../localization/translations.js";
import { autoLayoutEntryProject, exportPosition } from "../../layout/autoLayout.js";
import {
  isBinaryUnityAsset,
  parseUnityYaml,
  stringifyUnityYaml,
  UNITY_YAML_DIRECTIVES,
  type UnityDocument,
  type UnityMap,
  type UnityValue,
} from "./unityYaml.js";

/**
 * Native Dialogue System for Unity database (.asset) import and export
 * (issue #4).
 *
 * A DialogueDatabase is a ScriptableObject that Unity writes as YAML when
 * the project uses text serialization (Unity's default). Every record
 * (actor, item/quest, location, variable, conversation, entry) is a list of
 * fields {title, value, type, typeString} plus a few fixed keys.
 *
 * Freewrite maps the fields it understands onto its own model and keeps
 * everything else, so a database that goes through Freewrite comes back with
 * the same data:
 * - each record's `metadata.ds4u` holds its key order, its field order and
 *   types, the fields Freewrite does not show and the keys it does not use
 *   (portraits, node colors, override settings, onExecute events...);
 * - the database settings (emphasis, global script, template, sync info,
 *   the m_Script reference) are kept in project.metadata.exportSettings.
 * A project that never came from an .asset file is written with DS4U's
 * default template.
 */

/** Script guid of PixelCrushers.DialogueSystem.DialogueDatabase in DS4U 2.x. */
export const DS4U_DATABASE_SCRIPT_GUID = "935899b62f48ae5498594680ed17d133";

/** DS4U FieldType enum. */
const FIELD_TYPES = ["Text", "Number", "Boolean", "Files", "Localization", "Actor", "Item", "Location", "Custom"] as const;
const FREEWRITE_FIELD_TYPES = new Set<string>(CustomFieldTypeSchema.options);

interface DSField {
  title: string;
  value: string;
  type: string;
  typeString: string;
}

/** What a record keeps for the next export. */
export interface Ds4uRecordMeta {
  /** Keys of the record in file order. */
  keys: string[];
  /** Keys Freewrite does not use, as read. */
  extra: UnityMap;
  /** Field titles in file order. */
  fieldOrder: string[];
  /** Original type and typeString of each field, by title. */
  fieldTypes: Record<string, { type: string; typeString: string }>;
  /** Fields not shown in Freewrite (e.g. an entry's Title). */
  hiddenFields: DSField[];
}

/** Database-level data kept in project.metadata.exportSettings.ds4uAsset. */
export interface Ds4uAssetMeta {
  directives: string;
  header: string;
  rootKey: string;
  /** Every key of the database object, the record lists left empty. */
  root: UnityMap;
  /** Any other YAML document of the file, kept as is. */
  otherDocuments: UnityDocument[];
}

type Template = Record<"actor" | "item" | "quest" | "location" | "variable" | "conversation" | "entry", DSField[]>;

const f = (title: string, value: string, type: number, typeString = `CustomFieldType_${FIELD_TYPES[type]}`): DSField => ({
  title,
  value,
  type: String(type),
  typeString,
});

/** DS4U's default template (Dialogue Editor > Template). */
const DEFAULT_TEMPLATE: Template = {
  actor: [f("Name", "", 0), f("Pictures", "[]", 3), f("Description", "", 0), f("IsPlayer", "False", 2)],
  item: [f("Name", "", 0), f("Pictures", "[]", 3), f("Description", "", 0), f("Is Item", "True", 2)],
  quest: [
    f("Name", "", 0),
    f("Pictures", "[]", 3),
    f("Description", "", 0),
    f("Success Description", "", 0),
    f("Failure Description", "", 0),
    f("State", "unassigned", 0, "CustomFieldType_QuestState"),
    f("Is Item", "False", 2),
  ],
  location: [f("Name", "", 0), f("Pictures", "[]", 3), f("Description", "", 0)],
  variable: [f("Name", "", 0), f("Initial Value", "", 0), f("Description", "", 0)],
  conversation: [f("Title", "", 0), f("Pictures", "[]", 3), f("Description", "", 0), f("Actor", "0", 5), f("Conversant", "0", 5)],
  entry: [
    f("Title", "", 0),
    f("Pictures", "[]", 3),
    f("Description", "", 0),
    f("Actor", "", 5),
    f("Conversant", "", 5),
    f("Menu Text", "", 0),
    f("Dialogue Text", "", 0),
    f("Parenthetical", "", 0),
    f("Audio Files", "[]", 3),
    f("Video File", "", 0),
    f("Sequence", "", 0),
  ],
};

/** Reads the database's own template (its templateJson), else DS4U's default. */
function readTemplate(templateJson: UnityValue | undefined): Template {
  if (typeof templateJson !== "string" || !templateJson.trim()) return DEFAULT_TEMPLATE;
  try {
    const j = JSON.parse(templateJson) as Record<string, unknown>;
    const list = (key: string, fallback: DSField[]): DSField[] => {
      const v = j[key];
      if (!Array.isArray(v) || !v.length) return fallback;
      return v.map((x: Record<string, unknown>) => ({
        title: String(x.title ?? ""),
        value: String(x.value ?? ""),
        type: String(x.type ?? 0),
        typeString: String(x.typeString ?? ""),
      }));
    };
    return {
      actor: list("actorFields", DEFAULT_TEMPLATE.actor),
      item: list("itemFields", DEFAULT_TEMPLATE.item),
      quest: list("questFields", DEFAULT_TEMPLATE.quest),
      location: list("locationFields", DEFAULT_TEMPLATE.location),
      variable: list("variableFields", DEFAULT_TEMPLATE.variable),
      conversation: list("conversationFields", DEFAULT_TEMPLATE.conversation),
      entry: list("dialogueEntryFields", DEFAULT_TEMPLATE.entry),
    };
  } catch {
    return DEFAULT_TEMPLATE;
  }
}

// ---------------------------------------------------------------------------
// Small readers

const str = (v: UnityValue | undefined): string => (typeof v === "string" ? v : "");
const int = (v: UnityValue | undefined): number | null => {
  const n = parseInt(str(v), 10);
  return Number.isNaN(n) ? null : n;
};
const isMap = (v: UnityValue | undefined): v is UnityMap => !!v && typeof v === "object" && !Array.isArray(v);
const list = (v: UnityValue | undefined): UnityMap[] => (Array.isArray(v) ? v.filter(isMap) : []);
const truthy = (v: string) => /^(true|1)$/i.test(v.trim());

function readFields(v: UnityValue | undefined): DSField[] {
  return list(v).map((x) => ({ title: str(x.title), value: str(x.value), type: str(x.type) || "0", typeString: str(x.typeString) }));
}

function freewriteType(dsType: string): CustomFieldType {
  const name = FIELD_TYPES[parseInt(dsType, 10)] ?? "Text";
  return (FREEWRITE_FIELD_TYPES.has(name) ? name : "Text") as CustomFieldType;
}

interface ReadRecord {
  fields: DSField[];
  /** Field value by title (first match). */
  get(title: string): DSField | undefined;
  meta: Ds4uRecordMeta;
  /** Freewrite custom fields: the fields not in `owned`. */
  custom: CustomField[];
}

/**
 * Splits a record into the fields Freewrite owns (read by the caller) and
 * custom fields, and records what the export needs to write it back.
 */
function readRecord(rec: UnityMap, ownedKeys: string[], ownedFields: string[], hiddenFields: string[] = []): ReadRecord {
  const fields = readFields(rec.fields);
  const extra: UnityMap = {};
  for (const [k, v] of Object.entries(rec)) if (k !== "fields" && !ownedKeys.includes(k)) extra[k] = v;
  const fieldTypes: Ds4uRecordMeta["fieldTypes"] = {};
  const custom: CustomField[] = [];
  const hidden: DSField[] = [];
  for (const fl of fields) {
    if (!(fl.title in fieldTypes)) fieldTypes[fl.title] = { type: fl.type, typeString: fl.typeString };
    if (ownedFields.includes(fl.title)) continue;
    if (hiddenFields.includes(fl.title) || !fl.title || isEmptyDs4uDefault(fl)) hidden.push(fl);
    else custom.push({ title: fl.title, type: freewriteType(fl.type), value: fl.value });
  }
  return {
    fields,
    get: (title) => fields.find((x) => x.title === title),
    meta: { keys: Object.keys(rec), extra, fieldOrder: fields.map((x) => x.title), fieldTypes, hiddenFields: hidden },
    custom,
  };
}

/** DS4U Files field "[a;b]" as a list. */
function readFiles(v: string): string[] {
  const inner = v.trim().replace(/^\[/, "").replace(/\]$/, "");
  return inner ? inner.split(";").filter(Boolean) : [];
}

// ---------------------------------------------------------------------------
// Import

const ACTOR_KEYS = ["id"];
const ACTOR_FIELDS = ["Name", "Description", "IsPlayer", "Pictures"];
const ITEM_FIELDS = ["Name", "Description", "Success Description", "Failure Description", "State", "Is Item"];
const LOCATION_FIELDS = ["Name", "Description"];
const VARIABLE_FIELDS = ["Name", "Initial Value", "Description"];
const CONVERSATION_KEYS = ["id", "dialogueEntries"];
const CONVERSATION_FIELDS = ["Title", "Description", "Actor", "Conversant"];
const ENTRY_KEYS = [
  "id",
  "conversationID",
  "isRoot",
  "isGroup",
  "falseConditionAction",
  "outgoingLinks",
  "conditionsString",
  "userScript",
];
const ENTRY_FIELDS = ["Actor", "Conversant", "Menu Text", "Dialogue Text", "Sequence", "Description"];
const LINK_KEYS = ["originConversationID", "originDialogueID", "destinationConversationID", "destinationDialogueID", "isConnector", "priority"];
/** Database keys Freewrite fills in on export. */
const ROOT_RECORD_KEYS = ["actors", "items", "locations", "variables", "conversations"];

function findDatabase(docs: UnityDocument[]): { doc: UnityDocument; rootKey: string; db: UnityMap } | null {
  for (const doc of docs) {
    for (const [rootKey, db] of Object.entries(doc.value)) {
      if (isMap(db) && ("conversations" in db || "actors" in db) && ("variables" in db || "dialogueEntries" in db || "templateJson" in db || "actors" in db))
        return { doc, rootKey, db };
    }
  }
  return null;
}

/**
 * Reads a DS4U DialogueDatabase .asset (Unity text serialization) into the
 * entry model.
 */
export function importEntryProjectFromDS4UAsset(text: string): EntryImportResult {
  if (isBinaryUnityAsset(text))
    throw new Error(
      "This .asset file is binary. In Unity, set Project Settings > Editor > Asset Serialization to Force Text, then try again."
    );
  const file = parseUnityYaml(text);
  const found = findDatabase(file.documents);
  if (!found) throw new Error("No Dialogue System database found in this .asset file.");
  const { doc, rootKey, db } = found;
  const warnings: string[] = [];
  const script = isMap(db.m_Script) ? str(db.m_Script.guid) : "";
  if (script && script !== DS4U_DATABASE_SCRIPT_GUID)
    warnings.push("This asset uses another script than DS4U's DialogueDatabase; reading it as a DS4U database.");

  // Actors
  const actors: Actor[] = [];
  const actorByExt = new Map<number, string>();
  for (const rec of list(db.actors)) {
    const r = readRecord(rec, ACTOR_KEYS, ACTOR_FIELDS);
    const ext = int(rec.id);
    const isPlayer = truthy(r.get("IsPlayer")?.value ?? "");
    const actor: Actor = {
      id: uuidv4(),
      externalId: ext,
      name: r.get("Name")?.value || `Actor ${ext ?? actors.length + 1}`,
      description: r.get("Description")?.value ?? "",
      isPlayer,
      pictures: readFiles(r.get("Pictures")?.value ?? ""),
      portrait: null,
      color: isPlayer ? "#10b981" : "#3b82f6",
      fields: r.custom,
      metadata: { ds4u: r.meta },
    };
    if (ext !== null) actorByExt.set(ext, actor.id);
    actors.push(actor);
  }

  // Items and quests
  const items: Item[] = [];
  for (const rec of list(db.items)) {
    const r = readRecord(rec, ACTOR_KEYS, ITEM_FIELDS);
    const ext = int(rec.id);
    const state = ItemQuestStateEnum.safeParse(r.get("State")?.value ?? "unassigned");
    if (!state.success && r.get("State")) {
      // Unknown state: keep it as a custom field so it is written back.
      r.custom.push({ title: "State", type: "Text", value: r.get("State")!.value });
    }
    items.push({
      id: uuidv4(),
      externalId: ext,
      name: r.get("Name")?.value || `Item ${ext ?? items.length + 1}`,
      isItem: truthy(r.get("Is Item")?.value ?? ""),
      state: state.success ? state.data : "unassigned",
      description: r.get("Description")?.value ?? "",
      successDescription: r.get("Success Description")?.value ?? "",
      failureDescription: r.get("Failure Description")?.value ?? "",
      fields: r.custom,
      metadata: { ds4u: r.meta },
    });
  }

  // Locations
  const locations: Location[] = [];
  const locationByExt = new Map<number, string>();
  for (const rec of list(db.locations)) {
    const r = readRecord(rec, ACTOR_KEYS, LOCATION_FIELDS);
    const ext = int(rec.id);
    const loc = LocationSchema.parse({
      id: uuidv4(),
      externalId: ext,
      name: r.get("Name")?.value || `Location ${ext ?? locations.length + 1}`,
      description: r.get("Description")?.value ?? "",
      fields: r.custom,
      metadata: { ds4u: r.meta },
    });
    if (ext !== null) locationByExt.set(ext, loc.id);
    locations.push(loc);
  }

  // Variables
  const variables: Variable[] = [];
  for (const rec of list(db.variables)) {
    const r = readRecord(rec, ACTOR_KEYS, VARIABLE_FIELDS);
    const ext = int(rec.id);
    const init = r.get("Initial Value");
    const dsType = FIELD_TYPES[parseInt(init?.type ?? "0", 10)];
    const raw = init?.value ?? "";
    let type: Variable["type"] = "string";
    let initialValue: Variable["initialValue"] = raw;
    if (dsType === "Boolean") {
      type = "boolean";
      initialValue = truthy(raw);
    } else if (dsType === "Number") {
      type = "number";
      initialValue = Number.isNaN(Number(raw)) || raw.trim() === "" ? 0 : Number(raw);
    }
    if (r.custom.length) r.meta.hiddenFields.push(...r.custom.map((c) => r.fields.find((x) => x.title === c.title)!));
    variables.push({
      id: uuidv4(),
      externalId: ext,
      name: r.get("Name")?.value || `Variable_${ext ?? variables.length + 1}`,
      type,
      initialValue,
      description: r.get("Description")?.value ?? "",
      metadata: { ds4u: r.meta },
    });
  }

  // Conversations, entries and links
  const conversations: EntryConversation[] = [];
  const convByExt = new Map<number, EntryConversation>();
  const entryIds = new Map<string, string>(); // "conv:id" -> uuid
  const rawLinks: { conv: EntryConversation; source: string; link: UnityMap }[] = [];
  const locationOf = (r: ReadRecord) => {
    const fl = r.get("Location");
    if (!fl || freewriteType(fl.type) !== "Location") return null;
    const id = locationByExt.get(parseInt(fl.value, 10));
    if (!id) return null;
    r.custom.splice(r.custom.findIndex((c) => c.title === "Location"), 1);
    return id;
  };

  for (const rec of list(db.conversations)) {
    const r = readRecord(rec, CONVERSATION_KEYS, CONVERSATION_FIELDS);
    const ext = int(rec.id);
    const actorExt = int(r.get("Actor")?.value);
    const conversantExt = int(r.get("Conversant")?.value);
    const conv: EntryConversation = {
      id: uuidv4(),
      externalId: ext,
      title: r.get("Title")?.value || `Conversation ${ext ?? conversations.length + 1}`,
      description: r.get("Description")?.value ?? "",
      actorId: actorExt !== null ? actorByExt.get(actorExt) ?? null : null,
      conversantId: conversantExt !== null ? actorByExt.get(conversantExt) ?? null : null,
      locationId: locationOf(r),
      entries: [],
      links: [],
      notes: [],
      frames: [],
      fields: r.custom,
      metadata: { ds4u: r.meta },
    };
    if (ext !== null) {
      if (convByExt.has(ext)) warnings.push(`Conversation ID ${ext} is used twice; links to it go to the first one.`);
      else convByExt.set(ext, conv);
    }
    conversations.push(conv);

    for (const er of list(rec.dialogueEntries)) {
      const e = readRecord(er, [...ENTRY_KEYS, "canvasRect"], ENTRY_FIELDS, ["Title"]);
      const id = int(er.id) ?? conv.entries.length;
      const rect = isMap(er.canvasRect) ? er.canvasRect : {};
      const rectExtra: UnityMap = {};
      for (const [k, v] of Object.entries(rect)) if (k !== "x" && k !== "y") rectExtra[k] = v;
      e.meta.extra.canvasRect = rectExtra;
      const actorExtE = int(e.get("Actor")?.value);
      const conversantExtE = int(e.get("Conversant")?.value);
      const actorId = actorExtE !== null ? actorByExt.get(actorExtE) ?? null : null;
      let conversantId = conversantExtE !== null ? actorByExt.get(conversantExtE) ?? null : null;
      // DS4U writes both participants on every entry; keep the conversant
      // only when it is not what Freewrite infers from the conversation.
      const inferred = actorId && actorId !== conv.actorId ? conv.actorId : conv.conversantId;
      if (conversantId === inferred) conversantId = null;
      const isRoot = truthy(str(er.isRoot)) || id === 0;
      const fca = str(er.falseConditionAction);
      const x = parseFloat(str(rect.x));
      const y = parseFloat(str(rect.y));
      const entry: Entry = {
        id: uuidv4(),
        externalId: id,
        kind: isRoot ? "start" : truthy(str(er.isGroup)) ? "group" : "entry",
        actorId: actorId === conv.actorId ? null : actorId,
        conversantId,
        menuText: e.get("Menu Text")?.value ?? "",
        dialogueText: e.get("Dialogue Text")?.value ?? "",
        sequence: e.get("Sequence")?.value ?? "",
        conditions: str(er.conditionsString),
        script: str(er.userScript),
        falseConditionAction: /^(passthrough|1)$/i.test(fca) ? "Passthrough" : "Block",
        description: e.get("Description")?.value ?? "",
        locationId: locationOf(e),
        fields: e.custom,
        position: { x: Number.isFinite(x) ? x : 100, y: Number.isFinite(y) ? y : 100 + id * 120 },
        metadata: { ds4u: { ...e.meta, falseConditionAction: fca, isRoot: str(er.isRoot) } },
      };
      if (isRoot && conv.entries.some((x) => x.kind === "start")) {
        entry.kind = "entry";
        warnings.push(`"${conv.title}" has more than one root entry; entry ${id} is read as a regular entry.`);
      }
      conv.entries.push(entry);
      entryIds.set(`${ext}:${id}`, entry.id);
      for (const l of list(er.outgoingLinks)) rawLinks.push({ conv, source: entry.id, link: l });
    }
    if (!conv.entries.some((x) => x.kind === "start")) {
      warnings.push(`"${conv.title}" had no START entry (ID 0); one was added.`);
      conv.entries.unshift({
        id: uuidv4(), externalId: 0, kind: "start", actorId: null, conversantId: null, menuText: "", dialogueText: "",
        sequence: "", conditions: "", script: "", falseConditionAction: "Block", description: "", fields: [],
        position: { x: 0, y: 0 }, metadata: {},
      });
    }
  }

  for (const { conv, source, link: l } of rawLinks) {
    const destConvExt = int(l.destinationConversationID) ?? conv.externalId ?? -1;
    const destConv = convByExt.get(destConvExt);
    const dest = entryIds.get(`${destConvExt}:${int(l.destinationDialogueID)}`);
    if (!destConv || !dest) {
      warnings.push(
        `"${conv.title}": link to conversation ${destConvExt} entry ${str(l.destinationDialogueID)} left out (no such entry).`
      );
      continue;
    }
    const pr = int(l.priority);
    const extra: UnityMap = {};
    for (const [k, v] of Object.entries(l)) if (!LINK_KEYS.includes(k)) extra[k] = v;
    const link: Link = {
      id: uuidv4(),
      sourceEntryId: source,
      destConversationId: destConv === conv ? null : destConv.id,
      destEntryId: dest,
      priority: LINK_PRIORITIES[pr === null ? 2 : Math.max(0, Math.min(4, pr))],
      // DS4U also flags some links inside one conversation as connectors.
      metadata: { ds4u: { keys: Object.keys(l), extra, isConnector: str(l.isConnector) } },
    };
    conv.links.push(link);
  }

  // Database settings
  const root: UnityMap = {};
  for (const [k, v] of Object.entries(db)) root[k] = ROOT_RECORD_KEYS.includes(k) ? [] : v;
  const assetMeta: Ds4uAssetMeta = {
    directives: file.directives,
    header: doc.header,
    rootKey,
    root,
    otherDocuments: file.documents.filter((d) => d !== doc),
  };

  const now = new Date().toISOString();
  const project = EntryProjectSchema.parse({
    format: "freewrite",
    schemaVersion: ENTRY_SCHEMA_VERSION,
    project: {
      id: uuidv4(),
      name: str(db.m_Name) || "Dialogue Database",
      description: str(db.description),
      author: str(db.author),
      createdAt: now,
      updatedAt: now,
    },
    actors,
    conversations,
    variables,
    items,
    locations,
    documents: [],
    lua: { customFunctions: [], enabledPacks: [] },
    metadata: { applicationVersion: "0.1.0", exportSettings: { source: "DS4U_Asset", ds4uAsset: assetMeta } },
  });
  // canvasRect is for DS4U's 160x30 boxes; lay the conversations out for Freewrite.
  autoLayoutEntryProject(project);
  withDetectedLanguages(project);
  return { project, warnings };
}

// ---------------------------------------------------------------------------
// Export

function recordMeta(metadata: Record<string, unknown> | undefined): Ds4uRecordMeta | null {
  const m = metadata?.ds4u as Ds4uRecordMeta | undefined;
  return m && Array.isArray(m.keys) && Array.isArray(m.fieldOrder) ? m : null;
}

/** DS4U id for each record: keeps the ids it came with, new ones from 1. */
function assignAssetIds<T extends { id: string; externalId?: number | null }>(items: T[], reserved: number[] = []): Map<string, number> {
  const out = new Map<string, number>();
  const used = new Set(reserved);
  for (const it of items) {
    const ext = it.externalId;
    if (typeof ext === "number" && Number.isInteger(ext) && ext >= 0 && !used.has(ext)) {
      out.set(it.id, ext);
      used.add(ext);
    }
  }
  let next = 1;
  for (const it of items) {
    if (out.has(it.id)) continue;
    while (used.has(next)) next++;
    out.set(it.id, next);
    used.add(next);
  }
  return out;
}

interface OwnedField {
  value: string;
  /** DS4U type when the field is new. */
  type: number;
}

const DS_TYPE_OF: Record<CustomFieldType, number> = { Text: 0, Number: 1, Boolean: 2, Files: 3, Localization: 4, Actor: 5, Item: 6, Location: 7 };

/**
 * A record's field list: Freewrite's values in the order the record had,
 * fields Freewrite does not show kept as they were, new fields after.
 */
function writeFields(owned: Record<string, OwnedField | undefined>, custom: CustomField[], meta: Ds4uRecordMeta | null, template: DSField[]): UnityMap[] {
  const out: DSField[] = [];
  // A field without a name can't be looked up in Unity.
  const pendingCustom = custom.filter((c) => c.title.trim());
  // One kept aside gives way to a custom field of the same name added since.
  const hidden = (meta?.hiddenFields ?? []).filter((h) => !h.title || !pendingCustom.some((c) => c.title === h.title));
  const doneOwned = new Set<string>();
  const typeOf = (title: string, fallback: number): { type: string; typeString: string } => {
    const t = meta?.fieldTypes[title] ?? template.find((x) => x.title === title);
    return t ? { type: t.type, typeString: t.typeString } : { type: String(fallback), typeString: `CustomFieldType_${FIELD_TYPES[fallback]}` };
  };
  const pushOwned = (title: string) => {
    const o = owned[title]!;
    doneOwned.add(title);
    out.push({ title, value: o.value, ...typeOf(title, o.type) });
  };
  const pushCustom = (c: CustomField) => {
    const t = meta?.fieldTypes[c.title] ?? template.find((x) => x.title === c.title);
    // Keep the original type (a custom drawer...) while the
    // field still has the Freewrite type it was read as.
    // Projects saved before Freewrite knew Localization hold those as Text.
    const keep = t && (freewriteType(t.type) === c.type || (freewriteType(t.type) === "Localization" && c.type === "Text"));
    out.push({
      title: c.title,
      value: c.value,
      type: keep ? t!.type : String(DS_TYPE_OF[c.type] ?? 0),
      typeString: keep ? t!.typeString : `CustomFieldType_${c.type}`,
    });
  };

  const order = meta ? meta.fieldOrder : template.map((x) => x.title);
  for (const title of order) {
    if (owned[title] && !doneOwned.has(title)) pushOwned(title);
    else if (pendingCustom.some((c) => c.title === title)) pushCustom(pendingCustom.splice(pendingCustom.findIndex((c) => c.title === title), 1)[0]);
    else if (hidden.some((h) => h.title === title)) out.push(hidden.splice(hidden.findIndex((h) => h.title === title), 1)[0]);
    else if (!meta) {
      const t = template.find((x) => x.title === title);
      if (t) out.push({ ...t });
    }
  }
  // A field the record did not have is added only when it holds something.
  for (const title of Object.keys(owned))
    if (owned[title] && !doneOwned.has(title) && (!meta || owned[title]!.value !== "")) pushOwned(title);
  for (const c of pendingCustom) pushCustom(c);
  for (const h of hidden) out.push(h);
  return out.map((x) => ({ title: x.title, value: x.value, type: x.type, typeString: x.typeString }));
}

/** A record's keys in the order it was read, then any new ones. */
function writeRecord(owned: UnityMap, meta: Ds4uRecordMeta | null, defaults: UnityMap = {}): UnityMap {
  const all: UnityMap = { ...defaults, ...(meta?.extra ?? {}), ...owned };
  const keys = meta ? [...meta.keys] : [];
  for (const k of [...Object.keys(owned), ...Object.keys(defaults), ...Object.keys(meta?.extra ?? {})]) if (!keys.includes(k)) keys.push(k);
  const out: UnityMap = {};
  for (const k of keys) if (all[k] !== undefined) out[k] = all[k];
  return out;
}

const bool01 = (b: boolean) => (b ? "1" : "0");
const num = (n: number) => String(Number.isInteger(n) ? n : Math.round(n * 1000) / 1000);

const NEW_ACTOR: UnityMap = { portrait: { fileID: "0" }, spritePortrait: { fileID: "0" }, alternatePortraits: [], spritePortraits: [] };
const NEW_CONVERSATION: UnityMap = { nodeColor: "", entryGroups: [], canvasScrollPosition: { x: "0", y: "0" }, canvasZoom: "1" };
const NEW_ENTRY: UnityMap = {
  nodeColor: "",
  delaySimStatus: "0",
  conditionPriority: "2",
  onExecute: { m_PersistentCalls: { m_Calls: [] } },
};
const NEW_RECT: UnityMap = { serializedVersion: "2" };
const NEW_DATABASE = (name: string): UnityMap => ({
  m_ObjectHideFlags: "0",
  m_CorrespondingSourceObject: { fileID: "0" },
  m_PrefabInstance: { fileID: "0" },
  m_PrefabAsset: { fileID: "0" },
  m_GameObject: { fileID: "0" },
  m_Enabled: "1",
  m_EditorHideFlags: "0",
  m_Script: { fileID: "11500000", guid: DS4U_DATABASE_SCRIPT_GUID, type: "3" },
  m_Name: name,
  m_EditorClassIdentifier: "",
  version: "",
  author: "",
  description: "",
  globalUserScript: "",
  baseID: "1",
  actors: [],
  items: [],
  locations: [],
  variables: [],
  conversations: [],
  templateJson: "",
});

export interface AssetExportResult extends EntryExportResult {
  /** Suggested file name; Unity names the database after its file. */
  fileName: string;
}

/**
 * Writes the project as a DS4U DialogueDatabase .asset (Unity text
 * serialization). A project read from an .asset file is written back with
 * everything Freewrite kept from it.
 */
export function exportEntryProjectToDS4UAsset(project: EntryProject, options?: EntryExportOptions): AssetExportResult {
  const warnings: string[] = [];
  const kept = project.metadata.exportSettings?.ds4uAsset as Ds4uAssetMeta | undefined;
  const name = project.project.name || "Dialogue Database";
  const root: UnityMap = kept?.root ? { ...kept.root } : NEW_DATABASE(name);
  // Settings read from a CSV or Chat Mapper XML file.
  const fromText = project.metadata.exportSettings?.ds4uText as DbSettings | undefined;
  if (!kept && fromText) {
    root.version = fromText.version ?? "";
    root.globalUserScript = fromText.globalUserScript ?? "";
  }
  const template = readTemplate(root.templateJson);

  const conversations = options?.conversationIds?.length
    ? project.conversations.filter((c) => options.conversationIds!.includes(c.id))
    : project.conversations;
  const actorIds = assignAssetIds(project.actors);
  const itemIds = assignAssetIds(project.items);
  const locationIds = assignAssetIds(project.locations);
  const variableIds = assignAssetIds(project.variables);
  const convIds = assignAssetIds(conversations);
  const entryIds = new Map<string, Map<string, number>>();
  for (const conv of conversations) {
    const start = conv.entries.find((e) => e.kind === "start");
    const ids = assignAssetIds(conv.entries.filter((e) => e !== start), [0]);
    if (start) ids.set(start.id, 0);
    entryIds.set(conv.id, ids);
  }
  const maps: IdMaps = {
    conversations,
    actor: actorIds,
    variable: variableIds,
    conv: convIds,
    entry: entryIds,
    location: new Map(project.locations.map((l) => [l.id, l.name])),
  };
  const actorNum = (id: string | null | undefined) => (id && actorIds.has(id) ? String(actorIds.get(id)) : "");
  const locationField = (id: string | null | undefined): OwnedField | undefined =>
    id && locationIds.has(id) ? { value: String(locationIds.get(id)), type: 7 } : undefined;
  const text = (value: string): OwnedField => ({ value, type: 0 });

  const actors = project.actors.map((a) => {
    const meta = recordMeta(a.metadata);
    return writeRecord(
      {
        id: String(actorIds.get(a.id)),
        fields: writeFields(
          {
            Name: text(a.name),
            Pictures: { value: `[${a.pictures.join(";")}]`, type: 3 },
            Description: text(a.description),
            IsPlayer: { value: a.isPlayer ? "True" : "False", type: 2 },
          },
          a.fields,
          meta,
          template.actor
        ),
      },
      meta,
      NEW_ACTOR
    );
  });

  const items = project.items.map((it) => {
    const meta = recordMeta(it.metadata);
    const quest = !it.isItem;
    return writeRecord(
      {
        id: String(itemIds.get(it.id)),
        fields: writeFields(
          {
            Name: text(it.name),
            Description: text(it.description),
            "Success Description": quest || it.successDescription || meta?.fieldTypes["Success Description"] ? text(it.successDescription) : undefined,
            "Failure Description": quest || it.failureDescription || meta?.fieldTypes["Failure Description"] ? text(it.failureDescription) : undefined,
            State: quest || meta?.fieldTypes.State ? text(it.state) : undefined,
            "Is Item": { value: it.isItem ? "True" : "False", type: 2 },
          },
          it.fields,
          meta,
          quest ? template.quest : template.item
        ),
      },
      meta
    );
  });

  const locations = project.locations.map((l) => {
    const meta = recordMeta(l.metadata);
    return writeRecord(
      {
        id: String(locationIds.get(l.id)),
        fields: writeFields({ Name: text(l.name), Description: text(l.description) }, l.fields, meta, template.location),
      },
      meta
    );
  });

  const variables = project.variables.map((v) => {
    const meta = recordMeta(v.metadata);
    const init: OwnedField =
      v.type === "boolean"
        ? { value: v.initialValue === true || v.initialValue === "true" ? "True" : "False", type: 2 }
        : v.type === "number"
          ? { value: String(Number(v.initialValue) || 0), type: 1 }
          : { value: String(v.initialValue ?? ""), type: 0 };
    // The variable type lives in the Initial Value field's type.
    const m = meta ? { ...meta, fieldTypes: { ...meta.fieldTypes } } : null;
    if (m && m.fieldTypes["Initial Value"] && freewriteType(m.fieldTypes["Initial Value"].type) !== freewriteType(String(init.type)))
      delete m.fieldTypes["Initial Value"];
    const t = template.variable.map((x) => (x.title === "Initial Value" ? { ...x, type: String(init.type), typeString: `CustomFieldType_${FIELD_TYPES[init.type]}` } : x));
    return writeRecord(
      {
        id: String(variableIds.get(v.id)),
        fields: writeFields({ Name: text(v.name), "Initial Value": init, Description: text(v.description) }, [], m, t),
      },
      meta
    );
  });

  const convRecords = conversations.map((conv) => {
    const meta = recordMeta(conv.metadata);
    const cId = convIds.get(conv.id)!;
    const ids = entryIds.get(conv.id)!;
    const links = exportLinks(project, maps, conv, warnings);
    const linkMeta = new Map(
      conv.links.map((l) => [l.id, l.metadata?.ds4u as { keys: string[]; extra: UnityMap; isConnector?: string } | undefined])
    );
    // exportLinks keeps the conversation's link order per source entry.
    const linkIdsBySource = new Map<string, string[]>();
    for (const l of conv.links) {
      const destConvId = l.destConversationId ?? conv.id;
      if (!convIds.has(destConvId) || !entryIds.get(destConvId)?.has(l.destEntryId)) continue;
      linkIdsBySource.set(l.sourceEntryId, [...(linkIdsBySource.get(l.sourceEntryId) ?? []), l.id]);
    }
    if (!conv.entries.some((e) => e.kind === "start")) warnings.push(`"${conv.title}" has no START entry.`);

    const entries = conv.entries.map((e) => {
      const em = recordMeta(e.metadata);
      const actor = e.actorId ?? conv.actorId;
      let conversant = e.conversantId;
      if (!conversant) conversant = actor && actor !== conv.actorId ? conv.actorId : conv.conversantId;
      const out = links.get(e.id) ?? [];
      const outIds = linkIdsBySource.get(e.id) ?? [];
      const outgoingLinks: UnityMap[] = out.map((l, i) => {
        const lm = linkMeta.get(outIds[i]);
        const owned: UnityMap = {
          originConversationID: String(l.originConv),
          originDialogueID: String(l.originId),
          destinationConversationID: String(l.destConv),
          destinationDialogueID: String(l.destId),
          isConnector: bool01(l.isConnector || lm?.isConnector === "1"),
          priority: String(l.priority),
        };
        return lm ? writeRecord(owned, { keys: lm.keys, extra: lm.extra, fieldOrder: [], fieldTypes: {}, hiddenFields: [] }) : owned;
      });
      const origFca = String((e.metadata?.ds4u as { falseConditionAction?: string } | undefined)?.falseConditionAction ?? "");
      const fca = /^\d+$/.test(origFca) ? String(FalseConditionActionSchema.options.indexOf(e.falseConditionAction)) : e.falseConditionAction;
      const rectExtra = isMap(em?.extra.canvasRect) ? em!.extra.canvasRect : NEW_RECT;
      const at = exportPosition(e);
      const canvasRect: UnityMap = { ...rectExtra, x: num(at.x), y: num(at.y) };
      if (!("width" in canvasRect)) canvasRect.width = "160";
      if (!("height" in canvasRect)) canvasRect.height = "30";
      const rectOrder = isMap(em?.extra.canvasRect) ? ["serializedVersion", "x", "y", ...Object.keys(rectExtra)] : ["serializedVersion", "x", "y", "width", "height"];
      const orderedRect: UnityMap = {};
      for (const k of rectOrder) if (canvasRect[k] !== undefined && orderedRect[k] === undefined) orderedRect[k] = canvasRect[k];
      for (const k of Object.keys(canvasRect)) if (orderedRect[k] === undefined) orderedRect[k] = canvasRect[k];

      const entryTemplate = em ? template.entry : template.entry.map((x) => (x.title === "Title" && e.kind === "start" ? { ...x, value: "START" } : x));
      const extra = em ? { ...em.extra } : {};
      delete extra.canvasRect;
      return writeRecord(
        {
          id: String(ids.get(e.id)),
          fields: writeFields(
            {
              Actor: { value: actorNum(actor), type: 5 },
              Conversant: { value: actorNum(conversant), type: 5 },
              "Menu Text": text(e.menuText),
              "Dialogue Text": text(e.dialogueText),
              Sequence: text(e.sequence),
              Description: text(e.description),
              Location: locationField(e.locationId),
            },
            e.fields,
            em,
            entryTemplate
          ),
          conversationID: String(cId),
          // Some databases leave isRoot at 0 on their START entry (ID 0).
          isRoot: e.kind === "start" && (e.metadata?.ds4u as { isRoot?: string } | undefined)?.isRoot === "0" ? "0" : bool01(e.kind === "start"),
          isGroup: bool01(e.kind === "group"),
          falseConditionAction: fca,
          outgoingLinks,
          conditionsString: e.conditions,
          userScript: e.script,
          canvasRect: orderedRect,
        },
        em ? { ...em, extra } : null,
        NEW_ENTRY
      );
    });

    return writeRecord(
      {
        id: String(cId),
        fields: writeFields(
          {
            Title: text(conv.title),
            Description: text(conv.description),
            Actor: { value: actorNum(conv.actorId) || "0", type: 5 },
            Conversant: { value: actorNum(conv.conversantId) || "0", type: 5 },
            Location: locationField(conv.locationId),
          },
          conv.fields,
          meta,
          template.conversation
        ),
        dialogueEntries: entries,
      },
      meta,
      NEW_CONVERSATION
    );
  });

  root.m_Name = name;
  root.author = project.project.author ?? "";
  root.description = project.project.description ?? "";
  root.actors = actors;
  root.items = items;
  root.locations = locations;
  root.variables = variables;
  root.conversations = convRecords;

  const dbDoc: UnityDocument = { header: kept?.header ?? "--- !u!114 &11400000", value: { [kept?.rootKey ?? "MonoBehaviour"]: root } };
  const content = stringifyUnityYaml({
    directives: kept?.directives ?? UNITY_YAML_DIRECTIVES,
    documents: [dbDoc, ...(kept?.otherDocuments ?? [])],
  });
  return { content, warnings, fileName: `${name.replace(/[\\/:*?"<>|]/g, "_")}.asset` };
}
