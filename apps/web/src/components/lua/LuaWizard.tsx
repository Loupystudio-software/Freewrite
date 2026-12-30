import { useEffect, useMemo, useRef, useState } from "react";
import {
  QUEST_STATES,
  SIM_STATUSES,
  findLuaFunction,
  type LuaArg,
  type LuaAssetTable,
  type LuaFunctionInfo,
  type LuaFunctionParam,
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
  luaIndex,
} from "@freewrite/core";
import { AlertCircle, Minus, Plus } from "lucide-react";
import { v4 as uuidv4 } from "uuid";
import { useProjectStore } from "../../stores/projectStore";
import { playUiSound } from "../../features/audio/uiSounds";
import { NamePicker } from "./NamePicker";
import { FOLDERS } from "../naming/EntityPicker";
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
        className={`${INPUT} flex-1 w-14 min-w-[3.5rem] font-mono`}
        value={typeof value === "number" ? value : Number(value) || 0}
        onChange={(e) => onChange(e.target.value === "" ? 0 : Number(e.target.value))}
      />
    );
  }
  return (
    <input
      aria-label={label}
      type="text"
      className={`${INPUT} flex-1 w-16 min-w-[4rem]`}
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
// Variables, functions and their arguments

/** Variable dropdown with Global.X submenus and a "New variable" entry. */
function VariablePicker({
  value,
  cat,
  defaultType,
  onChange,
}: {
  value: string;
  cat: LuaCatalog;
  defaultType: LuaValueType;
  onChange: (name: string, type: LuaValueType) => void;
}) {
  const addVariable = useProjectStore((s) => s.addVariable);
  const [newType, setNewType] = useState<LuaValueType>(defaultType);
  return (
    <NamePicker
      ariaLabel="Variable"
      className="basis-full"
      nested
      value={value}
      options={withCurrent(cat.variables, value)}
      onChange={(v) => onChange(v, cat.variables.find((x) => x.value === v)?.type ?? newType)}
      create={{
        label: "New variable…",
        extra: (
          <select aria-label="New variable type" className={SELECT} value={newType} onChange={(e) => setNewType(e.target.value as LuaValueType)}>
            <option value="boolean">Bool</option>
            <option value="number">Number</option>
            <option value="string">Text</option>
          </select>
        ),
        onCreate: (name) => {
          if (!name || name.endsWith(".")) return null;
          if (cat.variables.some((v) => v.label.toLowerCase() === name.toLowerCase() || v.value === luaIndex(name))) return null;
          addVariable({ id: uuidv4(), name, type: newType, initialValue: defaultFor(newType), description: "" });
          playUiSound("create");
          return luaIndex(name);
        },
      }}
    />
  );
}

const STATUS_LABELS: Record<string, string> = {
  Untouched: "Untouched",
  WasOffered: "Was offered",
  WasDisplayed: "Was displayed",
};

const ACTION_ENTITY = {
  setActorField: "actor",
  setItemField: "item",
  setLocationField: "location",
} as const;

function FunctionPicker({ value, functions, onChange }: { value: string; functions: LuaFunctionInfo[]; onChange: (fn: string) => void }) {
  const options = functions.map((f) => ({ value: f.name, label: `${f.group}.${f.name}` }));
  const info = functions.find((f) => f.name === value);
  return (
    <span className="basis-full flex min-w-0" title={info?.description}>
      <NamePicker ariaLabel="Function" className="flex-1" nested leafLabel value={value} options={withCurrent(options, value)} onChange={onChange} />
    </span>
  );
}

function defaultArg(param: LuaFunctionParam, cat: LuaCatalog): LuaArg {
  switch (param.type) {
    case "actor":
    case "asset":
      return { kind: "ref", table: "Actor", name: cat.actors[0]?.value ?? "" };
    case "actorName":
      return { kind: "literal", value: cat.actors[0]?.label ?? "" };
    case "quest":
      return { kind: "literal", value: cat.quests[0]?.value ?? "" };
    case "entry":
      return { kind: "literal", value: cat.entries[0]?.key ?? 1 };
    default:
      return { kind: "literal", value: defaultFor(param.type) };
  }
}

const ASSET_TABLES: LuaAssetTable[] = ["Actor", "Item", "Location"];

function ArgEditor({ param, arg, cat, onChange }: { param: LuaFunctionParam; arg: LuaArg; cat: LuaCatalog; onChange: (a: LuaArg) => void }) {
  const label = param.name;
  if (param.type === "actor" || param.type === "asset" || arg.kind === "ref") {
    const table: LuaAssetTable = arg.kind === "ref" ? arg.table : "Actor";
    const name = arg.kind === "ref" ? arg.name : String(arg.value);
    const list = table === "Actor" ? cat.actors : table === "Item" ? [...cat.items, ...cat.quests] : cat.locations;
    return (
      <span className="flex items-center gap-1 flex-1 basis-[calc(50%-2px)] min-w-0" title={label}>
        {param.type !== "actor" && (
          <select
            aria-label={`${label} table`}
            className={`${SELECT} shrink-0`}
            value={table}
            onChange={(e) => onChange({ kind: "ref", table: e.target.value as LuaAssetTable, name: "" })}
          >
            {ASSET_TABLES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        )}
        <NamePicker
          ariaLabel={label}
          {...FOLDERS}
          className="flex-1"
          placeholder={label}
          value={name}
          options={withCurrent(list.map((o) => ({ value: luaIndex(o.value), label: o.label })), name)}
          onChange={(v) => onChange({ kind: "ref", table, name: v })}
        />
      </span>
    );
  }
  const value = arg.value;
  const pick = (options: { value: string; label: string }[], toValue: (v: string) => LuaLiteral = (v) => v, folders?: typeof FOLDERS) => (
    <NamePicker
      ariaLabel={label}
      {...folders}
      className="flex-1 basis-[calc(50%-2px)]"
      placeholder={label}
      value={String(value)}
      options={withCurrent(options, String(value))}
      onChange={(v) => onChange({ kind: "literal", value: toValue(v) })}
    />
  );
  switch (param.type) {
    case "actorName":
      return pick(cat.actors.map((a) => ({ value: a.label, label: a.label })), undefined, FOLDERS);
    case "quest":
      return pick(cat.quests, undefined, FOLDERS);
    case "entry":
      return pick(cat.entries, (v) => cat.entries.find((e) => e.value === v)?.key ?? v);
    default:
      return (
        <span className="flex flex-1 basis-[calc(50%-2px)] min-w-0" title={label}>
          <ValueEditor label={label} type={param.type} value={value} onChange={(v) => onChange({ kind: "literal", value: v })} />
        </span>
      );
  }
}

/** One editor per parameter; unknown functions get plain value inputs. */
function ArgEditors({ info, args, cat, onChange }: { info?: LuaFunctionInfo; args: LuaArg[]; cat: LuaCatalog; onChange: (args: LuaArg[]) => void }) {
  const params: LuaFunctionParam[] =
    info?.params ??
    args.map((a, i) => ({ name: `Argument ${i + 1}`, type: a.kind === "ref" ? "asset" : literalType(a.value) }));
  if (params.length === 0) return null;
  return (
    <>
      {params.map((p, i) => (
        <ArgEditor
          key={i}
          param={p}
          arg={args[i] ?? defaultArg(p, cat)}
          cat={cat}
          onChange={(a) => {
            const next = params.map((pp, j) => args[j] ?? defaultArg(pp, cat));
            next[i] = a;
            onChange(next);
          }}
        />
      ))}
    </>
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
  { kind: "location", label: "Location" },
  { kind: "simStatus", label: "Entry status" },
  { kind: "call", label: "Function" },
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
    case "item":
    case "location": {
      const e = entityList(kind, cat)[0];
      const f = e?.fields[0];
      return { kind, name: e?.value ?? "", field: f?.name ?? "Name", op: "==", value: defaultFor(f?.type ?? "string") };
    }
    case "simStatus":
      return { kind, entry: cat.entries[0]?.key ?? 1, op: "==", value: "WasDisplayed" };
    case "call": {
      const fn = cat.functions.find((f) => f.returns);
      return {
        kind,
        fn: fn?.name ?? "",
        args: (fn?.params ?? []).map((p) => defaultArg(p, cat)),
        op: "==",
        value: defaultFor(fn?.returns ?? "boolean"),
      };
    }
    case "lua":
      return { kind, code: "" };
  }
}

function entityList(kind: "actor" | "item" | "location", cat: LuaCatalog) {
  return kind === "actor" ? cat.actors : kind === "item" ? cat.items : cat.locations;
}

const ENTITY_LABEL = { actor: "Actor", item: "Item", location: "Location" } as const;

function ConditionRow({ row, cat, onChange }: { row: LuaCondition; cat: LuaCatalog; onChange: (r: LuaCondition) => void }) {
  let body: React.ReactNode;
  switch (row.kind) {
    case "variable": {
      const v = cat.variables.find((x) => x.value === row.name);
      const type = v?.type ?? literalType(row.value);
      body = (
        <>
          <VariablePicker
            value={row.name}
            cat={cat}
            defaultType={type}
            onChange={(name, t) => {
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
            {...FOLDERS}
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
    case "item":
    case "location": {
      const list = entityList(row.kind, cat);
      const entity = list.find((x) => x.value === row.name);
      const fields = entity?.fields ?? [];
      const field = fields.find((f) => f.name === row.field);
      const type = field?.type ?? literalType(row.value);
      body = (
        <>
          <NamePicker
            ariaLabel={ENTITY_LABEL[row.kind]}
            {...FOLDERS}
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
    case "simStatus":
      body = (
        <>
          <NamePicker
            ariaLabel="Dialogue entry"
            className="basis-full"
            value={String(row.entry)}
            options={withCurrent(cat.entries, String(row.entry))}
            onChange={(v) => onChange({ ...row, entry: cat.entries.find((e) => e.value === v)?.key ?? v })}
          />
          <CompareSelect type="string" value={row.op} onChange={(op) => onChange({ ...row, op: op as "==" | "~=" })} />
          <select aria-label="Status" className={`${SELECT} flex-1 min-w-[90px]`} value={row.value} onChange={(e) => onChange({ ...row, value: e.target.value })}>
            {(SIM_STATUSES.includes(row.value as any) ? [...SIM_STATUSES] : [...SIM_STATUSES, row.value]).map((st) => (
              <option key={st} value={st}>
                {STATUS_LABELS[st] ?? st}
              </option>
            ))}
          </select>
        </>
      );
      break;
    case "call": {
      const info = findLuaFunction(row.fn, cat.functions);
      const type: LuaValueType = info?.returns ?? literalType(row.value);
      body = (
        <>
          <FunctionPicker
            value={row.fn}
            functions={cat.functions.filter((f) => f.returns)}
            onChange={(fn) => {
              const next = findLuaFunction(fn, cat.functions);
              onChange({
                ...row,
                fn,
                args: (next?.params ?? []).map((p) => defaultArg(p, cat)),
                op: next?.returns === "number" ? row.op : "==",
                value: defaultFor(next?.returns ?? "boolean"),
              });
            }}
          />
          <ArgEditors info={info} args={row.args} cat={cat} onChange={(args) => onChange({ ...row, args })} />
          <span aria-hidden className="basis-full h-0" />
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
  { kind: "setLocationField", label: "Location" },
  { kind: "alert", label: "Show alert" },
  { kind: "call", label: "Function" },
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
    case "setItemField":
    case "setLocationField": {
      const e = entityList(ACTION_ENTITY[kind], cat)[0];
      const f = e?.fields[0];
      return { kind, name: e?.value ?? "", field: f?.name ?? "Name", value: defaultFor(f?.type ?? "string") };
    }
    case "call": {
      const fn = cat.functions.find((f) => f.action);
      return { kind, fn: fn?.name ?? "", args: (fn?.params ?? []).map((p) => defaultArg(p, cat)) };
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
          <VariablePicker
            value={row.name}
            cat={cat}
            defaultType={type}
            onChange={(name, t) => {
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
            {...FOLDERS}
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
    case "setItemField":
    case "setLocationField": {
      const list = entityList(ACTION_ENTITY[row.kind], cat);
      const fields = list.find((x) => x.value === row.name)?.fields ?? [];
      const type = fields.find((f) => f.name === row.field)?.type ?? literalType(row.value);
      return (
        <>
          <NamePicker
            ariaLabel={ENTITY_LABEL[ACTION_ENTITY[row.kind]]}
            {...FOLDERS}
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
    case "call": {
      const info = findLuaFunction(row.fn, cat.functions);
      return (
        <>
          <FunctionPicker
            value={row.fn}
            functions={cat.functions.filter((f) => f.action)}
            onChange={(fn) =>
              onChange({ ...row, fn, args: (findLuaFunction(fn, cat.functions)?.params ?? []).map((p) => defaultArg(p, cat)) })
            }
          />
          <ArgEditors info={info} args={row.args} cat={cat} onChange={(args) => onChange({ ...row, args })} />
        </>
      );
    }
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

  const initial = useMemo(() => (kind === "condition" ? parseConditionLua(value, cat.functions) : { mode: "all" as const, conditions: [] }), []); // eslint-disable-line react-hooks/exhaustive-deps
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
      const parsed = on ? { mode, conditions: [] } : parseConditionLua(value, cat.functions);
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
      {rows.map(({ key, row }, index) => (
        <div key={key} className={freshKeys.has(key) ? "fw-lua-row-in" : ""}>
          {kind === "condition" && index > 0 && (
            <div className="text-[9px] uppercase tracking-wider text-fw-muted text-center leading-3 mb-1">{mode === "any" ? "or" : "and"}</div>
          )}
          <div data-lua-row className="rounded border border-fw-border/70 bg-fw-bg/40 p-1 space-y-1">
            <div className="flex items-center gap-1">
              <select
                aria-label="Type"
                className={`${SELECT} max-w-[60%]`}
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
              <button
                type="button"
                data-sound="off"
                aria-label="Remove row"
                title="Remove"
                onClick={() => removeRow(key)}
                className="ml-auto shrink-0 p-0.5 rounded border border-fw-border bg-fw-bg text-fw-muted hover:text-fw-error hover:border-fw-error/60"
              >
                <Minus size={11} />
              </button>
            </div>
            <div className="flex items-center gap-1 min-w-0 flex-wrap">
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
          </div>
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
