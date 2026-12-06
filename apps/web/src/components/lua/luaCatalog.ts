import { useMemo } from "react";
import {
  BUILTIN_LUA_FUNCTIONS,
  luaIndex,
  projectLuaFunctions,
  type CustomField,
  type LuaFunctionInfo,
  type LuaLiteral,
} from "@freewrite/core";
import { useProjectStore } from "../../stores/projectStore";
import { useConversationStore } from "../../stores/conversationStore";
import type { NameOption } from "./NamePicker";

export type LuaValueType = "boolean" | "number" | "string";

export interface FieldInfo {
  name: string;
  type: LuaValueType;
}

export interface EntityInfo extends NameOption {
  fields: FieldInfo[];
}

export interface EntryInfo extends NameOption {
  /** Dialog[] key: the imported DS4U id when there is one, else the node id. */
  key: number | string;
}

export interface LuaCatalog {
  variables: (NameOption & { type: LuaValueType })[];
  quests: NameOption[];
  actors: EntityInfo[];
  items: EntityInfo[];
  locations: EntityInfo[];
  /** Dialogue entries of the open conversation. */
  entries: EntryInfo[];
  functions: LuaFunctionInfo[];
}

const LOCATION_FIELDS: FieldInfo[] = [
  { name: "Name", type: "string" },
  { name: "Description", type: "string" },
];

const ACTOR_FIELDS: FieldInfo[] = [
  { name: "Name", type: "string" },
  { name: "IsPlayer", type: "boolean" },
  { name: "Description", type: "string" },
];

const ITEM_FIELDS: FieldInfo[] = [
  { name: "Name", type: "string" },
  { name: "Description", type: "string" },
];

function customFields(fields: CustomField[] | undefined): FieldInfo[] {
  return (fields ?? [])
    .filter((f) => f.title)
    .map((f) => ({
      name: luaIndex(f.title),
      type: f.type === "Number" ? "number" : f.type === "Boolean" ? "boolean" : "string",
    }));
}

function mergeFields(base: FieldInfo[], extra: FieldInfo[]): FieldInfo[] {
  const out = [...base];
  for (const f of extra) if (!out.some((o) => o.name === f.name)) out.push(f);
  return out;
}

/** Project data offered by the wizard dropdowns. */
export function useLuaCatalog(): LuaCatalog {
  const project = useProjectStore((s) => s.project);
  const activeConversationId = useConversationStore((s) => s.activeConversationId);
  const conversation = project?.conversations.find((c) => c.id === activeConversationId);
  return useMemo(() => {
    const variables = (project?.variables ?? []).map((v) => ({
      value: luaIndex(v.name),
      label: v.name,
      type: v.type as LuaValueType,
    }));
    // DS4U reserves these; the simulator sets them per conversation.
    for (const name of ["Actor", "Conversant"]) {
      if (!variables.some((v) => v.value === name)) {
        variables.push({ value: name, label: `Conversation.${name}`, type: "string" });
      }
    }
    const items = project?.items ?? [];
    return {
      variables,
      quests: items.filter((i) => !i.isItem).map((i) => ({ value: i.name, label: i.name })),
      actors: (project?.actors ?? []).map((a) => ({
        value: luaIndex(a.name),
        label: a.name,
        fields: mergeFields(ACTOR_FIELDS, customFields(a.fields)),
      })),
      items: items
        .filter((i) => i.isItem)
        .map((i) => ({ value: luaIndex(i.name), label: i.name, fields: mergeFields(ITEM_FIELDS, customFields(i.fields)) })),
      locations: (project?.locations ?? []).map((l) => ({
        value: luaIndex(l.name),
        label: l.name,
        fields: mergeFields(LOCATION_FIELDS, customFields(l.fields)),
      })),
      entries: (conversation?.nodes ?? [])
        .filter((n) => n.type === "dialogue" || n.type === "player_response")
        .map((n) => {
          const key = n.externalId ?? n.id;
          const text =
            (n.type === "dialogue" ? n.dialogueText : n.type === "player_response" ? n.responseText || n.menuText : "") ||
            "(empty)";
          const short = text.length > 40 ? text.slice(0, 40) + "…" : text;
          return {
            key,
            value: String(key),
            label: typeof key === "number" ? `#${key} ${short}` : short,
          };
        }),
      functions: [...BUILTIN_LUA_FUNCTIONS, ...projectLuaFunctions(project?.lua)],
    };
  }, [project?.variables, project?.items, project?.actors, project?.locations, project?.lua, conversation?.nodes]);
}

/** Keeps a value the project no longer defines selectable instead of hiding it. */
export function withCurrent<T extends NameOption>(options: T[], value: string): NameOption[] {
  if (!value || options.some((o) => o.value === value)) return options;
  return [...options, { value, label: value }];
}

export function literalType(value: LuaLiteral): LuaValueType {
  return typeof value === "boolean" ? "boolean" : typeof value === "number" ? "number" : "string";
}

export function defaultFor(type: LuaValueType): LuaLiteral {
  return type === "boolean" ? true : type === "number" ? 0 : "";
}

export function coerce(value: LuaLiteral, type: LuaValueType): LuaLiteral {
  if (literalType(value) === type) return value;
  if (type === "boolean") return value === "true" || value === 1 || value === true;
  if (type === "number") return Number(value) || 0;
  return String(value);
}
