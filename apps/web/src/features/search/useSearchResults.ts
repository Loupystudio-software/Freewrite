import { useDeferredValue, useMemo } from "react";
import {
  collectProjectTexts,
  compileSearch,
  SEARCH_GROUPS,
  searchTexts,
  type SearchKind,
  type SearchResults,
  type SearchRow,
  type TextSearch,
} from "@freewrite/core";
import { useProjectStore } from "../../stores/projectStore";
import { useSearchStore, type SearchFilter } from "../../stores/searchStore";

export function filterKinds(filter: SearchFilter): readonly SearchKind[] | null {
  if (filter === "all") return null;
  return SEARCH_GROUPS.find((g) => g.id === filter)?.kinds ?? [filter as SearchKind];
}

/**
 * The current search, kept up to date with the project. Only mount where
 * results are shown: it reads every text of the project after each edit.
 */
export function useSearchResults(): { results: SearchResults; rows: SearchRow[]; count: number; search: TextSearch | null } {
  const project = useDeferredValue(useProjectStore((s) => s.project));
  const query = useDeferredValue(useSearchStore((s) => s.query));
  const filter = useSearchStore((s) => s.filter);
  const matchCase = useSearchStore((s) => s.matchCase);
  const wholeWord = useSearchStore((s) => s.wholeWord);

  const texts = useMemo(() => (project ? collectProjectTexts(project) : []), [project]);
  const search = useMemo(() => compileSearch(query, { matchCase, wholeWord }), [query, matchCase, wholeWord]);
  const results = useMemo(() => searchTexts(texts, search), [texts, search]);
  return useMemo(() => {
    const kinds = filterKinds(filter);
    const rows = kinds ? results.rows.filter((r) => kinds.includes(r.source.kind)) : results.rows;
    return { results, rows, count: rows.reduce((n, r) => n + r.count, 0), search };
  }, [results, filter, search]);
}
