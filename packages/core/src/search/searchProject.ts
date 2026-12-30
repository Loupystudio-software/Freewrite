import { findMatches, maskHiddenText, type TextMatch, type TextSearch } from "./match.js";
import type { ProjectText, SearchKind } from "./projectText.js";

/** One line of a text with matches in it: a row in the results. */
export interface SearchRow {
  key: string;
  source: ProjectText;
  /** The line, cut around its first match when it is long; hidden parts removed. */
  snippet: { text: string; hit: boolean }[];
  /** Number of matches in the line. */
  count: number;
  /** Position of the line's first match among the text's matches. */
  first: number;
}

export interface SearchResults {
  rows: SearchRow[];
  total: number;
  /** Matches per kind; kinds without any are left out. */
  counts: Partial<Record<SearchKind, number>>;
}

/** Characters kept before the first match, and in all, so rows stay light. */
const LEAD = 46;
const MAX_SNIPPET = 400;

function makeSnippet(line: string, matches: TextMatch[], offset: number): SearchRow["snippet"] {
  const from = Math.max(0, matches[0].start - offset - LEAD);
  const to = Math.min(line.length, Math.max(from + MAX_SNIPPET, matches[0].end - offset));
  const parts: SearchRow["snippet"] = [];
  const push = (text: string, hit: boolean) => {
    const shown = text.replace(/\0+/g, "");
    if (shown) parts.push({ text: shown, hit });
  };
  if (from > 0) push("…", false);
  let at = from;
  for (const m of matches) {
    const start = m.start - offset;
    const end = Math.min(m.end - offset, to);
    if (start >= to) break;
    push(line.slice(at, start), false);
    push(line.slice(start, end), true);
    at = end;
  }
  push(line.slice(at, to), false);
  if (to < line.length) push("…", false);
  return parts;
}

export function searchTexts(texts: ProjectText[], search: TextSearch | null): SearchResults {
  const results: SearchResults = { rows: [], total: 0, counts: {} };
  if (!search) return results;
  for (const source of texts) {
    const matches = findMatches(source.text, search);
    if (!matches.length) continue;
    results.total += matches.length;
    results.counts[source.kind] = (results.counts[source.kind] ?? 0) + matches.length;
    const shown = maskHiddenText(source.text);
    for (let i = 0; i < matches.length; ) {
      const lineStart = shown.lastIndexOf("\n", matches[i].start - 1) + 1;
      const nl = shown.indexOf("\n", matches[i].start);
      const lineEnd = nl < 0 ? shown.length : nl;
      let next = i + 1;
      while (next < matches.length && matches[next].start < lineEnd) next++;
      results.rows.push({
        key: `${source.key}@${i}`,
        source,
        snippet: makeSnippet(shown.slice(lineStart, lineEnd), matches.slice(i, next), lineStart),
        count: next - i,
        first: i,
      });
      i = next;
    }
  }
  return results;
}
