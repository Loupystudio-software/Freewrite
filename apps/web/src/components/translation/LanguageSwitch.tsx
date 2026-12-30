import React from "react";
import { Languages } from "lucide-react";
import { useProjectStore } from "../../stores/projectStore";
import { languageLabel, useProjectLanguages, useShownLanguage, useTranslationStore } from "../../stores/translationStore";

/** Picks the language shown under the original texts. Only opens the Languages window while the project has none. */
export function LanguageSwitch({ className = "", required }: { className?: string; /** No "original only" choice. */ required?: boolean }) {
  const languages = useProjectLanguages();
  const shown = useShownLanguage();
  const main = useProjectStore((s) => s.project?.localization?.mainLanguage);
  const { setLanguage, setLanguagesOpen } = useTranslationStore.getState();

  if (languages.length === 0) {
    return (
      <button
        type="button"
        onClick={() => setLanguagesOpen(true)}
        className={`flex items-center gap-1 text-[11px] text-fw-muted hover:text-fw-text transition-colors ${className}`}
      >
        <Languages size={12} /> Translate…
      </button>
    );
  }
  return (
    <label className={`flex items-center gap-1.5 text-[11px] text-fw-muted min-w-0 ${className}`} title="Show the translation under each original text">
      <Languages size={12} className="shrink-0" />
      <select
        aria-label="Translation language"
        value={shown?.code ?? ""}
        onChange={(e) => {
          if (e.target.value === "\u0000edit") setLanguagesOpen(true);
          else setLanguage(e.target.value || null);
        }}
        className="min-w-0 max-w-full bg-fw-bg border border-fw-border rounded px-1.5 py-0.5 text-[11px] text-fw-text focus:outline-none focus:border-fw-accent"
      >
        {!required && <option value="">{main ? `${main} (original)` : "Original"}</option>}
        {languages.map((l) => (
          <option key={l.code} value={l.code}>
            {languageLabel(l)}
          </option>
        ))}
        <option value={"\u0000edit"}>Edit languages…</option>
      </select>
    </label>
  );
}
