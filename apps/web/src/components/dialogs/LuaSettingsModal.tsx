import { useMemo, useState } from "react";
import { v4 as uuidv4 } from "uuid";
import {
  BUILTIN_LUA_FUNCTIONS,
  LUA_PACKS,
  checkLuaSyntax,
  luaParamName,
  type CustomLuaFunction,
  type LuaFunctionInfo,
} from "@freewrite/core";
import { AlertCircle, Braces, ExternalLink, Plus, Puzzle, Trash2, X } from "lucide-react";
import { useProjectStore } from "../../stores/projectStore";
import { confirmAction } from "../../stores/feedbackStore";
import { playUiSound } from "../../features/audio/uiSounds";
import { useModalSound } from "../../features/audio/useModalSound";

interface Props {
  onClose: () => void;
}

const PARAM_TYPES: { type: CustomLuaFunction["params"][number]["type"]; label: string }[] = [
  { type: "string", label: "Text" },
  { type: "number", label: "Number" },
  { type: "boolean", label: "Bool" },
  { type: "actorName", label: "Actor name" },
  { type: "actor", label: "Actor table" },
  { type: "asset", label: "Actor/Item/Location" },
  { type: "quest", label: "Quest" },
  { type: "entry", label: "Dialogue entry" },
];

const FIELD =
  "w-full bg-fw-bg border border-fw-border rounded px-2 py-1 text-xs text-fw-text focus:outline-none focus:border-fw-accent";

export function signature(f: Pick<LuaFunctionInfo, "name" | "params" | "returns">): string {
  return `${f.name}(${f.params.map((p) => p.name).join(", ")})${f.returns ? ` → ${f.returns}` : ""}`;
}

/** Project-wide Lua: third-party packs to turn on and the project's own functions. */
export function LuaSettingsModal({ onClose }: Props) {
  useModalSound();
  const project = useProjectStore((s) => s.project);
  const updateLuaSettings = useProjectStore((s) => s.updateLuaSettings);
  const lua = project?.lua ?? { customFunctions: [], enabledPacks: [] };
  const [tab, setTab] = useState<"packs" | "custom">("packs");
  const [selectedId, setSelectedId] = useState<string | null>(lua.customFunctions[0]?.id ?? null);
  const [openPack, setOpenPack] = useState<string | null>(null);

  const selected = lua.customFunctions.find((f) => f.id === selectedId) ?? null;

  const togglePack = (id: string, on: boolean) => {
    updateLuaSettings({
      enabledPacks: on ? [...lua.enabledPacks.filter((p) => p !== id), id] : lua.enabledPacks.filter((p) => p !== id),
    });
    playUiSound(on ? "connect" : "disconnect");
  };

  const updateFunction = (id: string, patch: Partial<CustomLuaFunction>) => {
    updateLuaSettings({ customFunctions: lua.customFunctions.map((f) => (f.id === id ? { ...f, ...patch } : f)) });
  };

  const addFunction = () => {
    const taken = new Set([...lua.customFunctions.map((f) => f.name), ...BUILTIN_LUA_FUNCTIONS.map((f) => f.name)]);
    let n = 1;
    while (taken.has(`MyFunction${n}`)) n++;
    const fn: CustomLuaFunction = {
      id: uuidv4(),
      name: `MyFunction${n}`,
      group: "Custom",
      description: "",
      params: [],
      returns: "boolean",
      action: false,
      simulator: "",
    };
    updateLuaSettings({ customFunctions: [...lua.customFunctions, fn] });
    setSelectedId(fn.id);
    playUiSound("create");
  };

  const removeFunction = async (fn: CustomLuaFunction) => {
    const ok = await confirmAction({
      title: `Delete ${fn.name}?`,
      message: "Lua that already calls it stays as typed, but the editor won't offer it any more.",
      confirmLabel: "Delete",
      danger: true,
    });
    if (!ok) return;
    const rest = lua.customFunctions.filter((f) => f.id !== fn.id);
    updateLuaSettings({ customFunctions: rest });
    setSelectedId(rest[0]?.id ?? null);
    playUiSound("delete");
  };

  return (
    <div className="fw-modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4">
      <div className="fw-modal-panel bg-fw-panel border border-fw-border rounded w-full max-w-3xl h-[80vh] flex flex-col shadow-2xl text-xs text-fw-text">
        <div className="flex items-center justify-between px-4 py-3 border-b border-fw-border">
          <div className="flex items-center gap-2">
            <Braces size={16} className="text-amber-400" />
            <h2 className="text-sm font-semibold tracking-wide uppercase">Lua Functions</h2>
          </div>
          <button onClick={onClose} aria-label="Close" className="p-1 text-fw-muted hover:text-fw-text rounded transition-colors">
            <X size={16} />
          </button>
        </div>

        <div role="tablist" className="flex gap-1 px-4 pt-2 border-b border-fw-border">
          {(
            [
              ["packs", "Third-party packs", Puzzle],
              ["custom", "Custom functions", Braces],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              role="tab"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
              className={`flex items-center gap-1.5 px-3 py-1.5 -mb-px border-b-2 transition-colors ${
                tab === id ? "border-fw-accent text-fw-text" : "border-transparent text-fw-muted hover:text-fw-text"
              }`}
            >
              <Icon size={12} /> {label}
              {id === "packs" && lua.enabledPacks.length > 0 && (
                <span className="px-1.5 rounded-full bg-fw-accent/20 text-fw-accent text-[10px]">{lua.enabledPacks.length}</span>
              )}
              {id === "custom" && lua.customFunctions.length > 0 && (
                <span className="px-1.5 rounded-full bg-fw-bg border border-fw-border text-fw-muted text-[10px]">{lua.customFunctions.length}</span>
              )}
            </button>
          ))}
        </div>

        {tab === "packs" ? (
          <div key="packs" className="fw-panel-swap flex-1 overflow-y-auto p-4 space-y-2">
            <p className="text-fw-muted leading-relaxed">
              Turn on the integrations your game uses. Their Lua functions then show up in the point-and-click editor, and
              the simulator stands in for them with simple state (health, item counts, variables).
            </p>
            {LUA_PACKS.map((pack) => {
              const on = lua.enabledPacks.includes(pack.id);
              const expanded = openPack === pack.id;
              return (
                <div key={pack.id} className={`rounded border transition-colors ${on ? "border-fw-accent/60 bg-fw-accent/5" : "border-fw-border bg-fw-bg"}`}>
                  <div className="flex items-start gap-3 p-3">
                    <label className="relative inline-flex shrink-0 mt-0.5 cursor-pointer" title={on ? "Turn off" : "Turn on"}>
                      <input
                        type="checkbox"
                        role="switch"
                        aria-label={`Use ${pack.name}`}
                        checked={on}
                        onChange={(e) => togglePack(pack.id, e.target.checked)}
                        className="peer sr-only"
                        data-sound="off"
                      />
                      <span className="w-8 h-4 rounded-full bg-fw-border peer-checked:bg-fw-accent transition-colors" />
                      <span className="absolute left-0.5 top-0.5 w-3 h-3 rounded-full bg-white transition-transform peer-checked:translate-x-4" />
                    </label>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-fw-text">{pack.name}</span>
                        <a
                          href={pack.docsUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="text-fw-muted hover:text-fw-accent"
                          title="DS4U integration docs"
                        >
                          <ExternalLink size={11} />
                        </a>
                      </div>
                      <div className="text-fw-muted mt-0.5">{pack.description}</div>
                      <button
                        onClick={() => setOpenPack(expanded ? null : pack.id)}
                        aria-expanded={expanded}
                        className="mt-1 text-[11px] text-fw-accent hover:underline"
                      >
                        {expanded ? "Hide" : "Show"} {pack.functions.length} functions
                      </button>
                      {expanded && (
                        <ul className="fw-pop-in mt-1.5 space-y-0.5 font-mono text-[11px]">
                          {pack.functions.map((f) => (
                            <li key={f.name} title={f.description}>
                              <span className="text-fw-text">{signature(f)}</span>
                              <span className="text-fw-muted font-sans"> · {f.description}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div key="custom" className="fw-panel-swap flex-1 flex min-h-0">
            <div className="w-52 shrink-0 border-r border-fw-border flex flex-col">
              <div className="flex-1 overflow-y-auto p-2 space-y-0.5">
                {lua.customFunctions.length === 0 && (
                  <div className="text-fw-muted italic p-2 leading-relaxed">
                    Add the C# functions your game registers with Lua, so writers can pick them from dropdowns.
                  </div>
                )}
                {lua.customFunctions.map((f) => (
                  <button
                    key={f.id}
                    onClick={() => setSelectedId(f.id)}
                    className={`w-full text-left px-2 py-1.5 rounded font-mono truncate ${
                      f.id === selectedId ? "bg-fw-accent/20 text-fw-text" : "text-fw-muted hover:bg-fw-bg hover:text-fw-text"
                    }`}
                  >
                    {f.name}
                  </button>
                ))}
              </div>
              <button
                onClick={addFunction}
                data-sound="off"
                className="m-2 flex items-center justify-center gap-1 px-2 py-1.5 rounded bg-fw-accent text-white hover:bg-fw-accent-hover"
              >
                <Plus size={12} /> New function
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-4">
              {selected ? (
                <FunctionEditor
                  key={selected.id}
                  fn={selected}
                  others={lua.customFunctions.filter((f) => f.id !== selected.id)}
                  onChange={(patch) => updateFunction(selected.id, patch)}
                  onDelete={() => removeFunction(selected)}
                />
              ) : (
                <div className="h-full flex items-center justify-center text-fw-muted">No custom functions yet.</div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function FunctionEditor({
  fn,
  others,
  onChange,
  onDelete,
}: {
  fn: CustomLuaFunction;
  others: CustomLuaFunction[];
  onChange: (patch: Partial<CustomLuaFunction>) => void;
  onDelete: () => void;
}) {
  const [name, setName] = useState(fn.name);
  const nameError = !/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)
    ? "Use letters, digits and _ only, not starting with a digit."
    : others.some((f) => f.name === name) || BUILTIN_LUA_FUNCTIONS.some((f) => f.name === name)
      ? "Another function already has this name."
      : "";

  const luaNames = fn.params.map((p, i) => luaParamName(p.name, i));
  const syntax = useMemo(
    () => checkLuaSyntax(`return function(${luaNames.join(", ")})\n${fn.simulator}\nend`, "script"),
    [fn.simulator, luaNames.join(",")] // eslint-disable-line react-hooks/exhaustive-deps
  );

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="block text-fw-muted mb-1">Lua name</label>
          <input
            className={`${FIELD} font-mono ${nameError ? "border-fw-error/70" : ""}`}
            value={name}
            aria-invalid={!!nameError}
            onChange={(e) => {
              setName(e.target.value);
              const v = e.target.value;
              const ok =
                /^[A-Za-z_][A-Za-z0-9_]*$/.test(v) &&
                !others.some((f) => f.name === v) &&
                !BUILTIN_LUA_FUNCTIONS.some((f) => f.name === v);
              if (ok) onChange({ name: v });
            }}
          />
          {nameError && <div className="text-[10px] text-fw-error mt-0.5">{nameError}</div>}
        </div>
        <div>
          <label className="block text-fw-muted mb-1">Menu group (dots make submenus)</label>
          <input className={FIELD} value={fn.group} onChange={(e) => onChange({ group: e.target.value })} placeholder="Custom" />
        </div>
      </div>

      <div>
        <label className="block text-fw-muted mb-1">Description</label>
        <input
          className={FIELD}
          value={fn.description}
          onChange={(e) => onChange({ description: e.target.value })}
          placeholder="Shown as a tooltip in the editor"
        />
      </div>

      <div className="flex flex-wrap items-center gap-4">
        <label className="flex items-center gap-1.5">
          <input
            type="checkbox"
            checked={fn.returns !== null}
            onChange={(e) => onChange({ returns: e.target.checked ? "boolean" : null })}
          />
          Use in conditions, returning
          <select
            className="bg-fw-bg border border-fw-border rounded px-1 py-0.5 disabled:opacity-40"
            disabled={fn.returns === null}
            value={fn.returns ?? "boolean"}
            onChange={(e) => onChange({ returns: e.target.value as CustomLuaFunction["returns"] })}
          >
            <option value="boolean">Bool</option>
            <option value="number">Number</option>
            <option value="string">Text</option>
          </select>
        </label>
        <label className="flex items-center gap-1.5">
          <input type="checkbox" checked={fn.action} onChange={(e) => onChange({ action: e.target.checked })} />
          Use as a script action
        </label>
      </div>

      <div>
        <div className="flex items-center justify-between mb-1">
          <span className="text-fw-muted">Parameters</span>
          <button
            onClick={() => {
              onChange({ params: [...fn.params, { name: `Param${fn.params.length + 1}`, type: "string" }] });
              playUiSound("create");
            }}
            data-sound="off"
            className="flex items-center gap-1 text-[11px] px-1.5 py-0.5 bg-fw-bg border border-fw-border rounded text-fw-accent hover:border-fw-accent"
          >
            <Plus size={10} /> Add
          </button>
        </div>
        {fn.params.length === 0 && <div className="text-fw-muted italic">No parameters.</div>}
        <div className="space-y-1">
          {fn.params.map((p, i) => (
            <div key={i} className="fw-lua-row-in flex items-center gap-1.5">
              <input
                aria-label={`Parameter ${i + 1} name`}
                className={`${FIELD} flex-1`}
                value={p.name}
                onChange={(e) => onChange({ params: fn.params.map((pp, j) => (j === i ? { ...pp, name: e.target.value } : pp)) })}
              />
              <select
                aria-label={`Parameter ${i + 1} type`}
                className="bg-fw-bg border border-fw-border rounded px-1 py-1"
                value={p.type}
                onChange={(e) =>
                  onChange({
                    params: fn.params.map((pp, j) => (j === i ? { ...pp, type: e.target.value as typeof p.type } : pp)),
                  })
                }
              >
                {PARAM_TYPES.map((t) => (
                  <option key={t.type} value={t.type}>
                    {t.label}
                  </option>
                ))}
              </select>
              <button
                aria-label={`Remove parameter ${i + 1}`}
                data-sound="off"
                onClick={() => {
                  onChange({ params: fn.params.filter((_, j) => j !== i) });
                  playUiSound("delete");
                }}
                className="p-1 text-fw-muted hover:text-fw-error"
              >
                <Trash2 size={11} />
              </button>
            </div>
          ))}
        </div>
      </div>

      <div className="rounded bg-fw-bg border border-fw-border px-2 py-1.5 font-mono text-[11px]">
        {signature({ name: fn.name, params: fn.params.map((p, i) => ({ name: p.name || `arg${i + 1}`, type: p.type })), returns: fn.returns ?? undefined })}
      </div>

      <div>
        <label className="block text-fw-muted mb-1">
          Simulator code (optional Lua; stands in for your C# function when you test conversations)
        </label>
        <div className="text-[10px] text-fw-muted mb-1 font-mono">
          function {fn.name}({luaNames.join(", ")})
        </div>
        <textarea
          rows={4}
          spellCheck={false}
          className={`${FIELD} font-mono resize-y ${syntax.ok ? "" : "border-fw-error/70"}`}
          value={fn.simulator}
          onChange={(e) => onChange({ simulator: e.target.value })}
          placeholder={fn.returns === "boolean" ? 'return Variable["Gold"] > 10' : "-- leave empty to return a neutral value"}
        />
        <div className="text-[10px] text-fw-muted font-mono">end</div>
        {!syntax.ok && (
          <div className="mt-0.5 flex items-start gap-1 text-[10px] text-fw-error">
            <AlertCircle size={11} className="shrink-0 mt-px" />
            <span>
              Lua error{syntax.line && syntax.line > 2 ? ` on line ${syntax.line - 1}` : ""}: {syntax.error}
            </span>
          </div>
        )}
      </div>

      <div className="pt-2 border-t border-fw-border flex justify-end">
        <button
          onClick={onDelete}
          data-sound="off"
          className="flex items-center gap-1 px-2 py-1 rounded border border-fw-border text-fw-muted hover:text-fw-error hover:border-fw-error/60"
        >
          <Trash2 size={11} /> Delete function
        </button>
      </div>
    </div>
  );
}
