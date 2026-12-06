import { checkLuaSyntax } from "./syntax.js";
import { findLuaFunction, type LuaFunctionInfo } from "./functions.js";

/**
 * Point-and-click Lua ("Lua wizard") model.
 *
 * Converts between rows the UI edits (conditions / actions) and Lua code that
 * follows the Dialogue System for Unity conventions:
 *   Variable["Name"] == true
 *   CurrentQuestState("Quest Title") == "active"
 *   CurrentQuestEntryState("Quest Title", 2) == "success"
 *   Actor["Old_Man"].Age >= 18
 *   SetQuestState("Quest Title", "active")
 *
 * Parsing never loses code: any clause or statement the wizard does not
 * recognise becomes a raw "lua" row that is written back unchanged.
 */

export type LuaLiteral = boolean | number | string;

export type LuaCompareOp = "==" | "~=" | "<" | "<=" | ">" | ">=";
export const LUA_COMPARE_OPS: LuaCompareOp[] = ["==", "~=", "<", "<=", ">", ">="];

export const QUEST_STATES = [
  "unassigned",
  "active",
  "success",
  "failure",
  "abandoned",
  "grantable",
  "returnToNPC",
] as const;

export const SIM_STATUSES = ["Untouched", "WasOffered", "WasDisplayed"] as const;

/** A table reference used as a function argument: Actor["Old_Man"]. */
export type LuaAssetTable = "Actor" | "Item" | "Location";

export type LuaArg =
  | { kind: "literal"; value: LuaLiteral }
  | { kind: "ref"; table: LuaAssetTable; name: string };

export type LuaCondition =
  | { kind: "variable"; name: string; op: LuaCompareOp; value: LuaLiteral }
  | { kind: "quest"; name: string; op: "==" | "~="; value: string }
  | { kind: "questEntry"; name: string; entry: number; op: "==" | "~="; value: string }
  | { kind: "actor" | "item" | "location"; name: string; field: string; op: LuaCompareOp; value: LuaLiteral }
  /** Dialog[entry].SimStatus of the current conversation. */
  | { kind: "simStatus"; entry: number | string; op: "==" | "~="; value: string }
  /** A function call compared with a value: GetRelationship(...) >= 50. */
  | { kind: "call"; fn: string; args: LuaArg[]; op: LuaCompareOp; value: LuaLiteral }
  | { kind: "lua"; code: string };

export type LuaConditionMode = "all" | "any";

export type LuaAssignOp = "=" | "+=" | "-=" | "toggle";

export type LuaAction =
  | { kind: "setVariable"; name: string; op: LuaAssignOp; value: LuaLiteral }
  | { kind: "setQuest"; name: string; value: string }
  | { kind: "setQuestEntry"; name: string; entry: number; value: string }
  | { kind: "setActorField" | "setItemField" | "setLocationField"; name: string; field: string; value: LuaLiteral }
  | { kind: "alert"; value: string }
  | { kind: "call"; fn: string; args: LuaArg[] }
  | { kind: "lua"; code: string };

// ---------------------------------------------------------------------------
// Literals and names

/**
 * DS4U table index rule: spaces, hyphens, slashes, quotes and parentheses
 * become underscores (Variable["Kiss_Kill"] for a variable named "Kiss/Kill").
 */
export function luaIndex(name: string): string {
  return name.replace(/[\s\-/"'()]/g, "_");
}

export function luaString(value: string): string {
  return (
    '"' +
    value
      .replace(/\\/g, "\\\\")
      .replace(/"/g, '\\"')
      .replace(/\n/g, "\\n")
      .replace(/\r/g, "\\r")
      .replace(/\t/g, "\\t") +
    '"'
  );
}

export function luaLiteral(value: LuaLiteral): string {
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "0";
  return luaString(value);
}

const STRING_RE = String.raw`(?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')`;
const NUMBER_RE = String.raw`-?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?`;
const LITERAL_RE = `(${STRING_RE}|${NUMBER_RE}|true|false)`;
const OP_RE = "(==|~=|<=|>=|<|>)";
const FIELD_RE = "([A-Za-z_][A-Za-z0-9_]*)";

function unquote(src: string): string {
  const body = src.slice(1, -1);
  return body.replace(/\\(.)/g, (_, c: string) =>
    c === "n" ? "\n" : c === "r" ? "\r" : c === "t" ? "\t" : c
  );
}

function parseLiteral(src: string): LuaLiteral {
  if (src === "true") return true;
  if (src === "false") return false;
  if (src.startsWith('"') || src.startsWith("'")) return unquote(src);
  return Number(src);
}

// ---------------------------------------------------------------------------
// Lexical helpers: split on separators at depth 0, outside strings/comments.

interface Scan {
  depth: number;
  inString: string | null;
}

function scanTopLevel(
  code: string,
  visit: (index: number, depth: number) => number | void
): void {
  const st: Scan = { depth: 0, inString: null };
  for (let i = 0; i < code.length; i++) {
    const ch = code[i];
    if (st.inString) {
      if (ch === "\\") i++;
      else if (ch === st.inString) st.inString = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      st.inString = ch;
      continue;
    }
    if (ch === "-" && code[i + 1] === "-") {
      // Line comment: skip to end of line.
      const nl = code.indexOf("\n", i);
      i = nl === -1 ? code.length : nl - 1;
      continue;
    }
    if (ch === "(" || ch === "[" || ch === "{") st.depth++;
    else if (ch === ")" || ch === "]" || ch === "}") st.depth--;
    else {
      const skip = visit(i, st.depth);
      if (typeof skip === "number") i = skip;
    }
  }
}

function hasComment(code: string): boolean {
  let found = false;
  const st = { inString: null as string | null };
  for (let i = 0; i < code.length && !found; i++) {
    const ch = code[i];
    if (st.inString) {
      if (ch === "\\") i++;
      else if (ch === st.inString) st.inString = null;
    } else if (ch === '"' || ch === "'") st.inString = ch;
    else if (ch === "-" && code[i + 1] === "-") found = true;
  }
  return found;
}

const isIdent = (ch: string | undefined) => !!ch && /[A-Za-z0-9_]/.test(ch);

/** Removes parentheses that wrap the whole expression, e.g. "((a == 1))". */
export function stripOuterParens(code: string): string {
  let s = code.trim();
  while (s.startsWith("(") && s.endsWith(")")) {
    let closesAtEnd = true;
    let depth = 0;
    let inString: string | null = null;
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (inString) {
        if (ch === "\\") i++;
        else if (ch === inString) inString = null;
        continue;
      }
      if (ch === '"' || ch === "'") inString = ch;
      else if (ch === "(") depth++;
      else if (ch === ")") {
        depth--;
        if (depth === 0 && i < s.length - 1) {
          closesAtEnd = false;
          break;
        }
      }
    }
    if (!closesAtEnd) break;
    s = s.slice(1, -1).trim();
  }
  return s;
}

/** Splits an expression on top-level `and` / `or`. */
function splitBoolean(code: string): { parts: string[]; ops: Set<string> } {
  const parts: string[] = [];
  const ops = new Set<string>();
  let start = 0;
  scanTopLevel(code, (i, depth) => {
    if (depth !== 0 || isIdent(code[i - 1])) return;
    for (const word of ["and", "or"]) {
      if (code.startsWith(word, i) && !isIdent(code[i + word.length])) {
        parts.push(code.slice(start, i));
        ops.add(word);
        start = i + word.length;
        return start - 1;
      }
    }
  });
  parts.push(code.slice(start));
  return { parts: parts.map((p) => p.trim()), ops };
}

// ---------------------------------------------------------------------------
// Conditions

function conditionClause(c: LuaCondition): string {
  switch (c.kind) {
    case "variable":
      return `Variable[${luaString(luaIndex(c.name))}] ${c.op} ${luaLiteral(c.value)}`;
    case "quest":
      return `CurrentQuestState(${luaString(c.name)}) ${c.op} ${luaString(c.value)}`;
    case "questEntry":
      return `CurrentQuestEntryState(${luaString(c.name)}, ${Math.trunc(c.entry) || 1}) ${c.op} ${luaString(c.value)}`;
    case "actor":
    case "item":
    case "location":
      return `${TABLE_OF[c.kind]}[${luaString(luaIndex(c.name))}].${luaIndex(c.field) || "Name"} ${c.op} ${luaLiteral(c.value)}`;
    case "simStatus":
      return `Dialog[${entryKey(c.entry)}].SimStatus ${c.op} ${luaString(c.value)}`;
    case "call":
      return `${callExpr(c.fn, c.args)} ${c.op} ${luaLiteral(c.value)}`;
    case "lua":
      return c.code.trim();
  }
}

const TABLE_OF = { actor: "Actor", item: "Item", location: "Location" } as const;

function entryKey(entry: number | string): string {
  return typeof entry === "number" ? String(Math.trunc(entry)) : luaString(entry);
}

export function luaArg(arg: LuaArg): string {
  return arg.kind === "ref" ? `${arg.table}[${luaString(luaIndex(arg.name))}]` : luaLiteral(arg.value);
}

function callExpr(fn: string, args: LuaArg[]): string {
  return `${fn}(${args.map(luaArg).join(", ")})`;
}

export function generateConditionLua(conditions: LuaCondition[], mode: LuaConditionMode = "all"): string {
  const clauses = conditions.map(conditionClause).filter((c) => c.length > 0);
  if (clauses.length === 0) return "";
  if (clauses.length === 1) return clauses[0];
  return clauses.map((c) => `(${c})`).join(mode === "any" ? " or " : " and ");
}

/** Appends new conditions to existing Lua, keeping both intact. */
export function appendConditionLua(existing: string, added: string, mode: LuaConditionMode = "all"): string {
  const a = existing.trim();
  const b = added.trim();
  if (!a) return b;
  if (!b) return a;
  return `(${a}) ${mode === "any" ? "or" : "and"} (${b})`;
}

function parseConditionClause(raw: string, functions: LuaFunctionInfo[] = []): LuaCondition {
  const s = stripOuterParens(raw);
  let m: RegExpMatchArray | null;

  m = s.match(new RegExp(`^Variable\\[${"(" + STRING_RE + ")"}\\]\\s*${OP_RE}\\s*${LITERAL_RE}$`));
  if (m) return { kind: "variable", name: unquote(m[1]), op: m[2] as LuaCompareOp, value: parseLiteral(m[3]) };

  // A bare `Variable["X"]` tests truthiness, which `== true` would change for
  // numbers and strings, so it stays raw Lua.

  m = s.match(new RegExp(`^CurrentQuestState\\(\\s*(${STRING_RE})\\s*\\)\\s*(==|~=)\\s*(${STRING_RE})$`));
  if (m) return { kind: "quest", name: unquote(m[1]), op: m[2] as "==" | "~=", value: unquote(m[3]) };

  m = s.match(
    new RegExp(`^CurrentQuestEntryState\\(\\s*(${STRING_RE})\\s*,\\s*(\\d+)\\s*\\)\\s*(==|~=)\\s*(${STRING_RE})$`)
  );
  if (m)
    return { kind: "questEntry", name: unquote(m[1]), entry: Number(m[2]), op: m[3] as "==" | "~=", value: unquote(m[4]) };

  m = s.match(new RegExp(`^(Actor|Item|Location)\\[(${STRING_RE})\\]\\.${FIELD_RE}\\s*${OP_RE}\\s*${LITERAL_RE}$`));
  if (m)
    return {
      kind: m[1] === "Actor" ? "actor" : m[1] === "Item" ? "item" : "location",
      name: unquote(m[2]),
      field: m[3],
      op: m[4] as LuaCompareOp,
      value: parseLiteral(m[5]),
    };

  m = s.match(new RegExp(`^Dialog\\[\\s*(\\d+|${STRING_RE})\\s*\\]\\.SimStatus\\s*(==|~=)\\s*(${STRING_RE})$`));
  if (m)
    return {
      kind: "simStatus",
      entry: /^\d+$/.test(m[1]) ? Number(m[1]) : unquote(m[1]),
      op: m[2] as "==" | "~=",
      value: unquote(m[3]),
    };

  const call = parseCall(s, true, functions);
  if (call) return call as LuaCondition;

  return { kind: "lua", code: s };
}

const REF_RE = new RegExp(`^(Actor|Item|Location|Quest)\\[(${STRING_RE})\\]$`);

function parseArg(src: string): LuaArg | null {
  const s = src.trim();
  if (new RegExp(`^${LITERAL_RE}$`).test(s)) return { kind: "literal", value: parseLiteral(s) };
  const m = s.match(REF_RE);
  if (m) return { kind: "ref", table: (m[1] === "Quest" ? "Item" : m[1]) as LuaAssetTable, name: unquote(m[2]) };
  return null;
}

/**
 * Parses `Fn(args)` (a statement) or `Fn(args) op literal` / `Fn(args)` (a
 * condition; a bare call means `== true`). Arguments must be literals or
 * table references, so anything fancier stays raw Lua.
 */
function parseCall(src: string, condition: boolean, extraFunctions: LuaFunctionInfo[] = []): (LuaCondition & { kind: "call" }) | (LuaAction & { kind: "call" }) | null {
  const head = src.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*\(/);
  if (!head) return null;
  // Find the parenthesis closing the argument list.
  let depth = 0;
  let close = -1;
  {
    let inString: string | null = null;
    for (let i = head[0].length - 1; i < src.length; i++) {
      const ch = src[i];
      if (inString) {
        if (ch === "\\") i++;
        else if (ch === inString) inString = null;
        continue;
      }
      if (ch === '"' || ch === "'") inString = ch;
      else if (ch === "(") depth++;
      else if (ch === ")") {
        depth--;
        if (depth === 0) {
          close = i;
          break;
        }
      }
    }
  }
  if (close < 0) return null;
  const inner = src.slice(head[0].length, close).trim();
  const args: LuaArg[] = [];
  if (inner) {
    const parts: string[] = [];
    let start = 0;
    scanTopLevel(inner, (i, d) => {
      if (d === 0 && inner[i] === ",") {
        parts.push(inner.slice(start, i));
        start = i + 1;
      }
    });
    parts.push(inner.slice(start));
    for (const p of parts) {
      const a = parseArg(p);
      if (!a) return null;
      args.push(a);
    }
  }
  const rest = src.slice(close + 1).trim();
  if (!condition) return rest === "" ? { kind: "call", fn: head[1], args } : null;
  if (rest === "") {
    // A bare call tests truthiness: only rewrite it as `== true` when the
    // function is known to return a Boolean.
    return findLuaFunction(head[1], extraFunctions)?.returns === "boolean"
      ? { kind: "call", fn: head[1], args, op: "==", value: true }
      : null;
  }
  const cmp = rest.match(new RegExp(`^${OP_RE}\\s*${LITERAL_RE}$`));
  if (!cmp) return null;
  return { kind: "call", fn: head[1], args, op: cmp[1] as LuaCompareOp, value: parseLiteral(cmp[2]) };
}

/**
 * Parses a condition into wizard rows. Mixed and/or chains, or code with
 * comments, come back as a single raw row so nothing is reordered or lost.
 */
export function parseConditionLua(
  code: string,
  /** Project functions (packs, custom) on top of the built-ins. */
  functions: LuaFunctionInfo[] = []
): { mode: LuaConditionMode; conditions: LuaCondition[] } {
  const src = code.trim();
  if (!src) return { mode: "all", conditions: [] };
  if (hasComment(src)) return { mode: "all", conditions: [{ kind: "lua", code: src }] };
  const inner = stripOuterParens(src);
  const { parts, ops } = splitBoolean(inner);
  if (ops.size > 1 || parts.some((p) => !p)) {
    return { mode: "all", conditions: [{ kind: "lua", code: src }] };
  }
  const mode: LuaConditionMode = ops.has("or") ? "any" : "all";
  return { mode, conditions: parts.map((p) => parseConditionClause(p, functions)) };
}

// ---------------------------------------------------------------------------
// Actions (scripts)

function actionStatement(a: LuaAction): string {
  switch (a.kind) {
    case "setVariable": {
      const ref = `Variable[${luaString(luaIndex(a.name))}]`;
      if (a.op === "toggle") return `${ref} = not ${ref}`;
      if (a.op === "+=" || a.op === "-=") {
        const n = typeof a.value === "number" ? a.value : Number(a.value) || 0;
        return `${ref} = ${ref} ${a.op === "+=" ? "+" : "-"} ${luaLiteral(n)}`;
      }
      return `${ref} = ${luaLiteral(a.value)}`;
    }
    case "setQuest":
      return `SetQuestState(${luaString(a.name)}, ${luaString(a.value)})`;
    case "setQuestEntry":
      return `SetQuestEntryState(${luaString(a.name)}, ${Math.trunc(a.entry) || 1}, ${luaString(a.value)})`;
    case "setActorField":
    case "setItemField":
    case "setLocationField": {
      const table = a.kind === "setActorField" ? "Actor" : a.kind === "setItemField" ? "Item" : "Location";
      return `${table}[${luaString(luaIndex(a.name))}].${luaIndex(a.field) || "Name"} = ${luaLiteral(a.value)}`;
    }
    case "alert":
      return `ShowAlert(${luaString(a.value)})`;
    case "call":
      return callExpr(a.fn, a.args);
    case "lua":
      return a.code.trim();
  }
}

export function generateScriptLua(actions: LuaAction[]): string {
  return actions
    .map(actionStatement)
    .filter((s) => s.length > 0)
    .map((s) => (s.endsWith(";") || /\bend$/.test(s) ? s : s + ";"))
    .join("\n");
}

export function appendScriptLua(existing: string, added: string): string {
  const a = existing.trim();
  const b = added.trim();
  if (!a) return b;
  if (!b) return a;
  return `${a}\n${b}`;
}

const BLOCK_KEYWORDS = /\b(if|for|while|function|do|repeat|end|local|return|goto|break)\b/;

function stripStrings(code: string): string {
  return code.replace(new RegExp(STRING_RE, "g"), '""');
}

function parseActionStatement(raw: string): LuaAction {
  const s = raw.trim().replace(/;$/, "").trim();
  let m: RegExpMatchArray | null;

  m = s.match(new RegExp(`^Variable\\[(${STRING_RE})\\]\\s*=\\s*not\\s+Variable\\[(${STRING_RE})\\]$`));
  if (m && unquote(m[1]) === unquote(m[2])) return { kind: "setVariable", name: unquote(m[1]), op: "toggle", value: true };

  m = s.match(
    new RegExp(`^Variable\\[(${STRING_RE})\\]\\s*=\\s*Variable\\[(${STRING_RE})\\]\\s*([+-])\\s*(${NUMBER_RE})$`)
  );
  if (m && unquote(m[1]) === unquote(m[2]))
    return { kind: "setVariable", name: unquote(m[1]), op: m[3] === "+" ? "+=" : "-=", value: Number(m[4]) };

  m = s.match(new RegExp(`^Variable\\[(${STRING_RE})\\]\\s*=\\s*${LITERAL_RE}$`));
  if (m) return { kind: "setVariable", name: unquote(m[1]), op: "=", value: parseLiteral(m[2]) };

  m = s.match(new RegExp(`^SetQuestState\\(\\s*(${STRING_RE})\\s*,\\s*(${STRING_RE})\\s*\\)$`));
  if (m) return { kind: "setQuest", name: unquote(m[1]), value: unquote(m[2]) };

  m = s.match(new RegExp(`^SetQuestEntryState\\(\\s*(${STRING_RE})\\s*,\\s*(\\d+)\\s*,\\s*(${STRING_RE})\\s*\\)$`));
  if (m) return { kind: "setQuestEntry", name: unquote(m[1]), entry: Number(m[2]), value: unquote(m[3]) };

  m = s.match(new RegExp(`^(Actor|Item|Location)\\[(${STRING_RE})\\]\\.${FIELD_RE}\\s*=\\s*${LITERAL_RE}$`));
  if (m)
    return {
      kind: m[1] === "Actor" ? "setActorField" : m[1] === "Item" ? "setItemField" : "setLocationField",
      name: unquote(m[2]),
      field: m[3],
      value: parseLiteral(m[4]),
    };

  m = s.match(new RegExp(`^ShowAlert\\(\\s*(${STRING_RE})\\s*\\)$`));
  if (m) return { kind: "alert", value: unquote(m[1]) };

  const call = parseCall(s, false);
  if (call) return call as LuaAction;

  return { kind: "lua", code: s };
}

/**
 * Parses a script into wizard rows. Scripts with blocks (if/for/function...)
 * or comments come back as one raw row: splitting them could break them.
 */
export function parseScriptLua(code: string): LuaAction[] {
  const src = code.trim();
  if (!src) return [];
  if (hasComment(src) || BLOCK_KEYWORDS.test(stripStrings(src))) return [{ kind: "lua", code: src }];
  const parts: string[] = [];
  let start = 0;
  scanTopLevel(src, (i, depth) => {
    if (depth === 0 && (src[i] === ";" || src[i] === "\n")) {
      parts.push(src.slice(start, i));
      start = i + 1;
    }
  });
  parts.push(src.slice(start));
  const statements = parts.map((p) => p.trim()).filter(Boolean);
  const actions = statements.map(parseActionStatement);
  // A statement continued over several lines would be split wrongly: if any
  // unrecognised piece does not compile on its own, keep the script whole.
  if (actions.some((a) => a.kind === "lua" && !checkLuaSyntax(a.code, "script").ok)) {
    return [{ kind: "lua", code: src }];
  }
  return actions;
}
