import { lua, lauxlib, lualib, to_luastring, to_jsstring } from "fengari";
import type { Entry, EntryProject as Project } from "../models/entry.js";
import type { Actor } from "../models/actor.js";
import type { Item } from "../models/item.js";
import type { Location } from "../models/location.js";
import type { CustomField } from "../models/customField.js";
import { luaIndex } from "../lua/wizard.js";
import { LUA_PACK_SIMULATOR_STATE, projectLuaFunctions, simulatorStub } from "../lua/packs.js";

export interface LuaAlert {
  message: string;
  timestamp: string;
}

export interface LuaConditionResult {
  passed: boolean;
  error?: string;
}

export interface LuaScriptResult {
  success: boolean;
  error?: string;
  alerts: string[];
}

function fieldValue(f: CustomField): boolean | number | string {
  if (f.type === "Number") return Number(f.value) || 0;
  if (f.type === "Boolean") return f.value === "true" || f.value === "True";
  return f.value;
}

/** DS4U dialogue entry fields, readable with GetEntryText/Bool/Number. */
function entryFields(node: Entry): Record<string, boolean | number | string> {
  const out: Record<string, boolean | number | string> = {};
  const put = (title: string, value: boolean | number | string) => {
    out[title] = value;
    out[luaIndex(title)] = value;
  };
  put("Dialogue Text", node.dialogueText);
  put("Menu Text", node.menuText);
  put("Sequence", node.sequence);
  put("Conditions", node.conditions);
  put("Script", node.script);
  if (node.description) put("Description", node.description);
  for (const f of node.fields ?? []) put(f.title, fieldValue(f));
  return out;
}

/** How long one script or condition may run before it counts as an endless loop. */
const MAX_RUN_MS = 2000;
/** Lua instructions between two looks at the clock. */
const CLOCK_EVERY = 10_000;

export class DS4ULuaRuntime {
  private L: any;
  private alerts: string[] = [];
  private functionErrors: string[] = [];
  private deadline = 0;

  /**
   * Runs Lua code, with its result or error message left on the stack. Code
   * that doesn't end is stopped with an error: it runs on the page's only
   * thread, so an endless loop would freeze the app and lose unsaved work.
   */
  private run(code: string): number {
    this.deadline = Date.now() + MAX_RUN_MS;
    const stop = (L: any) => {
      if (Date.now() < this.deadline) return;
      // From here on every instruction fails, so a pcall() in the script can't keep the loop going.
      lua.lua_sethook(L, stop, lua.LUA_MASKCOUNT, 1);
      lauxlib.luaL_error(L, to_luastring(`stopped after ${MAX_RUN_MS / 1000} seconds (endless loop?)`));
    };
    lua.lua_sethook(this.L, stop, lua.LUA_MASKCOUNT, CLOCK_EVERY);
    const status = lauxlib.luaL_dostring(this.L, to_luastring(code));
    lua.lua_sethook(this.L, null, 0, 0);
    return status;
  }

  /** Custom or pack functions whose simulator code failed to load. */
  public getFunctionErrors(): string[] {
    return [...this.functionErrors];
  }

  constructor(project?: Project) {
    this.init(project);
  }

  /**
   * Initialize or reset the Lua state with DS4U globals.
   */
  public init(project?: Project): void {
    if (this.L) {
      lua.lua_close(this.L);
    }
    this.L = lauxlib.luaL_newstate();
    lualib.luaL_openlibs(this.L);
    this.alerts = [];

    // Register JS Alert handler
    // In fengari, we can provide global helper script to populate DS4U functions
    this.setupDS4UEnvironment(project);
  }

  private setupDS4UEnvironment(project?: Project): void {
    // 1. Initialize base tables
    const baseScript = `
      -- DS4U table index rule: spaces, hyphens, slashes, quotes and
      -- parentheses become underscores. Variable["Kiss/Kill"] and
      -- Variable["Kiss_Kill"] refer to the same value.
      function __fw_index(k)
        if type(k) ~= "string" then return k end
        return (string.gsub(k, "[%s%-/\\"'%(%)]", "_"))
      end
      Variable = setmetatable({}, {
        __index = function(t, k)
          local s = __fw_index(k)
          if s ~= k then return rawget(t, s) end
          return nil
        end,
        __newindex = function(t, k, v) rawset(t, __fw_index(k), v) end,
      })
      Actor = {}
      Item = {}
      Quest = {}
      Conversation = {}
      __fw_alerts = {}

      function ShowAlert(msg)
        table.insert(__fw_alerts, tostring(msg))
      end

      function GetVariable(varName)
        if Variable[varName] ~= nil then
          return Variable[varName]
        end
        return nil
      end

      function SetVariable(varName, val)
        Variable[varName] = val
      end

      function GetActorField(actorName, fieldName)
        if Actor[actorName] and Actor[actorName][fieldName] ~= nil then
          return Actor[actorName][fieldName]
        end
        return nil
      end

      function SetActorField(actorName, fieldName, val)
        if not Actor[actorName] then
          Actor[actorName] = {}
        end
        Actor[actorName][fieldName] = val
      end

      function GetQuestState(questName)
        if Item[questName] and Item[questName].State ~= nil then
          return Item[questName].State
        end
        if Quest[questName] and Quest[questName].State ~= nil then
          return Quest[questName].State
        end
        return "unassigned"
      end

      function SetQuestState(questName, state)
        if not Item[questName] then
          Item[questName] = { State = state }
        else
          Item[questName].State = state
        end
        Quest[questName] = Item[questName]
      end

      function CurrentQuestState(questName)
        local q = Item[questName] or Quest[questName] or Item[__fw_index(questName)]
        if q and q.State ~= nil then return q.State end
        return "unassigned"
      end

      function CurrentQuestEntryState(questName, entryIndex)
        local q = Item[questName] or Quest[questName] or Item[__fw_index(questName)]
        if q and q.Entries and q.Entries[entryIndex] then
          return q.Entries[entryIndex]
        end
        return "unassigned"
      end

      function GetQuestEntry(questName, entryIndex)
        local q = Item[questName] or Quest[questName]
        if q and q.Entries and q.Entries[entryIndex] then
          return q.Entries[entryIndex]
        end
        return ""
      end

      function SetQuestEntry(questName, entryIndex, state)
        local q = Item[questName] or Quest[questName]
        if not q then
          q = { Entries = {} }
          Item[questName] = q
          Quest[questName] = q
        end
        if not q.Entries then q.Entries = {} end
        q.Entries[entryIndex] = state
      end

      function SetQuestEntryState(questName, entryIndex, state)
        SetQuestEntry(questName, entryIndex, state)
      end

      -- DS4U: picks one element from a "|"-separated string (or a table).
      function RandomElement(list)
        if type(list) == "string" then
          local elements = {}
          for item in string.gmatch(list .. "|", "([^|]*)|") do
            table.insert(elements, item)
          end
          if #elements > 0 then
            return elements[math.random(#elements)]
          end
          return ""
        elseif type(list) == "table" then
          if #list > 0 then
            return list[math.random(#list)]
          end
        end
        return ""
      end

      -- DS4U built-ins -------------------------------------------------

      Location = {}
      Dialog = {}
      __fw_names = { Actor = {}, Item = {} }
      __fw_randomize = nil

      function Conditional(condition, value)
        if condition then return value end
        return ""
      end

      function HideAlert()
        __fw_alerts = {}
        rawset(Variable, "Alert", "")
      end

      function UpdateTracker() end
      function UpdateQuestIndicators(questName) end

      function ActorIDToName(id)
        return __fw_names.Actor[id] or __fw_names.Actor[tonumber(id) or id] or ""
      end
      function ItemIDToName(id)
        return __fw_names.Item[id] or __fw_names.Item[tonumber(id) or id] or ""
      end
      QuestIDToName = ItemIDToName

      function ChangeActorName(actorName, newDisplayName)
        local a = Actor[actorName] or Actor[__fw_index(actorName)]
        if not a then
          a = { Name = actorName }
          Actor[__fw_index(actorName)] = a
        end
        a.Display_Name = newDisplayName
      end

      function RandomizeNextEntry() __fw_randomize = "any" end
      function RandomizeNextEntryNoDuplicate() __fw_randomize = "noDuplicate" end

      -- Dialogue entry fields of the active conversation (Dialog[]).
      local function __fw_entry_field(entryID, fieldName)
        local e = Dialog[entryID] or Dialog[tonumber(entryID) or entryID]
        if not e or not e.Fields then return nil end
        local v = e.Fields[fieldName]
        if v == nil then v = e.Fields[__fw_index(fieldName)] end
        return v
      end
      function GetEntryText(entryID, fieldName)
        local v = __fw_entry_field(entryID, fieldName)
        if v == nil then return "" end
        return tostring(v)
      end
      function GetEntryBool(entryID, fieldName)
        local v = __fw_entry_field(entryID, fieldName)
        return v == true or v == "true" or v == "True"
      end
      function GetEntryNumber(entryID, fieldName)
        return tonumber(__fw_entry_field(entryID, fieldName)) or 0
      end

      -- Chat Mapper status and relationship functions. Assets are table
      -- entries such as Actor["Player"]; names work too.
      __fw_status = {}
      __fw_relationships = {}
      local function __fw_asset_key(asset)
        if type(asset) == "table" then return tostring(asset.Name or asset) end
        return tostring(asset)
      end
      function SetStatus(asset1, asset2, value)
        local k = __fw_asset_key(asset1) .. "|" .. __fw_asset_key(asset2)
        __fw_status[k] = value
      end
      function GetStatus(asset1, asset2)
        local k = __fw_asset_key(asset1) .. "|" .. __fw_asset_key(asset2)
        return __fw_status[k] or ""
      end
      local function __fw_rel_key(a1, a2, relType)
        return __fw_asset_key(a1) .. "|" .. __fw_asset_key(a2) .. "|" .. tostring(relType)
      end
      function SetRelationship(actor1, actor2, relType, value)
        __fw_relationships[__fw_rel_key(actor1, actor2, relType)] = tonumber(value) or 0
      end
      function GetRelationship(actor1, actor2, relType)
        return __fw_relationships[__fw_rel_key(actor1, actor2, relType)] or 0
      end
      function IncRelationship(actor1, actor2, relType, amount)
        SetRelationship(actor1, actor2, relType, GetRelationship(actor1, actor2, relType) + (tonumber(amount) or 0))
      end
      function DecRelationship(actor1, actor2, relType, amount)
        SetRelationship(actor1, actor2, relType, GetRelationship(actor1, actor2, relType) - (tonumber(amount) or 0))
      end
    `;

    this.runRawScript(baseScript);

    // 1b. Third-party packs and the project's custom functions.
    this.functionErrors = [];
    this.runRawScript(LUA_PACK_SIMULATOR_STATE);
    for (const fn of projectLuaFunctions(project?.lua)) {
      const stub = simulatorStub(fn);
      if (!stub) continue;
      const status = this.run(stub);
      if (status !== 0) {
        const err = to_jsstring(lua.lua_tostring(this.L, -1));
        lua.lua_pop(this.L, 1);
        this.functionErrors.push(`${fn.name}: ${err}`);
      }
    }

    // 2. Populate Variables
    if (project?.variables) {
      for (const v of project.variables) {
        this.setVariable(v.name, v.initialValue);
      }
    }

    // 3. Populate Actors
    if (project?.actors) {
      for (const a of project.actors) {
        this.setActor(a);
      }
    }

    // 4. Populate Items & Quests
    if (project?.items) {
      for (const it of project.items) {
        this.setItem(it);
      }
    }

    // 4b. Populate Locations
    for (const loc of project?.locations ?? []) {
      this.setLocation(loc);
    }

    // 5. Populate Conversations for SimStatus
    if (project?.conversations) {
      for (const conv of project.conversations) {
        const cId = conv.externalId ?? conv.id;
        const convInit = `
          if not Conversation[${JSON.stringify(cId)}] then
            Conversation[${JSON.stringify(cId)}] = { Dialog = {} }
          end
        `;
        this.runRawScript(convInit);

        for (const node of conv.entries) {
          const nId = node.externalId ?? node.id;
          const nodeInit = `
            Conversation[${JSON.stringify(cId)}].Dialog[${JSON.stringify(nId)}] = {
              SimStatus = "Untouched",
              Fields = ${this.jsObjectToLuaTable(entryFields(node))}
            }
          `;
          this.runRawScript(nodeInit);
        }
      }
    }
  }

  /**
   * Sets DS4U's participant variables: Actor/Conversant are the conversation's
   * participants, Speaker is the current entry's speaker. *Index variables
   * hold the participant's key in the Actor[] table.
   */
  public setConversationContext(
    actorName?: string | null,
    conversantName?: string | null,
    speakerName?: string | null
  ): void {
    const act = actorName || "";
    const conv = conversantName || "";
    const speaker = speakerName ?? act;
    this.runRawScript(`
      Variable["Actor"] = ${JSON.stringify(act)}
      Variable["Conversant"] = ${JSON.stringify(conv)}
      Variable["ActorIndex"] = ${JSON.stringify(luaIndex(act))}
      Variable["ConversantIndex"] = ${JSON.stringify(luaIndex(conv))}
      Variable["Speaker"] = ${JSON.stringify(speaker)}
    `);
  }

  /** Points DS4U's Dialog[] shortcut at the given conversation's entries. */
  public setActiveConversation(convId: number | string): void {
    this.runRawScript(`
      if not Conversation[${JSON.stringify(convId)}] then
        Conversation[${JSON.stringify(convId)}] = { Dialog = {} }
      end
      Dialog = Conversation[${JSON.stringify(convId)}].Dialog
    `);
  }

  /** Display name set by ChangeActorName(), if any. */
  public getActorDisplayName(actorName: string): string | undefined {
    return this.getActorField(actorName, "Display_Name");
  }

  /** A text field of an actor as scripts left it; undefined when empty or not text. */
  public getActorField(actorName: string, field: string): string | undefined {
    const res = this.runLua(
      `(Actor[${JSON.stringify(actorName)}] or Actor[${JSON.stringify(luaIndex(actorName))}] or {}).${field}`
    );
    return res.success && typeof res.result === "string" && res.result ? res.result : undefined;
  }

  public setActorField(actorName: string, field: string, value: string): void {
    this.runRawScript(
      `local a = Actor[${JSON.stringify(actorName)}] or Actor[${JSON.stringify(luaIndex(actorName))}]; if a then a.${field} = ${JSON.stringify(value)} end`
    );
  }

  /**
   * Returns and clears a RandomizeNextEntry() request made by the last script:
   * "any", "noDuplicate", or undefined.
   */
  public takeRandomizeRequest(): "any" | "noDuplicate" | undefined {
    const res = this.runLua("__fw_randomize");
    this.runRawScript("__fw_randomize = nil");
    return res.result === "any" || res.result === "noDuplicate" ? res.result : undefined;
  }

  public setLocation(location: Location): void {
    const fieldsTable: Record<string, any> = {
      Name: location.name,
      Description: location.description,
    };
    for (const f of location.fields ?? []) {
      fieldsTable[luaIndex(f.title)] = fieldValue(f);
    }
    const key = JSON.stringify(location.name);
    this.runRawScript(`
      Location[${key}] = ${this.jsObjectToLuaTable(fieldsTable)}
      Location[__fw_index(${key})] = Location[${key}]
    `);
  }

  public setVariable(name: string, value: boolean | number | string): void {
    let luaVal: string;
    if (typeof value === "boolean") {
      luaVal = value ? "true" : "false";
    } else if (typeof value === "number") {
      luaVal = String(value);
    } else {
      luaVal = JSON.stringify(value);
    }
    this.runRawScript(`Variable[${JSON.stringify(name)}] = ${luaVal}`);
  }

  public setActor(actor: Actor): void {
    const fieldsTable: Record<string, any> = {
      Name: actor.name,
      Description: actor.description,
      IsPlayer: actor.isPlayer,
      Pictures: actor.pictures || [],
      Portrait: actor.portrait || "",
      Color: actor.color || "#3b82f6",
    };

    if (actor.fields) {
      for (const f of actor.fields) {
        if (f.type === "Number") {
          fieldsTable[luaIndex(f.title)] = Number(f.value) || 0;
        } else if (f.type === "Boolean") {
          fieldsTable[luaIndex(f.title)] = f.value === "true" || f.value === "True";
        } else {
          fieldsTable[luaIndex(f.title)] = f.value;
        }
      }
    }

    const script = `
      Actor[${JSON.stringify(actor.name)}] = ${this.jsObjectToLuaTable(fieldsTable)}
      Actor[__fw_index(${JSON.stringify(actor.name)})] = Actor[${JSON.stringify(actor.name)}]
      __fw_names.Actor[${JSON.stringify(actor.id)}] = ${JSON.stringify(actor.name)}
      if ${actor.externalId !== null && actor.externalId !== undefined} then
        __fw_names.Actor[${actor.externalId ?? 0}] = ${JSON.stringify(actor.name)}
        Actor[${actor.externalId}] = Actor[${JSON.stringify(actor.name)}]
      end
    `;
    this.runRawScript(script);
  }

  public setItem(item: Item): void {
    const fieldsTable: Record<string, any> = {
      Name: item.name,
      IsItem: item.isItem,
      State: item.state,
      Description: item.description,
      SuccessDescription: item.successDescription,
      FailureDescription: item.failureDescription,
    };

    if (item.fields) {
      for (const f of item.fields) {
        if (f.type === "Number") {
          fieldsTable[luaIndex(f.title)] = Number(f.value) || 0;
        } else if (f.type === "Boolean") {
          fieldsTable[luaIndex(f.title)] = f.value === "true" || f.value === "True";
        } else {
          fieldsTable[luaIndex(f.title)] = f.value;
        }
      }
    }

    const script = `
      Item[${JSON.stringify(item.name)}] = ${this.jsObjectToLuaTable(fieldsTable)}
      Quest[${JSON.stringify(item.name)}] = Item[${JSON.stringify(item.name)}]
      Item[__fw_index(${JSON.stringify(item.name)})] = Item[${JSON.stringify(item.name)}]
      Quest[__fw_index(${JSON.stringify(item.name)})] = Item[${JSON.stringify(item.name)}]
      __fw_names.Item[${JSON.stringify(item.id)}] = ${JSON.stringify(item.name)}
      ${item.externalId != null ? `__fw_names.Item[${item.externalId}] = ${JSON.stringify(item.name)}` : ""}
    `;
    this.runRawScript(script);
  }

  public setSimStatus(
    convId: number | string,
    entryId: number | string,
    status: "Untouched" | "WasOffered" | "WasDisplayed"
  ): void {
    const script = `
      if not Conversation[${JSON.stringify(convId)}] then
        Conversation[${JSON.stringify(convId)}] = { Dialog = {} }
      end
      if not Conversation[${JSON.stringify(convId)}].Dialog[${JSON.stringify(entryId)}] then
        Conversation[${JSON.stringify(convId)}].Dialog[${JSON.stringify(entryId)}] = {}
      end
      Conversation[${JSON.stringify(convId)}].Dialog[${JSON.stringify(entryId)}].SimStatus = ${JSON.stringify(status)}
    `;
    this.runRawScript(script);
  }

  public getSimStatus(convId: number | string, entryId: number | string): string {
    const script = `
      if Conversation[${JSON.stringify(convId)}] and 
         Conversation[${JSON.stringify(convId)}].Dialog[${JSON.stringify(entryId)}] then
        return Conversation[${JSON.stringify(convId)}].Dialog[${JSON.stringify(entryId)}].SimStatus
      end
      return "Untouched"
    `;
    const res = this.runLua(script);
    return res.result || "Untouched";
  }

  /**
   * Evaluate a DS4U Lua condition expression.
   * If condition is empty or whitespace, it passes (true).
   */
  public evaluateCondition(
    condition: string,
    context?: { actorName?: string; conversantName?: string }
  ): LuaConditionResult {
    if (!condition || !condition.trim()) {
      return { passed: true };
    }

    if (context) {
      this.setConversationContext(context.actorName, context.conversantName);
    }

    const wrapped = `return (${condition.trim()})`;
    const status = this.run(wrapped);

    if (status !== 0) {
      const err = to_jsstring(lua.lua_tostring(this.L, -1));
      lua.lua_pop(this.L, 1);
      return { passed: false, error: err };
    }

    const isTruthy = lua.lua_toboolean(this.L, -1);
    lua.lua_pop(this.L, 1);
    return { passed: Boolean(isTruthy) };
  }

  /**
   * Execute a DS4U Lua script block.
   */
  public executeScript(
    scriptCode: string,
    context?: { actorName?: string; conversantName?: string }
  ): LuaScriptResult {
    if (!scriptCode || !scriptCode.trim()) {
      return { success: true, alerts: [] };
    }

    if (context) {
      this.setConversationContext(context.actorName, context.conversantName);
    }

    // Clear alert buffer before script
    this.runRawScript("__fw_alerts = {}");

    const status = this.run(scriptCode.trim());
    if (status !== 0) {
      const err = to_jsstring(lua.lua_tostring(this.L, -1));
      lua.lua_pop(this.L, 1);
      return { success: false, error: err, alerts: [] };
    }

    const alerts = this.extractAlerts();
    // DS4U: setting Variable["Alert"] shows an alert, then the variable is cleared.
    const alertVar = this.runLua('rawget(Variable, "Alert")');
    if (typeof alertVar.result === "string" && alertVar.result) {
      alerts.push(alertVar.result);
      this.runRawScript('rawset(Variable, "Alert", "")');
    }
    return { success: true, alerts };
  }

  /**
   * Parse DS4U formatted text with inline tags:
   * [lua(expression)] -> evaluated Lua string
   * [var=VariableName] -> variable value (any name DS4U allows, e.g. Quest.Done or My Var)
   * [var=?VariableName] -> unchanged (the simulator asks the player for a value)
   * [pic=N] -> unchanged or portrait indicator
   */
  public evaluateText(text: string): string {
    if (!text) return "";

    // 1. [var=VariableName]
    let result = text.replace(/\[var\s*=\s*([^\]?][^\]]*)\]/gi, (_, varName: string) => {
      const val = this.getVariable(varName.trim());
      return val !== undefined ? String(val) : "";
    });

    // 2. [lua(code)]
    result = result.replace(/\[lua\((.*?)\)\]/gs, (_, luaCode) => {
      const evalRes = this.runLua(`return tostring(${luaCode})`);
      if (evalRes.success && evalRes.result !== undefined) {
        return String(evalRes.result);
      }
      return `[lua error: ${evalRes.error || "failed"}]`;
    });

    return result;
  }

  /**
   * Run arbitrary Lua code for interactive console.
   */
  public runLua(code: string): { success: boolean; result?: any; output?: string; error?: string } {
    if (!code || !code.trim()) {
      return { success: true, result: null };
    }

    let trimmed = code.trim();
    // Try evaluating as expression first if it doesn't contain statement keywords
    let status = this.run(`return (${trimmed})`);
    if (status !== 0) {
      // Pop error from expression attempt and try as raw statement
      lua.lua_pop(this.L, 1);
      status = this.run(trimmed);
    }

    if (status !== 0) {
      const err = to_jsstring(lua.lua_tostring(this.L, -1));
      lua.lua_pop(this.L, 1);
      return { success: false, error: err };
    }

    // Read top of stack
    const top = lua.lua_gettop(this.L);
    let retVal: any = undefined;
    if (top > 0) {
      const valType = lua.lua_type(this.L, -1);
      if (valType === lua.LUA_TBOOLEAN) {
        retVal = Boolean(lua.lua_toboolean(this.L, -1));
      } else if (valType === lua.LUA_TNUMBER) {
        retVal = lua.lua_tonumber(this.L, -1);
      } else if (valType === lua.LUA_TSTRING) {
        retVal = to_jsstring(lua.lua_tostring(this.L, -1));
      } else if (valType === lua.LUA_TTABLE) {
        retVal = "[Lua Table]";
      } else if (valType === lua.LUA_TNIL) {
        retVal = null;
      }
      lua.lua_pop(this.L, 1);
    }

    return { success: true, result: retVal };
  }

  /**
   * Extract all current Variables from Lua state into a JS map.
   */
  public getAllVariables(): Record<string, boolean | number | string> {
    const vars: Record<string, boolean | number | string> = {};
    lua.lua_getglobal(this.L, to_luastring("Variable"));
    if (lua.lua_type(this.L, -1) !== lua.LUA_TTABLE) {
      lua.lua_pop(this.L, 1);
      return vars;
    }

    lua.lua_pushnil(this.L);
    while (lua.lua_next(this.L, -2) !== 0) {
      const key = to_jsstring(lua.lua_tostring(this.L, -2));
      const valType = lua.lua_type(this.L, -1);
      if (valType === lua.LUA_TBOOLEAN) {
        vars[key] = Boolean(lua.lua_toboolean(this.L, -1));
      } else if (valType === lua.LUA_TNUMBER) {
        vars[key] = lua.lua_tonumber(this.L, -1);
      } else if (valType === lua.LUA_TSTRING) {
        vars[key] = to_jsstring(lua.lua_tostring(this.L, -1));
      }
      lua.lua_pop(this.L, 1);
    }
    lua.lua_pop(this.L, 1); // pop Variable table
    return vars;
  }

  public getVariable(name: string): boolean | number | string | undefined {
    const all = this.getAllVariables();
    return name in all ? all[name] : all[luaIndex(name)];
  }

  private extractAlerts(): string[] {
    const alerts: string[] = [];
    lua.lua_getglobal(this.L, to_luastring("__fw_alerts"));
    if (lua.lua_type(this.L, -1) !== lua.LUA_TTABLE) {
      lua.lua_pop(this.L, 1);
      return alerts;
    }

    const len = lua.lua_rawlen(this.L, -1);
    for (let i = 1; i <= len; i++) {
      lua.lua_rawgeti(this.L, -1, i);
      alerts.push(to_jsstring(lua.lua_tostring(this.L, -1)));
      lua.lua_pop(this.L, 1);
    }
    lua.lua_pop(this.L, 1);
    return alerts;
  }

  private runRawScript(script: string): void {
    const status = this.run(script);
    if (status !== 0) {
      const err = to_jsstring(lua.lua_tostring(this.L, -1));
      lua.lua_pop(this.L, 1);
      console.warn("DS4U Lua script error:", err, "Script:", script);
    }
  }

  private jsObjectToLuaTable(obj: Record<string, any>): string {
    const pairs: string[] = [];
    for (const [k, v] of Object.entries(obj)) {
      let valStr: string;
      if (typeof v === "boolean") {
        valStr = v ? "true" : "false";
      } else if (typeof v === "number") {
        valStr = String(v);
      } else if (typeof v === "string") {
        valStr = JSON.stringify(v);
      } else if (Array.isArray(v)) {
        valStr = "{" + v.map((item) => JSON.stringify(item)).join(", ") + "}";
      } else if (v && typeof v === "object") {
        valStr = this.jsObjectToLuaTable(v);
      } else {
        valStr = "nil";
      }
      pairs.push(`[${JSON.stringify(k)}] = ${valStr}`);
    }
    return "{" + pairs.join(", ") + "}";
  }

  public destroy(): void {
    if (this.L) {
      lua.lua_close(this.L);
      this.L = null;
    }
  }
}
