import React, { useMemo, useState } from "react";
import { AlertTriangle, Download, FileText, Upload, X } from "lucide-react";
import type { LocalizationReport } from "@freewrite/core";
import { useProjectStore } from "../../stores/projectStore";
import { languageLabel, useProjectLanguages, useTranslationStore } from "../../stores/translationStore";
import { toast } from "../../stores/feedbackStore";
import { guardProjectFiles } from "../../features/collaboration/fileAccess";
import {
  applyLanguageFiles,
  exportLanguageFiles,
  importLanguageFiles,
  readLanguageFile,
  type PickedFile,
} from "../../features/translation/languageFiles";

const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

function summary(r: LocalizationReport): string {
  const parts = [
    r.added && `${r.added.toLocaleString()} new`,
    r.replaced && `${r.replaced.toLocaleString()} replaced`,
    r.same && `${r.same.toLocaleString()} unchanged`,
    r.empty && `${r.empty.toLocaleString()} not translated`,
  ].filter(Boolean);
  return parts.join(", ") || "No text in it";
}

interface Props {
  files: PickedFile[];
  onFiles: (files: PickedFile[]) => void;
}

/** One CSV per language, for translators and DS4U's Localization Import (issue #194). */
export function LanguageFilesTab({ files, onFiles }: Props) {
  const project = useProjectStore((s) => s.project);
  const languages = useProjectLanguages();
  const [off, setOff] = useState<ReadonlySet<string>>(new Set());
  const [dragOver, setDragOver] = useState(false);
  const picked = languages.filter((l) => !off.has(l.code)).map((l) => l.code);
  const reports = useMemo(() => (project && files.length ? applyLanguageFiles(project, files).reports : []), [project, files]);
  const changes = reports.reduce((n, r) => n + (r ? r.added + r.replaced : 0), 0);

  const read = async (list: FileList | null) => {
    if (list?.length) onFiles(await Promise.all([...list].map(readLanguageFile)));
  };

  return (
    <div className="space-y-4">
      <p className="text-fw-muted text-[11px] leading-relaxed">
        CSV files of the dialogue, actors and quests for each language, in the layout of Dialogue System's Localization Export.
        Send them to translators, or import them in Unity. That layout has no place for items.
      </p>

      <div className="p-3 bg-fw-bg rounded border border-fw-border space-y-3">
        <div className="flex items-center gap-1.5 font-semibold">
          <FileText size={15} className="text-green-400" />
          <span>Export</span>
        </div>
        {languages.length ? (
          <>
            <div className="flex flex-wrap gap-x-4 gap-y-1.5" role="group" aria-label="Languages to export">
              {languages.map((l) => (
                <label key={l.code} className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={!off.has(l.code)}
                    onChange={() => {
                      const next = new Set(off);
                      if (!next.delete(l.code)) next.add(l.code);
                      setOff(next);
                    }}
                    className="accent-fw-accent"
                  />
                  {languageLabel(l)}
                </label>
              ))}
            </div>
            <button
              onClick={(e) => {
                if (guardProjectFiles("export", e.currentTarget)) exportLanguageFiles(picked);
              }}
              disabled={!picked.length}
              className="flex items-center justify-center gap-1.5 w-full py-1.5 bg-fw-accent hover:bg-fw-accent-hover text-white rounded font-medium transition-colors disabled:opacity-50"
            >
              <Download size={13} />
              <span>Download {count(picked.length, "language")} (.zip)</span>
            </button>
          </>
        ) : (
          <div className="flex items-center justify-between gap-3 text-fw-muted">
            <span>This project has no languages yet.</span>
            <button
              onClick={() => useTranslationStore.getState().setLanguagesOpen(true)}
              disabled={!project}
              className="px-2.5 py-1 border border-fw-border hover:border-fw-text text-fw-text rounded transition-colors"
            >
              Add a language…
            </button>
          </div>
        )}
      </div>

      <div className="p-3 bg-fw-bg rounded border border-fw-border space-y-3">
        <div className="flex items-center gap-1.5 font-semibold">
          <Upload size={15} className="text-fw-accent" />
          <span>Import</span>
          {files.length > 0 && (
            <button onClick={() => onFiles([])} className="ml-auto font-normal text-fw-muted hover:text-fw-text">
              Choose other files
            </button>
          )}
        </div>
        {!files.length ? (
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
              if (guardProjectFiles("import", e.currentTarget)) void read(e.dataTransfer.files);
            }}
            className={`flex flex-col items-center p-4 border-2 border-dashed rounded cursor-pointer transition-colors ${
              dragOver ? "border-fw-accent bg-fw-accent/10" : "border-fw-border hover:border-fw-accent"
            }`}
          >
            <span className="font-medium">Choose or drop the translated CSVs</span>
            <span className="text-[10px] text-fw-muted">Several at once is fine. They go into the open project; nothing is removed.</span>
            <input type="file" accept=".csv" multiple onChange={(e) => void read(e.target.files)} className="hidden" />
          </label>
        ) : (
          <>
            <ul className="max-h-60 overflow-y-auto space-y-2" aria-label="Files to import">
              {files.map((f, i) => {
                const r = reports[i];
                return (
                  <li key={i} className="space-y-0.5">
                    <div className="flex justify-between gap-3">
                      <span className="font-mono truncate" title={f.name}>
                        {f.name}
                      </span>
                      {r && <span className="shrink-0 text-fw-muted">{summary(r)}</span>}
                    </div>
                    {f.problem && (
                      <div className="flex items-start gap-1 text-red-300">
                        <X size={12} className="shrink-0 mt-0.5" />
                        {f.problem}
                      </div>
                    )}
                    {r && r.outdated > 0 && (
                      <div className="text-amber-300">
                        {count(r.outdated, "original has", "originals have")} changed since the export. {r.outdated === 1 ? "It" : "They"} will show as outdated.
                      </div>
                    )}
                    {r && r.skipped.length > 0 && (
                      <details className="text-amber-300">
                        <summary className="cursor-pointer">
                          <AlertTriangle size={11} className="inline mr-1 -mt-0.5" />
                          {count(r.skipped.length, "translation")} will be left out
                        </summary>
                        <ul className="pl-4 pt-1 space-y-0.5 select-text">
                          {r.skipped.slice(0, 200).map((s) => (
                            <li key={s}>{s}</li>
                          ))}
                          {r.skipped.length > 200 && <li>and {(r.skipped.length - 200).toLocaleString()} more</li>}
                        </ul>
                      </details>
                    )}
                  </li>
                );
              })}
            </ul>
            <button
              onClick={(e) => {
                if (!guardProjectFiles("import", e.currentTarget)) return;
                const n = importLanguageFiles(files);
                onFiles([]);
                toast(`${count(n, "translation")} imported`, "success");
              }}
              disabled={!changes}
              className="w-full py-1.5 bg-fw-accent hover:bg-fw-accent-hover text-white rounded font-medium transition-colors disabled:opacity-50"
            >
              {changes ? `Import ${count(changes, "translation")}` : "Nothing new to import"}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
