// Text matching for the project-wide search (issue #200).
//
// "*" stands for any text on the same line, as short as possible. At the start
// or end of a term it stops at the edge of the word. "\*" is a real asterisk.

export interface SearchOptions {
  matchCase?: boolean;
  wholeWord?: boolean;
}

export interface TextMatch {
  start: number;
  end: number;
}

const WORD = "[\\p{L}\\p{N}\\p{M}_]";

const escapeRegExp = (s: string) => s.replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&");

/** Splits a term on its wildcards: "a*b" gives ["a", "b"], "\*" stays text. */
function splitWildcards(term: string): string[] {
  const parts = [""];
  for (let i = 0; i < term.length; i++) {
    if (term[i] === "\\" && term[i + 1] === "*") {
      parts[parts.length - 1] += "*";
      i++;
    } else if (term[i] === "*") {
      parts.push("");
    } else {
      parts[parts.length - 1] += term[i];
    }
  }
  return parts;
}

/** A search term, ready to run. */
export interface TextSearch {
  /** The pieces between wildcards, in order. */
  parts: RegExp[];
  /** Starts or ends with a wildcard: the match grows to the edge of the word. */
  openStart: boolean;
  openEnd: boolean;
}

/** Prepares a term, or returns null when there is nothing to look for. */
export function compileSearch(term: string, opts: SearchOptions = {}): TextSearch | null {
  const pieces = splitWildcards(term.trim());
  const texts = pieces.filter((p) => p !== "");
  if (!texts.some((p) => p.trim() !== "")) return null;
  const openStart = pieces[0] === "";
  const openEnd = pieces.length > 1 && pieces[pieces.length - 1] === "";
  const flags = opts.matchCase ? "gu" : "giu";
  const parts = texts.map((text, i) => {
    const before = opts.wholeWord && !openStart && i === 0 ? `(?<!${WORD})` : "";
    const after = opts.wholeWord && !openEnd && i === texts.length - 1 ? `(?!${WORD})` : "";
    return new RegExp(before + escapeRegExp(text) + after, flags);
  });
  return { parts, openStart, openEnd };
}

/** Embedded files, and the ids inside [[kind:id|Name]] links: never what someone searches for. */
const HIDDEN = /data:[\w.+-]+\/[\w.+-]+[;,][^\s"')>\]]*|\[\[\w+:[^|\]\n]*\|/g;

/** The text with its hidden parts blanked out, at the same length. */
export function maskHiddenText(text: string): string {
  if (!text.includes("[[") && !text.includes("data:")) return text;
  return text.replace(HIDDEN, (m) => "\0".repeat(m.length));
}

const WORD_BEFORE = new RegExp(`${WORD}+$`, "u");
const WORD_AFTER = new RegExp(`${WORD}+`, "uy");

function next(part: RegExp, text: string, from: number): TextMatch | null {
  part.lastIndex = from;
  const m = part.exec(text);
  return m && { start: m.index, end: m.index + m[0].length };
}

/**
 * Finds every match, left to right. The pieces are looked for one after the
 * other rather than with a single expression, so a term with many wildcards
 * can't make a long line take forever.
 */
export function findMatches(text: string, { parts, openStart, openEnd }: TextSearch): TextMatch[] {
  const shown = maskHiddenText(text);
  const found: TextMatch[] = [];
  let from = 0;
  for (let m = next(parts[0], shown, from); m; m = next(parts[0], shown, from)) {
    let { start, end } = m;
    if (parts.length > 1) {
      const nl = shown.indexOf("\n", start);
      const line = nl < 0 ? shown : shown.slice(0, nl);
      let at: TextMatch | null = m;
      for (let i = 1; i < parts.length && at; i++) at = next(parts[i], line, at.end);
      if (!at) {
        // Nothing further on this line can match either.
        from = line.length;
        if (nl < 0) break;
        continue;
      }
      end = at.end;
    }
    if (openStart) start -= WORD_BEFORE.exec(shown.slice(Math.max(from, start - 200), start))?.[0].length ?? 0;
    if (openEnd) {
      WORD_AFTER.lastIndex = end;
      end += WORD_AFTER.exec(shown)?.[0].length ?? 0;
    }
    found.push({ start, end });
    from = end;
  }
  return found;
}
