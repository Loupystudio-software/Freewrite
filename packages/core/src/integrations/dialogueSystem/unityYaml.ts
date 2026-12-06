import { parse } from "yaml";

/**
 * Reader and writer for Unity's text serialization (the YAML subset Unity
 * writes for .asset files).
 *
 * Values are read with the YAML failsafe schema: every scalar stays a
 * string, so "1.5.1.0", "True" or "0" come back exactly as written. The
 * writer follows Unity's own layout (sequences not indented under their
 * key, small structs such as {fileID: 0} as flow mappings, "key: " for an
 * empty string) so a file Freewrite writes diffs cleanly against one Unity
 * wrote.
 */

export type UnityValue = string | UnityValue[] | { [key: string]: UnityValue };
export type UnityMap = { [key: string]: UnityValue };

export interface UnityDocument {
  /** The "--- !u!114 &11400000" line, as written. */
  header: string;
  /** Root mapping, e.g. { MonoBehaviour: {...} }. */
  value: UnityMap;
}

export interface UnityFile {
  /** Directive lines before the first document (%YAML, %TAG). */
  directives: string;
  documents: UnityDocument[];
}

export const UNITY_YAML_DIRECTIVES = "%YAML 1.1\n%TAG !u! tag:unity3d.com,2011:";

/** True when the text looks like a binary-serialized Unity asset. */
export function isBinaryUnityAsset(text: string): boolean {
  const head = text.slice(0, 512);
  // eslint-disable-next-line no-control-regex
  return !head.startsWith("%YAML") && /[\x00-\x08\x0e-\x1f]/.test(head);
}

export function parseUnityYaml(text: string): UnityFile {
  const src = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const lines = src.split("\n");
  const directives: string[] = [];
  const documents: UnityDocument[] = [];
  let header: string | null = null;
  let body: string[] = [];
  const flush = () => {
    if (header === null) return;
    const parsed = parse(body.join("\n"), { schema: "failsafe", uniqueKeys: false });
    documents.push({ header, value: (parsed && typeof parsed === "object" ? parsed : {}) as UnityMap });
  };
  for (const line of lines) {
    if (line.startsWith("---")) {
      flush();
      header = line;
      body = [];
    } else if (header === null) {
      if (line.startsWith("%")) directives.push(line);
    } else {
      body.push(line);
    }
  }
  flush();
  return { directives: directives.join("\n"), documents };
}

// ---------------------------------------------------------------------------
// Writer

const FLOW_KEYS = new Set(["fileID", "guid", "type", "r", "g", "b", "a", "x", "y", "z", "w"]);

function isFlowMap(v: UnityMap): boolean {
  const keys = Object.keys(v);
  return keys.length > 0 && keys.every((k) => FLOW_KEYS.has(k) && typeof v[k] === "string");
}

const PLAIN_UNSAFE_START = /^([,[\]{}#&*!|>'"%@`\s]|[-?:](\s|$))/;
const RESERVED = /^(~|null|Null|NULL)$/;

/** A string as a YAML scalar, plain when Unity would write it plain. */
export function unityScalar(s: string): string {
  if (s === "") return "";
  // eslint-disable-next-line no-control-regex
  // Unity writes text with line breaks single-quoted, a blank line per
  // break; that cannot hold spaces at the start or end of a line.
  const lines = s.split("\n");
  const multiline = lines.length > 1 && lines.every((l) => !/^\s|\s$/.test(l));
  // eslint-disable-next-line no-control-regex
  if (/[\x00-\x08\x0b-\x1f\x7f\t\r]/.test(s) || /[\u2028\u2029\uFEFF]/.test(s) || (s.includes("\n") && !multiline)) {
    let out = "";
    for (const ch of s) {
      const c = ch.codePointAt(0)!;
      if (ch === "\\") out += "\\\\";
      else if (ch === '"') out += '\\"';
      else if (ch === "\n") out += "\\n";
      else if (ch === "\t") out += "\\t";
      else if (ch === "\r") out += "\\r";
      else if (c < 0x20 || c === 0x7f || c === 0x2028 || c === 0x2029 || c === 0xfeff)
        out += "\\u" + c.toString(16).toUpperCase().padStart(4, "0");
      else out += ch;
    }
    return `"${out}"`;
  }
  const plain =
    !s.includes("\n") &&
    !PLAIN_UNSAFE_START.test(s) &&
    !/\s$/.test(s) &&
    !s.includes(": ") &&
    !s.includes(" #") &&
    !s.endsWith(":") &&
    !RESERVED.test(s);
  return plain ? s : `'${s.replace(/'/g, "''")}'`;
}

function flowMap(v: UnityMap): string {
  return `{${Object.entries(v)
    .map(([k, x]) => `${k}: ${unityScalar(x as string)}`)
    .join(", ")}}`;
}

/**
 * Writes `prefix + scalar` the way Unity (libyaml) lays it out: long plain
 * and single-quoted scalars fold at a single space once the line reaches 80
 * columns, and a line break inside a single-quoted scalar is written as a
 * blank line. Double-quoted scalars stay on one line.
 */
function layout(prefix: string, scalar: string, contIndent: string): string {
  if (scalar.startsWith('"') || (prefix.length + scalar.length < 80 && !scalar.includes("\n"))) return prefix + scalar;
  let out = prefix;
  let column = prefix.length;
  let spaces = false;
  let breaks = false;
  const last = scalar.length - 1;
  for (let i = 0; i < scalar.length; i++) {
    const ch = scalar[i];
    if (ch === " ") {
      if (!spaces && column >= 80 && i !== 0 && i !== last && scalar[i + 1] !== " " && !(scalar[0] === "'" && i === last - 1)) {
        out += "\n" + contIndent;
        column = contIndent.length;
      } else {
        out += " ";
        column++;
      }
      spaces = true;
    } else if (ch === "\n") {
      if (!breaks) {
        out += "\n";
        column++;
      }
      out += "\n";
      column++;
      breaks = true;
    } else {
      if (breaks) {
        // Unity keeps counting columns across a line break.
        out += contIndent;
        column += contIndent.length;
      }
      out += ch;
      column++;
      spaces = false;
      breaks = false;
    }
  }
  return out;
}

/** Lines for `key: value` at the given indent. */
function writeEntry(out: string[], indent: string, key: string, value: UnityValue): void {
  if (typeof value === "string") {
    out.push(layout(`${indent}${key}: `, unityScalar(value), indent + "  "));
  } else if (Array.isArray(value)) {
    if (value.length === 0) out.push(`${indent}${key}: []`);
    else {
      out.push(`${indent}${key}:`);
      writeSeq(out, indent, value);
    }
  } else if (isFlowMap(value)) {
    out.push(`${indent}${key}: ${flowMap(value)}`);
  } else if (Object.keys(value).length === 0) {
    out.push(`${indent}${key}: {}`);
  } else {
    out.push(`${indent}${key}:`);
    writeMap(out, indent + "  ", value);
  }
}

function writeMap(out: string[], indent: string, map: UnityMap): void {
  for (const [k, v] of Object.entries(map)) {
    if (v === undefined) continue;
    writeEntry(out, indent, k, v);
  }
}

/** Unity writes "- " items at the same indent as their key. */
function writeSeq(out: string[], indent: string, seq: UnityValue[]): void {
  for (const item of seq) {
    if (typeof item === "string") out.push(`${indent}- ${unityScalar(item)}`);
    else if (Array.isArray(item)) {
      if (item.length === 0) out.push(`${indent}- []`);
      else {
        out.push(`${indent}-`);
        writeSeq(out, indent + "  ", item);
      }
    } else if (isFlowMap(item)) out.push(`${indent}- ${flowMap(item)}`);
    else {
      const sub: string[] = [];
      writeMap(sub, indent + "  ", item);
      if (sub.length === 0) out.push(`${indent}- {}`);
      else {
        sub[0] = `${indent}- ${sub[0].slice(indent.length + 2)}`;
        out.push(...sub);
      }
    }
  }
}

export function stringifyUnityYaml(file: UnityFile): string {
  const out: string[] = [];
  out.push(file.directives || UNITY_YAML_DIRECTIVES);
  for (const doc of file.documents) {
    out.push(doc.header);
    writeMap(out, "", doc.value);
  }
  return out.join("\n") + "\n";
}
