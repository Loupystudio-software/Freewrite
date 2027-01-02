import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Compass, CornerUpRight, FileSpreadsheet, Languages, MessageSquare, Search, User, X } from "lucide-react";
import {
  collectTranslationRows,
  getTranslation,
  translationState,
  type TranslationRow,
  type TranslationState,
} from "@freewrite/core";
import { useProjectStore } from "../../stores/projectStore";
import { languageLabel, useProjectLanguages, useShownLanguage, useTranslationStore } from "../../stores/translationStore";
import { useLockedFiles, useMyRole, roleCanEditFile } from "../../features/collaboration/roles";
import { openTarget } from "../../features/search/openTarget";
import { writeTranslation } from "../../features/translation/writeTranslation";
import { useModalSound } from "../../features/audio/useModalSound";
import { LanguageSwitch } from "./LanguageSwitch";
import { OutdatedNotice } from "./OutdatedNotice";

/** Rows drawn at first, and added each time the end of the list comes near. */
const PAGE = 60;
const NONE: ReadonlySet<string> = new Set();

const FILE_ICON = { conversation: MessageSquare, actors: User, items: Compass };
const NOTHING: Record<"all" | TranslationState, string> = {
  all: "There is no text to translate here.",
  missing: "Nothing is missing here.",
  outdated: "No translation is outdated here.",
  done: "",
};

type Filter = "all" | "missing" | "outdated";
interface Count {
  total: number;
  missing: number;
  outdated: number;
}

function goTo(row: TranslationRow) {
  useTranslationStore.getState().setTableOpen(false);
  openTarget(row.kind === "entry" ? { type: "node", conversationId: row.file.id, id: row.recordId } : { type: row.kind, id: row.recordId });
}

const FileButton = React.memo(function FileButton({
  id,
  title,
  type,
  left,
  on,
  onPick,
}: {
  id: string | null;
  title: string;
  type?: keyof typeof FILE_ICON;
  left: number;
  on: boolean;
  onPick: (id: string | null) => void;
}) {
  const Icon = type && FILE_ICON[type];
  return (
    <button
      type="button"
      aria-pressed={on}
      title={title}
      onClick={() => onPick(id)}
      className={`w-full flex items-center gap-2 h-[25px] px-2 rounded text-left text-xs transition-colors ${
        on ? "bg-fw-accent text-white" : "text-fw-text hover:bg-fw-bg"
      }`}
    >
      {Icon && <Icon size={12} className="shrink-0" />}
      <span className="flex-1 truncate">{title}</span>
      {left > 0 && (
        <span className={`text-[11px] tabular-nums ${on ? "" : "text-amber-400"}`} title="Missing or outdated">
          {left.toLocaleString()}
        </span>
      )}
    </button>
  );
});

const Row = React.memo(function Row({
  row,
  code,
  language,
  editable,
  onFocus,
}: {
  row: TranslationRow;
  code: string;
  language: string;
  editable: boolean;
  onFocus: (key: string) => void;
}) {
  const found = getTranslation(row.fields, row.text, code);
  const script = row.text.optional;
  const label = row.text.base === "" ? "" : row.text.label;
  return (
    <fieldset disabled={!editable} className="grid grid-cols-[8.5rem_minmax(0,1fr)_minmax(0,1fr)] gap-3 px-3.5 py-2 border-b border-fw-border/50 min-w-0">
      <div className="min-w-0 text-[11px] text-fw-muted">
        <div className="flex items-center gap-1">
          <span className="truncate text-fw-text" title={row.speaker || row.where}>
            {row.speaker || row.where}
          </span>
          {/* Not a button element: it has to work while the row is read-only. */}
          <a
            href="#"
            onClick={(e) => {
              e.preventDefault();
              goTo(row);
            }}
            title="Go to it"
            aria-label={`Go to ${row.where}`}
            className="shrink-0 p-0.5 text-fw-muted hover:text-fw-text"
          >
            <CornerUpRight size={11} />
          </a>
        </div>
        <div className="truncate">{[row.speaker && row.where, label].filter(Boolean).join(" · ")}</div>
      </div>
      <div className={`whitespace-pre-wrap break-words leading-relaxed select-text ${script ? "font-mono text-[11px]" : "text-xs"}`}>
        {row.text.original}
      </div>
      <div className="min-w-0">
        <textarea
          data-translation-box={found ? (found.outdated ? "outdated" : "done") : "missing"}
          aria-label={`${row.text.label} of ${row.where} in ${language}`}
          lang={code.replace(/_/g, "-")}
          dir="auto"
          rows={Math.min(8, Math.max(row.text.original.split("\n").length, Math.ceil(row.text.original.length / 45)))}
          value={found?.text ?? ""}
          placeholder="Missing"
          onFocus={() => onFocus(row.key)}
          onChange={(e) => writeTranslation(row, code, e.target.value)}
          className={`block w-full bg-fw-bg border rounded px-2 py-1 leading-relaxed text-fw-text resize-y focus:outline-none focus:border-fw-accent ${
            script ? "font-mono text-[11px]" : "text-xs"
          } ${found?.outdated ? "border-amber-500/70" : "border-fw-border"} placeholder:text-amber-400/80 placeholder:italic`}
        />
        {found?.outdated && <OutdatedNotice translation={found} onKeep={() => writeTranslation(row, code, found.text)} />}
      </div>
    </fieldset>
  );
});

/** Every text of the project beside its translation, to find and fill what is missing or outdated (issue #194). */
export function TranslationWindow({ onOpenFiles }: { onOpenFiles: () => void }) {
  useModalSound();
  const project = useProjectStore((s) => s.project);
  const languages = useProjectLanguages();
  const language = useShownLanguage() ?? languages[0];
  const { setLanguage, setTableOpen, setLanguagesOpen } = useTranslationStore.getState();
  const role = useMyRole();
  const locks = useLockedFiles();
  const [scope, setScope] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(PAGE);
  const listRef = useRef<HTMLDivElement>(null);
  const code = language?.code ?? "";
  const close = () => setTableOpen(false);

  // The table always shows a language, so the picker has to name it.
  useEffect(() => {
    if (code) setLanguage(code);
  }, [code, setLanguage]);

  const allRows = useMemo(() => (project ? collectTranslationRows(project) : []), [project?.actors, project?.items, project?.conversations]);

  const { rows, states, files, all } = useMemo(() => {
    const states = new Map<string, TranslationState>();
    const files = new Map<string, Count & { file: TranslationRow["file"] }>();
    const all: Count = { total: 0, missing: 0, outdated: 0 };
    const rows: TranslationRow[] = [];
    for (const row of code ? allRows : []) {
      const state = translationState(row, code);
      // A sequence only matters here once this language has its own.
      if (row.text.optional && state === "missing") continue;
      rows.push(row);
      states.set(row.key, state);
      let file = files.get(row.file.id);
      if (!file) files.set(row.file.id, (file = { file: row.file, total: 0, missing: 0, outdated: 0 }));
      for (const n of [file, all]) {
        n.total++;
        if (state !== "done") n[state]++;
      }
    }
    return { rows, states, files, all };
  }, [allRows, code]);

  // A row someone is writing in stays in the list, even once it is no longer missing.
  // Forgotten when the list changes.
  const signature = `${code}|${scope}|${filter}|${query}`;
  const [held, setHeld] = useState<{ list: string; keys: ReadonlySet<string> }>({ list: "", keys: new Set() });
  const kept = held.list === signature ? held.keys : NONE;
  const keep = useCallback(
    (key: string) =>
      setHeld((h) => {
        const keys = h.list === signature ? h.keys : NONE;
        return keys.has(key) ? h : { list: signature, keys: new Set(keys).add(key) };
      }),
    [signature]
  );
  useEffect(() => {
    setLimit(PAGE);
    if (listRef.current) listRef.current.scrollTop = 0;
  }, [signature]);

  const text = query.trim().toLowerCase();
  const matching = useMemo(
    () =>
      rows.filter((row) => {
        if (scope && row.file.id !== scope) return false;
        if (kept.has(row.key)) return true;
        if (filter !== "all" && states.get(row.key) !== filter) return false;
        if (!text) return true;
        const translated = getTranslation(row.fields, row.text, code)?.text ?? "";
        return [row.text.original, translated, row.speaker, row.where].some((x) => x.toLowerCase().includes(text));
      }),
    [rows, states, scope, filter, text, kept, code]
  );
  const shown = matching.slice(0, limit);
  const count: Count = scope ? files.get(scope) ?? { total: 0, missing: 0, outdated: 0 } : all;
  const written = all.total - all.missing;

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      close();
    } else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
      // On to the next text that still needs work.
      e.preventDefault();
      const boxes = [...(listRef.current?.querySelectorAll<HTMLTextAreaElement>("[data-translation-box]") ?? [])];
      const next = boxes.slice(boxes.indexOf(e.target as HTMLTextAreaElement) + 1).find((b) => b.dataset.translationBox !== "done");
      next?.focus();
      next?.scrollIntoView({ block: "center" });
    }
  };

  const tab = (id: Filter, label: string, n: number) => (
    <button
      key={id}
      type="button"
      aria-pressed={filter === id}
      onClick={() => setFilter(id)}
      className={`h-7 px-2.5 rounded border text-[11px] whitespace-nowrap transition-colors ${
        filter === id ? "bg-fw-accent text-white border-transparent" : "border-fw-border text-fw-muted hover:text-fw-text hover:border-fw-text"
      }`}
    >
      {label} <span className="tabular-nums">{n.toLocaleString()}</span>
    </button>
  );

  return (
    <div className="fw-modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4" onKeyDown={onKeyDown}>
      <div
        role="dialog"
        aria-label="Translation"
        className="fw-modal-panel bg-fw-panel border border-fw-border rounded-lg w-full max-w-6xl h-[88vh] flex flex-col shadow-2xl overflow-hidden text-xs text-fw-text"
      >
        <div className="flex items-center gap-3 px-4 py-3 border-b border-fw-border">
          <Languages size={16} className="text-fw-accent" />
          <h2 className="text-sm font-semibold">Translation</h2>
          {language && <LanguageSwitch required />}
          {language && all.total > 0 && (
            <div className="flex items-center gap-2 text-[11px] text-fw-muted" role="status">
              <div className="w-28 h-1.5 rounded-full bg-fw-bg overflow-hidden" aria-hidden>
                <div className="h-full bg-fw-accent" style={{ width: `${(written / all.total) * 100}%` }} />
              </div>
              {written.toLocaleString()} of {all.total.toLocaleString()} translated
            </div>
          )}
          <button
            type="button"
            onClick={onOpenFiles}
            title="Export or import one CSV per language"
            className="ml-auto flex items-center gap-1.5 h-7 px-2.5 border border-fw-border hover:border-fw-text rounded transition-colors"
          >
            <FileSpreadsheet size={12} />
            CSV files…
          </button>
          <button type="button" onClick={close} title="Close (Esc)" aria-label="Close" className="p-1 text-fw-muted hover:text-fw-text">
            <X size={16} />
          </button>
        </div>

        {!language ? (
          <div className="flex-1 flex flex-col items-center justify-center gap-3 text-fw-muted">
            <Languages size={30} className="opacity-40" />
            <span>Add a language to translate this project.</span>
            <button
              type="button"
              autoFocus
              onClick={() => setLanguagesOpen(true)}
              className="px-3 py-1.5 bg-fw-accent text-white rounded hover:bg-fw-accent-hover transition-colors"
            >
              Add a language…
            </button>
          </div>
        ) : (
          <div className="flex-1 flex min-h-0">
            <div className="w-52 shrink-0 border-r border-fw-border p-2 overflow-y-auto" role="group" aria-label="Where">
              <FileButton id={null} title="Whole project" left={all.missing + all.outdated} on={!scope} onPick={setScope} />
              <div className="my-1.5 border-t border-fw-border" />
              {[...files.values()].map(({ file, missing, outdated }) => (
                <FileButton key={file.id} id={file.id} title={file.title} type={file.type} left={missing + outdated} on={scope === file.id} onPick={setScope} />
              ))}
            </div>

            <div className="flex-1 min-w-0 flex flex-col">
              <div className="flex items-center gap-1.5 px-3.5 py-2 border-b border-fw-border">
                {tab("all", "All", count.total)}
                {tab("missing", "Missing", count.missing)}
                {tab("outdated", "Outdated", count.outdated)}
                <label className="ml-auto w-56 flex items-center gap-2 h-7 px-2 bg-fw-bg border border-fw-border focus-within:border-fw-accent rounded">
                  <Search size={12} className="shrink-0 text-fw-muted" />
                  <input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Text or speaker"
                    aria-label="Find a text or speaker"
                    className="flex-1 min-w-0 bg-transparent focus:outline-none"
                  />
                </label>
              </div>
              <div
                ref={listRef}
                className="flex-1 overflow-y-auto"
                onScroll={(e) => {
                  const el = e.currentTarget;
                  if (shown.length < matching.length && el.scrollHeight - el.scrollTop - el.clientHeight < 800) setLimit(shown.length + PAGE);
                }}
              >
                {!shown.length && (
                  <div className="h-full flex items-center justify-center text-fw-muted">{text ? "No text matches." : NOTHING[filter]}</div>
                )}
                {shown.map((row, i) => (
                  <React.Fragment key={row.key}>
                    {!scope && shown[i - 1]?.file.id !== row.file.id && (
                      <div className="sticky top-0 z-10 px-3.5 py-1.5 bg-fw-panel border-b border-fw-border font-semibold truncate">{row.file.title}</div>
                    )}
                    <Row
                      row={row}
                      code={code}
                      language={languageLabel(language)}
                      editable={roleCanEditFile(role, row.kind === "entry" && locks.has(row.file.id))}
                      onFocus={keep}
                    />
                  </React.Fragment>
                ))}
              </div>
            </div>
          </div>
        )}

        {language && (
          <div className="flex items-center gap-4 px-3.5 py-2 border-t border-fw-border text-[11px] text-fw-muted">
            <span>
              <kbd className="fw-kbd">Ctrl</kbd> <kbd className="fw-kbd">Enter</kbd> next missing or outdated text
            </span>
            <span>
              <kbd className="fw-kbd">Esc</kbd> close
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
