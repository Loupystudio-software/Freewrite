import { useEffect, useMemo, useState } from "react";
import type { DialogFocus } from "../../stores/searchStore";
import { v4 as uuidv4 } from "uuid";
import {
  BUILTIN_LUA_FUNCTIONS,
  BUILTIN_SEQUENCER_COMMANDS,
  LUA_PACKS,
  SEQUENCER_PACKS,
  checkSequence,
  projectSequencerCommands,
  type CustomSequencerCommand,
  type SequenceShortcut,
  type SequencerCommandInfo,
  checkLuaSyntax,
  luaParamName,
  type CustomLuaFunction,
  type LuaFunctionInfo,
} from "@freewrite/core";
import { AlertCircle, Braces, ExternalLink, Film, Plus, Puzzle, Tag, Trash2, X, Zap } from "lucide-react";
import { useProjectStore } from "../../stores/projectStore";
import { confirmAction } from "../../stores/feedbackStore";
import { playUiSound } from "../../features/audio/uiSounds";
import { useModalSound } from "../../features/audio/useModalSound";
import { FieldPresetsTab } from "../fields/FieldPresetsTab";
import { SequenceIssues } from "../sequence/SequenceWizard";

interface Props {
  onClose: () => void;
  /** Opened from the search: what to show. */
  focus?: DialogFocus | null;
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

type Tab = "lua-packs" | "lua-custom" | "seq-packs" | "seq-custom" | "seq-shortcuts" | "fields";

/** Project-wide scripting: Lua and sequencer packs, custom functions and commands, sequence shortcuts. */
export function ScriptingSettingsModal({ onClose, focus }: Props) {
  useModalSound();
  const project = useProjectStore((s) => s.project);
  const updateLuaSettings = useProjectStore((s) => s.updateLuaSettings);
  const updateSequencerSettings = useProjectStore((s) => s.updateSequencerSettings);
  const lua = project?.lua ?? { customFunctions: [], enabledPacks: [] };
  const seq = project?.sequencer ?? { enabledPacks: [], customCommands: [], shortcuts: [] };
  const [tab, setTab] = useState<Tab>("lua-packs");
  const [selectedId, setSelectedId] = useState<string | null>(lua.customFunctions[0]?.id ?? null);
  const [selectedCmd, setSelectedCmd] = useState<string | null>(seq.customCommands[0]?.id ?? null);
  const [selectedShortcut, setSelectedShortcut] = useState<string | null>(seq.shortcuts[0]?.id ?? null);
  useEffect(() => {
    const t = focus?.target;
    if (t?.type === "luaFunction") {
      setTab("lua-custom");
      setSelectedId(t.id);
    } else if (t?.type === "sequencerCommand") {
      setTab("seq-custom");
      setSelectedCmd(t.id);
    } else if (t?.type === "sequenceShortcut") {
      setTab("seq-shortcuts");
      setSelectedShortcut(t.id);
    }
  }, [focus]);

  const selected = lua.customFunctions.find((f) => f.id === selectedId) ?? null;

  const toggle = (list: string[], id: string, on: boolean) => (on ? [...list.filter((p) => p !== id), id] : list.filter((p) => p !== id));

  const togglePack = (id: string, on: boolean) => {
    updateLuaSettings({ enabledPacks: toggle(lua.enabledPacks, id, on) });
    playUiSound(on ? "connect" : "disconnect");
  };

  const toggleSeqPack = (id: string, on: boolean) => {
    updateSequencerSettings({ enabledPacks: toggle(seq.enabledPacks, id, on) });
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

  const addCommand = () => {
    const taken = new Set([...seq.customCommands.map((c) => c.name), ...BUILTIN_SEQUENCER_COMMANDS.map((c) => c.name)]);
    let n = 1;
    while (taken.has(`MyCommand${n}`)) n++;
    const cmd: CustomSequencerCommand = { id: uuidv4(), name: `MyCommand${n}`, group: "Custom", description: "", params: [] };
    updateSequencerSettings({ customCommands: [...seq.customCommands, cmd] });
    setSelectedCmd(cmd.id);
    playUiSound("create");
  };

  const removeCommand = async (cmd: CustomSequencerCommand) => {
    const ok = await confirmAction({
      title: `Delete ${cmd.name}()?`,
      message: "Sequences that already use it stay as typed, but the editor won't offer it any more.",
      confirmLabel: "Delete",
      danger: true,
    });
    if (!ok) return;
    const rest = seq.customCommands.filter((c) => c.id !== cmd.id);
    updateSequencerSettings({ customCommands: rest });
    setSelectedCmd(rest[0]?.id ?? null);
    playUiSound("delete");
  };

  const addShortcut = () => {
    const taken = new Set(seq.shortcuts.map((c) => c.name));
    let n = 1;
    while (taken.has(`shortcut${n}`)) n++;
    const sc: SequenceShortcut = { id: uuidv4(), name: `shortcut${n}`, value: "", description: "" };
    updateSequencerSettings({ shortcuts: [...seq.shortcuts, sc] });
    setSelectedShortcut(sc.id);
    playUiSound("create");
  };

  const removeShortcut = async (sc: SequenceShortcut) => {
    const ok = await confirmAction({
      title: `Delete {{${sc.name}}}?`,
      message: "Sequences that already use it stay as typed.",
      confirmLabel: "Delete",
      danger: true,
    });
    if (!ok) return;
    const rest = seq.shortcuts.filter((c) => c.id !== sc.id);
    updateSequencerSettings({ shortcuts: rest });
    setSelectedShortcut(rest[0]?.id ?? null);
    playUiSound("delete");
  };

  const tabs: { id: Tab; group: "Lua" | "Sequences" | "Fields"; label: string; Icon: typeof Puzzle; count: number; accent: boolean }[] = [
    { id: "lua-packs", group: "Lua", label: "Packs", Icon: Puzzle, count: lua.enabledPacks.length, accent: true },
    { id: "lua-custom", group: "Lua", label: "Custom functions", Icon: Braces, count: lua.customFunctions.length, accent: false },
    { id: "seq-packs", group: "Sequences", label: "Packs", Icon: Puzzle, count: seq.enabledPacks.length, accent: true },
    { id: "seq-custom", group: "Sequences", label: "Custom commands", Icon: Film, count: seq.customCommands.length, accent: false },
    { id: "seq-shortcuts", group: "Sequences", label: "Shortcuts", Icon: Zap, count: seq.shortcuts.length, accent: false },
    { id: "fields", group: "Fields", label: "Presets", Icon: Tag, count: project?.fieldPresets?.length ?? 0, accent: false },
  ];

  return (
    <div className="fw-modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4">
      <div className="fw-modal-panel bg-fw-panel border border-fw-border rounded w-full max-w-4xl h-[80vh] flex flex-col shadow-2xl text-xs text-fw-text">
        <div className="flex items-center justify-between px-4 py-3 border-b border-fw-border">
          <div className="flex items-center gap-2">
            <Braces size={16} className="text-amber-400" />
            <h2 className="text-sm font-semibold tracking-wide uppercase">Scripting</h2>
            <span className="text-fw-muted">Lua, sequences and custom fields of this project</span>
          </div>
          <button onClick={onClose} aria-label="Close" className="p-1 text-fw-muted hover:text-fw-text rounded transition-colors">
            <X size={16} />
          </button>
        </div>

        <div role="tablist" className="flex items-end gap-1 px-4 pt-2 border-b border-fw-border">
          {tabs.map(({ id, group, label, Icon, count, accent }, i) => (
            <div key={id} className="flex items-end">
              {(i === 0 || tabs[i - 1].group !== group) && (
                <span
                  className={`self-center mr-1 text-[10px] uppercase tracking-wider font-semibold ${
                    group === "Lua"
                      ? "text-amber-400"
                      : `${group === "Fields" ? "text-emerald-400" : "text-purple-400"} pl-3 ml-1 border-l border-fw-border`
                  }`}
                >
                  {group}
                </span>
              )}
              <button
                role="tab"
                aria-selected={tab === id}
                aria-label={`${group} ${label}`}
                onClick={() => setTab(id)}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 -mb-px border-b-2 whitespace-nowrap transition-colors ${
                  tab === id ? "border-fw-accent text-fw-text" : "border-transparent text-fw-muted hover:text-fw-text"
                }`}
              >
                <Icon size={12} /> {label}
                {count > 0 && (
                  <span
                    className={
                      accent
                        ? "px-1.5 rounded-full bg-fw-accent/20 text-fw-accent text-[10px]"
                        : "px-1.5 rounded-full bg-fw-bg border border-fw-border text-fw-muted text-[10px]"
                    }
                  >
                    {count}
                  </span>
                )}
              </button>
            </div>
          ))}
        </div>

        {tab === "lua-packs" && (
          <PackList
            key="lua-packs"
            intro="Turn on the integrations your game uses. Their Lua functions then show up in the point-and-click editor, and the simulator stands in for them with simple state (health, item counts, variables)."
            noun="functions"
            packs={LUA_PACKS.map((p) => ({
              ...p,
              items: p.functions.map((f) => ({ key: f.name, signature: signature(f), description: f.description })),
            }))}
            enabled={lua.enabledPacks}
            onToggle={togglePack}
          />
        )}
        {tab === "seq-packs" && (
          <PackList
            key="seq-packs"
            intro="Turn on the integrations your game uses. Their sequencer commands then show up in the sequence field's Insert menu, in the point-and-click editor, and are no longer flagged as unknown."
            noun="commands"
            packs={SEQUENCER_PACKS.map((p) => ({
              ...p,
              items: p.commands.map((c) => ({ key: c.name, signature: commandSignature(c), description: c.description })),
            }))}
            enabled={seq.enabledPacks}
            onToggle={toggleSeqPack}
          />
        )}
        {tab === "fields" && <FieldPresetsTab />}
        {tab === "lua-custom" && (
          <MasterDetail
            key="lua-custom"
            empty="Add the C# functions your game registers with Lua, so writers can pick them from dropdowns."
            items={lua.customFunctions.map((f) => ({ id: f.id, label: f.name }))}
            selectedId={selectedId}
            onSelect={setSelectedId}
            addLabel="New function"
            onAdd={addFunction}
            none="No custom functions yet."
          >
            {selected && (
              <FunctionEditor
                key={selected.id}
                fn={selected}
                others={lua.customFunctions.filter((f) => f.id !== selected.id)}
                onChange={(patch) => updateFunction(selected.id, patch)}
                onDelete={() => removeFunction(selected)}
              />
            )}
          </MasterDetail>
        )}
        {tab === "seq-custom" && (
          <MasterDetail
            key="seq-custom"
            empty="Add the sequencer commands your game defines (SequencerCommand subclasses), so writers can pick them from the sequence editor."
            items={seq.customCommands.map((c) => ({ id: c.id, label: `${c.name}()` }))}
            selectedId={selectedCmd}
            onSelect={setSelectedCmd}
            addLabel="New command"
            onAdd={addCommand}
            none="No custom commands yet."
          >
            {(() => {
              const cmd = seq.customCommands.find((c) => c.id === selectedCmd);
              return (
                cmd && (
                  <CommandEditor
                    key={cmd.id}
                    cmd={cmd}
                    others={seq.customCommands.filter((c) => c.id !== cmd.id)}
                    onChange={(patch) =>
                      updateSequencerSettings({ customCommands: seq.customCommands.map((c) => (c.id === cmd.id ? { ...c, ...patch } : c)) })
                    }
                    onDelete={() => removeCommand(cmd)}
                  />
                )
              );
            })()}
          </MasterDetail>
        )}
        {tab === "seq-shortcuts" && (
          <MasterDetail
            key="seq-shortcuts"
            empty="Shortcuts are {{name}} placeholders your game registers (Sequencer Shortcuts component). List them here so writers can insert them and the editor knows what they do."
            items={seq.shortcuts.map((c) => ({ id: c.id, label: `{{${c.name}}}` }))}
            selectedId={selectedShortcut}
            onSelect={setSelectedShortcut}
            addLabel="New shortcut"
            onAdd={addShortcut}
            none="No shortcuts yet."
          >
            {(() => {
              const sc = seq.shortcuts.find((c) => c.id === selectedShortcut);
              return (
                sc && (
                  <ShortcutEditor
                    key={sc.id}
                    shortcut={sc}
                    others={seq.shortcuts.filter((c) => c.id !== sc.id)}
                    onChange={(patch) => updateSequencerSettings({ shortcuts: seq.shortcuts.map((c) => (c.id === sc.id ? { ...c, ...patch } : c)) })}
                    onDelete={() => removeShortcut(sc)}
                  />
                )
              );
            })()}
          </MasterDetail>
        )}
      </div>
    </div>
  );
}

export function commandSignature(c: Pick<SequencerCommandInfo, "name" | "params">): string {
  return `${c.name}(${c.params.map((p) => (p.optional || p.repeat ? `[${p.name}${p.repeat ? "…" : ""}]` : p.name)).join(", ")})`;
}

interface PackView {
  id: string;
  name: string;
  description: string;
  docsUrl: string;
  items: { key: string; signature: string; description: string }[];
}

function PackList({
  intro,
  noun,
  packs,
  enabled,
  onToggle,
}: {
  intro: string;
  noun: string;
  packs: PackView[];
  enabled: string[];
  onToggle: (id: string, on: boolean) => void;
}) {
  const [openPack, setOpenPack] = useState<string | null>(null);
  return (
    <div className="fw-panel-swap flex-1 overflow-y-auto p-4 space-y-2">
      <p className="text-fw-muted leading-relaxed">{intro}</p>
      {packs.map((pack) => {
        const on = enabled.includes(pack.id);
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
                  onChange={(e) => onToggle(pack.id, e.target.checked)}
                  className="peer sr-only"
                  data-sound="off"
                />
                <span className="w-8 h-4 rounded-full bg-fw-border peer-checked:bg-fw-accent transition-colors" />
                <span className="absolute left-0.5 top-0.5 w-3 h-3 rounded-full bg-white transition-transform peer-checked:translate-x-4" />
              </label>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-fw-text">{pack.name}</span>
                  <a href={pack.docsUrl} target="_blank" rel="noreferrer" className="text-fw-muted hover:text-fw-accent" title="DS4U integration docs">
                    <ExternalLink size={11} />
                  </a>
                </div>
                <div className="text-fw-muted mt-0.5">{pack.description}</div>
                <button
                  onClick={() => setOpenPack(expanded ? null : pack.id)}
                  aria-expanded={expanded}
                  className="mt-1 text-[11px] text-fw-accent hover:underline"
                >
                  {expanded ? "Hide" : "Show"} {pack.items.length} {pack.items.length === 1 ? noun.replace(/s$/, "") : noun}
                </button>
                {expanded && (
                  <ul className="fw-pop-in mt-1.5 space-y-0.5 font-mono text-[11px]">
                    {pack.items.map((f) => (
                      <li key={f.key} title={f.description}>
                        <span className="text-fw-text">{f.signature}</span>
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
  );
}

function MasterDetail({
  empty,
  items,
  selectedId,
  onSelect,
  addLabel,
  onAdd,
  none,
  children,
}: {
  empty: string;
  items: { id: string; label: string }[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  addLabel: string;
  onAdd: () => void;
  none: string;
  children: React.ReactNode;
}) {
  return (
    <div className="fw-panel-swap flex-1 flex min-h-0">
      <div className="w-52 shrink-0 border-r border-fw-border flex flex-col">
        <div className="flex-1 overflow-y-auto p-2 space-y-0.5">
          {items.length === 0 && <div className="text-fw-muted italic p-2 leading-relaxed">{empty}</div>}
          {items.map((f) => (
            <button
              key={f.id}
              onClick={() => onSelect(f.id)}
              className={`w-full text-left px-2 py-1.5 rounded font-mono truncate ${
                f.id === selectedId ? "bg-fw-accent/20 text-fw-text" : "text-fw-muted hover:bg-fw-bg hover:text-fw-text"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
        <button
          onClick={onAdd}
          data-sound="off"
          className="m-2 flex items-center justify-center gap-1 px-2 py-1.5 rounded bg-fw-accent text-white hover:bg-fw-accent-hover"
        >
          <Plus size={12} /> {addLabel}
        </button>
      </div>
      <div className="flex-1 overflow-y-auto p-4">
        {children || <div className="h-full flex items-center justify-center text-fw-muted">{none}</div>}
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

const SEQ_PARAM_TYPES: { type: CustomSequencerCommand["params"][number]["type"]; label: string }[] = [
  { type: "text", label: "Text" },
  { type: "number", label: "Number" },
  { type: "duration", label: "Seconds / {{end}}" },
  { type: "boolean", label: "Bool" },
  { type: "subject", label: "Subject (speaker…)" },
  { type: "object", label: "GameObject" },
  { type: "audio", label: "Audio clip" },
  { type: "angle", label: "Camera angle" },
  { type: "actor", label: "Actor" },
  { type: "variable", label: "Variable" },
  { type: "entry", label: "Entry ID" },
  { type: "message", label: "Message" },
];

function CommandEditor({
  cmd,
  others,
  onChange,
  onDelete,
}: {
  cmd: CustomSequencerCommand;
  others: CustomSequencerCommand[];
  onChange: (patch: Partial<CustomSequencerCommand>) => void;
  onDelete: () => void;
}) {
  const [name, setName] = useState(cmd.name);
  const valid = (v: string) =>
    /^[A-Za-z_][A-Za-z0-9_]*$/.test(v) && !others.some((c) => c.name === v) && !BUILTIN_SEQUENCER_COMMANDS.some((c) => c.name === v);
  const nameError = !/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)
    ? "Use letters, digits and _ only, not starting with a digit."
    : valid(name)
      ? ""
      : "Another command already has this name.";
  const setParams = (params: CustomSequencerCommand["params"]) => onChange({ params });

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="block text-fw-muted mb-1">Command name</label>
          <input
            className={`${FIELD} font-mono ${nameError ? "border-fw-error/70" : ""}`}
            value={name}
            aria-invalid={!!nameError}
            onChange={(e) => {
              setName(e.target.value);
              if (valid(e.target.value)) onChange({ name: e.target.value });
            }}
          />
          {nameError && <div className="text-[10px] text-fw-error mt-0.5">{nameError}</div>}
          <div className="text-[10px] text-fw-muted mt-0.5">The C# class is SequencerCommand{name || "…"}.</div>
        </div>
        <div>
          <label className="block text-fw-muted mb-1">Menu group (dots make submenus)</label>
          <input className={FIELD} value={cmd.group} onChange={(e) => onChange({ group: e.target.value })} placeholder="Custom" />
        </div>
      </div>

      <div>
        <label className="block text-fw-muted mb-1">Description</label>
        <input className={FIELD} value={cmd.description} onChange={(e) => onChange({ description: e.target.value })} placeholder="Shown in the editor" />
      </div>

      <div>
        <div className="flex items-center justify-between mb-1">
          <span className="text-fw-muted">Parameters</span>
          <button
            onClick={() => {
              setParams([...cmd.params, { name: `Param${cmd.params.length + 1}`, type: "text", optional: false }]);
              playUiSound("create");
            }}
            data-sound="off"
            className="flex items-center gap-1 text-[11px] px-1.5 py-0.5 bg-fw-bg border border-fw-border rounded text-fw-accent hover:border-fw-accent"
          >
            <Plus size={10} /> Add
          </button>
        </div>
        {cmd.params.length === 0 && <div className="text-fw-muted italic">No parameters.</div>}
        <div className="space-y-1">
          {cmd.params.map((p, i) => (
            <div key={i} className="fw-lua-row-in flex items-center gap-1.5">
              <input
                aria-label={`Parameter ${i + 1} name`}
                className={`${FIELD} flex-1`}
                value={p.name}
                onChange={(e) => setParams(cmd.params.map((pp, j) => (j === i ? { ...pp, name: e.target.value } : pp)))}
              />
              <select
                aria-label={`Parameter ${i + 1} type`}
                className="bg-fw-bg border border-fw-border rounded px-1 py-1"
                value={p.type}
                onChange={(e) => setParams(cmd.params.map((pp, j) => (j === i ? { ...pp, type: e.target.value as typeof p.type } : pp)))}
              >
                {SEQ_PARAM_TYPES.map((t) => (
                  <option key={t.type} value={t.type}>
                    {t.label}
                  </option>
                ))}
              </select>
              <label className="flex items-center gap-1 text-fw-muted">
                <input
                  type="checkbox"
                  checked={p.optional}
                  onChange={(e) => setParams(cmd.params.map((pp, j) => (j === i ? { ...pp, optional: e.target.checked } : pp)))}
                />
                optional
              </label>
              <button
                aria-label={`Remove parameter ${i + 1}`}
                data-sound="off"
                onClick={() => {
                  setParams(cmd.params.filter((_, j) => j !== i));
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
        {commandSignature({ name: cmd.name, params: cmd.params.map((p, i) => ({ ...p, name: p.name || `arg${i + 1}` })) })}
      </div>

      <div className="pt-2 border-t border-fw-border flex justify-end">
        <button
          onClick={onDelete}
          data-sound="off"
          className="flex items-center gap-1 px-2 py-1 rounded border border-fw-border text-fw-muted hover:text-fw-error hover:border-fw-error/60"
        >
          <Trash2 size={11} /> Delete command
        </button>
      </div>
    </div>
  );
}

function ShortcutEditor({
  shortcut,
  others,
  onChange,
  onDelete,
}: {
  shortcut: SequenceShortcut;
  others: SequenceShortcut[];
  onChange: (patch: Partial<SequenceShortcut>) => void;
  onDelete: () => void;
}) {
  const project = useProjectStore((s) => s.project);
  const [name, setName] = useState(shortcut.name);
  const valid = (v: string) => /^[A-Za-z0-9_.\- ]+$/.test(v) && v !== "default" && v !== "end" && !others.some((c) => c.name === v);
  const nameError = !name.trim()
    ? "Give the shortcut a name."
    : !/^[A-Za-z0-9_.\- ]+$/.test(name)
      ? "Use letters, digits, spaces, . - and _ only."
      : name === "default" || name === "end"
        ? `{{${name}}} is built into DS4U.`
        : others.some((c) => c.name === name)
          ? "Another shortcut already has this name."
          : "";
  const commands = useMemo(
    () => [...BUILTIN_SEQUENCER_COMMANDS, ...projectSequencerCommands(project?.sequencer)],
    [project?.sequencer]
  );
  const check = useMemo(() => checkSequence(shortcut.value, commands, others.map((o) => o.name)), [shortcut.value, commands, others]);

  return (
    <div className="space-y-3">
      <div>
        <label className="block text-fw-muted mb-1">Name (used as {"{{name}}"})</label>
        <input
          className={`${FIELD} font-mono ${nameError ? "border-fw-error/70" : ""}`}
          value={name}
          aria-invalid={!!nameError}
          onChange={(e) => {
            setName(e.target.value);
            if (valid(e.target.value)) onChange({ name: e.target.value });
          }}
        />
        {nameError && <div className="text-[10px] text-fw-error mt-0.5">{nameError}</div>}
      </div>
      <div>
        <label className="block text-fw-muted mb-1">Description</label>
        <input className={FIELD} value={shortcut.description} onChange={(e) => onChange({ description: e.target.value })} placeholder="What it does" />
      </div>
      <div>
        <label className="block text-fw-muted mb-1">Sequence it stands for (as registered in your game)</label>
        <textarea
          rows={4}
          spellCheck={false}
          className={`${FIELD} font-mono resize-y ${check.ok ? "" : "border-fw-error/70"}`}
          value={shortcut.value}
          onChange={(e) => onChange({ value: e.target.value })}
          placeholder="Camera(Closeup); AnimatorPlay(Talk)"
        />
        <SequenceIssues issues={check.issues} />
      </div>
      <div className="pt-2 border-t border-fw-border flex justify-end">
        <button
          onClick={onDelete}
          data-sound="off"
          className="flex items-center gap-1 px-2 py-1 rounded border border-fw-border text-fw-muted hover:text-fw-error hover:border-fw-error/60"
        >
          <Trash2 size={11} /> Delete shortcut
        </button>
      </div>
    </div>
  );
}
