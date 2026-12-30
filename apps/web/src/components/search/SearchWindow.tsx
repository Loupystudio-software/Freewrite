import React, { useEffect, useMemo, useRef, useState } from "react";
import { Search, X } from "lucide-react";
import { SEARCH_GROUPS, type SearchRow } from "@freewrite/core";
import { useSearchStore, type SearchFilter } from "../../stores/searchStore";
import { filterKinds, useSearchResults } from "../../features/search/useSearchResults";
import { openTarget } from "../../features/search/openTarget";
import { useModalSound } from "../../features/audio/useModalSound";
import { FILE_META, GROUP_LABELS, KIND_META } from "./kinds";

/** Rows drawn at first, and added each time the end of the list comes near. */
const PAGE = 200;

const plural = (n: number, one: string, many: string) => (
  <>
    <b className="font-semibold text-fw-text">{n.toLocaleString()}</b> {n === 1 ? one : many}
  </>
);

/** Project-wide search (issue #200): every text of the project, filtered by where it lives. */
export function SearchWindow() {
  useModalSound();
  const { query, filter, matchCase, wholeWord, rowKey, set, closeWindow } = useSearchStore();
  const { results, rows, count, search } = useSearchResults();
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [limit, setLimit] = useState(PAGE);

  useEffect(() => inputRef.current?.select(), []);

  const selected = Math.max(0, rows.findIndex((r) => r.key === rowKey));
  const shown = rows.slice(0, Math.max(limit, selected + 20));
  const files = useMemo(() => {
    const perFile = new Map<string, number>();
    for (const r of rows) perFile.set(r.source.file.id, (perFile.get(r.source.file.id) ?? 0) + r.count);
    return perFile;
  }, [rows]);

  // A new search starts from the top.
  const signature = `${query}|${filter}|${matchCase}|${wholeWord}`;
  const lastSignature = useRef(signature);
  useEffect(() => {
    if (lastSignature.current === signature) return;
    lastSignature.current = signature;
    setLimit(PAGE);
    set({ rowKey: null });
    if (listRef.current) listRef.current.scrollTop = 0;
  }, [signature, set]);

  // Keep the chosen row in sight when the keys move it.
  useEffect(() => {
    if (rowKey) listRef.current?.querySelector("[aria-selected=true]")?.scrollIntoView({ block: "nearest" });
  }, [rowKey]);

  const open = (row: SearchRow) => {
    set({ rowKey: row.key, active: { textKey: row.source.key, index: row.first } });
    closeWindow();
    openTarget(row.source.target, row.source.language);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      closeWindow();
    } else if ((e.key === "ArrowDown" || e.key === "ArrowUp") && rows.length) {
      e.preventDefault();
      const next = selected + (e.key === "ArrowDown" ? 1 : -1);
      set({ rowKey: rows[Math.max(0, Math.min(rows.length - 1, next))].key });
    } else if (e.key === "Enter" && rows[selected] && !(e.target instanceof HTMLButtonElement)) {
      e.preventDefault();
      open(rows[selected]);
    }
  };

  const filterButton = (id: SearchFilter, label: React.ReactNode, n: number, className: string, icon?: React.ReactNode) => {
    const on = filter === id;
    const within = !on && filterKinds(filter)?.includes(id as never);
    return (
      <button
        key={id}
        type="button"
        aria-pressed={on}
        onClick={() => {
          set({ filter: id });
          inputRef.current?.focus();
        }}
        className={`w-full flex items-center gap-2 h-[25px] pr-2 rounded text-left text-xs transition-colors ${className} ${
          on ? "bg-fw-accent text-white" : within ? "bg-fw-accent/10 text-fw-text" : "text-fw-text hover:bg-fw-bg"
        } ${n === 0 && !on ? "opacity-45" : ""}`}
      >
        {icon}
        <span className="flex-1 truncate">{label}</span>
        <span className={`text-[11px] tabular-nums ${on ? "" : "text-fw-muted"}`}>{n.toLocaleString()}</span>
      </button>
    );
  };

  const toggle = (label: string, on: boolean, patch: { matchCase?: boolean; wholeWord?: boolean }) => (
    <button
      type="button"
      aria-pressed={on}
      onClick={() => {
        set(patch);
        inputRef.current?.focus();
      }}
      className={`h-6 px-2 rounded border text-[11px] whitespace-nowrap transition-colors ${
        on ? "bg-fw-accent text-white border-transparent" : "border-fw-border text-fw-muted hover:text-fw-text hover:border-fw-text"
      }`}
    >
      {label}
    </button>
  );

  return (
    <div
      className="fw-modal-backdrop fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4"
      onPointerDown={(e) => e.target === e.currentTarget && closeWindow()}
      onKeyDown={onKeyDown}
    >
      <div
        role="dialog"
        aria-label="Search the project"
        className="fw-modal-panel w-full max-w-[900px] h-[640px] max-h-full bg-fw-panel border border-fw-border rounded-lg shadow-2xl flex flex-col overflow-hidden text-fw-text"
      >
        <div className="flex items-center gap-2.5 px-3.5 py-3 border-b border-fw-border">
          <label className="flex-1 min-w-0 flex items-center gap-2 h-9 px-2.5 bg-fw-bg border border-fw-border focus-within:border-fw-accent rounded">
            <Search size={15} className="shrink-0 text-fw-muted" />
            <input
              ref={inputRef}
              autoFocus
              value={query}
              onChange={(e) => set({ query: e.target.value })}
              placeholder="Search the whole project…"
              aria-label="Search the whole project"
              spellCheck={false}
              className="flex-1 min-w-0 bg-transparent text-[15px] text-fw-strong focus:outline-none"
            />
            {search && (
              <span className="text-xs text-fw-muted whitespace-nowrap" role="status">
                {plural(count, "match", "matches")} in {plural(files.size, "place", "places")}
              </span>
            )}
          </label>
          {toggle("Match case", matchCase, { matchCase: !matchCase })}
          {toggle("Whole word", wholeWord, { wholeWord: !wholeWord })}
          <button type="button" onClick={closeWindow} title="Close (Esc)" aria-label="Close" className="p-1 text-fw-muted hover:text-fw-text">
            <X size={16} />
          </button>
        </div>

        <div className="flex-1 flex min-h-0">
          <div className="w-52 shrink-0 border-r border-fw-border p-2 overflow-y-auto" role="group" aria-label="Filters">
            {filterButton("all", "All", results.total, "pl-2 font-semibold")}
            {SEARCH_GROUPS.map((g) => (
              <div key={g.id} className="mt-2">
                {filterButton(
                  g.id,
                  GROUP_LABELS[g.id],
                  g.kinds.reduce((n, k) => n + (results.counts[k] ?? 0), 0),
                  "pl-2 font-semibold"
                )}
                {g.kinds.map((k) => {
                  const { label, icon: Icon, color } = KIND_META[k];
                  return filterButton(
                    k,
                    label,
                    results.counts[k] ?? 0,
                    "pl-4",
                    <Icon size={13} className={`shrink-0 ${filter === k ? "" : color}`} />
                  );
                })}
              </div>
            ))}
          </div>

          <div
            ref={listRef}
            role="listbox"
            aria-label="Results"
            className="flex-1 min-w-0 overflow-y-auto pb-3"
            onScroll={(e) => {
              const el = e.currentTarget;
              if (shown.length < rows.length && el.scrollHeight - el.scrollTop - el.clientHeight < 600) setLimit(shown.length + PAGE);
            }}
          >
            {!rows.length && (
              <div className="h-full flex flex-col items-center justify-center gap-1.5 px-8 text-center text-xs text-fw-muted">
                {!search ? (
                  <>
                    <Search size={26} className="opacity-40 mb-1" />
                    Dialogues, scripts, sequences, documents, maps, actors, variables: everything written in this project.
                  </>
                ) : results.total ? (
                  <>
                    <span>No match here, but {plural(results.total, "match", "matches")} elsewhere.</span>
                    <button type="button" onClick={() => set({ filter: "all" })} className="text-fw-accent hover:underline">
                      Show all
                    </button>
                  </>
                ) : (
                  <span>No match in this project.</span>
                )}
              </div>
            )}
            {shown.map((row, i) => {
              const { file, kind, where } = row.source;
              const { icon: Icon, color } = KIND_META[kind];
              const File = FILE_META[file.type];
              const on = i === selected;
              return (
                <React.Fragment key={row.key}>
                  {shown[i - 1]?.source.file.id !== file.id && (
                    <div className="flex items-center gap-2 px-3.5 pt-2.5 pb-1 text-xs font-semibold">
                      <File.icon size={14} className={`shrink-0 ${File.color}`} />
                      <span className="truncate">{file.title}</span>
                      <span className="ml-auto px-2 rounded-full border border-fw-border text-[11px] font-medium text-fw-muted tabular-nums">
                        {files.get(file.id)}
                      </span>
                    </div>
                  )}
                  <div
                    role="option"
                    aria-selected={on}
                    onClick={() => open(row)}
                    title={`${KIND_META[kind].label}: go to it`}
                    className={`flex items-baseline gap-2.5 pl-8 pr-3.5 py-1 border-l-2 cursor-pointer ${
                      on ? "bg-fw-accent/15 border-fw-accent" : "border-transparent hover:bg-fw-bg"
                    }`}
                  >
                    <span className="w-36 shrink-0 flex items-center gap-1.5 text-[11px] text-fw-muted">
                      <Icon size={12} className={`shrink-0 ${color}`} />
                      <span className="truncate" title={where}>{where}</span>
                    </span>
                    <span
                      className={`flex-1 min-w-0 truncate whitespace-pre ${
                        kind === "lua" || kind === "sequence" ? "font-mono text-[11.5px]" : "text-[12.5px]"
                      }`}
                    >
                      {row.snippet.map((s, j) =>
                        s.hit ? (
                          <mark key={j} className="fw-search-mark">
                            {s.text}
                          </mark>
                        ) : (
                          s.text
                        )
                      )}
                    </span>
                    {row.count > 1 && <span className="text-[11px] text-fw-muted">×{row.count}</span>}
                  </div>
                </React.Fragment>
              );
            })}
          </div>
        </div>

        <div className="flex items-center gap-4 px-3.5 py-2 border-t border-fw-border text-[11px] text-fw-muted">
          <span><kbd className="fw-kbd">↑</kbd> <kbd className="fw-kbd">↓</kbd> choose</span>
          <span><kbd className="fw-kbd">Enter</kbd> go to it</span>
          <span><kbd className="fw-kbd">Esc</kbd> close</span>
          <span className="ml-auto truncate">
            <kbd className="fw-kbd">*</kbd> stands for any text, like <span className="text-fw-text">lantern*</span> or{" "}
            <span className="text-fw-text">Audio*(*)</span>
          </span>
        </div>
      </div>
    </div>
  );
}
