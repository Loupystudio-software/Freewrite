import { lua, lauxlib, to_luastring, to_jsstring } from "fengari";

export interface LuaSyntaxResult {
  ok: boolean;
  /** Human readable message without fengari's chunk-name prefix. */
  error?: string;
  line?: number;
}

let sharedState: any = null;

function state(): any {
  if (!sharedState) sharedState = lauxlib.luaL_newstate();
  return sharedState;
}

/**
 * Compiles Lua without running it. Conditions are checked as an expression
 * (the way the simulator and DS4U evaluate them), scripts as a chunk.
 */
export function checkLuaSyntax(code: string, kind: "condition" | "script" = "script"): LuaSyntaxResult {
  const src = code.trim();
  if (!src) return { ok: true };
  const L = state();
  // Newlines keep a trailing "-- comment" from swallowing the parenthesis.
  const chunk = kind === "condition" ? `return (\n${src}\n)` : src;
  const lineOffset = kind === "condition" ? 1 : 0;
  const lineCount = src.split("\n").length;
  const status = lauxlib.luaL_loadbuffer(L, to_luastring(chunk), null, to_luastring("=lua"));
  if (status === lua.LUA_OK) {
    lua.lua_pop(L, 1);
    return { ok: true };
  }
  const raw = to_jsstring(lua.lua_tostring(L, -1) ?? to_luastring("syntax error"));
  lua.lua_pop(L, 1);
  const m = raw.match(/^lua:(\d+):\s*(.*)$/s);
  if (m) {
    const rawLine = Number(m[1]) - lineOffset;
    const line = Math.min(Math.max(1, rawLine), lineCount);
    // An error on the wrapper's closing parenthesis means the expression stopped early.
    if (kind === "condition" && rawLine > lineCount) return { ok: false, line, error: "the condition is incomplete" };
    return { ok: false, line, error: m[2].replace(/<eof>/g, "end of code") };
  }
  return { ok: false, error: raw };
}
