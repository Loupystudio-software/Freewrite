/**
 * Lua functions offered by the point-and-click wizard. Each entry says how
 * to fill its parameters and what it returns, like DS4U's Custom Lua Function
 * Info assets. Built-ins match the DS4U / Chat Mapper functions the simulator
 * implements.
 */

export type LuaParamType =
  | "string"
  | "number"
  | "boolean"
  /** An Actor["Name"] table reference. */
  | "actor"
  /** An Actor[], Item[] or Location[] table reference. */
  | "asset"
  /** A quest title, passed as a string. */
  | "quest"
  /** A dialogue entry id in the current conversation. */
  | "entry"
  /** An actor name, passed as a string. */
  | "actorName";

export interface LuaFunctionParam {
  name: string;
  type: LuaParamType;
}

export interface LuaFunctionInfo {
  name: string;
  /** Submenu in the wizard's function picker. */
  group: string;
  description: string;
  params: LuaFunctionParam[];
  /** Set for functions usable in conditions. */
  returns?: "boolean" | "number" | "string";
  /** Set for functions usable as script actions. */
  action?: boolean;
  /**
   * Lua body the simulator runs in place of the game's function; parameters
   * are in scope under their Lua names (luaParamName).
   */
  simulator?: string;
}

export const BUILTIN_LUA_FUNCTIONS: LuaFunctionInfo[] = [
  // Relationships & status (Chat Mapper)
  {
    name: "GetRelationship",
    group: "Relationships",
    description: "Relationship value between two actors (0 if never set).",
    params: [
      { name: "Actor", type: "actor" },
      { name: "Toward", type: "actor" },
      { name: "Type", type: "string" },
    ],
    returns: "number",
  },
  {
    name: "SetRelationship",
    group: "Relationships",
    description: "Sets the relationship value between two actors.",
    params: [
      { name: "Actor", type: "actor" },
      { name: "Toward", type: "actor" },
      { name: "Type", type: "string" },
      { name: "Value", type: "number" },
    ],
    action: true,
  },
  {
    name: "IncRelationship",
    group: "Relationships",
    description: "Raises the relationship value between two actors.",
    params: [
      { name: "Actor", type: "actor" },
      { name: "Toward", type: "actor" },
      { name: "Type", type: "string" },
      { name: "Amount", type: "number" },
    ],
    action: true,
  },
  {
    name: "DecRelationship",
    group: "Relationships",
    description: "Lowers the relationship value between two actors.",
    params: [
      { name: "Actor", type: "actor" },
      { name: "Toward", type: "actor" },
      { name: "Type", type: "string" },
      { name: "Amount", type: "number" },
    ],
    action: true,
  },
  {
    name: "GetStatus",
    group: "Relationships",
    description: "Status text between two assets (empty if never set).",
    params: [
      { name: "Asset", type: "asset" },
      { name: "Toward", type: "asset" },
    ],
    returns: "string",
  },
  {
    name: "SetStatus",
    group: "Relationships",
    description: "Sets the status text between two assets.",
    params: [
      { name: "Asset", type: "asset" },
      { name: "Toward", type: "asset" },
      { name: "Status", type: "string" },
    ],
    action: true,
  },

  // Dialogue entries
  {
    name: "GetEntryBool",
    group: "Entries",
    description: "Reads a Boolean field of an entry in this conversation.",
    params: [
      { name: "Entry", type: "entry" },
      { name: "Field", type: "string" },
    ],
    returns: "boolean",
  },
  {
    name: "GetEntryNumber",
    group: "Entries",
    description: "Reads a number field of an entry in this conversation.",
    params: [
      { name: "Entry", type: "entry" },
      { name: "Field", type: "string" },
    ],
    returns: "number",
  },
  {
    name: "GetEntryText",
    group: "Entries",
    description: "Reads a text field of an entry in this conversation.",
    params: [
      { name: "Entry", type: "entry" },
      { name: "Field", type: "string" },
    ],
    returns: "string",
  },
  {
    name: "RandomizeNextEntry",
    group: "Entries",
    description: "Picks the next NPC line at random among the valid links.",
    params: [],
    action: true,
  },
  {
    name: "RandomizeNextEntryNoDuplicate",
    group: "Entries",
    description: "Like RandomizeNextEntry, without repeating the last pick.",
    params: [],
    action: true,
  },

  // Actors
  {
    name: "ChangeActorName",
    group: "Actors",
    description: "Changes the name an actor is shown with.",
    params: [
      { name: "Actor", type: "actorName" },
      { name: "New name", type: "string" },
    ],
    action: true,
  },

  // UI
  {
    name: "HideAlert",
    group: "UI",
    description: "Hides the alert message being shown.",
    params: [],
    action: true,
  },
  {
    name: "UpdateTracker",
    group: "UI",
    description: "Refreshes the quest tracker HUD in the game (no effect in the simulator).",
    params: [],
    action: true,
  },
];

export function findLuaFunction(name: string, extra: LuaFunctionInfo[] = []): LuaFunctionInfo | undefined {
  return extra.find((f) => f.name === name) ?? BUILTIN_LUA_FUNCTIONS.find((f) => f.name === name);
}
