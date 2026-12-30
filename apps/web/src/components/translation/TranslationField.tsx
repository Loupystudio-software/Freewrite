import React, { useState } from "react";
import { AlertTriangle, Check, Plus } from "lucide-react";
import { getTranslation, setTranslation, type CustomField, type TranslatableText } from "@freewrite/core";
import { languageLabel, useShownLanguage } from "../../stores/translationStore";

interface Props {
  text: TranslatableText;
  fields: CustomField[] | undefined;
  onChange: (fields: CustomField[]) => void;
  /** Lines of the text box; 1 is a single-line input. */
  rows?: number;
  /** Shows the original above the box, where the editor doesn't show it already. */
  showOriginal?: boolean;
}

/** One text in the picked language. Shows nothing while no language is picked. */
export function TranslationField({ text, fields, onChange, rows = 1, showOriginal }: Props) {
  const language = useShownLanguage();
  const [adding, setAdding] = useState(false);
  if (!language) return null;

  const name = languageLabel(language);
  const found = getTranslation(fields, text, language.code);
  const write = (value: string) => onChange(setTranslation(fields, text, language.code, value));

  if (!found && !text.original.trim() && !text.optional) return null;
  if (text.optional && !found && !adding) {
    return (
      <button
        type="button"
        onClick={() => setAdding(true)}
        className="mt-1 flex items-center gap-1 text-[10px] text-fw-muted hover:text-fw-text transition-colors"
      >
        <Plus size={10} /> {text.label} for {name}
      </button>
    );
  }

  const box = {
    "aria-label": `${text.label} in ${name}`,
    lang: language.code.replace(/_/g, "-"),
    dir: "auto" as const,
    value: found?.text ?? "",
    placeholder: "Not translated: the original is used",
    autoFocus: adding,
    className:
      "w-full bg-fw-bg border border-fw-border rounded px-2 py-1 text-xs text-fw-text placeholder:italic focus:outline-none focus:border-fw-accent",
  };

  return (
    <div className="mt-1.5 border-l-2 border-fw-accent/60 pl-2" data-translation={text.base || "Dialogue Text"}>
      <div className="flex items-center justify-between gap-2 mb-1 text-[11px]">
        <span className="text-fw-accent truncate">{showOriginal ? `${text.label} in ${name}` : name}</span>
        {!found && !text.optional && <span className="text-[10px] text-amber-400 shrink-0">Missing</span>}
      </div>
      {showOriginal && <div className="mb-1 text-[11px] text-fw-muted whitespace-pre-wrap break-words">{text.original}</div>}
      {rows > 1 ? (
        <textarea {...box} rows={rows} onChange={(e) => write(e.target.value)} className={`${box.className} py-1.5 resize-y leading-relaxed`} />
      ) : (
        <input {...box} type="text" onChange={(e) => write(e.target.value)} />
      )}
      {found?.outdated && (
        <div className="mt-1 flex items-start gap-1.5 text-[10px] text-amber-400 leading-relaxed">
          <AlertTriangle size={11} className="shrink-0 mt-px" />
          <span className="min-w-0 flex-1 break-words">
            The original has changed. This was written for: <span className="text-fw-muted">{found.source || "(no text)"}</span>
          </span>
          <button
            type="button"
            onClick={() => write(found.text)}
            title="Keep this translation for the new original"
            className="shrink-0 flex items-center gap-1 px-1.5 py-0.5 border border-fw-border rounded text-fw-text hover:bg-fw-panel transition-colors"
          >
            <Check size={10} /> Still right
          </button>
        </div>
      )}
    </div>
  );
}
