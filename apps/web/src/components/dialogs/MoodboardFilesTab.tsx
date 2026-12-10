import React, { useMemo, useRef, useState } from "react";
import type { Moodboard } from "@freewrite/core";
import { AlertTriangle, CheckCircle, Download, Loader2, Palette, Upload } from "lucide-react";
import { useProjectStore } from "../../stores/projectStore";
import { useMoodboardStore } from "../../stores/moodboardStore";
import { collaborationManager } from "../../features/collaboration/collaborationManager";
import { guardProjectFiles } from "../../features/collaboration/fileAccess";
import { playUiSound } from "../../features/audio/uiSounds";
import { toast } from "../../stores/feedbackStore";
import {
  MOODBOARD_EXPORT_FORMATS,
  MOODBOARD_IMPORT_ACCEPT,
  downloadBlob,
  exportMoodboards,
  importMoodboardFiles,
  type MoodboardExportFormat,
} from "../../features/moodboardFiles/moodboardFiles";
import type { ExportBackground } from "../../features/moodboardFiles/render";

const FORMAT_HINTS: Record<MoodboardExportFormat, string> = {
  png: "A picture of each board. Several boards download as a .zip.",
  jpg: "A smaller picture of each board, without transparency. Several boards download as a .zip.",
  pdf: "One PDF, one page per board.",
  pur: "A PureRef scene per board: pictures and notes stay movable, drawings and links become one picture on top. Several boards download as a .zip.",
  tldr: "One tldraw file, one page per board: notes, pictures, videos, drawings, links and group boxes stay editable.",
};

const BACKGROUNDS: { id: ExportBackground; label: string }[] = [
  { id: "light", label: "Light" },
  { id: "dark", label: "Dark" },
  { id: "transparent", label: "Transparent" },
];

/** A title not used by another board yet: "Name", then "Name (2)", ... */
function uniqueTitle(title: string, taken: Set<string>): string {
  let t = title;
  for (let n = 2; taken.has(t.toLowerCase()); n++) t = `${title} (${n})`;
  taken.add(t.toLowerCase());
  return t;
}

const chip = (on: boolean) =>
  `px-2.5 py-1 rounded border text-[11px] font-medium transition-colors ${
    on ? "border-fw-accent bg-fw-accent/15 text-fw-accent" : "border-fw-border text-fw-muted hover:text-fw-text hover:border-fw-text"
  }`;

/** The Moodboards tab of the import/export window (#22). */
export function MoodboardFilesTab() {
  const project = useProjectStore((s) => s.project);
  const boards = useMemo(
    () => [...(project?.moodboards ?? [])].sort((a, b) => a.title.localeCompare(b.title, undefined, { numeric: true })),
    [project?.moodboards]
  );
  const activeId = useMoodboardStore((s) => s.activeMoodboardId);
  const [selected, setSelected] = useState<Set<string>>(() =>
    new Set(activeId && boards.some((b) => b.id === activeId) ? [activeId] : boards.map((b) => b.id))
  );
  const [format, setFormat] = useState<MoodboardExportFormat>("png");
  const [background, setBackground] = useState<ExportBackground>("light");
  const [busy, setBusy] = useState<"export" | "import" | null>(null);
  const [pending, setPending] = useState<{ boards: Moodboard[]; warnings: string[] } | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const chosen = boards.filter((b) => selected.has(b.id));
  const toggle = (id: string) =>
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const transparentOk = format === "png" || format === "pur";
  const showBackground = format === "png" || format === "jpg" || format === "pdf";

  const runExport = async (e: React.MouseEvent<HTMLButtonElement>) => {
    if (!chosen.length || !guardProjectFiles("export", e.currentTarget)) return;
    setBusy("export");
    try {
      const out = await exportMoodboards(chosen, format, {
        background: !transparentOk && background === "transparent" ? "light" : background,
        projectName: project?.project.name,
      });
      downloadBlob(out.blob, out.fileName);
      playUiSound("success");
      if (out.warnings.length) toast(out.warnings.join(" "), "warning");
    } catch (err) {
      playUiSound("error");
      toast(`Export failed: ${(err as Error).message}`, "error");
    } finally {
      setBusy(null);
    }
  };

  const readFiles = async (files: File[]) => {
    if (!files.length) return;
    setBusy("import");
    try {
      const res = await importMoodboardFiles(files);
      setPending(res);
      playUiSound(res.boards.length ? "notify" : "error");
    } finally {
      setBusy(null);
    }
  };

  const confirmImport = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (!pending?.boards.length || !guardProjectFiles("import", e.currentTarget)) return;
    const taken = new Set((project?.moodboards ?? []).map((b) => b.title.toLowerCase()));
    const added = pending.boards.map((b) => ({ ...b, title: uniqueTitle(b.title, taken) }));
    useProjectStore.getState().setMoodboards((list) => [...list, ...added]);
    for (const b of added) collaborationManager.syncMoodboard(b);
    playUiSound("create");
    toast(`Added ${added.length} moodboard${added.length === 1 ? "" : "s"}.`, "success");
    setSelected((s) => new Set([...s, ...added.map((b) => b.id)]));
    setPending(null);
  };

  return (
    <div className="space-y-4">
      {/* Export */}
      <div className="p-3 bg-fw-bg rounded border border-fw-border space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5 font-semibold text-fw-text">
            <Palette size={15} className="text-pink-400" />
            <span>Export moodboards</span>
          </div>
          {boards.length > 1 && (
            <div className="flex gap-2 text-[10px]">
              <button className="text-fw-muted hover:text-fw-text" onClick={() => setSelected(new Set(boards.map((b) => b.id)))}>
                All
              </button>
              <button className="text-fw-muted hover:text-fw-text" onClick={() => setSelected(new Set())}>
                None
              </button>
            </div>
          )}
        </div>

        {boards.length ? (
          <div className="max-h-36 overflow-y-auto rounded border border-fw-border/70 divide-y divide-fw-border/40" data-testid="mb-export-list">
            {boards.map((b) => (
              <label key={b.id} className="flex items-center gap-2 px-2 py-1.5 cursor-pointer hover:bg-fw-panel/60">
                <input type="checkbox" checked={selected.has(b.id)} onChange={() => toggle(b.id)} className="accent-[rgb(var(--fw-accent))]" />
                <span className="flex-1 truncate text-fw-text">
                  {b.title.includes("/") && <span className="text-fw-muted">{b.title.slice(0, b.title.lastIndexOf("/") + 1)}</span>}
                  {b.title.slice(b.title.lastIndexOf("/") + 1)}
                </span>
                <span className="text-[10px] text-fw-muted">
                  {b.items.length} item{b.items.length === 1 ? "" : "s"}
                  {b.strokes.length ? ` · ${b.strokes.length} stroke${b.strokes.length === 1 ? "" : "s"}` : ""}
                </span>
              </label>
            ))}
          </div>
        ) : (
          <p className="text-[11px] text-fw-muted">No moodboards yet. Create one from the Documents section, or import one below.</p>
        )}

        <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Format">
          {MOODBOARD_EXPORT_FORMATS.map((f) => (
            <button
              key={f.id}
              role="radio"
              aria-checked={format === f.id}
              className={chip(format === f.id)}
              onClick={() => {
                playUiSound("click");
                setFormat(f.id);
              }}
            >
              {f.label}
              <span className="ml-1 font-mono text-[9px] opacity-70">.{f.ext}</span>
            </button>
          ))}
        </div>
        <p className="text-[10px] text-fw-muted leading-relaxed">{FORMAT_HINTS[format]}</p>

        {showBackground && (
          <div className="flex items-center gap-1.5">
            <span className="text-[10px] text-fw-muted mr-1">Background</span>
            {BACKGROUNDS.filter((b) => b.id !== "transparent" || transparentOk).map((b) => (
              <button key={b.id} className={chip(background === b.id)} onClick={() => setBackground(b.id)}>
                {b.label}
              </button>
            ))}
          </div>
        )}

        <button
          onClick={runExport}
          disabled={!chosen.length || busy !== null}
          className="flex items-center justify-center gap-1.5 w-full py-1.5 bg-fw-accent hover:bg-fw-accent-hover disabled:opacity-50 disabled:cursor-not-allowed text-white rounded font-medium text-xs transition-colors"
        >
          {busy === "export" ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />}
          <span>
            {busy === "export"
              ? "Exporting…"
              : `Export ${chosen.length} board${chosen.length === 1 ? "" : "s"} as ${MOODBOARD_EXPORT_FORMATS.find((f) => f.id === format)!.label}`}
          </span>
        </button>
      </div>

      {/* Import */}
      <div className="p-3 bg-fw-bg rounded border border-fw-border space-y-3">
        <div className="flex items-center gap-1.5 font-semibold text-fw-text">
          <Upload size={15} className="text-pink-400" />
          <span>Import moodboards</span>
        </div>
        {!pending ? (
          <label
            onClick={(e) => {
              if (!guardProjectFiles("import", e.currentTarget)) e.preventDefault();
            }}
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              if (guardProjectFiles("import", e.currentTarget)) void readFiles([...e.dataTransfer.files]);
            }}
            className={`flex flex-col items-center justify-center p-5 border-2 border-dashed rounded cursor-pointer transition-colors group ${
              dragOver ? "border-fw-accent bg-fw-accent/10" : "border-fw-border hover:border-fw-accent"
            }`}
          >
            {busy === "import" ? (
              <Loader2 size={22} className="text-fw-accent mb-2 animate-spin" />
            ) : (
              <Upload size={22} className="text-fw-muted group-hover:text-fw-accent mb-2" />
            )}
            <span className="text-xs font-medium text-fw-text mb-0.5">
              {busy === "import" ? "Reading…" : "Click to choose or drop files"}
            </span>
            <span className="text-[10px] text-fw-muted text-center">
              tldraw (.tldr), PureRef (.pur), PDF, PNG or JPG. Each page of a tldraw or PDF file becomes its own board, named file/page.
            </span>
            <input
              ref={inputRef}
              type="file"
              multiple
              accept={MOODBOARD_IMPORT_ACCEPT}
              className="hidden"
              onChange={(e) => {
                void readFiles([...(e.target.files ?? [])]);
                e.target.value = "";
              }}
            />
          </label>
        ) : (
          <div className="space-y-2.5" data-testid="mb-import-preview">
            <div className="flex items-center justify-between">
              <div className={`flex items-center gap-1.5 font-semibold ${pending.boards.length ? "text-green-400" : "text-amber-300"}`}>
                {pending.boards.length ? <CheckCircle size={15} /> : <AlertTriangle size={15} />}
                <span>
                  {pending.boards.length
                    ? `${pending.boards.length} board${pending.boards.length === 1 ? "" : "s"} ready to add`
                    : "Nothing to import"}
                </span>
              </div>
              <button onClick={() => setPending(null)} className="text-xs text-fw-muted hover:text-fw-text">
                Choose other files
              </button>
            </div>
            {pending.boards.length > 0 && (
              <ul className="max-h-32 overflow-y-auto rounded border border-fw-border/70 divide-y divide-fw-border/40">
                {pending.boards.map((b) => (
                  <li key={b.id} className="flex items-center gap-2 px-2 py-1.5">
                    <span className="flex-1 truncate">
                      {b.title.includes("/") && <span className="text-fw-muted">{b.title.slice(0, b.title.lastIndexOf("/") + 1)}</span>}
                      {b.title.slice(b.title.lastIndexOf("/") + 1)}
                    </span>
                    <span className="text-[10px] text-fw-muted">
                      {b.items.length} item{b.items.length === 1 ? "" : "s"}
                      {b.strokes.length ? ` · ${b.strokes.length} stroke${b.strokes.length === 1 ? "" : "s"}` : ""}
                      {b.links.length ? ` · ${b.links.length} link${b.links.length === 1 ? "" : "s"}` : ""}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {pending.warnings.length > 0 && (
              <div className="p-2 bg-amber-950/20 border border-amber-800/40 text-amber-300 rounded text-[10px] space-y-0.5">
                {pending.warnings.map((w, i) => (
                  <div key={i}>{w}</div>
                ))}
              </div>
            )}
            {pending.boards.length > 0 && (
              <button
                onClick={confirmImport}
                className="w-full py-2 bg-green-600 hover:bg-green-500 text-white rounded font-medium text-xs transition-colors shadow"
              >
                Add to project
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
