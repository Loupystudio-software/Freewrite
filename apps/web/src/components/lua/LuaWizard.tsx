import { useEffect, useMemo, useRef, useState } from "react";
import {
  QUEST_STATES,
  appendConditionLua,
  appendScriptLua,
  checkLuaSyntax,
  generateConditionLua,
  generateScriptLua,
  parseConditionLua,
  parseScriptLua,
  type LuaAction,
  type LuaAssignOp,
  type LuaCompareOp,
  type LuaCondition,
  type LuaConditionMode,
  type LuaLiteral,
} from "@freewrite/core";
import { AlertCircle, Minus, Plus } from "lucide-react";
import { playUiSound } from "../../features/audio/uiSounds";
import { NamePicker } from "./NamePicker";
import {
  coerce,
  defaultFor,
  literalType,
  useLuaCatalog,
  withCurrent,
  type LuaCatalog,
  type LuaValueType,
} from "./luaCatalog";

export type LuaFieldKind = "condition" | "script";

const SELECT =
  "bg-fw-bg border border-fw-border rounded px-1 py-0.5 text-[11px] text-fw-text focus:outline-none focus:border-fw-accent";
const INPUT =
  "min-w-0 bg-fw-bg border border-fw-border rounded px-1.5 py-0.5 text-[11px] text-fw-text focus:outline-none focus:border-fw-accent";

// ---------------------------------------------------------------------------
// Shared value editors

function ValueEditor({
  type,
  value,
  onChange,
  label,
}: {
  type: LuaValueType;
  value: LuaLiteral;
  onChange: (v: LuaLiteral) => void;
  label: string;
}) {
  if (type === "boolean") {
    return (
      <select aria-label={label} className={`${SELECT} flex-1 min-w-[56px]`} value={String(value === true)} onChange={(e) => onChange(e.target.value === "true")}>
        <option value="true">True</option>
        <option value="false">False</option>
      </select>
    );
  }
  if (type === "number") {
    return (
      <input
        aria-label={label}
        type="number"
        className={`${INPUT} flex-1 w-14 font-mono`}
        value={typeof value === "number" ? value : Number(value) || 0}
        onChange={(e) => onChange(e.target.value === "" ? 0 : Number(e.target.value))}
      />
    );
  }
  return (
    <input
      aria-label={label}
      type="text"
      className={`${INPUT} flex-1 w-16`}
      value={String(value)}
      placeholder="text"
      onChange={(e) => onChange(e.target.value)}
    />
  );
}

function StateSelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const states: string[] = QUEST_STATES.includes(value as any) || !value ? [...QUEST_STATES] : [...QUEST_STATES, value];
  return (
    <select aria-label="Quest state" className={`${SELECT} flex-1 min-w-[72px]`} value={value} onChange={(e) => onChange(e.target.value)}>
      {states.map((s) => (
        <option key={s} value={s}>
          {s}
        </option>
      ))}
    </select>
  );
}

const COMPARE_LABELS: Record<LuaCompareOp, string> = {
  "==": "Is",
  "~=": "Is not",
  "<": "<",
  "<=": "≤",
  ">": ">",
  ">=": "≥",
};

function CompareSelect({ type, value, onChange }: { type: LuaValueType; value: LuaCompareOp; onChange: (v: LuaCompareOp) => void }) {
  const ops: LuaCompareOp[] = type === "number" ? ["==", "~=", "<", "<=", ">", ">="] : ["==", "~="];
  const shown = ops.includes(value) ? ops : [...ops, value];
  return (
    <select aria-label="Comparison" className={`${SELECT} w-[58px] shrink-0`} value={value} onChange={(e) => onChange(e.target.value as LuaCompareOp)}>
      {shown.map((op) => (
        <option key={op} value={op}>
          {type === "number" && op === "==" ? "=" : type === "number" && op === "~=" ? "≠" : COMPARE_LABELS[op]}
        </option>
      ))}
    </select>
  );
}

function EntryInput({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  return (
    <input
      aria-label="Quest entry number"
      title="Quest entry number"
      type="number"
      min={1}
      className={`${INPUT} w-10 shrink-0 font-mono`}
      value={value}
      onChange={(e) => onChange(Math.max(1, Math.trunc(Number(e.target.value)) || 1))}
    />
  );
}

// ---------------------------------------------------------------------------
// Conditions

const CONDITION_KINDS: { kind: LuaCondition["kind"]; label: string }[] = [
  { kind: "variable", label: "Variable" },
  { kind: "quest", label: "Quest" },
  { kind: "questEntry", label: "Quest entry" },
  { kind: "actor", label: "Actor" },
  { kind: "item", label: "Item" },
  { kind: "lua", label: "Lua" },
];

function newCondition(kind: LuaCondition["kind"], cat: LuaCatalog): LuaCondition {
  switch (kind) {
    case "variable": {
      const v = cat.variables[0];
      return { kind, name: v?.value ?? "", op: "==", value: defaultFor(v?.type ?? "boolean") };
    }
    case "quest":
      return { kind, name: cat.quests[0]?.value ?? "", op: "==", value: "active" };
    case "questEntry":
      return { kind, name: cat.quests[0]?.value ?? "", entry: 1, op: "==", value: "active" };
    case "actor":
    case "item": {
      const e = (kind === "actor" ? cat.actors : cat.items)[0];
      const f = e?.fields[0];
      return { kind, name: e?.value ?? "", field: f?.name ?? "Name", op: "==", value: defaultFor(f?.type ?? "string") };
    }
    case "lua":
      return { kind, code: "" };
  }
}

function ConditionRow({ row, cat, onChange }: { row: LuaCondition; cat: LuaCatalog; onChange: (r: LuaCondition) => void }) {
  let body: React.ReactNode;
  switch (row.kind) {
    case "variable": {
      const v = cat.variables.find((x) => x.value === row.name);
      const type = v?.type ?? literalType(row.value);
      body = (
        <>
          <NamePicker
            ariaLabel="Variable"
            className="basis-full"
            value={row.name}
            options={withCurrent(cat.variables, row.name)}
            onChange={(name) => {
              const t = cat.variables.find((x) => x.value === name)?.type ?? type;
              onChange({ ...row, name, value: coerce(row.value, t), op: t === "number" ? row.op : row.op === "~=" ? "~=" : "==" });
            }}
          />
          <CompareSelect type={type} value={row.op} onChange={(op) => onChange({ ...row, op })} />
          <ValueEditor label="Value" type={type} value={row.value} onChange={(value) => onChange({ ...row, value })} />
        </>
      );
      break;
    }
    case "quest":
    case "questEntry":
      body = (
        <>
          <NamePicker
            ariaLabel="Quest"
            className="basis-full"
            value={row.name}
            options={withCurrent(cat.quests, row.name)}
            onChange={(name) => onChange({ ...row, name })}
          />
          {row.kind === "questEntry" && <EntryInput value={row.entry} onChange={(entry) => onChange({ ...row, entry })} />}
          <CompareSelect type="string" value={row.op} onChange={(op) => onChange({ ...row, op: op as "==" | "~=" })} />
          <StateSelect value={row.value} onChange={(value) => onChange({ ...row, value })} />
        </>
      );
      break;
    case "actor":
    case "item": {
      const list = row.kind === "actor" ? cat.actors : cat.items;
      const entity = list.find((x) => x.value === row.name);
      const fields = entity?.fields ?? [];
      const field = fields.find((f) => f.name === row.field);
      const type = field?.type ?? literalType(row.value);
      body = (
        <>
          <NamePicker
            ariaLabel={row.kind === "actor" ? "Actor" : "Item"}
            className="flex-1 basis-[calc(50%-2px)]"
            value={row.name}
            options={withCurrent(list, row.name)}
            onChange={(name) => onChange({ ...row, name })}
          />
          <NamePicker
            ariaLabel="Field"
            className="flex-1 basis-[calc(50%-2px)]"
            value={row.field}
            options={withCurrent(fields.map((f) => ({ value: f.name, label: f.name })), row.field)}
            onChange={(name) => {
              const t = fields.find((f) => f.name === name)?.type ?? type;
              onChange({ ...row, field: name, value: coerce(row.value, t) });
            }}
          />
          <CompareSelect type={type} value={row.op} onChange={(op) => onChange({ ...row, op })} />
          <ValueEditor label="Value" type={type} value={row.value} onChange={(value) => onChange({ ...row, value })} />
        </>
      );
      break;
    }
    case "lua":
      body = (
        <input
          aria-label="Lua expression"
          className={`${INPUT} flex-1 font-mono`}
          value={row.code}
          placeholder='Variable["Gold"] >= 10'
          onChange={(e) => onChange({ kind: "lua", code: e.target.value })}
        />
      );
      break;
  }
  return <>{body}</>;
}

// ---------------------------------------------------------------------------
// Actions

const ACTION_KINDS: { kind: LuaAction["kind"]; label: string }[] = [
  { kind: "setVariable", label: "Variable" },
  { kind: "setQuest", label: "Quest" },
  { kind: "setQuestEntry", label: "Quest entry" },
  { kind: "setActorField", label: "Actor" },
  { kind: "setItemField", label: "Item" },
  { kind: "alert", label: "Show alert" },
  { kind: "lua", label: "Lua" },
];

function newAction(kind: LuaAction["kind"], cat: LuaCatalog): LuaAction {
  switch (kind) {
    case "setVariable": {
      const v = cat.variables[0];
      return { kind, name: v?.value ?? "", op: "=", value: defaultFor(v?.type ?? "boolean") };
    }
    case "setQuest":
      return { kind, name: cat.quests[0]?.value ?? "", value: "active" };
    case "setQuestEntry":
      return { kind, name: cat.quests[0]?.value ?? "", entry: 1, value: "active" };
    case "setActorField":
    case "setItemField": {
      const e = (kind === "setActorField" ? cat.actors : cat.items)[0];
      const f = e?.fields[0];
      return { kind, name: e?.value ?? "", field: f?.name ?? "Name", value: defaultFor(f?.type ?? "string") };
    }
    case "alert":
      return { kind, value: "" };
    case "lua":
      return { kind, code: "" };
  }
}

function ActionRow({ row, cat, onChange }: { row: LuaAction; cat: LuaCatalog; onChange: (r: LuaAction) => void }) {
  switch (row.kind) {
    case "setVariable": {
      const v = cat.variables.find((x) => x.value === row.name);
      const type = v?.type ?? literalType(row.value);
      const ops: { op: LuaAssignOp; label: string }[] =
        type === "number"
          ? [
              { op: "=", label: "=" },
              { op: "+=", label: "+=" },
              { op: "-=", label: "−=" },
            ]
          : type === "boolean"
            ? [
                { op: "=", label: "=" },
                { op: "toggle", label: "Toggle" },
              ]
            : [{ op: "=", label: "=" }];
      return (
        <>
          <NamePicker
            ariaLabel="Variable"
            className="basis-full"
            value={row.name}
            options={withCurrent(cat.variables, row.name)}
            onChange={(name) => {
              const t = cat.variables.find((x) => x.value === name)?.type ?? type;
              const keepOp = (t === "number" && row.op !== "toggle") || (t === "boolean" && (row.op === "=" || row.op === "toggle"));
              onChange({ ...row, name, op: keepOp ? row.op : "=", value: coerce(row.value, t) });
            }}
          />
          <select aria-label="Operation" className={`${SELECT} w-[64px] shrink-0`} value={row.op} onChange={(e) => onChange({ ...row, op: e.target.value as LuaAssignOp })}>
            {(ops.some((o) => o.op === row.op) ? ops : [...ops, { op: row.op, label: row.op }]).map((o) => (
              <option key={o.op} value={o.op}>
                {o.label}
              </option>
            ))}
          </select>
          {row.op !== "toggle" && (
            <ValueEditor label="Value" type={row.op === "=" ? type : "number"} value={row.value} onChange={(value) => onChange({ ...row, value })} />
          )}
        </>
      );
    }
    case "setQuest":
    case "setQuestEntry":
      return (
        <>
          <NamePicker
            ariaLabel="Quest"
            className="basis-full"
            value={row.name}
            options={withCurrent(cat.quests, row.name)}
            onChange={(name) => onChange({ ...row, name })}
          />
          {row.kind === "setQuestEntry" && <EntryInput value={row.entry} onChange={(entry) => onChange({ ...row, entry })} />}
          <span className="text-fw-muted text-[11px] shrink-0">to</span>
          <StateSelect value={row.value} onChange={(value) => onChange({ ...row, value })} />
        </>
      );
    case "setActorField":
    case "setItemField": {
      const list = row.kind === "setActorField" ? cat.actors : cat.items;
      const fields = list.find((x) => x.value === row.name)?.fields ?? [];
      const type = fields.find((f) => f.name === row.field)?.type ?? literalType(row.value);
      return (
        <>
          <NamePicker
            ariaLabel={row.kind === "setActorField" ? "Actor" : "Item"}
            className="flex-1 basis-[calc(50%-2px)]"
            value={row.name}
            options={withCurrent(list, row.name)}
            onChange={(name) => onChange({ ...row, name })}
          />
          <NamePicker
            ariaLabel="Field"
            className="flex-1 basis-[calc(50%-2px)]"
            value={row.field}
            options={withCurrent(fields.map((f) => ({ value: f.name, label: f.name })), row.field)}
            onChange={(name) => {
              const t = fields.find((f) => f.name === name)?.type ?? type;
              onChange({ ...row, field: name, value: coerce(row.value, t) });
            }}
          />
          <span className="text-fw-muted text-[11px] shrink-0">=</span>
          <ValueEditor label="Value" type={type} value={row.value} onChange={(value) => onChange({ ...row, value })} />
        </>
      );
    }
    case "alert":
      return (
        <input
          aria-label="Alert message"
          className={`${INPUT} flex-1`}
          value={row.value}
          placeholder="Message shown to the player"
          onChange={(e) => onChange({ ...row, value: e.target.value })}
        />
      );
    case "lua":
      return (
        <input
          aria-label="Lua statement"
          className={`${INPUT} flex-1 font-mono`}
          value={row.code}
          placeholder="ShowAlert(&quot;Hi&quot;)"
          onChange={(e) => onChange({ kind: "lua", code: e.target.value })}
        />
      );
  }
}

// ---------------------------------------------------------------------------
// Wizard panel

interface Keyed<T> {
  key: number;
  row: T;
}

interface LuaWizardProps {
  kind: LuaFieldKind;
  label: string;
  value: string;
  onApply: (lua: string) => void;
  onRevert: () => void;
}

/**
 * Point-and-click editor for a Lua field. Rows are built from the field's
 * current Lua; Apply writes the generated Lua back, Revert leaves it as is.
 */
export function LuaWizard({ kind, label, value, onApply, onRevert }: LuaWizardProps) {
  const cat = useLuaCatalog();
  const nextKey = useRef(0);
  const keyed = <T,>(rows: T[]): Keyed<T>[] => rows.map((row) => ({ key: nextKey.current++, row }));

  const initial = useMemo(() => (kind === "condition" ? parseConditionLua(value) : { mode: "all" as const, conditions: [] }), []); // eslint-disable-line react-hooks/exhaustive-deps
  const [mode, setMode] = useState<LuaConditionMode>(initial.mode);
  const [conditions, setConditions] = useState<Keyed<LuaCondition>[]>(() => keyed(initial.conditions));
  const [actions, setActions] = useState<Keyed<LuaAction>[]>(() => keyed(kind === "script" ? parseScriptLua(value) : []));
  const [append, setAppend] = useState(false);
  const [freshKeys, setFreshKeys] = useState<Set<number>>(new Set());
  const rootRef = useRef<HTMLDivElement>(null);

  const hasExisting = value.trim().length > 0;

  const generated = kind === "condition" ? generateConditionLua(conditions.map((c) => c.row), mode) : generateScriptLua(actions.map((a) => a.row));
  const result = append
    ? kind === "condition"
      ? appendConditionLua(value, generated, mode)
      : appendScriptLua(value, generated)
    : generated;
  const syntax = checkLuaSyntax(result, kind);

  const [flash, setFlash] = useState(0);
  useEffect(() => setFlash((n) => n + 1), [result]);

  const toggleAppend = (on: boolean) => {
    setAppend(on);
    // Append adds new rows after the existing Lua; otherwise the rows are the Lua.
    if (kind === "condition") {
      const parsed = on ? { mode, conditions: [] } : parseConditionLua(value);
      setMode(parsed.mode);
      setConditions(keyed(parsed.conditions));
    } else {
      setActions(keyed(on ? [] : parseScriptLua(value)));
    }
  };

  const addRow = () => {
    const key = nextKey.current++;
    if (kind === "condition") {
      const last = conditions[conditions.length - 1]?.row;
      setConditions([...conditions, { key, row: newCondition(last?.kind ?? "variable", cat) }]);
    } else {
      const last = actions[actions.length - 1]?.row;
      setActions([...actions, { key, row: newAction(last?.kind ?? "setVariable", cat) }]);
    }
    setFreshKeys(new Set(freshKeys).add(key));
    playUiSound("create");
    requestAnimationFrame(() => {
      const rows = rootRef.current?.querySelectorAll<HTMLElement>("[data-lua-row] select");
      rows?.[rows.length - 1]?.focus();
    });
  };

  const removeRow = (key: number) => {
    if (kind === "condition") setConditions(conditions.filter((c) => c.key !== key));
    else setActions(actions.filter((a) => a.key !== key));
    playUiSound("delete");
  };

  const rows = kind === "condition" ? conditions : actions;
  const kinds = kind === "condition" ? CONDITION_KINDS : ACTION_KINDS;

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
      {append && (
        <div className="text-[10px] text-fw-muted italic px-0.5">
          New {kind === "condition" ? "conditions" : "actions"} are added after the existing Lua.
        </div>
      )}
      {rows.length === 0 && (
        <div className="text-[10px] text-fw-muted italic px-0.5">
          No {kind === "condition" ? "conditions (always true)" : "actions"} yet. Click + to add one.
        </div>
      )}
      {rows.map(({ key, row }) => (
        <div key={key} data-lua-row className={`flex items-center gap-1 ${freshKeys.has(key) ? "fw-lua-row-in" : ""}`}>
          <select
            aria-label="Type"
            className={`${SELECT} w-[78px] shrink-0`}
            value={row.kind}
            onChange={(e) => {
              const k = e.target.value;
              if (kind === "condition") {
                setConditions(conditions.map((c) => (c.key === key ? { key, row: newCondition(k as LuaCondition["kind"], cat) } : c)));
              } else {
                setActions(actions.map((a) => (a.key === key ? { key, row: newAction(k as LuaAction["kind"], cat) } : a)));
              }
            }}
          >
            {kinds.map((k) => (
              <option key={k.kind} value={k.kind}>
                {k.label}
              </option>
            ))}
          </select>
          <div className="flex items-center gap-1 flex-1 min-w-0 flex-wrap">
            {kind === "condition" ? (
              <ConditionRow
                row={row as LuaCondition}
                cat={cat}
                onChange={(r) => setConditions(conditions.map((c) => (c.key === key ? { key, row: r } : c)))}
              />
            ) : (
              <ActionRow row={row as LuaAction} cat={cat} onChange={(r) => setActions(actions.map((a) => (a.key === key ? { key, row: r } : a)))} />
            )}
          </div>
          <button
            type="button"
            data-sound="off"
            aria-label="Remove row"
            title="Remove"
            onClick={() => removeRow(key)}
            className="shrink-0 p-0.5 rounded border border-fw-border bg-fw-bg text-fw-muted hover:text-fw-error hover:border-fw-error/60"
          >
            <Minus size={11} />
          </button>
        </div>
      ))}

      <div className="flex items-center gap-1.5 pt-0.5">
        <button
          type="button"
          data-sound="off"
          aria-label={kind === "condition" ? "Add condition" : "Add action"}
          title={kind === "condition" ? "Add condition" : "Add action"}
          onClick={addRow}
          className="p-0.5 rounded border border-fw-border bg-fw-bg text-fw-accent hover:border-fw-accent"
        >
          <Plus size={11} />
        </button>
        {kind === "condition" && (
          <>
            <select aria-label="Combine with" className={SELECT} value={mode} onChange={(e) => setMode(e.target.value as LuaConditionMode)}>
              <option value="all">All</option>
              <option value="any">Any</option>
            </select>
            <span className="text-[11px] text-fw-muted">must be true.</span>
          </>
        )}
        {hasExisting && (
          <label className="ml-auto flex items-center gap-1 text-[11px] text-fw-muted cursor-pointer" title="Keep the existing Lua and add the new rows after it">
            Append
            <input type="checkbox" checked={append} onChange={(e) => toggleAppend(e.target.checked)} className="accent-[rgb(var(--fw-accent))]" />
          </label>
        )}
      </div>

      <div>
        <div className="text-[10px] text-fw-muted mb-0.5 px-0.5">Result</div>
        <pre
          key={flash}
          aria-live="polite"
          className={`fw-lua-result whitespace-pre-wrap break-all font-mono text-[11px] bg-fw-bg border rounded px-1.5 py-1 min-h-[1.75rem] ${
            syntax.ok ? "border-fw-border text-fw-text" : "border-fw-error/70 text-fw-text"
          }`}
        >
          {result || <span className="text-fw-muted italic">{kind === "condition" ? "(empty: always true)" : "(empty: does nothing)"}</span>}
        </pre>
        {!syntax.ok && (
          <div className="mt-0.5 flex items-start gap-1 text-[10px] text-fw-error">
            <AlertCircle size={11} className="shrink-0 mt-px" />
            <span>
              Line {syntax.line ?? 1}: {syntax.error}
            </span>
          </div>
        )}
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
