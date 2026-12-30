import { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  appendSequence,
  checkSequence,
  findSequencerCommand,
  generateSequence,
  parseSequence,
  type SequenceRow,
  type SequenceTiming,
  type SequencerParam,
} from "@freewrite/core";
import { AlertCircle, AlertTriangle, Minus, Plus } from "lucide-react";
import { playUiSound } from "../../features/audio/uiSounds";
import { NamePicker, type NameOption } from "../lua/NamePicker";
import { EntityPicker } from "../naming/EntityPicker";
import { blankCommandRow, suggestionsFor, type SequenceCatalog } from "./sequenceCatalog";

const SELECT =
  "bg-fw-bg border border-fw-border rounded px-1 py-0.5 text-[11px] text-fw-text focus:outline-none focus:border-fw-accent";
const INPUT =
  "min-w-0 bg-fw-bg border border-fw-border rounded px-1.5 py-0.5 text-[11px] text-fw-text focus:outline-none focus:border-fw-accent";

type Keyed = { key: number; row: SequenceRow };

/** A text box that suggests values (speaker, actors, variables…) but takes anything. */
function ParamInput({
  param,
  value,
  onChange,
  suggestions,
}: {
  param: SequencerParam;
  value: string;
  onChange: (v: string) => void;
  suggestions: NameOption[];
}) {
  const listId = useId();
  const placeholder = param.optional ? param.default || "optional" : "required";
  return (
    <>
      <input
        aria-label={param.name}
        title={param.description ?? param.name}
        list={suggestions.length ? listId : undefined}
        value={value}
        placeholder={placeholder}
        spellCheck={false}
        onChange={(e) => onChange(e.target.value)}
        className={`${INPUT} flex-1 w-20 font-mono ${!param.optional && !param.repeat && !value.trim() ? "border-fw-warning/60" : ""}`}
      />
      {suggestions.length > 0 && (
        <datalist id={listId}>
          {suggestions.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label !== s.value ? s.label : undefined}
            </option>
          ))}
        </datalist>
      )}
      {(param.type === "actor" || param.type === "subject" || param.type === "object") && suggestions.length > 0 && (
        <EntityPicker
          ariaLabel={`Pick ${param.name}`}
          value=""
          placeholder=""
          options={suggestions}
          onChange={onChange}
          className="shrink-0"
        />
      )}
    </>
  );
}

function TimingEditor({ at, onChange }: { at: SequenceTiming; onChange: (t: SequenceTiming) => void }) {
  return (
    <>
      <select
        aria-label="When it runs"
        className={`${SELECT} ${at.kind === "start" ? "flex-1" : "shrink-0"}`}
        value={at.kind}
        onChange={(e) => {
          const k = e.target.value as SequenceTiming["kind"];
          onChange(k === "start" ? { kind: "start" } : k === "time" ? { kind: "time", value: "1" } : { kind: "message", message: "" });
        }}
      >
        <option value="start">At once</option>
        <option value="time">At second</option>
        <option value="message">On message</option>
      </select>
      {at.kind === "time" && (
        <input
          aria-label="Seconds"
          className={`${INPUT} w-14 font-mono`}
          value={at.value}
          list="fw-seq-times"
          onChange={(e) => onChange({ kind: "time", value: e.target.value })}
        />
      )}
      {at.kind === "message" && (
        <input
          aria-label="Message to wait for"
          className={`${INPUT} w-20 flex-1 font-mono`}
          value={at.message}
          placeholder="Message"
          onChange={(e) => onChange({ kind: "message", message: e.target.value })}
        />
      )}
    </>
  );
}

function CommandRowEditor({
  row,
  cat,
  messages,
  onChange,
}: {
  row: Extract<SequenceRow, { kind: "command" }>;
  cat: SequenceCatalog;
  messages: string[];
  onChange: (r: SequenceRow) => void;
}) {
  const info = findSequencerCommand(row.name, cat.commands);
  const params: SequencerParam[] = info?.params ?? row.args.map((_, i) => ({ name: `Argument ${i + 1}`, type: "text", optional: true }));
  const repeat = params.length > 0 && params[params.length - 1].repeat;
  // One input per parameter, plus any extra values given (repeated last parameter).
  const shown = Math.max(params.length, row.args.length);
  const setArg = (i: number, v: string) => {
    const args = [...row.args];
    while (args.length <= i) args.push("");
    args[i] = v;
    onChange({ ...row, args });
  };
  return (
    <div className="space-y-1">
      {info?.description && <div className="text-[10px] text-fw-muted leading-snug px-0.5">{info.description}</div>}
      {Array.from({ length: shown }, (_, i) => {
        const p = params[Math.min(i, params.length - 1)] ?? { name: `Argument ${i + 1}`, type: "text" as const, optional: true };
        const label = i >= params.length ? `${p.name} ${i - params.length + 2}` : p.name;
        return (
          <div key={i} className="flex items-center gap-1 min-w-0">
            <span className="w-20 shrink-0 truncate text-[10px] text-fw-muted" title={label}>
              {label}
            </span>
            <ParamInput param={p} value={row.args[i] ?? ""} onChange={(v) => setArg(i, v)} suggestions={suggestionsFor(p, cat, messages)} />
            {(repeat || !info) && i === shown - 1 && (
              <button
                type="button"
                data-sound="off"
                aria-label="Add another parameter"
                title="Add another"
                onClick={() => setArg(shown, "")}
                className="shrink-0 p-0.5 rounded border border-fw-border bg-fw-bg text-fw-accent hover:border-fw-accent"
              >
                <Plus size={10} />
              </button>
            )}
          </div>
        );
      })}
      {shown === 0 && !info && (
        <button type="button" onClick={() => setArg(0, "")} className="text-[10px] text-fw-accent hover:underline px-0.5">
          + Add a parameter
        </button>
      )}
      <div className="flex items-center gap-1 min-w-0 pt-1 border-t border-fw-border/50">
        <span className="w-20 shrink-0 text-[10px] text-fw-muted">When</span>
        <TimingEditor at={row.at} onChange={(at) => onChange({ ...row, at })} />
      </div>
      <div className="flex items-center gap-1 min-w-0">
        <span className="w-20 shrink-0 text-[10px] text-fw-muted" title="->Message(…): sent when this command ends">
          Then send
        </span>
        <input
          aria-label="Message to send when done"
          title="->Message(…): sent when this command ends"
          className={`${INPUT} w-20 flex-1 font-mono`}
          value={row.send}
          placeholder="message (optional)"
          onChange={(e) => onChange({ ...row, send: e.target.value })}
        />
      </div>
    </div>
  );
}

interface SequenceWizardProps {
  label: string;
  value: string;
  cat: SequenceCatalog;
  /** Rows the insert menu asks to add; n changes on every request. */
  queued: { n: number; rows: SequenceRow[] } | null;
  onApply: (sequence: string) => void;
  onRevert: () => void;
}

const KINDS: { kind: SequenceRow["kind"]; label: string }[] = [
  { kind: "command", label: "Cmd" },
  { kind: "shortcut", label: "{{…}}" },
  { kind: "raw", label: "Text" },
];

/**
 * Point-and-click sequence editor: one row per command, its parameters as
 * fields with suggestions, plus when it runs. Apply writes the sequence back.
 */
export function SequenceWizard({ label, value, cat, queued, onApply, onRevert }: SequenceWizardProps) {
  const nextKey = useRef(1);
  const keyed = (rows: SequenceRow[]): Keyed[] => rows.map((row) => ({ key: nextKey.current++, row }));
  const [rows, setRows] = useState<Keyed[]>(() => keyed(parseSequence(value)));
  const [append, setAppend] = useState(false);
  const [freshKeys, setFreshKeys] = useState<Set<number>>(new Set());
  const rootRef = useRef<HTMLDivElement>(null);
  const hasExisting = value.trim().length > 0;

  const commandOptions = useMemo<NameOption[]>(
    () => cat.commands.map((c) => ({ value: c.name, label: `${c.group}.${c.name}` })),
    [cat.commands]
  );
  const shortcutOptions = useMemo<NameOption[]>(
    () => [{ value: "default", label: "default (Dialogue Manager)" }, ...cat.shortcuts.map((s) => ({ value: s.name, label: s.name }))],
    [cat.shortcuts]
  );

  const generated = generateSequence(rows.map((r) => r.row), cat.commands);
  const result = append ? appendSequence(value, generated) : generated;
  const check = useMemo(
    () => checkSequence(result, cat.commands, cat.shortcuts.map((s) => s.name)),
    [result, cat.commands, cat.shortcuts]
  );
  const messages = useMemo(
    () => [...new Set(rows.flatMap(({ row }) => (row.kind === "command" ? [row.send, row.at.kind === "message" ? row.at.message : ""] : [])).filter(Boolean))],
    [rows]
  );

  const [flash, setFlash] = useState(0);
  useEffect(() => setFlash((n) => n + 1), [result]);

  const addRows = (added: SequenceRow[]) => {
    const items = keyed(added);
    setRows((prev) => [...prev, ...items]);
    setFreshKeys((prev) => new Set([...prev, ...items.map((i) => i.key)]));
    playUiSound("create");
    requestAnimationFrame(() => {
      const inputs = rootRef.current?.querySelectorAll<HTMLElement>("[data-seq-row]");
      const last = inputs?.[inputs.length - 1];
      (last?.querySelector<HTMLElement>("input[placeholder='required']") ?? last?.querySelector<HTMLElement>("button, input"))?.focus();
    });
  };

  const lastQueued = useRef(0);
  useEffect(() => {
    if (queued && queued.n !== lastQueued.current) {
      lastQueued.current = queued.n;
      addRows(queued.rows);
    }
  }, [queued]); // eslint-disable-line react-hooks/exhaustive-deps

  const update = (key: number, row: SequenceRow) => setRows((prev) => prev.map((r) => (r.key === key ? { key, row } : r)));

  return (
    <div
      ref={rootRef}
      className="fw-pop-in space-y-1.5 bg-fw-surface/60 border border-fw-accent/40 rounded p-1.5"
      role="group"
      aria-label={`${label} point-and-click editor`}
      onKeyDown={(e) => {
        if (e.key === "Escape" && !e.defaultPrevented) {
          e.stopPropagation();
          onRevert();
        }
      }}
    >
      <datalist id="fw-seq-times">
        {["0.5", "1", "2", "3", "{{end}}"].map((t) => (
          <option key={t} value={t} />
        ))}
      </datalist>
      {append && <div className="text-[10px] text-fw-muted italic px-0.5">New commands are added after the existing sequence.</div>}
      {rows.length === 0 && (
        <div className="text-[10px] text-fw-muted italic px-0.5">No commands yet. Use + or the Insert menu to add one.</div>
      )}
      {rows.map(({ key, row }) => (
        <div key={key} className={freshKeys.has(key) ? "fw-lua-row-in" : ""}>
          <div data-seq-row className="rounded border border-fw-border/70 bg-fw-bg/40 p-1 space-y-1">
            <div className="flex items-center gap-1 min-w-0">
              <select
                aria-label="Row type"
                title="Command, shortcut or typed text"
                className={`${SELECT} shrink-0`}
                value={row.kind}
                onChange={(e) => {
                  const k = e.target.value as SequenceRow["kind"];
                  const text = generateSequence([row], cat.commands);
                  update(
                    key,
                    k === "raw"
                      ? { kind: "raw", code: text }
                      : k === "shortcut"
                        ? { kind: "shortcut", name: "default" }
                        : blankCommandRow(findSequencerCommand("Delay", cat.commands)!)
                  );
                }}
              >
                {KINDS.map((k) => (
                  <option key={k.kind} value={k.kind}>
                    {k.label}
                  </option>
                ))}
              </select>
              {row.kind === "command" && (
                <NamePicker
                  ariaLabel="Command"
                  className="flex-1"
                  menuWidth={220}
                  nested
                  leafLabel
                  value={row.name}
                  options={commandOptions.some((o) => o.value === row.name) ? commandOptions : [...commandOptions, { value: row.name, label: row.name }]}
                  onChange={(name) => {
                    const info = findSequencerCommand(name, cat.commands);
                    // New parameters; when it runs stays as it was.
                    const args = info && info.name !== row.name ? (blankCommandRow(info) as typeof row).args : row.args;
                    update(key, { ...row, name, args });
                  }}
                />
              )}
              {row.kind === "shortcut" && (
                <NamePicker
                  ariaLabel="Shortcut"
                  className="flex-1"
                  value={row.name}
                  options={shortcutOptions.some((o) => o.value === row.name) ? shortcutOptions : [...shortcutOptions, { value: row.name, label: row.name }]}
                  onChange={(name) => update(key, { kind: "shortcut", name })}
                />
              )}
              {row.kind === "raw" && <span className="flex-1 text-[10px] text-fw-muted italic">Kept as typed</span>}
              {row.kind === "command" && (
                <label
                  className="shrink-0 flex items-center gap-0.5 text-[10px] text-fw-muted cursor-pointer"
                  title="required: runs even if the player skips ahead (never on Continue)"
                >
                  <input
                    type="checkbox"
                    aria-label="Required"
                    checked={row.required}
                    onChange={(e) => update(key, { ...row, required: e.target.checked })}
                    className="accent-[rgb(var(--fw-accent))]"
                  />
                  req.
                </label>
              )}
              <button
                type="button"
                data-sound="off"
                aria-label="Remove row"
                title="Remove"
                onClick={() => {
                  setRows((prev) => prev.filter((r) => r.key !== key));
                  playUiSound("delete");
                }}
                className="ml-auto shrink-0 p-0.5 rounded border border-fw-border bg-fw-bg text-fw-muted hover:text-fw-error hover:border-fw-error/60"
              >
                <Minus size={11} />
              </button>
            </div>
            {row.kind === "command" && <CommandRowEditor row={row} cat={cat} messages={messages} onChange={(r) => update(key, r)} />}
            {row.kind === "shortcut" && (
              <div className="text-[10px] text-fw-muted px-0.5 font-mono truncate" title={cat.shortcuts.find((s) => s.name === row.name)?.value}>
                {row.name === "default"
                  ? "The Dialogue Manager's Default Sequence."
                  : cat.shortcuts.find((s) => s.name === row.name)?.value || "Not defined in this project."}
              </div>
            )}
            {row.kind === "raw" && (
              <input
                aria-label="Typed sequence text"
                className={`${INPUT} w-full font-mono`}
                value={row.code}
                spellCheck={false}
                onChange={(e) => update(key, { kind: "raw", code: e.target.value })}
              />
            )}
          </div>
        </div>
      ))}

      <div className="flex items-center gap-1.5 pt-0.5">
        <button
          type="button"
          data-sound="off"
          aria-label="Add command"
          title="Add command"
          onClick={() => addRows([blankCommandRow(findSequencerCommand("Delay", cat.commands)!)])}
          className="p-0.5 rounded border border-fw-border bg-fw-bg text-fw-accent hover:border-fw-accent"
        >
          <Plus size={11} />
        </button>
        {hasExisting && (
          <label className="ml-auto flex items-center gap-1 text-[11px] text-fw-muted cursor-pointer" title="Keep the existing sequence and add the new rows after it">
            Append
            <input
              type="checkbox"
              checked={append}
              onChange={(e) => {
                setAppend(e.target.checked);
                setRows(keyed(e.target.checked ? [] : parseSequence(value)));
              }}
              className="accent-[rgb(var(--fw-accent))]"
            />
          </label>
        )}
      </div>

      <div>
        <div className="text-[10px] text-fw-muted mb-0.5 px-0.5">Result</div>
        <pre
          key={flash}
          aria-live="polite"
          className={`fw-lua-result whitespace-pre-wrap break-all font-mono text-[11px] bg-fw-bg border rounded px-1.5 py-1 min-h-[1.75rem] ${
            check.ok ? "border-fw-border text-fw-text" : "border-fw-error/70 text-fw-text"
          }`}
        >
          {result || <span className="text-fw-muted italic">(empty: the Dialogue Manager's default sequence plays)</span>}
        </pre>
        <SequenceIssues issues={check.issues} />
      </div>

      <div className="flex justify-end gap-1.5">
        <button
          type="button"
          data-sound="off"
          onClick={onRevert}
          className="px-2 py-0.5 text-[11px] rounded border border-fw-border bg-fw-bg text-fw-text hover:bg-fw-panel"
        >
          Revert
        </button>
        <button
          type="button"
          data-sound="off"
          onClick={() => onApply(result)}
          className="px-2 py-0.5 text-[11px] rounded bg-fw-accent text-white hover:bg-fw-accent-hover"
        >
          Apply
        </button>
      </div>
    </div>
  );
}

/** Errors in red, warnings in amber, first three. */
export function SequenceIssues({ issues }: { issues: { statement: number; message: string; severity: "error" | "warning" }[] }) {
  if (issues.length === 0) return null;
  return (
    <div className="mt-0.5 space-y-0.5" role="status">
      {issues.slice(0, 3).map((i, n) => (
        <div key={n} className={`flex items-start gap-1 text-[10px] ${i.severity === "error" ? "text-fw-error" : "text-fw-warning"}`}>
          {i.severity === "error" ? <AlertCircle size={11} className="shrink-0 mt-px" /> : <AlertTriangle size={11} className="shrink-0 mt-px" />}
          <span>
            {issues.length > 1 || i.statement > 1 ? `Command ${i.statement}: ` : ""}
            {i.message}
          </span>
        </div>
      ))}
      {issues.length > 3 && <div className="text-[10px] text-fw-muted pl-4">and {issues.length - 3} more</div>}
    </div>
  );
}

