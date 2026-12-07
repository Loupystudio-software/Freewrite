import { XMLParser } from "fast-xml-parser";
import { v4 as uuidv4 } from "uuid";
import type { CustomField } from "../../models/customField.js";
import {
  ENTRY_SCHEMA_VERSION,
  EntryProjectSchema,
  LINK_PRIORITIES,
  type Entry,
  type EntryConversation,
  type EntryProject,
  type Link,
} from "../../models/entry.js";
import { parseCSVRows } from "./csvUtils.js";
import { readDialogueSystemCSVDatabase } from "./csvDatabase.js";
import { readChatMapperXMLDatabase } from "./xmlDatabase.js";
import { autoLayoutEntryProject } from "../../layout/autoLayout.js";

/**
 * DS4U CSV and Chat Mapper XML import into the entry model (schema 2.0.0).
 * Actors, variables and conversation headers are read by csvDatabase.ts and
 * xmlDatabase.ts; entries and links are read here with every DS4U field,
 * including group entries, Passthrough, link priority and links into other
 * conversations.
 */

export interface EntryImportResult {
  project: EntryProject;
  warnings: string[];
}

interface RawEntry {
  conv: number;
  id: number;
  actor: number | null;
  conversant: number | null;
  menuText: string;
  dialogueText: string;
  isGroup: boolean;
  passthrough: boolean;
  conditions: string;
  script: string;
  sequence: string;
  rect: string;
  description: string;
  location: string;
  fields: CustomField[];
}

interface RawLink {
  originConv: number;
  originId: number;
  destConv: number;
  destId: number;
  priority: number;
}

const truthy = (v: unknown) => /^(true|1)$/i.test(String(v ?? "").trim());
const num = (v: unknown): number | null => {
  const n = parseInt(String(v ?? ""), 10);
  return Number.isNaN(n) ? null : n;
};
const passthrough = (v: unknown) => /^(passthrough|1)$/i.test(String(v ?? "").trim());

/** DS4U priority as a number (0..4) or a name. */
function priorityOf(v: unknown): number {
  const s = String(v ?? "").trim();
  const byName = LINK_PRIORITIES.findIndex((p) => p.toLowerCase() === s.toLowerCase());
  if (byName >= 0) return byName;
  const n = num(s);
  return n === null ? 2 : Math.max(0, Math.min(4, n));
}

function build(base: EntryProject, rawEntries: RawEntry[], rawLinks: RawLink[], convActors: Map<number, { actor: number | null; conversant: number | null }>, warnings: string[]): EntryProject {
  const actorByExt = new Map<number, string>();
  for (const a of base.actors) if (typeof a.externalId === "number") actorByExt.set(a.externalId, a.id);
  const locationByName = new Map(base.locations.map((l) => [l.name, l.id]));

  const convByExt = new Map<number, EntryConversation>();
  const conversations: EntryConversation[] = base.conversations.map((c) => {
    const ext = typeof c.externalId === "number" ? c.externalId : null;
    const header = ext !== null ? convActors.get(ext) : undefined;
    const conv: EntryConversation = {
      id: c.id,
      externalId: ext,
      title: c.title,
      description: c.description,
      actorId: header?.actor != null ? actorByExt.get(header.actor) ?? null : c.actorId,
      conversantId: header?.conversant != null ? actorByExt.get(header.conversant) ?? null : c.conversantId,
      locationId: c.locationId,
      entries: [],
      links: [],
      notes: [],
      frames: [],
      fields: c.fields,
      metadata: c.metadata,
    };
    if (ext !== null) convByExt.set(ext, conv);
    return conv;
  });

  const entryIds = new Map<string, string>(); // "conv:id" -> uuid
  for (const r of rawEntries) {
    const conv = convByExt.get(r.conv);
    if (!conv) {
      warnings.push(`Entry ${r.id} belongs to unknown conversation ${r.conv}.`);
      continue;
    }
    const [x, y] = r.rect.split(";").map((p) => parseFloat(p));
    const actorId = r.actor !== null ? actorByExt.get(r.actor) ?? null : null;
    let conversantId = r.conversant !== null ? actorByExt.get(r.conversant) ?? null : null;
    // DS4U writes the conversant on every entry; keep it only when it is not
    // what Freewrite would infer from the conversation.
    const inferred = actorId && actorId !== conv.actorId ? conv.actorId : conv.conversantId;
    if (conversantId === inferred) conversantId = null;
    const fields = [...r.fields];
    let locationId: string | null = null;
    if (r.location) {
      locationId = locationByName.get(r.location) ?? null;
      if (!locationId) fields.push({ title: "Location", type: "Location", value: r.location });
    }
    const entry: Entry = {
      id: uuidv4(),
      externalId: r.id,
      kind: r.id === 0 ? "start" : r.isGroup ? "group" : "entry",
      actorId,
      conversantId,
      menuText: r.menuText,
      dialogueText: r.id === 0 && r.dialogueText === "START" ? "" : r.dialogueText,
      sequence: r.sequence,
      conditions: r.conditions,
      script: r.script,
      falseConditionAction: r.passthrough ? "Passthrough" : "Block",
      description: r.description,
      locationId,
      fields,
      position: { x: Number.isFinite(x) ? Math.round(x) : 100, y: Number.isFinite(y) ? Math.round(y) : 100 + r.id * 120 },
      metadata: {},
    };
    if (entry.kind === "start") {
      entry.actorId = null;
      entry.conversantId = null;
    }
    conv.entries.push(entry);
    entryIds.set(`${r.conv}:${r.id}`, entry.id);
  }

  for (const conv of conversations) {
    if (!conv.entries.some((e) => e.kind === "start")) {
      warnings.push(`"${conv.title}" had no START entry (ID 0); one was added.`);
      conv.entries.unshift({
        id: uuidv4(), externalId: 0, kind: "start", actorId: null, conversantId: null, menuText: "", dialogueText: "",
        sequence: "", conditions: "", script: "", falseConditionAction: "Block", description: "", fields: [],
        position: { x: 0, y: 0 }, metadata: {},
      });
    }
  }

  for (const l of rawLinks) {
    const conv = convByExt.get(l.originConv);
    const destConv = convByExt.get(l.destConv);
    const source = entryIds.get(`${l.originConv}:${l.originId}`);
    const dest = entryIds.get(`${l.destConv}:${l.destId}`);
    if (!conv || !destConv || !source || !dest) {
      warnings.push(`Could not resolve link: Conv ${l.originConv} Entry ${l.originId} -> Conv ${l.destConv} Entry ${l.destId}`);
      continue;
    }
    const link: Link = {
      id: uuidv4(),
      sourceEntryId: source,
      destConversationId: destConv === conv ? null : destConv.id,
      destEntryId: dest,
      priority: LINK_PRIORITIES[l.priority],
      metadata: {},
    };
    conv.links.push(link);
  }

  const { conversations: _c, schemaVersion: _v, ...rest } = base;
  // DS4U positions are for 160x30 boxes; lay the conversations out for Freewrite.
  return autoLayoutEntryProject(EntryProjectSchema.parse({ ...rest, schemaVersion: ENTRY_SCHEMA_VERSION, conversations }));
}

// ---------------------------------------------------------------------------
// CSV

export function importEntryProjectFromDialogueSystemCSV(csvText: string): EntryImportResult {
  const base = readDialogueSystemCSVDatabase(csvText);
  const warnings = [...base.warnings];
  const rows = parseCSVRows(csvText);

  const rawEntries: RawEntry[] = [];
  const rawLinks: RawLink[] = [];
  const convActors = new Map<number, { actor: number | null; conversant: number | null }>();
  let section = "";
  let cols = new Map<string, number>();
  const cell = (row: string[], name: string) => {
    const i = cols.get(name.toLowerCase());
    return i === undefined ? "" : row[i] ?? "";
  };

  for (const row of rows) {
    const first = (row[0] ?? "").trim();
    if (row.length === 0 || (row.length === 1 && first === "")) continue;
    const header = (name: string) => {
      section = name;
      cols = new Map(row.map((h, i) => [(i === 0 ? h.replace(/^\S+\s*/, "") || h : h).trim().toLowerCase(), i]));
    };
    if (first.startsWith("DialogueEntries")) {
      header("entries");
      continue;
    }
    if (first.startsWith("OutgoingLinks") || row[1]?.trim() === "OriginConvID") {
      header("links");
      continue;
    }
    if (first.startsWith("Conversations ID")) {
      header("conversations");
      continue;
    }
    if (/^(Database Name|Global User Script|Actors ID|Items ID|Locations ID|Variables ID)/.test(first)) {
      section = "";
      continue;
    }
    // Type rows ("Number,Text,...") under a header.
    if (/^(number|text|boolean)$/i.test(first)) continue;

    if (section === "conversations") {
      const id = num(row[0]);
      if (id !== null) convActors.set(id, { actor: num(cell(row, "actor")), conversant: num(cell(row, "conversant")) });
    } else if (section === "entries") {
      const conv = num(cell(row, "convid"));
      const id = num(cell(row, "id"));
      if (conv === null || id === null) continue;
      rawEntries.push({
        conv,
        id,
        actor: num(cell(row, "actor")),
        conversant: num(cell(row, "conversant")),
        menuText: cell(row, "menutext"),
        dialogueText: cell(row, "dialoguetext"),
        isGroup: truthy(cell(row, "isgroup")),
        passthrough: passthrough(cell(row, "falseconditionaction")),
        conditions: cell(row, "conditions"),
        script: cell(row, "script"),
        sequence: cell(row, "sequence"),
        rect: cell(row, "canvasrect"),
        description: cell(row, "description"),
        location: cell(row, "location"),
        fields: [],
      });
    } else if (section === "links") {
      const originConv = num(cell(row, "originconvid"));
      const originId = num(cell(row, "originid"));
      const destConv = num(cell(row, "destconvid"));
      const destId = num(cell(row, "destid"));
      if (originConv === null || originId === null || destConv === null || destId === null) continue;
      rawLinks.push({ originConv, originId, destConv, destId, priority: priorityOf(cell(row, "priority")) });
    }
  }

  const project = build(base.project, rawEntries, rawLinks, convActors, warnings);
  return { project, warnings };
}

// ---------------------------------------------------------------------------
// Chat Mapper XML

const KNOWN_ENTRY_FIELDS = new Set(["menu text", "menutext", "sequence", "canvasrect", "description", "location", "title", "dialogue text"]);

export function importEntryProjectFromChatMapperXML(xmlText: string): EntryImportResult {
  const base = readChatMapperXMLDatabase(xmlText);
  const warnings = [...base.warnings];
  const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: "@_",
    isArray: (name) => ["Actor", "Variable", "Conversation", "DialogEntry", "Link", "Field"].includes(name),
  });
  const root = parser.parse(xmlText).ChatMapperProject;

  const rawEntries: RawEntry[] = [];
  const rawLinks: RawLink[] = [];
  const convActors = new Map<number, { actor: number | null; conversant: number | null }>();
  const descriptions = new Map<number, string>();

  for (const c of root?.Conversations?.Conversation ?? []) {
    const convId = num(c["@_ID"]);
    if (convId === null) continue;
    convActors.set(convId, { actor: num(c["@_Actor"]), conversant: num(c["@_Conversant"]) });
    for (const f of c.Fields?.Field ?? []) if (f["@_Name"] === "Description") descriptions.set(convId, String(f["#text"] ?? ""));

    for (const e of c.DialogEntries?.DialogEntry ?? []) {
      const id = num(e["@_ID"]);
      if (id === null) continue;
      const raw: RawEntry = {
        conv: convId,
        id,
        actor: num(e["@_Actor"]),
        conversant: num(e["@_Conversant"]),
        menuText: "",
        dialogueText: e.Text !== undefined ? String(e.Text) : "",
        isGroup: truthy(e["@_IsGroup"]),
        // Chat Mapper itself spells it "FalseCondtionAction".
        passthrough: passthrough(e["@_FalseConditionAction"] ?? e["@_FalseCondtionAction"]),
        conditions: e.ConditionsString !== undefined ? String(e.ConditionsString) : "",
        script: e.UserScript !== undefined ? String(e.UserScript) : "",
        sequence: "",
        rect: "",
        description: "",
        location: "",
        fields: [],
      };
      for (const f of e.Fields?.Field ?? []) {
        const name = String(f["@_Name"] ?? "");
        const value = String(f["#text"] ?? "");
        const key = name.toLowerCase();
        if (key === "menu text" || key === "menutext") raw.menuText = value;
        else if (key === "sequence") raw.sequence = value;
        else if (key === "canvasrect") raw.rect = value;
        else if (key === "description") raw.description = value;
        else if (key === "location") raw.location = value;
        else if (!KNOWN_ENTRY_FIELDS.has(key) && name) {
          const type = String(f["@_Type"] ?? "Text");
          raw.fields.push({ title: name, type: (["Text", "Number", "Boolean", "Files", "Actor", "Item", "Location"].includes(type) ? type : "Text") as CustomField["type"], value });
        }
      }
      rawEntries.push(raw);

      for (const l of e.Links?.Link ?? []) {
        const destId = num(l["@_DestinationDialogEntryID"] ?? l["@_DestinationDialogID"]);
        const destConv = num(l["@_DestinationConversationID"] ?? l["@_DestinationConvoID"]) ?? convId;
        if (destId === null) continue;
        rawLinks.push({ originConv: convId, originId: id, destConv, destId, priority: priorityOf(l["@_Priority"]) });
      }
    }
  }

  const baseProject = {
    ...base.project,
    conversations: base.project.conversations.map((c) =>
      typeof c.externalId === "number" && descriptions.has(c.externalId) ? { ...c, description: descriptions.get(c.externalId)! } : c
    ),
  };
  const project = build(baseProject, rawEntries, rawLinks, convActors, warnings);
  return { project, warnings };
}
