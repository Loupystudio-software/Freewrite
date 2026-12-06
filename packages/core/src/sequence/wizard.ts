import { findSequencerCommand, type SequencerCommandInfo } from "./commands.js";

/**
 * Point-and-click sequences: a DS4U sequence is split into rows, one per
 * command, that the editor shows as dropdowns. Anything it doesn't
 * understand (comments, broken commands) becomes a raw row written back
 * unchanged, so nothing typed by hand is lost.
 *
 * Syntax (DS4U "Cutscene Sequences"):
 *   [required] Command(param, …) [@seconds | @Message(msg)] [->Message(msg)]
 * separated by semicolons; // starts a comment; {{name}} is a shortcut.
 */

export type SequenceTiming =
  | { kind: "start" }
  | { kind: "time"; value: string }
  | { kind: "message"; message: string };

export type SequenceRow =
  | {
      kind: "command";
      name: string;
      args: string[];
      required: boolean;
      at: SequenceTiming;
      /** ->Message(…) sent when the command ends. */
      send: string;
    }
  | { kind: "shortcut"; name: string }
  | { kind: "raw"; code: string };

export type SequenceCommandRow = Extract<SequenceRow, { kind: "command" }>;

/** Splits on a separator outside (), {} and []. */
function splitTop(src: string, sep: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = "";
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (ch === "(" || ch === "{" || ch === "[") depth++;
    else if ((ch === ")" || ch === "}" || ch === "]") && depth > 0) depth--;
    if (ch === sep && depth === 0) {
      out.push(cur);
      cur = "";
    } else cur += ch;
  }
  out.push(cur);
  return out;
}

/** The sequence's statements, in order. Comments stay attached as their own statements. */
export function splitSequence(src: string): string[] {
  const out: string[] = [];
  for (const line of src.split(/\r?\n/)) {
    const c = line.indexOf("//");
    const code = c >= 0 ? line.slice(0, c) : line;
    for (const part of splitTop(code, ";")) if (part.trim()) out.push(part.trim());
    if (c >= 0) out.push(line.slice(c).trim());
  }
  return out;
}

/** A command's parameters as DS4U reads them: comma separated, trimmed. */
export function splitSequenceArgs(src: string): string[] {
  if (!src.trim()) return [];
  return splitTop(src, ",").map((a) => a.trim());
}

const SUFFIX_RE =
  /^\s*(?:@\s*(?:Message\s*\(([^()]*)\)|([0-9]*\.?[0-9]+|\{\{[^{}]+\}\}|\[var=[^\]]+\])))?\s*(?:->\s*Message\s*\(([^()]*)\))?\s*$/;

function balanced(s: string): boolean {
  let depth = 0;
  for (const ch of s) {
    if (ch === "(") depth++;
    else if (ch === ")" && --depth < 0) return false;
  }
  return depth === 0;
}

/** Parses one statement, or returns null when it isn't a command or shortcut. */
export function parseSequenceStatement(src: string): SequenceRow | null {
  const s = src.trim();
  const sc = s.match(/^\{\{([^{}]+)\}\}$/);
  if (sc) return { kind: "shortcut", name: sc[1].trim() };
  const head = s.match(/^(required\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*\(/);
  if (!head) return null;
  // Find the parenthesis that closes the parameter list.
  let depth = 0;
  let close = -1;
  for (let i = head[0].length - 1; i < s.length; i++) {
    if (s[i] === "(") depth++;
    else if (s[i] === ")" && --depth === 0) {
      close = i;
      break;
    }
  }
  if (close < 0) return null;
  const m = s.slice(close + 1).match(SUFFIX_RE);
  if (!m) return null;
  const at: SequenceTiming =
    m[1] !== undefined ? { kind: "message", message: m[1].trim() } : m[2] !== undefined ? { kind: "time", value: m[2] } : { kind: "start" };
  return {
    kind: "command",
    required: !!head[1],
    name: head[2],
    args: splitSequenceArgs(s.slice(head[0].length, close)),
    at,
    send: m[3]?.trim() ?? "",
  };
}

export function parseSequence(src: string): SequenceRow[] {
  return splitSequence(src).map((s) => parseSequenceStatement(s) ?? { kind: "raw", code: s });
}

/**
 * Drops empty optional parameters at the end and fills empty ones before a
 * set parameter with their default, so positions stay right.
 */
export function trimSequenceArgs(args: string[], info?: SequencerCommandInfo): string[] {
  const out = args.map((a) => a.trim());
  while (out.length && out[out.length - 1] === "") {
    const p = info?.params[Math.min(out.length - 1, info.params.length - 1)];
    if (info && p && !p.optional && !p.repeat) break;
    out.pop();
  }
  if (info) {
    for (let i = 0; i < out.length; i++) {
      const p = info.params[Math.min(i, info.params.length - 1)];
      if (out[i] === "" && p?.default) out[i] = p.default;
    }
  }
  return out;
}

export function generateSequenceStatement(row: SequenceRow, commands?: SequencerCommandInfo[]): string {
  if (row.kind === "raw") return row.code.trim();
  if (row.kind === "shortcut") return `{{${row.name}}}`;
  const info = findSequencerCommand(row.name, commands);
  let out = `${row.required ? "required " : ""}${row.name}(${trimSequenceArgs(row.args, info).join(", ")})`;
  if (row.at.kind === "time" && row.at.value.trim()) out += `@${row.at.value.trim()}`;
  if (row.at.kind === "message" && row.at.message.trim()) out += `@Message(${row.at.message.trim()})`;
  if (row.send.trim()) out += `->Message(${row.send.trim()})`;
  return out;
}

/**
 * Writes rows back as a sequence. Short ones stay on one line, longer ones
 * get a command per line the way DS4U's editor lays them out.
 */
export function generateSequence(rows: SequenceRow[], commands?: SequencerCommandInfo[]): string {
  const parts = rows.map((r) => ({ text: generateSequenceStatement(r, commands), comment: r.kind === "raw" && r.code.trim().startsWith("//") })).filter((p) => p.text);
  if (parts.length === 0) return "";
  const multiline = parts.length > 2 || parts.some((p) => p.comment);
  let out = "";
  parts.forEach((p, i) => {
    const last = i === parts.length - 1;
    if (p.comment) out += p.text + (last ? "" : "\n");
    else out += p.text + (last ? "" : multiline ? ";\n" : "; ");
  });
  return out;
}

/** Adds statements after an existing sequence. */
export function appendSequence(existing: string, addition: string): string {
  const a = existing.trimEnd();
  const b = addition.trim();
  if (!a) return b;
  if (!b) return a;
  const lastLine = a.split(/\r?\n/).pop() ?? "";
  const sep = lastLine.trimStart().startsWith("//") || a.endsWith(";") ? "\n" : ";\n";
  return `${a}${sep}${b}`;
}

export interface SequenceIssue {
  /** Statement number, from 1. */
  statement: number;
  message: string;
  severity: "error" | "warning";
}

export interface SequenceCheck {
  ok: boolean;
  issues: SequenceIssue[];
}

/**
 * Checks a sequence: broken statements are errors; unknown commands,
 * shortcuts and missing parameters are warnings (the game may register
 * commands Freewrite doesn't know about).
 */
export function checkSequence(src: string, commands?: SequencerCommandInfo[], shortcuts?: string[]): SequenceCheck {
  const issues: SequenceIssue[] = [];
  splitSequence(src).forEach((s, i) => {
    if (s.startsWith("//")) return;
    const row = parseSequenceStatement(s);
    const n = i + 1;
    if (!row) {
      const message = !balanced(s)
        ? "Unbalanced parentheses."
        : /^[A-Za-z_]\w*\s*$/.test(s)
          ? `"${s}" needs parentheses: ${s}().`
          : s.includes("(")
            ? `Can't read "${s.length > 32 ? s.slice(0, 32) + "…" : s}". Use Command(params)@time.`
            : `"${s.length > 32 ? s.slice(0, 32) + "…" : s}" isn't a command.`;
      issues.push({ statement: n, message, severity: "error" });
      return;
    }
    if (row.kind === "shortcut") {
      if (shortcuts && row.name !== "default" && !shortcuts.includes(row.name))
        issues.push({ statement: n, message: `Shortcut {{${row.name}}} isn't defined in this project.`, severity: "warning" });
      return;
    }
    if (row.kind !== "command" || !commands) return;
    const info = findSequencerCommand(row.name, commands);
    if (!info) {
      issues.push({ statement: n, message: `${row.name}() isn't a known command (turn on its pack, or add it as a custom command).`, severity: "warning" });
      return;
    }
    if (info.name !== row.name)
      issues.push({ statement: n, message: `Command names are case-sensitive: ${info.name}().`, severity: "warning" });
    const missing = info.params.filter((p, idx) => !p.optional && !p.repeat && !(row.args[idx] ?? "").trim());
    if (missing.length)
      issues.push({ statement: n, message: `${info.name}() needs ${missing.map((p) => p.name).join(", ")}.`, severity: "warning" });
    if (row.name === "Continue" && row.required)
      issues.push({ statement: n, message: "Never mark Continue() as required.", severity: "warning" });
  });
  return { ok: !issues.some((i) => i.severity === "error"), issues };
}
