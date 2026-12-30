import { XMLParser } from "fast-xml-parser";
import type { CustomField } from "../../models/customField.js";
import type { EntryProject } from "../../models/entry.js";
import type { EntryExportOptions, EntryExportResult } from "./entryExport.js";
import type { EntryImportResult } from "./entryImport.js";
import {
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
 * Chat Mapper XML (docs.chatmapper.com/developers/xml-format), which DS4U
 * reads and writes. Everything sits in <Assets>, and each record is a list of
 * <Field Type><Title/><Value/></Field>.
 */

const esc = (v: string | number | boolean | null | undefined): string =>
  String(v ?? "")
    // Characters XML 1.0 does not allow at all.
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");

export function exportEntryProjectToChatMapperXML(project: EntryProject, options?: EntryExportOptions): EntryExportResult {
  const { db, warnings } = projectToDb(project, options);
  const xml: string[] = [];
  const line = (depth: number, text: string) => xml.push("  ".repeat(depth) + text);
  const fields = (depth: number, list: CustomField[]) => {
    line(depth, "<Fields>");
    for (const f of list)
      line(depth + 1, `<Field Hint="" Type="${f.type}"><Title>${esc(f.title)}</Title><Value>${esc(f.value)}</Value></Field>`);
    line(depth, "</Fields>");
  };
  const group = (tag: string, item: string, records: DbRecord[], withId = true) => {
    if (!records.length) return;
    line(2, `<${tag}>`);
    for (const r of records) {
      line(3, withId ? `<${item} ID="${r.id}">` : `<${item}>`);
      fields(4, r.fields);
      line(3, `</${item}>`);
    }
    line(2, `</${tag}>`);
  };

  xml.push('<?xml version="1.0" encoding="utf-8"?>');
  const kept = Object.entries(db.settings.xmlAttributes ?? {}).map(([k, v]) => ` ${k}="${esc(v)}"`).join("");
  xml.push(
    `<ChatMapperProject xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema" Title="${esc(db.name)}" Version="${esc(db.settings.version ?? "1.0")}" Author="${esc(db.author)}"${kept}>`
  );
  line(1, `<Description>${esc(db.description)}</Description>`);
  line(1, `<UserScript>${esc(db.settings.globalUserScript ?? "")}</UserScript>`);
  line(1, "<Assets>");
  group("Actors", "Actor", db.actors);
  group("Items", "Item", db.items);
  group("Locations", "Location", db.locations);

  const priorityOf = new Map(db.entries.map((e) => [`${e.conv}:${e.id}`, e.priority]));
  const entriesOf = new Map(db.conversations.map((c) => [c.id, [] as typeof db.entries]));
  for (const e of db.entries) entriesOf.get(e.conv)?.push(e);
  const linksOf = new Map([...priorityOf.keys()].map((k) => [k, [] as typeof db.links]));
  for (const l of db.links) linksOf.get(`${l.originConv}:${l.originId}`)?.push(l);
  let mixed = 0;
  line(2, "<Conversations>");
  for (const c of db.conversations) {
    line(3, `<Conversation ID="${c.id}">`);
    fields(4, c.fields);
    line(4, "<DialogEntries>");
    for (const e of entriesOf.get(c.id)!) {
      // "FalseCondtionAction" is how Chat Mapper spells it.
      line(5, `<DialogEntry ID="${e.id}" IsRoot="${e.isRoot}" IsGroup="${e.isGroup}" DelaySimStatus="false" FalseCondtionAction="${e.falseConditionAction}" ConditionPriority="${e.priority}">`);
      fields(6, e.canvasRect ? [...e.fields, field("canvasRect", e.canvasRect)] : e.fields);
      if (e.script) line(6, `<UserScript>${esc(e.script)}</UserScript>`);
      if (e.conditions) line(6, `<ConditionsString>${esc(e.conditions)}</ConditionsString>`);
      const out = linksOf.get(`${e.conv}:${e.id}`)!;
      if (out.length) {
        line(6, "<OutgoingLinks>");
        for (const l of out) {
          // The format has no priority on links. One that differs from its
          // destination's is added as an attribute that Freewrite reads back.
          const own = l.priority !== priorityOf.get(`${l.destConv}:${l.destId}`);
          if (own) mixed++;
          line(7, `<Link OriginConvoID="${l.originConv}" OriginDialogID="${l.originId}" DestinationConvoID="${l.destConv}" DestinationDialogID="${l.destId}" IsConnector="${l.isConnector}"${own ? ` Priority="${l.priority}"` : ""} />`);
        }
        line(6, "</OutgoingLinks>");
      }
      line(5, "</DialogEntry>");
    }
    line(4, "</DialogEntries>");
    line(3, "</Conversation>");
  }
  line(2, "</Conversations>");
  group("UserVariables", "UserVariable", db.variables, false);
  line(1, "</Assets>");
  xml.push("</ChatMapperProject>");
  if (mixed)
    warnings.push(`${mixed} link(s) lead to an entry that other links reach with a higher priority. Chat Mapper XML has one priority per entry, so Unity may use that one.`);
  return { content: xml.join("\n") + "\n", warnings };
}

// ---------------------------------------------------------------------------
// Import

type Node = Record<string, any>;

const REPEATED = new Set(["Actor", "Item", "Location", "Variable", "UserVariable", "Conversation", "DialogEntry", "Link", "Field"]);

/** Text of an element, which the parser gives as a string or as {"#text"} when it has attributes. */
const text = (v: unknown): string => {
  if (v === undefined || v === null) return "";
  if (typeof v === "object") return text((v as Node)["#text"]);
  return String(v);
};

/** Freewrite 0.1 wrote <Field Name="..." Type="...">value</Field>. */
const readFields = (node: Node): CustomField[] =>
  (node.Fields?.Field ?? []).flatMap((f: Node | string) => {
    if (typeof f !== "object") return [];
    const old = f["@_Name"] !== undefined;
    const title = old ? text(f["@_Name"]) : text(f.Title);
    return title ? [field(title, old ? text(f) : text(f.Value), fieldType(f["@_Type"]))] : [];
  });

export function importEntryProjectFromChatMapperXML(xmlText: string): EntryImportResult {
  const root: Node | undefined = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: "@_",
    // Values are text: "007" and " spaced " stay as they are.
    parseTagValue: false,
    parseAttributeValue: false,
    trimValues: false,
    htmlEntities: true,
    isArray: (name) => REPEATED.has(name),
  }).parse(xmlText.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n")).ChatMapperProject;
  if (!root || typeof root !== "object") throw new Error("Invalid Chat Mapper XML: Missing <ChatMapperProject> root element.");

  const assets: Node = root.Assets && typeof root.Assets === "object" ? root.Assets : root;
  const list = (group: string, item: string): Node[] => (assets[group]?.[item] ?? []).filter((x: unknown) => typeof x === "object");
  /** Attributes Freewrite 0.1 used where the format has fields. */
  const fromAttributes = (node: Node, names: Record<string, CustomField["type"]>): CustomField[] =>
    Object.entries(names).flatMap(([n, type]) => (node[`@_${n}`] !== undefined ? [field(n, text(node[`@_${n}`]), type)] : []));
  const records = (group: string, item: string): DbRecord[] =>
    list(group, item).map((n) => ({ id: toInt(n["@_ID"]), fields: [...fromAttributes(n, { Name: "Text" }), ...readFields(n)] }));

  const xmlAttributes = Object.fromEntries(
    Object.entries(root)
      .filter(([k]) => /^@_(Emphasis|Language)/.test(k))
      .map(([k, v]) => [k.slice(2), text(v)])
  );
  const db: DialogueDb = {
    name: text(root["@_Title"] ?? root.Title) || "Imported Chat Mapper Project",
    author: text(root["@_Author"] ?? root.Author),
    description: text(root.Description),
    settings: {
      version: text(root["@_Version"]) || undefined,
      globalUserScript: text(root.UserScript).trim() || undefined,
      xmlAttributes: Object.keys(xmlAttributes).length ? xmlAttributes : undefined,
    },
    actors: records("Actors", "Actor"),
    items: records("Items", "Item"),
    locations: records("Locations", "Location"),
    variables: [
      ...records("UserVariables", "UserVariable").map((v) => ({
        ...v,
        // Chat Mapper types every initial value as Text, True and False included.
        fields: v.fields.map((f) =>
          f.title === "Initial Value" && f.type === "Text" && /^(true|false)$/i.test(f.value) ? { ...f, type: "Boolean" as const } : f
        ),
      })),
      ...list("Variables", "Variable").map((v) => ({
        id: toInt(v["@_ID"]),
        fields: [field("Name", text(v)), field("Initial Value", text(v["@_Default"]), fieldType(v["@_Type"]))],
      })),
    ],
    conversations: [],
    entries: [],
    links: [],
  };

  for (const c of list("Conversations", "Conversation")) {
    const conv = toInt(c["@_ID"]);
    if (conv === null) continue;
    db.conversations.push({ id: conv, fields: [...fromAttributes(c, { Title: "Text", Actor: "Actor", Conversant: "Actor" }), ...readFields(c)] });

    for (const e of c.DialogEntries?.DialogEntry ?? []) {
      const id = typeof e === "object" ? toInt(e["@_ID"]) : null;
      if (id === null) continue;
      const all = [...fromAttributes(e, { Actor: "Actor", Conversant: "Actor" }), ...readFields(e)];
      if (e.Text !== undefined) all.push(field("Dialogue Text", text(e.Text)));
      const rect = all.findIndex((f) => f.title === "canvasRect");
      db.entries.push({
        conv,
        id,
        isRoot: truthy(e["@_IsRoot"]) || id === 0,
        isGroup: truthy(e["@_IsGroup"]),
        falseConditionAction: toFalseConditionAction(e["@_FalseCondtionAction"] ?? e["@_FalseConditionAction"]),
        priority: toPriority(e["@_ConditionPriority"]) ?? "Normal",
        conditions: text(e.ConditionsString),
        script: text(e.UserScript),
        canvasRect: rect >= 0 ? all.splice(rect, 1)[0].value : "",
        fields: all,
      });
      for (const l of [...(e.OutgoingLinks?.Link ?? []), ...(e.Links?.Link ?? [])]) {
        const destId = toInt(l["@_DestinationDialogID"] ?? l["@_DestinationDialogEntryID"]);
        if (destId === null) continue;
        const destConv = toInt(l["@_DestinationConvoID"] ?? l["@_DestinationConversationID"]) ?? conv;
        db.links.push({ originConv: conv, originId: id, destConv, destId, isConnector: destConv !== conv, priority: toPriority(l["@_Priority"]) });
      }
    }
  }

  const res = dbToProject(db, "ChatMapper_XML");
  if (!db.actors.length && !db.conversations.length) res.warnings.unshift("No actors or conversations were found in this file.");
  return res;
}
