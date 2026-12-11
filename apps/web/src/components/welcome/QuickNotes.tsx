import React, { useCallback, useEffect, useRef, useState } from "react";
import { NotebookPen, ExternalLink, X, Eye, Pencil } from "lucide-react";
import type { Project } from "@freewrite/core";
import { MarkdownRenderer } from "../documents/markdownRenderer";
import { toggleTodoLine } from "../../features/richtext/markdownInline";
import { playUiSound } from "../../features/audio/uiSounds";
import { handleMarkdownKeyDown } from "../../features/richtext/markdownEditing";
import { toast } from "../../stores/feedbackStore";
import { guardProjectFiles } from "../../features/collaboration/fileAccess";
import { openRecentFile } from "../../features/welcome/openFile";
import type { RecentFile } from "../../features/welcome/recentFiles";
import { canReadWithoutAsking, loadQuickNotes, saveQuickNotes, useQuickNotes } from "../../features/welcome/quickNotes";

const SAVE_DELAY_MS = 700;

type Phase = "checking" | "locked" | "loading" | "ready" | "failed";

/**
 * Quick notes on the welcome screen (issue #151): a light notepad that writes
 * into the pinned project chosen for it, without opening the project.
 */
export function QuickNotes({ entry, style }: { entry: RecentFile; style?: React.CSSProperties }) {
  const setKey = useQuickNotes((s) => s.setKey);
  const [phase, setPhase] = useState<Phase>("checking");
  const [text, setText] = useState("");
  // Preview (rendered Markdown) by default; the pencil/eye button switches.
  const [editing, setEditing] = useState(false);
  const [project, setProject] = useState<Project | null>(null);
  const [saving, setSaving] = useState<"idle" | "pending" | "saving" | "saved" | "failed">("idle");
  const pending = useRef<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const entryRef = useRef(entry);
  entryRef.current = entry;

  const load = useCallback(async () => {
    setPhase("loading");
    try {
      const notes = await loadQuickNotes(entryRef.current);
      setText(notes.text);
      setProject(notes.project);
      setPhase("ready");
    } catch (e) {
      setPhase("failed");
      toast(`Quick notes could not be read: ${(e as Error).message}`, "error");
    }
  }, []);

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

  // Saves run one after another, so an older text never lands after a newer one.
  const chain = useRef<Promise<void>>(Promise.resolve());
  const flush = useCallback((): Promise<void> => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const value = pending.current;
    if (value === null) return chain.current;
    pending.current = null;
    setSaving("saving");
    chain.current = chain.current.then(async () => {
      try {
        await saveQuickNotes(entryRef.current, value);
        setSaving(pending.current === null ? "saved" : "pending");
      } catch (e) {
        setSaving("failed");
        toast(`Quick notes could not be saved: ${(e as Error).message}`, "error");
      }
    });
    return chain.current;
  }, []);

  // Leaving the welcome screen (a project opens) saves what is left.
  useEffect(() => () => void flush(), [flush]);

  const onChange = (value: string) => {
    setText(value);
    pending.current = value;
    setSaving("pending");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), SAVE_DELAY_MS);
  };

  const status =
    saving === "pending" || saving === "saving" ? "Saving…" : saving === "saved" ? "Saved" : saving === "failed" ? "Not saved" : "";

  return (
    <section
      className="fw-welcome-rise fw-quick-notes w-[30rem] max-w-full bg-fw-panel/90 border border-fw-border rounded-md shadow backdrop-blur-sm flex flex-col"
      style={style}
      aria-label="Quick notes"
    >
      <header className="flex items-center gap-1.5 px-3 py-1.5 border-b border-fw-border text-fw-muted select-none">
        <NotebookPen size={12} className="text-fw-accent" />
        <span className="text-xs font-semibold uppercase tracking-wider">Quick notes</span>
        <span className="text-[11px] truncate normal-case" title={entry.fileName}>
          · {entry.name}
        </span>
        <span className={`ml-auto text-[10px] tabular-nums ${saving === "failed" ? "text-fw-error" : ""}`}>{status}</span>
        {phase === "ready" && (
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
          title={`Open ${entry.name}`}
          onClick={async (e) => {
            if (!guardProjectFiles("open", e.currentTarget)) return;
            await flush();
            await openRecentFile(entryRef.current);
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
      {phase === "ready" && !editing ? (
        <div
          className="fw-quick-notes-body fw-quick-notes-preview h-36 overflow-y-auto px-3 py-2 text-sm text-fw-text select-text cursor-text"
          title="Double-click to edit"
          onDoubleClick={() => setEditing(true)}
        >
          {text.trim() && project ? (
            <MarkdownRenderer
              content={text}
              project={project}
              onToggleTodo={(line) => {
                const next = toggleTodoLine(text, line);
                if (next !== text) {
                  onChange(next);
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
      ) : phase === "ready" ? (
        <textarea
          autoFocus
          value={text}
          onChange={(e) => onChange(e.target.value)}
          onBlur={() => void flush()}
          onKeyDown={handleMarkdownKeyDown}
          spellCheck
          placeholder={`Jot something down. It's saved in "${entry.name}", in its Quick notes document.`}
          className="fw-quick-notes-body h-36 resize-none bg-transparent px-3 py-2 text-sm text-fw-text placeholder:text-fw-muted outline-none select-text"
        />
      ) : (
        <div className="fw-quick-notes-body h-36 flex items-center justify-center text-xs text-fw-muted">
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
      )}
    </section>
  );
}
