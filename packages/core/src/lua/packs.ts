import type { LuaFunctionInfo } from "./functions.js";
import type { CustomLuaFunction } from "../models/luaSettings.js";

/**
 * Third-party Lua packs: functions that DS4U integrations register in the
 * game. Turning a pack on in a project lists its functions in the
 * point-and-click editor and gives the simulator stand-ins for them, which
 * keep simple state (health, item counts…) so conversations can be tested.
 * Signatures follow the DS4U manual's integration pages.
 */
export interface LuaPack {
  id: string;
  name: string;
  description: string;
  docsUrl: string;
  functions: LuaFunctionInfo[];
}

const INVECTOR: LuaPack = {
  id: "invector",
  name: "Invector Third Person Controller",
  description: "Player health and Invector inventory (needs USE_INVECTOR_INVENTORY for items in the game).",
  docsUrl: "https://www.pixelcrushers.com/dialogue_system/manual2x/html/invector.html",
  functions: [
    {
      name: "vGetHealth",
      group: "Invector",
      description: "The player's current health.",
      params: [],
      returns: "number",
      simulator: "return __fw_ext.invector.health",
    },
    {
      name: "vGetMaxHealth",
      group: "Invector",
      description: "The player's max health.",
      params: [],
      returns: "number",
      simulator: "return __fw_ext.invector.maxHealth",
    },
    {
      name: "vAddHealth",
      group: "Invector",
      description: "Increases the player's current health.",
      params: [{ name: "Amount", type: "number" }],
      action: true,
      simulator:
        "local s = __fw_ext.invector; s.health = math.min(s.maxHealth, s.health + (tonumber(Amount) or 0))",
    },
    {
      name: "vAddMaxHealth",
      group: "Invector",
      description: "Increases the player's max health.",
      params: [{ name: "Amount", type: "number" }],
      action: true,
      simulator: "local s = __fw_ext.invector; s.maxHealth = s.maxHealth + (tonumber(Amount) or 0)",
    },
    {
      name: "vAddItemByID",
      group: "Invector",
      description: "Gives items to the player.",
      params: [
        { name: "Item ID", type: "number" },
        { name: "Amount", type: "number" },
        { name: "Auto equip", type: "boolean" },
      ],
      action: true,
      simulator:
        "local items = __fw_ext.invector.items; items[Item_ID] = (items[Item_ID] or 0) + (tonumber(Amount) or 0)",
    },
    {
      name: "vRemoveItemByID",
      group: "Invector",
      description: "Removes items from the player.",
      params: [
        { name: "Item ID", type: "number" },
        { name: "Amount", type: "number" },
      ],
      action: true,
      simulator:
        "local items = __fw_ext.invector.items; items[Item_ID] = math.max(0, (items[Item_ID] or 0) - (tonumber(Amount) or 0))",
    },
    {
      name: "vGetItemCount",
      group: "Invector",
      description: "How many of an item the player has.",
      params: [{ name: "Item ID", type: "number" }],
      returns: "number",
      simulator: "return __fw_ext.invector.items[Item_ID] or 0",
    },
  ],
};

const OPSIVE_UCC: LuaPack = {
  id: "opsive-ucc",
  name: "Opsive Character Controllers",
  description: "Attributes and inventory of Opsive Ultimate Character Controller characters.",
  docsUrl: "https://www.pixelcrushers.com/dialogue_system/manual2x/html/ucc.html",
  functions: [
    {
      name: "uccGetAttribute",
      group: "Opsive",
      description: "An attribute value of a character.",
      params: [
        { name: "Character", type: "actorName" },
        { name: "Attribute", type: "string" },
      ],
      returns: "number",
      simulator: "return __fw_ext.ucc.attr(Character)[Attribute] or 0",
    },
    {
      name: "uccSetAttribute",
      group: "Opsive",
      description: "Sets an attribute value on a character.",
      params: [
        { name: "Character", type: "actorName" },
        { name: "Attribute", type: "string" },
        { name: "Value", type: "number" },
      ],
      action: true,
      simulator: "__fw_ext.ucc.attr(Character)[Attribute] = tonumber(Value) or 0",
    },
    {
      name: "uccGetItemCount",
      group: "Opsive",
      description: "How many of an item or ammo a character holds.",
      params: [
        { name: "Character", type: "actorName" },
        { name: "Item", type: "string" },
      ],
      returns: "number",
      simulator: "return __fw_ext.ucc.inv(Character)[Item] or 0",
    },
    {
      name: "uccAddItem",
      group: "Opsive",
      description: "Adds items or ammo to a character's inventory.",
      params: [
        { name: "Character", type: "actorName" },
        { name: "Item", type: "string" },
        { name: "Amount", type: "number" },
      ],
      action: true,
      simulator: "local inv = __fw_ext.ucc.inv(Character); inv[Item] = (inv[Item] or 0) + (tonumber(Amount) or 0)",
    },
    {
      name: "uccRemoveItem",
      group: "Opsive",
      description: "Removes items from a character's inventory (not ammo).",
      params: [
        { name: "Character", type: "actorName" },
        { name: "Item", type: "string" },
        { name: "Amount", type: "number" },
      ],
      action: true,
      simulator: "local inv = __fw_ext.ucc.inv(Character); inv[Item] = math.max(0, (inv[Item] or 0) - (tonumber(Amount) or 0))",
    },
    {
      name: "uccEquipItem",
      group: "Opsive",
      description: "Equips an item, adding it first if needed.",
      params: [
        { name: "Character", type: "actorName" },
        { name: "Item", type: "string" },
      ],
      action: true,
      simulator: "local inv = __fw_ext.ucc.inv(Character); inv[Item] = math.max(1, inv[Item] or 0)",
    },
    {
      name: "uccUnequipItem",
      group: "Opsive",
      description: "Unequips an item.",
      params: [
        { name: "Character", type: "actorName" },
        { name: "Item", type: "string" },
      ],
      action: true,
      simulator: "",
    },
    {
      name: "uccNotifyOnEquip",
      group: "Opsive",
      description: "Whether equipping through Lua notifies audio and other objects.",
      params: [{ name: "Notify", type: "boolean" }],
      action: true,
      simulator: "",
    },
  ],
};

const acVar = (kind: "Boolean" | "Integer" | "Float" | "Text", ret: "boolean" | "number" | "string"): LuaFunctionInfo[] => [
  {
    name: `acGet${kind}`,
    group: "Adventure Creator.Variables",
    description: `An Adventure Creator ${kind} variable.`,
    params: [{ name: "Variable", type: "string" }],
    returns: ret,
    simulator: `local v = __fw_ext.ac.vars[Variable]; if v == nil then return ${ret === "boolean" ? "false" : ret === "number" ? "0" : '""'} end; return v`,
  },
  {
    name: `acSet${kind}`,
    group: "Adventure Creator.Variables",
    description: `Sets an Adventure Creator ${kind} variable.`,
    params: [
      { name: "Variable", type: "string" },
      { name: "Value", type: ret },
    ],
    action: true,
    simulator: "__fw_ext.ac.vars[Variable] = Value",
  },
];

const ADVENTURE_CREATOR: LuaPack = {
  id: "adventure-creator",
  name: "Adventure Creator",
  description: "Adventure Creator variables, inventory and objectives.",
  docsUrl: "https://www.pixelcrushers.com/dialogue_system/manual2x/html/adventure_creator.html",
  functions: [
    ...acVar("Boolean", "boolean"),
    ...acVar("Integer", "number"),
    ...acVar("Float", "number"),
    ...acVar("Text", "string"),
    {
      name: "acGetItemCount",
      group: "Adventure Creator.Inventory",
      description: "How many of an item the player has.",
      params: [{ name: "Item", type: "string" }],
      returns: "number",
      simulator: "return __fw_ext.ac.items[Item] or 0",
    },
    {
      name: "acSetItemCount",
      group: "Adventure Creator.Inventory",
      description: "Sets how many of an item the player has.",
      params: [
        { name: "Item", type: "string" },
        { name: "Amount", type: "number" },
      ],
      action: true,
      simulator: "__fw_ext.ac.items[Item] = tonumber(Amount) or 0",
    },
    {
      name: "acIncItemCount",
      group: "Adventure Creator.Inventory",
      description: "Adds to how many of an item the player has.",
      params: [
        { name: "Item", type: "string" },
        { name: "Amount", type: "number" },
      ],
      action: true,
      simulator: "local i = __fw_ext.ac.items; i[Item] = (i[Item] or 0) + (tonumber(Amount) or 0)",
    },
    {
      name: "acGetObjectiveStateByTitle",
      group: "Adventure Creator.Objectives",
      description: 'An objective\'s state: "none", "active", "complete" or "fail".',
      params: [
        { name: "Objective", type: "string" },
        { name: "Player", type: "string" },
      ],
      returns: "string",
      simulator: 'return __fw_ext.ac.objectives[Objective] or "none"',
    },
    {
      name: "SyncACToLua",
      group: "Adventure Creator",
      description: "Copies Adventure Creator data into Lua (no effect in the simulator).",
      params: [],
      action: true,
      simulator: "",
    },
    {
      name: "SyncLuaToAC",
      group: "Adventure Creator",
      description: "Copies Lua data into Adventure Creator (no effect in the simulator).",
      params: [],
      action: true,
      simulator: "",
    },
  ],
};

export const LUA_PACKS: LuaPack[] = [INVECTOR, OPSIVE_UCC, ADVENTURE_CREATOR];

/** State the simulator's pack stand-ins read and write. */
export const LUA_PACK_SIMULATOR_STATE = `
__fw_ext = {
  invector = { health = 100, maxHealth = 100, items = {} },
  ucc = { attrs = {}, invs = {} },
  ac = { vars = {}, items = {}, objectives = {} },
}
function __fw_ext.ucc.attr(c)
  c = tostring(c)
  if not __fw_ext.ucc.attrs[c] then __fw_ext.ucc.attrs[c] = {} end
  return __fw_ext.ucc.attrs[c]
end
function __fw_ext.ucc.inv(c)
  c = tostring(c)
  if not __fw_ext.ucc.invs[c] then __fw_ext.ucc.invs[c] = {} end
  return __fw_ext.ucc.invs[c]
end
`;

/** Lua identifier for a parameter name: "Item ID" -> Item_ID. */
export function luaParamName(name: string, index: number): string {
  const id = name.trim().replace(/[^A-Za-z0-9_]/g, "_");
  if (!id) return `arg${index + 1}`;
  return /^[0-9]/.test(id) ? `_${id}` : id;
}

/** Turns a project's custom function into the shape the wizard uses. */
export function customFunctionInfo(fn: CustomLuaFunction): LuaFunctionInfo {
  return {
    name: fn.name,
    group: fn.group || "Custom",
    description: fn.description,
    params: fn.params.map((p, i) => ({ name: p.name || `Argument ${i + 1}`, type: p.type })),
    returns: fn.returns ?? undefined,
    action: fn.action,
    simulator: fn.simulator,
  };
}

/** Functions a project adds on top of the built-ins: enabled packs, then its own. */
export function projectLuaFunctions(settings?: { customFunctions?: CustomLuaFunction[]; enabledPacks?: string[] }): LuaFunctionInfo[] {
  const packs = LUA_PACKS.filter((p) => settings?.enabledPacks?.includes(p.id)).flatMap((p) => p.functions);
  const custom = (settings?.customFunctions ?? []).map(customFunctionInfo);
  return [...packs, ...custom];
}

/**
 * Lua that defines a stand-in for one function in the simulator. A function
 * the environment already defines is left alone, and one without simulator
 * code returns a neutral value for its return type.
 */
export function simulatorStub(f: LuaFunctionInfo): string {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(f.name)) return "";
  const params = f.params.map((p, i) => luaParamName(p.name, i)).join(", ");
  const fallback =
    f.returns === "boolean" ? "return false" : f.returns === "number" ? "return 0" : f.returns === "string" ? 'return ""' : "";
  const body = f.simulator?.trim() || fallback;
  return `if ${f.name} == nil then\n  ${f.name} = function(${params})\n    ${body}\n  end\nend`;
}
