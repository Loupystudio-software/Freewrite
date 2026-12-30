import {
  linkPriorityRank,
  type Entry,
  type EntryConversation,
  type EntryProject,
} from "../../models/entry.js";
import { formatCSVRow } from "./csvUtils.js";
import { exportPosition } from "../../layout/autoLayout.js";

/**
 * DS4U CSV and Chat Mapper XML export for the entry model (schema 2.0.0).
 *
 * Every DS4U field Freewrite holds is written:
 * IsGroup, FalseConditionAction, each entry's Actor and Conversant, link
 * priority, links into other conversations (IsConnector), the START entry's
 * Conditions / Script / Sequence, Description and Location. Notes are never
 * exported.
 */

export interface EntryExportOptions {
  /** Export only these conversations. Links into the others are dropped. */
  conversationIds?: string[];
}

export interface EntryExportResult {
  content: string;
  warnings: string[];
}

/** FalseConditionAction enum order in DS4U. */
const FALSE_CONDITION_ACTIONS = ["Block", "Passthrough"] as const;
/** ConditionPriority value for Normal. */
const NORMAL_PRIORITY = 2;

export interface IdMaps {
  conversations: EntryConversation[];
  actor: Map<string, number>;
  variable: Map<string, number>;
  conv: Map<string, number>;
  /** conversation id -> entry id -> DS4U entry ID */
  entry: Map<string, Map<string, number>>;
  location: Map<string, string>;
}

function assignIds<T extends { id: string; externalId?: number | null }>(
  items: T[],
  first: number,
  reserved: Set<number> = new Set()
): Map<string, number> {
  const out = new Map<string, number>();
  const used = new Set(reserved);
  for (const it of items) {
    const ext = it.externalId;
    if (typeof ext === "number" && Number.isInteger(ext) && ext >= first && !used.has(ext)) {
      out.set(it.id, ext);
      used.add(ext);
    }
  }
  let next = first;
  for (const it of items) {
    if (out.has(it.id)) continue;
    while (used.has(next)) next++;
    out.set(it.id, next);
    used.add(next);
  }
  return out;
}

function buildIdMaps(project: EntryProject, options?: EntryExportOptions): IdMaps {
  const conversations = options?.conversationIds?.length
    ? project.conversations.filter((c) => options.conversationIds!.includes(c.id))
    : project.conversations;
  const entry = new Map<string, Map<string, number>>();
  for (const conv of conversations) {
    const start = conv.entries.find((e) => e.kind === "start");
    const others = conv.entries.filter((e) => e !== start);
    const map = assignIds(others, 1, new Set([0]));
    if (start) map.set(start.id, 0);
    entry.set(conv.id, map);
  }
  return {
    conversations,
    actor: assignIds(project.actors, 0),
    variable: assignIds(project.variables, 0),
    conv: assignIds(conversations, 1),
    entry,
    location: new Map(project.locations.map((l) => [l.id, l.name])),
  };
}

/** Actor and Conversant of an entry, falling back on the conversation's. */
function participants(entry: Entry, conv: EntryConversation): { actor: string | null; conversant: string | null } {
  const actor = entry.actorId ?? conv.actorId;
  let conversant = entry.conversantId;
  if (!conversant) conversant = actor && actor !== conv.actorId ? conv.actorId : conv.conversantId;
  return { actor, conversant };
}

export interface ExportLink {
  originConv: number;
  originId: number;
  destConv: number;
  destId: number;
  isConnector: boolean;
  priority: number;
}

export function exportLinks(project: EntryProject, maps: IdMaps, conv: EntryConversation, warnings: string[]): Map<string, ExportLink[]> {
  const bySource = new Map<string, ExportLink[]>();
  const originConv = maps.conv.get(conv.id)!;
  for (const link of conv.links) {
    const destConvId = link.destConversationId ?? conv.id;
    const originId = maps.entry.get(conv.id)!.get(link.sourceEntryId);
    const destConv = maps.conv.get(destConvId);
    const destId = maps.entry.get(destConvId)?.get(link.destEntryId);
    if (originId === undefined) continue;
    if (destConv === undefined || destId === undefined) {
      const target = project.conversations.find((c) => c.id === destConvId);
      warnings.push(
        target
          ? `"${conv.title}": link into "${target.title}" left out because that conversation is not exported.`
          : `"${conv.title}": link to a missing entry left out.`
      );
      continue;
    }
    const list = bySource.get(link.sourceEntryId) ?? [];
    list.push({ originConv, originId, destConv, destId, isConnector: destConvId !== conv.id, priority: linkPriorityRank(link.priority) });
    bySource.set(link.sourceEntryId, list);
  }
  return bySource;
}

const rect = (e: Entry) => {
  const p = exportPosition(e);
  return `${Math.round(p.x)};${Math.round(p.y)}`;
};

// ---------------------------------------------------------------------------
// CSV

export function exportEntryProjectToDialogueSystemCSV(project: EntryProject, options?: EntryExportOptions): EntryExportResult {
  const warnings: string[] = [];
  const maps = buildIdMaps(project, options);
  const actorNum = (id: string | null | undefined, fallback: number) => (id ? maps.actor.get(id) ?? fallback : fallback);
  const lines: string[] = [];

  lines.push("Database Name,Version,Author,Description,Emphasis1,Emphasis2,Emphasis3,Emphasis4");
  lines.push(
    formatCSVRow([
      project.project.name || "Dialogue Database",
      "1.0",
      project.project.author || "",
      project.project.description || "",
      "#FF000000 biu",
      "#00FF0000 i",
      "#0000FF00 u",
      "#FFFF0000",
    ])
  );
  lines.push("Global User Script (luacode)");
  lines.push('""');
  lines.push("");

  lines.push("Actors ID,Portrait,AltPortraits,SpritePortrait,AltSpritePortraits,Name,Pictures,Description,IsPlayer");
  lines.push("Number,Text,Text,Text,Text,Text,Text,Text,Boolean");
  for (const a of project.actors) {
    lines.push(formatCSVRow([maps.actor.get(a.id), a.portrait || "", "", "", "", a.name, "", a.description || "", a.isPlayer ? "True" : "False"]));
  }
  lines.push("");

  lines.push("Variables ID,Name,Initial Value,Type,Description");
  lines.push("Number,Text,Text,Text,Text");
  for (const v of project.variables) {
    const type = v.type === "boolean" ? "Boolean" : v.type === "number" ? "Number" : "Text";
    const init = v.type === "boolean" ? (v.initialValue ? "True" : "False") : String(v.initialValue);
    lines.push(formatCSVRow([maps.variable.get(v.id), v.name, init, type, v.description || ""]));
  }
  lines.push("");

  lines.push("Conversations ID,Title,Description,Actor,Conversant");
  lines.push("Number,Text,Text,Number,Number");
  for (const c of maps.conversations) {
    lines.push(formatCSVRow([maps.conv.get(c.id), c.title, c.description || "", actorNum(c.actorId, 0), actorNum(c.conversantId, 1)]));
  }
  lines.push("");

  lines.push(
    "DialogueEntries entrytag,ConvID,ID,Actor,Conversant,MenuText,DialogueText,IsGroup,FalseConditionAction,ConditionPriority,Conditions,Script,Sequence,canvasRect,Description,Location"
  );
  lines.push("Text,Number,Number,Number,Number,Text,Text,Boolean,Number,Number,Text,Text,Text,Text,Text,Text");
  const allLinks: ExportLink[] = [];
  for (const conv of maps.conversations) {
    const cId = maps.conv.get(conv.id)!;
    const ids = maps.entry.get(conv.id)!;
    const links = exportLinks(project, maps, conv, warnings);
    const ordered = [...conv.entries].sort((a, b) => ids.get(a.id)! - ids.get(b.id)!);
    if (!ordered.some((e) => e.kind === "start")) warnings.push(`"${conv.title}" has no START entry.`);
    for (const e of ordered) {
      const p = participants(e, conv);
      lines.push(
        formatCSVRow([
          "",
          cId,
          ids.get(e.id),
          actorNum(p.actor, 0),
          actorNum(p.conversant, 1),
          e.menuText,
          e.dialogueText,
          e.kind === "group" ? "True" : "False",
          FALSE_CONDITION_ACTIONS.indexOf(e.falseConditionAction),
          NORMAL_PRIORITY,
          e.conditions,
          e.script,
          e.sequence,
          rect(e),
          e.description,
          e.locationId ? maps.location.get(e.locationId) ?? "" : "",
        ])
      );
      allLinks.push(...(links.get(e.id) ?? []));
    }
  }
  lines.push("");

  lines.push("OutgoingLinks,OriginConvID,OriginID,DestConvID,DestID,IsConnector,Priority");
  lines.push("Number,Number,Number,Number,Number,Boolean,Number");
  for (const l of allLinks) {
    lines.push(formatCSVRow(["", l.originConv, l.originId, l.destConv, l.destId, l.isConnector ? "True" : "False", l.priority]));
  }

  return { content: lines.join("\n"), warnings };
}

// ---------------------------------------------------------------------------
// Chat Mapper XML

const esc = (v: string | number | boolean | null | undefined): string =>
  v === null || v === undefined
    ? ""
    : String(v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");

export function exportEntryProjectToChatMapperXML(project: EntryProject, options?: EntryExportOptions): EntryExportResult {
  const warnings: string[] = [];
  const maps = buildIdMaps(project, options);
  const actorNum = (id: string | null | undefined, fallback: number) => (id ? maps.actor.get(id) ?? fallback : fallback);
  const xml: string[] = [];
  const field = (indent: string, name: string, value: string | number, type = "Text") =>
    xml.push(`${indent}<Field Name="${esc(name)}" Type="${type}">${esc(value)}</Field>`);

  xml.push('<?xml version="1.0" encoding="utf-8"?>');
  xml.push('<ChatMapperProject xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema">');
  xml.push(`  <Title>${esc(project.project.name)}</Title>`);
  xml.push(`  <Description>${esc(project.project.description)}</Description>`);
  xml.push(`  <Author>${esc(project.project.author)}</Author>`);

  xml.push("  <Actors>");
  for (const a of project.actors) {
    xml.push(`    <Actor ID="${maps.actor.get(a.id)}" Name="${esc(a.name)}">`);
    xml.push("      <Fields>");
    field("        ", "IsPlayer", a.isPlayer ? "True" : "False", "Boolean");
    if (a.description) field("        ", "Description", a.description);
    xml.push("      </Fields>");
    xml.push("    </Actor>");
  }
  xml.push("  </Actors>");

  xml.push("  <Variables>");
  for (const v of project.variables) {
    const type = v.type === "boolean" ? "Boolean" : v.type === "number" ? "Number" : "Text";
    const init = v.type === "boolean" ? (v.initialValue ? "True" : "False") : String(v.initialValue);
    xml.push(`    <Variable ID="${maps.variable.get(v.id)}" Type="${type}" Default="${esc(init)}">${esc(v.name)}</Variable>`);
  }
  xml.push("  </Variables>");

  xml.push("  <Conversations>");
  for (const conv of maps.conversations) {
    const cId = maps.conv.get(conv.id)!;
    const ids = maps.entry.get(conv.id)!;
    const links = exportLinks(project, maps, conv, warnings);
    xml.push(
      `    <Conversation ID="${cId}" Title="${esc(conv.title)}" Actor="${actorNum(conv.actorId, 0)}" Conversant="${actorNum(conv.conversantId, 1)}">`
    );
    if (conv.description) {
      xml.push("      <Fields>");
      field("        ", "Description", conv.description);
      xml.push("      </Fields>");
    }
    xml.push("      <DialogEntries>");
    const ordered = [...conv.entries].sort((a, b) => ids.get(a.id)! - ids.get(b.id)!);
    for (const e of ordered) {
      const id = ids.get(e.id)!;
      const p = participants(e, conv);
      const attrs = [
        `ID="${id}"`,
        `PID="${id}"`,
        e.kind === "start" ? 'IsRoot="true"' : "",
        e.kind === "group" ? 'IsGroup="true"' : "",
        `Actor="${actorNum(p.actor, 0)}"`,
        `Conversant="${actorNum(p.conversant, 1)}"`,
        e.falseConditionAction !== "Block" ? `FalseConditionAction="${e.falseConditionAction}"` : "",
      ].filter(Boolean);
      xml.push(`        <DialogEntry ${attrs.join(" ")}>`);
      xml.push("          <Fields>");
      if (e.menuText) field("            ", "Menu Text", e.menuText);
      if (e.sequence) field("            ", "Sequence", e.sequence);
      if (e.description) field("            ", "Description", e.description);
      if (e.locationId && maps.location.get(e.locationId)) field("            ", "Location", maps.location.get(e.locationId)!, "Location");
      for (const f of e.fields) if (f.title.trim()) field("            ", f.title, f.value, f.type);
      field("            ", "canvasRect", rect(e));
      xml.push("          </Fields>");
      xml.push(`          <Text>${esc(e.kind === "start" && !e.dialogueText ? "START" : e.dialogueText)}</Text>`);
      if (e.conditions) xml.push(`          <ConditionsString>${esc(e.conditions)}</ConditionsString>`);
      if (e.script) xml.push(`          <UserScript>${esc(e.script)}</UserScript>`);
      const out = links.get(e.id) ?? [];
      if (out.length) {
        xml.push("          <Links>");
        for (const l of out) {
          xml.push(
            `            <Link OriginConversationID="${l.originConv}" OriginDialogEntryID="${l.originId}" DestinationConversationID="${l.destConv}" DestinationDialogEntryID="${l.destId}" IsConnector="${l.isConnector}" Priority="${l.priority}" IsDefault="true" />`
          );
        }
        xml.push("          </Links>");
      }
      xml.push("        </DialogEntry>");
    }
    xml.push("      </DialogEntries>");
    xml.push("    </Conversation>");
  }
  xml.push("  </Conversations>");
  xml.push("</ChatMapperProject>");
  return { content: xml.join("\n"), warnings };
}
