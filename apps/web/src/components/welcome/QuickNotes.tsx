import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { NotebookPen, ExternalLink, X, Eye, Pencil, Palette, Plus } from "lucide-react";
import type { Moodboard, Project } from "@freewrite/core";
import { MarkdownRenderer } from "../documents/markdownRenderer";
import { CompactMoodboard } from "../moodboard/MoodboardEditor";
import { toggleTodoLine } from "../../features/richtext/markdownInline";
import { playUiSound } from "../../features/audio/uiSounds";
import { handleMarkdownKeyDown } from "../../features/richtext/markdownEditing";
import { toast } from "../../stores/feedbackStore";
import { useMoodboardStore } from "../../stores/moodboardStore";
import { useSettingsStore } from "../../stores/settingsStore";
import { applyBoardChanges, boardOps, PendingBoardChanges } from "../../features/drawing/boardParts";
import { guardProjectFiles } from "../../features/collaboration/fileAccess";
import { openRecentFile } from "../../features/welcome/openFile";
import type { RecentFile } from "../../features/welcome/recentFiles";
import {
  canReadWithoutAsking,
  findQuickBoard,
  loadQuickNotes,
  newQuickBoard,
  onQuickNotesFlush,
  quickNotesText,
  saveQuickNotes,
  useQuickNotes,
  withQuickNotesText,
  type QuickEdits,
} from "../../features/welcome/quickNotes";

const SAVE_DELAY_MS = 700;

type Phase = "checking" | "locked" | "loading" | "ready" | "failed";
type Saving = "idle" | "pending" | "saving" | "saved" | "failed";

const noEdits = (): QuickEdits => ({ text: null, boards: new Map() });
const hasEdits = (e: QuickEdits) => e.text !== null || e.boards.size > 0;

/** Collects edits and saves them into the project file, a moment after the last one. */
function useQuickSaver(entry: RecentFile) {
  const [saving, setSaving] = useState<Saving>("idle");
  const entryRef = useRef(entry);
  entryRef.current = entry;
  const pending = useRef<QuickEdits>(noEdits());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Saves run one after another, so an older edit never lands after a newer one.
  const chain = useRef<Promise<void>>(Promise.resolve());

  const flush = useCallback((): Promise<void> => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const edits = pending.current;
    if (!hasEdits(edits)) return chain.current;
    pending.current = noEdits();
    setSaving("saving");
    chain.current = chain.current.then(async () => {
      try {
        await saveQuickNotes(entryRef.current, edits);
        setSaving(hasEdits(pending.current) ? "pending" : "saved");
      } catch (e) {
        // Kept, under anything newer, for the next save.
        const now = pending.current;
        now.text ??= edits.text;
        for (const [id, failed] of edits.boards) {
          const newer = now.boards.get(id);
          if (newer) newer.changes.restore(failed.changes);
          else now.boards.set(id, failed);
        }
        setSaving("failed");
        toast(`Quick notes could not be saved: ${(e as Error).message}`, "error");
      }
    });
    return chain.current;
  }, []);

  /** Records an edit in the pending ones, and saves soon. */
  const queue = useCallback(
    (record: (edits: QuickEdits) => void) => {
      record(pending.current);
      setSaving("pending");
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => void flush(), SAVE_DELAY_MS);
    },
    [flush]
  );

  // Opening a file, or leaving the welcome screen, saves what is left.
  useEffect(() => {
    const undo = onQuickNotesFlush(flush);
    return () => {
      undo();
      void flush();
    };
  }, [flush]);

  return { saving, queue, flush };
}

/**
 * Quick notes on the welcome screen (issues #151, #180): a light notepad or a
 * small live moodboard that writes into the pinned project chosen for it,
 * without opening the project.
 */
export function QuickNotes({ entry, style }: { entry: RecentFile; style?: React.CSSProperties }) {
  const setKey = useQuickNotes((s) => s.setKey);
  const boardId = useQuickNotes((s) => s.boardId);
  const setBoardId = useQuickNotes((s) => s.setBoardId);
  const kind = useSettingsStore((s) => s.quickNotesKind);
  const setKind = useSettingsStore((s) => s.setQuickNotesKind);
  const size = useSettingsStore((s) => s.quickNotesSize);
  const [phase, setPhase] = useState<Phase>("checking");
  // Preview (rendered Markdown) by default; the pencil/eye button switches.
  const [editing, setEditing] = useState(false);
  const { saving, queue, flush } = useQuickSaver(entry);
  const entryRef = useRef(entry);
  entryRef.current = entry;

  // The project as read, plus the edits made here. The ref is what edits build
  // on: several can come before the next render.
  const projectRef = useRef<Project | null>(null);
  const [project, setProjectState] = useState<Project | null>(null);
  const setProject = useCallback((next: Project) => {
    projectRef.current = next;
    setProjectState(next);
  }, []);

  const load = useCallback(async () => {
    setPhase("loading");
    try {
      setProject(await loadQuickNotes(entryRef.current));
      setPhase("ready");
    } catch (e) {
      setPhase("failed");
      toast(`Quick notes could not be read: ${(e as Error).message}`, "error");
    }
  }, [setProject]);

  // Reads at once when the browser still allows it; otherwise waits for a click.
  useEffect(() => {
    let alive = true;
    setPhase("checking");
    void canReadWithoutAsking(entry).then((ok) => {
      if (!alive) return;
      if (ok) void load();
      else setPhase("locked");
    });
    return () => {
      alive = false;
    };
    // Only when the chosen project changes, not on every refresh of its entry.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entry.key, load]);

  const ready = phase === "ready" && project ? project : null;
  const text = useMemo(() => (project ? quickNotesText(project) : ""), [project]);
  const board = ready && kind === "moodboard" ? findQuickBoard(ready, boardId) : undefined;

  const onText = (value: string) => {
    if (!projectRef.current) return;
    setProject(withQuickNotesText(projectRef.current, value));
    queue((edits) => (edits.text = value));
  };

  const ops = useMemo(
    () =>
      boardOps(
        (id) => projectRef.current?.moodboards?.find((b) => b.id === id),
        (id, part, changes) => {
          const p = projectRef.current;
          const before = p?.moodboards?.find((b) => b.id === id);
          if (!p || !before) return;
          const current = applyBoardChanges(before, part, changes);
          setProject({ ...p, moodboards: p.moodboards.map((b) => (b.id === id ? current : b)) });
          queue((edits) => {
            const e = edits.boards.get(id) ?? { changes: new PendingBoardChanges(), current };
            e.changes.add(part, changes);
            e.current = current;
            edits.boards.set(id, e);
          });
        }
      ),
    [queue, setProject]
  );

  const showBoard = (id: string) => {
    setBoardId(id);
    setKind("moodboard");
  };

  const createBoard = () => {
    const p = projectRef.current;
    if (!p) return;
    const created = newQuickBoard(p);
    setProject({ ...p, moodboards: [...(p.moodboards ?? []), created] });
    queue((edits) => edits.boards.set(created.id, { changes: new PendingBoardChanges(), current: created }));
    void flush();
    showBoard(created.id);
    playUiSound("create");
  };

  const status =
    saving === "pending" || saving === "saving" ? "Saving…" : saving === "saved" ? "Saved" : saving === "failed" ? "Not saved" : "";

  return (
    <section
      className="fw-welcome-rise fw-quick-notes w-[30rem] max-w-full bg-fw-panel/90 border border-fw-border rounded-md shadow backdrop-blur-sm flex flex-col"
      style={style}
      data-kind={kind}
      data-size={size}
      aria-label="Quick notes"
    >
      <header className="flex items-center gap-1.5 px-3 py-1.5 border-b border-fw-border text-fw-muted select-none">
        {kind === "moodboard" ? (
          <Palette size={12} className="shrink-0 text-fw-accent" />
        ) : (
          <NotebookPen size={12} className="shrink-0 text-fw-accent" />
        )}
        <span className="shrink-0 text-xs font-semibold uppercase tracking-wider">Quick notes</span>
        {ready && (
          <select
            value={kind === "document" ? "text" : board?.id ?? ""}
            onChange={(e) => {
              const v = e.target.value;
              if (v === "new") createBoard();
              else {
                playUiSound("select");
                if (v === "text") setKind("document");
                else showBoard(v);
              }
            }}
            aria-label="What quick notes show"
            title="Show the text notes or one of the project's moodboards"
            className="min-w-0 max-w-[11rem] truncate rounded border border-transparent bg-transparent py-0.5 text-[11px] text-fw-text hover:border-fw-border focus:border-fw-accent focus:outline-none"
          >
            {kind === "moodboard" && !board && (
              <option value="" disabled>
                Pick a moodboard
              </option>
            )}
            <option value="text" className="bg-fw-panel">
              Text notes
            </option>
            <optgroup label="Moodboards" className="bg-fw-panel">
              {(ready.moodboards ?? []).map((b) => (
                <option key={b.id} value={b.id}>
                  {b.title}
                </option>
              ))}
              <option value="new">New moodboard</option>
            </optgroup>
          </select>
        )}
        <span className="text-[11px] truncate normal-case" title={entry.fileName}>
          · {entry.name}
        </span>
        <span className={`ml-auto shrink-0 text-[10px] tabular-nums ${saving === "failed" ? "text-fw-error" : ""}`}>{status}</span>
        {ready && kind === "document" && (
          <button
            type="button"
            className="p-0.5 hover:text-fw-accent transition-colors"
            title={editing ? "Preview" : "Edit"}
            aria-pressed={editing}
            onClick={() => {
              playUiSound("click");
              if (editing) void flush();
              setEditing(!editing);
            }}
          >
            {editing ? <Eye size={12} /> : <Pencil size={12} />}
          </button>
        )}
        <button
          type="button"
          className="p-0.5 hover:text-fw-accent transition-colors"
          title={board ? `Open ${entry.name} on this moodboard` : `Open ${entry.name}`}
          onClick={async (e) => {
            if (!guardProjectFiles("open", e.currentTarget)) return;
            const opened = await openRecentFile(entryRef.current);
            if (opened && board) useMoodboardStore.getState().openMoodboard(board.id);
          }}
        >
          <ExternalLink size={12} />
        </button>
        <button
          type="button"
          className="p-0.5 hover:text-fw-error transition-colors"
          title="Stop using this project for quick notes (the notes stay in it)"
          onClick={async () => {
            await flush();
            playUiSound("foldClose");
            setKey(null);
          }}
        >
          <X size={12} />
        </button>
      </header>
      {!ready ? (
        <div
          className={`${kind === "moodboard" ? "fw-quick-board" : "fw-quick-notes-body h-36"} flex items-center justify-center text-xs text-fw-muted`}
        >
          {phase === "locked" || phase === "failed" ? (
            <button
              type="button"
              className="px-3 py-1.5 bg-fw-bg border border-fw-border rounded hover:border-fw-accent hover:text-fw-text transition-colors"
              onClick={() => void load()}
              title="The browser asks again for access to the file after a restart"
            >
              {phase === "failed" ? "Try again" : `Load notes from ${entry.fileName}`}
            </button>
          ) : (
            "Loading…"
          )}
        </div>
      ) : board ? (
        <div className="fw-quick-board relative overflow-hidden rounded-b-md">
          <CompactMoodboard key={board.id} board={board} ops={ops} project={ready} />
        </div>
      ) : kind === "moodboard" ? (
        <BoardChooser boards={ready.moodboards ?? []} onPick={showBoard} onCreate={createBoard} />
      ) : !editing ? (
        <div
          className="fw-quick-notes-body fw-quick-notes-preview h-36 overflow-y-auto px-3 py-2 text-sm text-fw-text select-text cursor-text"
          title="Double-click to edit"
          onDoubleClick={() => setEditing(true)}
        >
          {text.trim() ? (
            <MarkdownRenderer
              content={text}
              project={ready}
              onToggleTodo={(line) => {
                const next = toggleTodoLine(text, line);
                if (next !== text) {
                  onText(next);
                  void flush();
                }
              }}
            />
          ) : (
            <button type="button" className="text-xs text-fw-muted hover:text-fw-text" onClick={() => setEditing(true)}>
              Nothing yet. Click to write.
            </button>
          )}
        </div>
      ) : (
        <textarea
          autoFocus
          value={text}
          onChange={(e) => onText(e.target.value)}
          onBlur={() => void flush()}
          onKeyDown={handleMarkdownKeyDown}
          spellCheck
          placeholder={`Jot something down. It's saved in "${entry.name}", in its Quick notes document.`}
          className="fw-quick-notes-body h-36 resize-none bg-transparent px-3 py-2 text-sm text-fw-text placeholder:text-fw-muted outline-none select-text"
        />
      )}
    </section>
  );
}

/** Shown until a moodboard is picked for quick notes. */
function BoardChooser({ boards, onPick, onCreate }: { boards: Moodboard[]; onPick: (id: string) => void; onCreate: () => void }) {
  const button =
    "flex max-w-[14rem] items-center gap-1.5 rounded border border-fw-border bg-fw-bg px-2.5 py-1.5 text-xs text-fw-text hover:border-fw-accent transition-colors";
  return (
    <div className="fw-quick-board overflow-y-auto">
      <div className="flex min-h-full flex-col items-center justify-center gap-3 p-4">
        <div className="text-center text-xs text-fw-muted">
          {boards.length ? "Which moodboard should show here?" : "This project has no moodboard yet."}
        </div>
        <div className="flex flex-wrap justify-center gap-2">
          {boards.map((b) => (
            <button
              key={b.id}
              type="button"
              className={button}
              onClick={() => {
                playUiSound("select");
                onPick(b.id);
              }}
            >
              <Palette size={12} className="shrink-0 text-pink-400" />
              <span className="truncate">{b.title}</span>
            </button>
          ))}
          <button type="button" className={button} onClick={onCreate}>
            <Plus size={12} className="shrink-0 text-fw-accent" />
            New moodboard
          </button>
        </div>
      </div>
    </div>
  );
}
