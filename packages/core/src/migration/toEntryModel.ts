import { v5 as uuidv5 } from "uuid";

/**
 * Ids the migration creates are derived from existing ids, so every client
 * migrating the same shared project gets the same result.
 */
const MIGRATION_NAMESPACE = "6f1f3d4e-5a0b-4c8e-9d2a-7b3c1e0f9a42";
const derivedId = (...parts: string[]) => uuidv5(parts.join(":"), MIGRATION_NAMESPACE);
import type { LegacyProject as Project } from "../models/project.js";
import { LegacyProjectSchema as ProjectSchema } from "../models/project.js";
import type { LegacyConversation as Conversation } from "../models/conversation.js";
import type { AnyDialogueNode } from "../models/node.js";
import type { Connection } from "../models/connection.js";
import {
  ENTRY_SCHEMA_VERSION,
  EntryProjectSchema,
  type Entry,
  type EntryConversation,
  type EntryProject,
  type Link,
  type LinkPriority,
  type Note,
} from "../models/entry.js";
import {
  appendConditionLua,
  appendScriptLua,
  generateConditionLua,
  generateScriptLua,
  luaIndex,
  luaLiteral,
  luaString,
  type LuaAction,
  type LuaCompareOp,
  type LuaCondition,
  type LuaLiteral,
} from "../lua/wizard.js";

/**
 * Migration from schema 1.0.0 (typed nodes, link conditions) to 2.0.0 (DS4U
 * entries). Pure: the input project is not modified.
 *
 *   dialogue            -> entry
 *   player_response     -> entry spoken by a player actor (responseText -> dialogueText)
 *   start (the one in use) -> START entry, ID 0
 *   other start nodes   -> unlinked group entries (they were never reached)
 *   condition           -> group entry; its expression goes on the first link's
 *                          destination (Normal), the second link gets BelowNormal
 *   action              -> entry with empty text, Sequence Continue(), Lua script
 *   end                 -> removed with its incoming links
 *   comment             -> note (never exported)
 *   link condition      -> destination entry's Conditions when it has a single
 *                          incoming link, else a group entry inserted on the link
 *   integer priority    -> Low..High by rank among the source's links
 *   conditions[]/actions[] -> Lua
 */

export interface EntryMigrationResult {
  project: EntryProject;
  warnings: string[];
}

const SPACING_X = 130;

export function migrateProjectToEntryModel(source: Project): EntryMigrationResult {
  const warnings: string[] = [];
  const conversations = source.conversations.map((conv) =>
    migrateConversation(conv, source, (msg) => warnings.push(`"${conv.title}": ${msg}`))
  );
  const { conversations: _old, schemaVersion: _v, ...rest } = source;
  const project = EntryProjectSchema.parse({
    ...rest,
    schemaVersion: ENTRY_SCHEMA_VERSION,
    conversations,
  });
  return { project, warnings };
}

/**
 * Reads a project file of either schema and returns it in the entry model,
 * migrating 1.0.0 files on the way.
 */
export function deserializeEntryProject(raw: string): EntryMigrationResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (e) {
    throw new Error(`Failed to parse project file: ${(e as Error).message}`);
  }
  if (typeof parsed !== "object" || parsed === null || (parsed as any).format !== "freewrite") {
    throw new Error('Not a Freewrite project (expected "format": "freewrite").');
  }
  const version = String((parsed as any).schemaVersion);
  if (version === ENTRY_SCHEMA_VERSION) {
    const r = EntryProjectSchema.safeParse(parsed);
    if (!r.success) throw new Error(formatIssues(r.error.issues));
    return { project: r.data, warnings: [] };
  }
  const warnings: string[] = [];
  if (version !== "1.0.0") warnings.push(`Unknown schema version "${version}", read as 1.0.0.`);
  const r = ProjectSchema.safeParse({ ...(parsed as object), schemaVersion: "1.0.0" });
  if (!r.success) throw new Error(formatIssues(r.error.issues));
  const migrated = migrateProjectToEntryModel(r.data);
  return { project: migrated.project, warnings: [...warnings, ...migrated.warnings] };
}

function formatIssues(issues: { path: (string | number)[]; message: string }[]): string {
  return "Project validation failed:\n" + issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("\n");
}

// ---------------------------------------------------------------------------
// Conversations

function migrateConversation(conv: Conversation, project: Project, warn: (msg: string) => void): EntryConversation {
  const actors = project.actors;
  const isPlayer = (id: string | null | undefined) => !!id && !!actors.find((a) => a.id === id)?.isPlayer;
  const playerFallback =
    (isPlayer(conv.actorId) && conv.actorId) ||
    (isPlayer(conv.conversantId) && conv.conversantId) ||
    actors.find((a) => a.isPlayer)?.id ||
    null;
  const npcFallback =
    (conv.actorId && !isPlayer(conv.actorId) && conv.actorId) ||
    (conv.conversantId && !isPlayer(conv.conversantId) && conv.conversantId) ||
    null;

  const nodeById = new Map(conv.nodes.map((n) => [n.id, n] as const));
  const startNode =
    conv.nodes.find((n) => n.id === conv.startNodeId && n.type === "start") ?? conv.nodes.find((n) => n.type === "start");

  const entries: Entry[] = [];
  const notes: Note[] = [];
  const entryById = new Map<string, Entry>();
  const addEntry = (e: Entry) => {
    entries.push(e);
    entryById.set(e.id, e);
  };

  const dropped = { end: 0 };
  for (const node of conv.nodes) {
    const base = {
      id: node.id,
      externalId: node.externalId ?? null,
      position: { ...node.position },
      metadata: { ...node.metadata },
    };
    switch (node.type) {
      case "start": {
        const meta = node.metadata as Record<string, unknown>;
        const str = (k: string) => (typeof meta[k] === "string" ? (meta[k] as string) : "");
        const { conditions: _c, script: _s, sequence: _q, ...metadata } = meta;
        const label = node.label.trim();
        const description = label && !/^(start|conversation start)$/i.test(label) ? label : "";
        if (node === startNode) {
          addEntry(makeEntry({ ...base, metadata, externalId: 0, kind: "start", conditions: str("conditions"), script: str("script"), sequence: str("sequence"), description }));
        } else {
          addEntry(makeEntry({ ...base, metadata, kind: "group", description: description || "Former Start node" }));
          warn("an extra Start node became an unlinked group entry.");
        }
        break;
      }
      case "dialogue": {
        let actorId = node.speakerId;
        // An empty speaker falls back to the conversation's actor in DS4U;
        // keep NPC lines NPC when that actor is the player.
        if (!actorId && isPlayer(conv.actorId) && npcFallback) actorId = npcFallback;
        addEntry(
          makeEntry({
            ...base,
            actorId,
            conversantId: node.conversantId,
            menuText: node.menuText,
            dialogueText: node.dialogueText,
            sequence: node.sequence,
            conditions: appendConditionLua(node.conditionsString, legacyConditionsLua(node.conditions, project)),
            script: appendScriptLua(node.script, legacyActionsLua(node.actions, project)),
            falseConditionAction: node.falseConditionAction,
            locationId: node.locationId,
            fields: node.fields,
          })
        );
        break;
      }
      case "player_response": {
        let actorId = node.speakerId;
        if (!actorId || !isPlayer(actorId)) {
          if (actorId && !isPlayer(actorId)) {
            warn(`player response "${preview(node.responseText || node.menuText)}" is spoken by a non-player actor; it will now play as an NPC line unless that actor is marked as the player.`);
          } else if (playerFallback) {
            actorId = playerFallback;
          } else {
            warn(`player response "${preview(node.responseText || node.menuText)}" has no speaker and the project has no player actor.`);
          }
        }
        addEntry(
          makeEntry({
            ...base,
            actorId,
            conversantId: node.conversantId,
            menuText: node.menuText,
            dialogueText: node.responseText,
            sequence: node.sequence,
            conditions: appendConditionLua(node.conditionsString, legacyConditionsLua(node.conditions, project)),
            script: appendScriptLua(node.script, legacyActionsLua(node.actions, project)),
            falseConditionAction: node.falseConditionAction,
            locationId: node.locationId,
            fields: node.fields,
          })
        );
        break;
      }
      case "condition":
        addEntry(makeEntry({ ...base, kind: "group" }));
        break;
      case "action": {
        const script = actionNodeLua(node.actionType, node.parameters, project);
        if (!script.mapped) {
          warn(`action "${node.actionType || "(empty)"}" has no Lua equivalent; kept as a comment in the entry's script.`);
        }
        addEntry(makeEntry({ ...base, sequence: "Continue()", script: script.code, description: node.actionType }));
        break;
      }
      case "end":
        dropped.end++;
        break;
      case "comment":
        notes.push({ id: node.id, position: { ...node.position }, text: node.text, color: null });
        break;
    }
  }
  if (dropped.end > 0) warn(`${dropped.end} End node(s) removed; the conversation now ends where no link is valid.`);

  // START entry when the conversation had none.
  let start = entries.find((e) => e.kind === "start");
  if (!start) {
    const xs = conv.nodes.map((n) => n.position.x);
    const ys = conv.nodes.map((n) => n.position.y);
    start = makeEntry({
      id: derivedId(conv.id, "start"),
      kind: "start",
      externalId: 0,
      position: { x: xs.length ? Math.min(...xs) - 260 : 0, y: ys.length ? Math.min(...ys) : 0 },
    });
    entries.unshift(start);
    entryById.set(start.id, start);
  }

  // External ids: 0 belongs to START, and no id may repeat.
  const seen = new Set<number>();
  for (const e of entries) {
    if (e.kind === "start") continue;
    if (typeof e.externalId === "number" && (e.externalId === 0 || seen.has(e.externalId))) e.externalId = null;
    if (typeof e.externalId === "number") seen.add(e.externalId);
  }

  // ---- links
  interface Pending {
    link: Link;
    condition: string;
  }
  const pending: Pending[] = [];
  let droppedLinks = 0;

  const bySource = new Map<string, Connection[]>();
  for (const c of conv.connections) {
    const list = bySource.get(c.sourceNodeId) ?? [];
    list.push(c);
    bySource.set(c.sourceNodeId, list);
  }

  for (const [sourceId, conns] of bySource) {
    const sourceNode = nodeById.get(sourceId);
    const valid = conns.filter((c) => entryById.has(c.sourceNodeId) && entryById.has(c.targetNodeId));
    droppedLinks += conns.length - valid.length;
    if (valid.length === 0) continue;

    if (sourceNode?.type === "condition") {
      const expression = legacyExpressionLua(sourceNode.expression, project);
      valid.forEach((c, i) => {
        const priority: LinkPriority = i === 0 ? "Normal" : i === 1 ? "BelowNormal" : "Low";
        if (i >= 2) warn("a Condition node had more than two links; the extra ones were never followed and now have Low priority.");
        pending.push({
          link: makeLink(c, priority),
          condition: appendConditionLua(linkConditionLua(c, project), i === 0 ? expression : ""),
        });
      });
      continue;
    }

    // The old simulator tried links by descending priority and showed every
    // valid player response at once. DS4U only uses the highest level with a
    // valid entry, so responses keep one level and the order carries the rest.
    const sorted = [...valid].sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0));
    const toResponse = sorted.map((c) => nodeById.get(c.targetNodeId)?.type === "player_response");
    let priorities: LinkPriority[];
    if (toResponse.some(Boolean)) {
      priorities = sorted.map(() => "Normal");
      if (!toResponse.every(Boolean)) {
        warn("a node links to both player responses and NPC lines; DS4U plays the NPC line first, where Freewrite used to show the responses.");
      }
    } else {
      priorities = rankPriorities(sorted.map((c) => c.priority ?? 0), () =>
        warn("a node had links with more than two different positive (or negative) priorities; some ordering was merged.")
      );
    }
    sorted.forEach((c, i) => pending.push({ link: makeLink(c, priorities[i]), condition: linkConditionLua(c, project) }));
  }
  if (droppedLinks > 0) warn(`${droppedLinks} link(s) to removed nodes (End, notes) or missing nodes were dropped.`);

  // A former Start node chosen by id that was not a start node, or the old
  // simulator's fallback to the first node, becomes a link from START.
  if (!conv.nodes.some((n) => n.type === "start")) {
    const target = (conv.startNodeId && entryById.get(conv.startNodeId)) || entries.find((e) => e.kind !== "start");
    if (target && target !== start) {
      pending.push({ link: { id: derivedId(conv.id, "start-link"), sourceEntryId: start.id, destConversationId: null, destEntryId: target.id, priority: "Normal", metadata: {} }, condition: "" });
      warn("the conversation had no Start node; a START entry was added and linked to its first entry.");
    }
  }

  // Move link conditions onto entries.
  const incoming = new Map<string, number>();
  for (const p of pending) incoming.set(p.link.destEntryId, (incoming.get(p.link.destEntryId) ?? 0) + 1);

  const links: Link[] = [];
  for (const p of pending) {
    const cond = p.condition.trim();
    const dest = entryById.get(p.link.destEntryId)!;
    if (!cond) {
      links.push(p.link);
    } else if (dest.kind !== "start" && incoming.get(dest.id) === 1) {
      dest.conditions = appendConditionLua(dest.conditions, cond);
      links.push(p.link);
    } else {
      const src = entryById.get(p.link.sourceEntryId)!;
      const group = makeEntry({
        id: derivedId(p.link.id, "group"),
        kind: "group",
        conditions: cond,
        position: {
          x: Math.round((src.position.x + dest.position.x) / 2),
          y: Math.round((src.position.y + dest.position.y) / 2) + SPACING_X / 2,
        },
        description: "Former link condition",
      });
      entries.push(group);
      entryById.set(group.id, group);
      links.push({ ...p.link, destEntryId: group.id });
      links.push({ id: derivedId(p.link.id, "group-link"), sourceEntryId: group.id, destConversationId: null, destEntryId: dest.id, priority: "Normal", metadata: {} });
    }
  }

  return {
    id: conv.id,
    externalId: conv.externalId ?? null,
    title: conv.title,
    description: conv.description,
    actorId: conv.actorId,
    conversantId: conv.conversantId,
    locationId: conv.locationId,
    entries,
    links,
    notes,
    fields: conv.fields,
    metadata: { ...conv.metadata },
  };
}

function makeEntry(partial: Partial<Entry> & Pick<Entry, "id" | "position">): Entry {
  return {
    externalId: null,
    kind: "entry",
    actorId: null,
    conversantId: null,
    menuText: "",
    dialogueText: "",
    sequence: "",
    conditions: "",
    script: "",
    falseConditionAction: "Block",
    description: "",
    fields: [],
    metadata: {},
    ...partial,
  };
}

function makeLink(c: Connection, priority: LinkPriority): Link {
  return {
    id: c.id,
    sourceEntryId: c.sourceNodeId,
    destConversationId: null,
    destEntryId: c.targetNodeId,
    priority,
    metadata: { ...c.metadata },
  };
}

function preview(text: string): string {
  const t = text.trim().replace(/\s+/g, " ");
  return t.length > 40 ? t.slice(0, 37) + "..." : t || "(empty)";
}

/**
 * Integer priorities (higher tried first) to DS4U levels, per source:
 * 0 -> Normal; positives -> High for the largest when there are two or more
 * distinct values, else AboveNormal; negatives mirror that with Low/BelowNormal.
 */
export function rankPriorities(values: number[], onMerged?: () => void): LinkPriority[] {
  const pos = [...new Set(values.filter((v) => v > 0))].sort((a, b) => b - a);
  const neg = [...new Set(values.filter((v) => v < 0))].sort((a, b) => a - b);
  if (pos.length > 2 || neg.length > 2) onMerged?.();
  return values.map((v) => {
    if (v === 0) return "Normal";
    if (v > 0) return pos.length >= 2 && v === pos[0] ? "High" : "AboveNormal";
    return neg.length >= 2 && v === neg[0] ? "Low" : "BelowNormal";
  });
}

// ---------------------------------------------------------------------------
// Legacy conditions and actions to Lua

function linkConditionLua(c: Connection, project: Project): string {
  return appendConditionLua(c.conditionsString ?? "", legacyConditionsLua(c.conditions, project));
}

function variableName(project: Project, key: string | undefined): string | null {
  if (!key) return null;
  const v = project.variables.find((x) => x.id === key || x.name === key);
  return v ? v.name : null;
}

const LEGACY_OPS: Record<string, LuaCompareOp> = {
  equals: "==",
  notEquals: "~=",
  greaterThan: ">",
  lessThan: "<",
  greaterThanOrEqual: ">=",
  lessThanOrEqual: "<=",
};

/** Structured ConditionRule[] (never editable in the UI) to Lua. */
export function legacyConditionsLua(conditions: unknown[], project: Project): string {
  const rows: LuaCondition[] = [];
  for (const c of conditions ?? []) {
    if (typeof c === "string") {
      const lua = legacyExpressionLua(c, project);
      if (lua) rows.push({ kind: "lua", code: lua });
      continue;
    }
    if (!c || typeof c !== "object") continue;
    const r = c as { variableName?: string; variableId?: string; operator?: string; value?: unknown };
    const name = variableName(project, r.variableName || r.variableId) ?? r.variableName ?? r.variableId;
    const op = r.operator ? LEGACY_OPS[r.operator] : undefined;
    if (!name || !op || !isLiteral(r.value)) continue;
    rows.push({ kind: "variable", name, op, value: r.value });
  }
  return generateConditionLua(rows, "all");
}

/** Structured ActionRule[] to Lua. */
export function legacyActionsLua(actions: unknown[], project: Project): string {
  const rows: LuaAction[] = [];
  for (const a of actions ?? []) {
    if (!a || typeof a !== "object") continue;
    const r = a as { variableName?: string; variableId?: string; value?: unknown; parameters?: Record<string, unknown> };
    const params = r.parameters ?? {};
    const key = r.variableName || r.variableId || (typeof params.variable === "string" ? params.variable : undefined);
    const value = r.value !== undefined ? r.value : params.value;
    const name = variableName(project, key) ?? key;
    if (!name || !isLiteral(value)) continue;
    rows.push({ kind: "setVariable", name, op: "=", value });
  }
  return generateScriptLua(rows);
}

function isLiteral(v: unknown): v is LuaLiteral {
  return typeof v === "boolean" || typeof v === "number" || typeof v === "string";
}

/**
 * Condition node expressions were run as Lua first, then by a small JS-style
 * parser (`Gold >= 10`, `HasKey`, `Name != "x"`) that read project variables
 * by name. Expressions naming a project variable become DS4U Lua.
 */
export function legacyExpressionLua(expression: string, project: Project): string {
  const expr = expression.trim();
  if (!expr || expr === "true") return "";
  const varLua = (name: string) => `Variable[${luaString(luaIndex(name))}]`;

  const bare = variableName(project, expr);
  if (bare) return `${varLua(bare)} == true`;

  const m = expr.match(/^([A-Za-z_][\w ]*?)\s*(==|!=|~=|>=|<=|>|<)\s*(.+)$/);
  if (m) {
    const left = variableName(project, m[1].trim());
    if (left) {
      const op = m[2] === "!=" ? "~=" : m[2];
      const raw = m[3].trim();
      let right: string;
      if (raw === "true" || raw === "false" || /^-?\d+(\.\d+)?$/.test(raw)) right = raw;
      else if (/^(".*"|'.*')$/.test(raw)) right = luaLiteral(raw.slice(1, -1));
      else {
        const other = variableName(project, raw);
        right = other ? varLua(other) : luaLiteral(raw);
      }
      return `${varLua(left)} ${op} ${right}`;
    }
  }
  return expr.replace(/!=/g, "~=").replace(/&&/g, " and ").replace(/\|\|/g, " or ");
}

/**
 * Action nodes set parameters.variable to parameters.value in the old
 * simulator, and were exported as `actionType()`. Calls to functions the
 * project knows (custom functions) are kept; anything else becomes a comment.
 */
export function actionNodeLua(
  actionType: string,
  parameters: Record<string, unknown>,
  project: Project
): { code: string; mapped: boolean } {
  const lines: string[] = [];
  let mapped = false;
  const variable = typeof parameters.variable === "string" ? parameters.variable : undefined;
  if (variable && isLiteral(parameters.value)) {
    const name = variableName(project, variable) ?? variable;
    lines.push(generateScriptLua([{ kind: "setVariable", name, op: "=", value: parameters.value }]));
    mapped = true;
  }
  const name = actionType.trim();
  const custom = project.lua?.customFunctions?.find((f) => f.name === name);
  if (custom) {
    const args = custom.params.map((p, i) => {
      const v = parameters[p.name] ?? parameters[String(i)];
      return isLiteral(v) ? luaLiteral(v) : "nil";
    });
    lines.push(`${name}(${args.join(", ")});`);
    mapped = true;
  } else if (name && !mapped) {
    const extra = Object.keys(parameters).length ? " " + JSON.stringify(parameters) : "";
    lines.push(`-- Freewrite action: ${name}${extra}`.replace(/\n/g, " "));
  }
  return { code: lines.filter(Boolean).join("\n"), mapped: mapped || !name };
}
