import React, { useCallback, useEffect, useMemo, useRef } from "react";
import { ChevronDown, ChevronUp, CornerUpLeft, Search, X } from "lucide-react";
import { useSearchStore } from "../../stores/searchStore";
import { useSearchResults } from "../../features/search/useSearchResults";
import { openTarget } from "../../features/search/openTarget";
import { highlightMatch } from "../../features/search/highlight";
import { KIND_META } from "./kinds";

/** Shown after opening a match: goes to the next ones without the search window. */
export function SearchBar() {
  const { query, active, set, openWindow } = useSearchStore();
  const { rows, count, search } = useSearchResults();

  // Every match, in the order of the results.
  const matches = useMemo(
    () => rows.flatMap((row) => Array.from({ length: row.count }, (_, i) => ({ row, index: row.first + i }))),
    [rows]
  );
  // An edit can remove the match on screen: the one that took its place is next.
  const lastPosition = useRef(0);
  const found = matches.findIndex((m) => m.row.source.key === active?.textKey && m.index === active.index);
  if (found >= 0) lastPosition.current = found;
  const position = found >= 0 ? found : Math.min(lastPosition.current, matches.length - 1);
  const current = found >= 0 ? matches[found] : null;

  const close = useCallback(() => set({ active: null, dialogFocus: null }), [set]);

  const go = useCallback(
    (step: 1 | -1) => {
      if (!matches.length) return;
      // The match is gone: "next" is what now stands at its position.
      const from = found >= 0 ? found + step : step > 0 ? position : position - 1;
      const next = matches[(from + matches.length) % matches.length];
      const sameText = next.row.source.key === active?.textKey;
      set({ active: { textKey: next.row.source.key, index: next.index }, rowKey: next.row.key });
      if (!sameText) openTarget(next.row.source.target, next.row.source.language);
    },
    [matches, found, position, active?.textKey, set]
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "F3" && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        go(e.shiftKey ? -1 : 1);
      } else if (e.key === "Escape" && !e.defaultPrevented && !document.querySelector(".fw-modal-backdrop")) {
        close();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go, close]);

  const source = current?.row.source;
  const target = source?.target;
  const text = source?.text;
  const twin = source?.twin ?? 0;
  const index = current?.index ?? 0;
  const targetKey = target && JSON.stringify(target);
  useEffect(() => {
    if (!target || !text || !search) return;
    return highlightMatch({ target, text, twin, index, search });
    // targetKey stands for target, which is a new object after each edit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetKey, text, twin, index, search]);

  const button = "flex items-center gap-1.5 h-6 px-1.5 rounded border border-fw-border bg-fw-bg hover:border-fw-text transition-colors disabled:opacity-40";
  return (
    <div
      role="toolbar"
      aria-label="Search results"
      className="fw-search-bar fixed left-1/2 bottom-10 z-[65] flex items-center gap-2 h-9 pl-3 pr-2 max-w-[calc(100vw-2rem)] bg-fw-panel border border-fw-border rounded-lg shadow-2xl text-xs text-fw-text whitespace-nowrap"
    >
      <Search size={14} className="shrink-0 text-fw-muted" />
      <b className="font-semibold truncate max-w-48">{query.trim()}</b>
      <span className="text-fw-muted tabular-nums" role="status">
        {count ? (
          <>
            <b className="font-semibold text-fw-text">{current ? position + 1 : "–"}</b> of{" "}
            <b className="font-semibold text-fw-text">{count.toLocaleString()}</b>
          </>
        ) : (
          "No match left"
        )}
      </span>
      <button type="button" className={button} disabled={!count} onClick={() => go(-1)} title="Previous match (Shift+F3)" aria-label="Previous match">
        <ChevronUp size={14} />
      </button>
      <button type="button" className={button} disabled={!count} onClick={() => go(1)} title="Next match (F3)" aria-label="Next match">
        <ChevronDown size={14} />
      </button>
      {source && (
        <span className="text-fw-muted truncate">
          {/* Actors, variables... share one list: name the row rather than "Actors in Actors". */}
          {source.file.id === source.file.type
            ? `${source.file.title} · ${source.where}`
            : `${KIND_META[source.kind].label} in ${source.file.title}`}
        </span>
      )}
      <button type="button" className={button} onClick={openWindow} title="Back to results (Ctrl+F)">
        <CornerUpLeft size={13} /> Back to results
      </button>
      <button type="button" onClick={close} title="Close (Esc)" aria-label="Close" className="p-1 text-fw-muted hover:text-fw-text">
        <X size={15} />
      </button>
    </div>
  );
}
