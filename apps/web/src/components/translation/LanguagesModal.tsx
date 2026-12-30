import React, { useMemo, useState } from "react";
import { Languages, Plus, Trash2, X } from "lucide-react";
import { detectLanguages, languageCodeProblem, languageName, type ProjectLanguage } from "@freewrite/core";
import { useProjectStore } from "../../stores/projectStore";
import { confirmAction } from "../../stores/feedbackStore";
import { useProjectLanguages } from "../../stores/translationStore";
import { useCanEditFile } from "../../features/collaboration/roles";
import { playUiSound } from "../../features/audio/uiSounds";
import { useModalSound } from "../../features/audio/useModalSound";

/** Offered while typing; any other code works too. */
const COMMON = (
  "ar bg cs da de el en es es-MX fi fr fr-CA he hi hu id it ja ko ms nl no pl pt pt-BR ro ru sv th tr uk vi zh-Hans zh-Hant"
).split(" ").map((code) => ({ code, name: languageName(code) }));

/** What someone typed ("French", "fr", "French (fr)", "tlh") as a language. */
function readLanguage(typed: string): ProjectLanguage {
  const text = typed.trim();
  const known = COMMON.find(
    (l) => [l.code, l.name, `${l.name} (${l.code})`].some((x) => x.toLowerCase() === text.toLowerCase())
  );
  return known ?? { code: text, name: languageName(text) };
}

const input = "bg-fw-panel border border-fw-border rounded px-2.5 py-1.5 text-xs text-fw-text focus:outline-none focus:border-fw-accent";

/** The languages of the project: the one it is written in, and those it is translated into. */
export function LanguagesModal({ onClose }: { onClose: () => void }) {
  useModalSound();
  const project = useProjectStore((s) => s.project);
  const update = useProjectStore((s) => s.updateLocalization);
  const languages = useProjectLanguages();
  const editable = useCanEditFile(null);
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<string | null>(null);

  const found = useMemo(() => (project ? detectLanguages(project) : []), [project]);
  const count = (code: string) => found.find((f) => f.code === code)?.count ?? 0;
  const others = found.filter((f) => !languages.some((l) => l.code === f.code));

  const add = (language: ProjectLanguage) => {
    const problem = languageCodeProblem(language.code, languages);
    setError(problem);
    if (problem) return;
    update({ languages: [...languages, language] });
    setTyped("");
    playUiSound("create");
  };

  const remove = async (language: ProjectLanguage) => {
    const n = count(language.code);
    const ok =
      n === 0 ||
      (await confirmAction({
        title: `Remove ${language.name || language.code}?`,
        message: `Its ${n} ${n === 1 ? "translation stays" : "translations stay"} in the project as custom fields, and exports keep them. Add the language again to get them back here.`,
        confirmLabel: "Remove",
        danger: true,
      }));
    if (!ok) return;
    const now = useProjectStore.getState().project?.localization?.languages ?? [];
    update({ languages: now.filter((l) => l.code !== language.code) });
    playUiSound("delete");
  };

  return (
    <div className="fw-modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4">
      <div className="fw-modal-panel bg-fw-panel border border-fw-border rounded-lg w-full max-w-lg max-h-[85vh] flex flex-col shadow-2xl text-xs text-fw-text">
        <div className="flex items-center justify-between px-4 py-3 border-b border-fw-border">
          <div className="flex items-center gap-2">
            <Languages size={16} className="text-fw-accent" />
            <h2 className="text-sm font-semibold">Languages</h2>
          </div>
          <button onClick={onClose} aria-label="Close" className="p-1 text-fw-muted hover:text-fw-text rounded transition-colors">
            <X size={16} />
          </button>
        </div>

        <fieldset disabled={!editable} className="flex-1 overflow-y-auto p-4 space-y-5 min-w-0">
          <div>
            <label htmlFor="fw-main-language" className="block mb-1 text-fw-muted">
              The project is written in
            </label>
            <input
              id="fw-main-language"
              list="fw-language-names"
              value={project?.localization?.mainLanguage ?? ""}
              onChange={(e) => update({ mainLanguage: e.target.value })}
              placeholder="English"
              className={`w-full ${input}`}
            />
            <datalist id="fw-language-names">
              {COMMON.map((l) => (
                <option key={l.code} value={l.name} />
              ))}
            </datalist>
          </div>

          <div>
            <div className="mb-1 text-fw-muted">Translated into</div>
            {languages.length > 0 && (
              <ul className="mb-2 space-y-1">
                {languages.map((l) => (
                  <li key={l.code} className="flex items-center gap-2 bg-fw-bg border border-fw-border rounded px-2 py-1">
                    <input
                      aria-label={`Name of ${l.code}`}
                      value={l.name}
                      placeholder={l.code}
                      onChange={(e) => update({ languages: languages.map((x) => (x.code === l.code ? { ...x, name: e.target.value } : x)) })}
                      className="flex-1 min-w-0 bg-transparent py-0.5 focus:outline-none"
                    />
                    <span className="font-mono text-[11px] text-fw-muted" title="Language code, as DS4U uses it">
                      {l.code}
                    </span>
                    <span className="w-24 text-right text-[11px] text-fw-muted">
                      {count(l.code)} translated
                    </span>
                    <button
                      type="button"
                      onClick={() => void remove(l)}
                      title={`Remove ${l.name || l.code}`}
                      aria-label={`Remove ${l.name || l.code}`}
                      className="p-1 text-fw-muted hover:text-red-400 transition-colors"
                    >
                      <Trash2 size={12} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                add(readLanguage(typed));
              }}
            >
              <input
                list="fw-languages"
                aria-label="Language to add"
                aria-invalid={error ? true : undefined}
                value={typed}
                onChange={(e) => {
                  setTyped(e.target.value);
                  setError(null);
                }}
                placeholder="French, or a code like pt-BR"
                className={`flex-1 min-w-0 ${input}`}
              />
              <datalist id="fw-languages">
                {COMMON.filter((c) => !languages.some((l) => l.code === c.code)).map((l) => (
                  <option key={l.code} value={`${l.name} (${l.code})`} />
                ))}
              </datalist>
              <button
                type="submit"
                className="flex items-center gap-1 px-3 py-1.5 bg-fw-accent text-white rounded hover:bg-fw-accent-hover transition-colors"
              >
                <Plus size={12} /> Add
              </button>
            </form>
            {error && <p className="mt-1 text-[11px] text-red-400">{error}</p>}
            {others.length > 0 && (
              <div className="mt-3 flex flex-wrap items-center gap-1.5 text-[11px] text-fw-muted">
                Already in this project:
                {others.map(({ code, count: n }) => (
                  <button
                    key={code}
                    type="button"
                    onClick={() => add({ code, name: languageName(code) })}
                    title={`Add it with its ${n} translations`}
                    className="flex items-center gap-1 px-1.5 py-0.5 border border-fw-border rounded text-fw-text hover:bg-fw-bg transition-colors"
                  >
                    <Plus size={10} /> {languageName(code)} ({n})
                  </button>
                ))}
              </div>
            )}
          </div>

          <p className="text-[11px] text-fw-muted leading-relaxed">
            Translate everything in the Translation window, or pick a language in the inspector, in Actors or in Quests to write its texts under the originals. The code must be the one
            your Dialogue System uses in Unity. A text without a translation shows the original.
          </p>
        </fieldset>
      </div>
    </div>
  );
}
