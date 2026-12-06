import { useEffect, useMemo, useRef, useState } from "react";
import type { EntrySimulationEngine, EntrySimulationState, Project } from "@freewrite/core";
import { AlertTriangle, Eye, Plus, X } from "lucide-react";
import { playUiSound } from "../../features/audio/uiSounds";

const storageKey = (projectId: string) => `freewrite:lua-watches:${projectId}`;

function loadWatches(projectId: string): string[] {
  try {
    const raw = localStorage.getItem(storageKey(projectId));
    const parsed = raw ? JSON.parse(raw) : null;
    return Array.isArray(parsed) ? parsed.filter((w) => typeof w === "string") : [];
  } catch {
    return [];
  }
}

function formatValue(v: unknown): string {
  if (v === null || v === undefined) return "nil";
  if (typeof v === "string") return JSON.stringify(v);
  return String(v);
}

/**
 * DS4U-style Watches: Lua expressions re-evaluated after every simulator step.
 * Saved per project in this browser.
 */
export function SimulatorWatches({
  engine,
  simState,
  project,
}: {
  engine: EntrySimulationEngine | null;
  simState: EntrySimulationState | null;
  project: Project;
}) {
  const [watches, setWatches] = useState<string[]>(() => loadWatches(project.project.id));
  const [input, setInput] = useState("");
  const prevValues = useRef<Map<string, string>>(new Map());

  useEffect(() => {
    try {
      localStorage.setItem(storageKey(project.project.id), JSON.stringify(watches));
    } catch {
      // Private mode or full storage: watches just won't persist.
    }
  }, [watches, project.project.id]);

  const rows = useMemo(() => {
    const runtime = engine?.getLuaRuntime();
    return watches.map((expr) => {
      if (!runtime) return { expr, text: "…", error: false, changed: false };
      const res = runtime.runLua(expr);
      const text = res.success ? formatValue(res.result) : res.error ?? "error";
      const before = prevValues.current.get(expr);
      return { expr, text, error: !res.success, changed: before !== undefined && before !== text };
    });
    // simState changes after every step, so the watches refresh with it.
  }, [watches, engine, simState]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    prevValues.current = new Map(rows.map((r) => [r.expr, r.text]));
  }, [rows]);

  const functionErrors = engine?.getLuaRuntime().getFunctionErrors() ?? [];

  const suggestions = useMemo(() => {
    const list = [
      'Variable["Actor"]',
      'Variable["Speaker"]',
      ...project.items.filter((i) => !i.isItem).map((q) => `CurrentQuestState(${JSON.stringify(q.name)})`),
    ];
    if (project.lua?.enabledPacks.includes("invector")) list.push("vGetHealth()");
    return list.filter((s) => !watches.includes(s)).slice(0, 6);
  }, [project.items, project.lua?.enabledPacks, watches]);

  const add = (expr: string) => {
    const e = expr.trim();
    if (!e || watches.includes(e)) return;
    setWatches([...watches, e]);
    setInput("");
    playUiSound("create");
  };

  return (
    <div className="flex-1 flex flex-col min-h-0">
      <div className="flex-1 overflow-y-auto p-3 space-y-1.5">
        {functionErrors.length > 0 && (
          <div className="flex gap-1.5 text-[10px] text-fw-warning bg-fw-warning/10 border border-fw-warning/40 rounded p-2">
            <AlertTriangle size={12} className="shrink-0 mt-px" />
            <div>
              Simulator code of these functions didn't load:
              {functionErrors.map((e) => (
                <div key={e} className="font-mono">
                  {e}
                </div>
              ))}
            </div>
          </div>
        )}
        {rows.length === 0 && (
          <div className="text-fw-muted text-[11px] italic flex items-start gap-1.5">
            <Eye size={12} className="shrink-0 mt-px" />
            Add Lua expressions to watch their values change as you play through the conversation.
          </div>
        )}
        {rows.map((r) => (
          <div key={r.expr} className="group bg-fw-bg p-2 rounded border border-fw-border/60">
            <div className="flex items-center gap-1">
              <span className="font-mono text-[11px] text-fw-muted truncate flex-1" title={r.expr}>
                {r.expr}
              </span>
              <button
                aria-label={`Remove watch ${r.expr}`}
                data-sound="off"
                onClick={() => {
                  setWatches(watches.filter((w) => w !== r.expr));
                  playUiSound("delete");
                }}
                className="p-0.5 text-fw-muted opacity-0 group-hover:opacity-100 focus:opacity-100 hover:text-fw-error"
              >
                <X size={11} />
              </button>
            </div>
            <div
              key={r.text}
              className={`font-mono text-[12px] mt-0.5 break-all rounded px-1 -mx-1 ${
                r.error ? "text-fw-error" : "text-fw-text"
              } ${r.changed ? "fw-lua-result" : ""}`}
            >
              {r.text}
            </div>
          </div>
        ))}
      </div>
      <div className="border-t border-fw-border p-2 space-y-1.5">
        {suggestions.length > 0 && (
          <div className="flex flex-wrap gap-1">
            {suggestions.map((s) => (
              <button
                key={s}
                onClick={() => add(s)}
                className="px-1.5 py-0.5 rounded-full border border-fw-border bg-fw-bg text-[10px] font-mono text-fw-muted hover:text-fw-text hover:border-fw-accent truncate max-w-full"
              >
                + {s}
              </button>
            ))}
          </div>
        )}
        <form
          className="flex gap-1"
          onSubmit={(e) => {
            e.preventDefault();
            add(input);
          }}
        >
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder='Variable["Gold"] * 2'
            aria-label="Lua expression to watch"
            spellCheck={false}
            className="flex-1 min-w-0 bg-fw-bg border border-fw-border rounded px-2 py-1 font-mono text-[11px] text-fw-text focus:outline-none focus:border-fw-accent"
          />
          <button
            type="submit"
            data-sound="off"
            aria-label="Add watch"
            className="px-2 rounded bg-fw-accent text-white hover:bg-fw-accent-hover"
          >
            <Plus size={12} />
          </button>
        </form>
      </div>
    </div>
  );
}
