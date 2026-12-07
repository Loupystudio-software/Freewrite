import React, { useId, useMemo } from "react";
import {
  AFFINITY_MAX,
  AFFINITY_MIN,
  formatRelationshipValue,
  isRelationshipField,
  makeTargetResolver,
  moodboardColor,
  nextRelationshipFieldTitle,
  parseRelationshipValue,
  relationshipTargetRef,
  resolveStyle,
  type CustomField,
  type Project,
} from "@freewrite/core";
import { AlertTriangle, FileText, MapPin, Package, Plus, Trash2, User } from "lucide-react";
import { ALL_GRAPH_KINDS } from "../../stores/relationshipStore";
import { KIND_LABELS, listEntities } from "../../features/relationships/relationships";
import { playUiSound } from "../../features/audio/uiSounds";
import type { GraphEntityKind } from "@freewrite/core";

const KIND_ICONS: Record<GraphEntityKind, typeof User> = { actor: User, item: Package, location: MapPin, document: FileText };

/**
 * Edits an entity's relationships: its "Relationship" custom fields, one per
 * relationship, as target + style + affinity. Other custom fields are left
 * as they are.
 */
export function RelationshipFieldsEditor({
  project,
  ownerId,
  fields,
  onChange,
  compact = false,
}: {
  project: Project;
  ownerId: string;
  fields: CustomField[];
  onChange: (fields: CustomField[]) => void;
  compact?: boolean;
}) {
  const listId = useId();
  const entities = useMemo(() => listEntities(project), [project]);
  const resolve = useMemo(
    () => makeTargetResolver({ actors: project.actors, items: project.items, locations: project.locations, documents: project.documents }),
    [project.actors, project.items, project.locations, project.documents]
  );
  const styleNames = useMemo(() => {
    const names = new Map<string, string>();
    for (const s of project.relationshipStyles ?? []) names.set(s.name.toLowerCase(), s.name);
    for (const e of entities)
      for (const f of e.fields)
        if (isRelationshipField(f)) {
          const st = parseRelationshipValue(f.value)?.style;
          if (st && !names.has(st.toLowerCase())) names.set(st.toLowerCase(), st);
        }
    return [...names.values()].sort();
  }, [entities, project.relationshipStyles]);

  const rows = fields.map((f, index) => ({ f, index })).filter(({ f }) => isRelationshipField(f));

  const setValue = (index: number, value: string) => {
    const next = fields.slice();
    next[index] = { ...next[index], type: "Text", value };
    onChange(next);
  };

  const add = () => {
    const first = entities.find((e) => e.id !== ownerId && e.kind === "actor") ?? entities.find((e) => e.id !== ownerId);
    const target = first ? relationshipTargetRef(first.kind, first) : { table: null, ref: "" };
    onChange([...fields, { title: nextRelationshipFieldTitle(fields), type: "Text", value: formatRelationshipValue({ ...target, style: "Related", affinity: null }) }]);
    playUiSound("create");
  };

  return (
    <div className="space-y-1.5" data-relationship-editor="">
      <datalist id={listId}>
        {styleNames.map((n) => (
          <option key={n} value={n} />
        ))}
      </datalist>
      {rows.length === 0 && (
        <div className="text-[11px] text-fw-muted/70 italic px-1">No relationships yet.</div>
      )}
      {rows.length > 0 && !compact && (
        <div className="grid grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_4rem_1.5rem] gap-2 px-2 text-[10px] font-semibold uppercase tracking-wider text-fw-muted/80">
          <span>Element</span>
          <span>Relationship</span>
          <span title="Love/Hate affinity, -100 (hate) to 100 (love)">Affinity</span>
          <span />
        </div>
      )}
      {rows.length > 0 && (
        <ul className={`rounded border border-fw-border divide-y divide-fw-border/60 ${compact ? "" : "bg-fw-panel"}`}>
          {rows.map(({ f, index }) => {
            const v = parseRelationshipValue(f.value) ?? { table: null, ref: "", style: "", affinity: null, traits: {} };
            const targetId = v.ref ? resolve(v.table, v.ref) : null;
            const target = entities.find((e) => e.id === targetId);
            const color = moodboardColor(resolveStyle(project.relationshipStyles, v.style || "Related").color);
            const write = (patch: Partial<typeof v>) => setValue(index, formatRelationshipValue({ ...v, ...patch }));
            const Icon = target ? KIND_ICONS[target.kind] : AlertTriangle;
            const cell =
              "w-full min-w-0 bg-transparent border border-transparent rounded px-1 py-0.5 text-xs text-fw-text hover:border-fw-border focus:outline-none focus:border-fw-accent focus:bg-fw-bg";
            const targetSelect = (
              <select
                value={targetId ?? ""}
                onChange={(e) => {
                  const ent = entities.find((x) => x.id === e.target.value);
                  if (ent) write(relationshipTargetRef(ent.kind, ent));
                }}
                className={`${cell} font-medium ${targetId ? "" : "text-amber-400"}`}
                title={`Stored as ${f.title} = ${f.value}`}
              >
                {!targetId && <option value="">{v.ref ? `Missing: ${v.table ? `${v.table}:` : ""}${v.ref}` : "Pick an element…"}</option>}
                {ALL_GRAPH_KINDS.map((k) => {
                  const list = entities.filter((e) => e.kind === k && e.id !== ownerId);
                  return list.length ? (
                    <optgroup key={k} label={KIND_LABELS[k]}>
                      {list.map((e) => (
                        <option key={e.id} value={e.id}>
                          {e.name}
                        </option>
                      ))}
                    </optgroup>
                  ) : null;
                })}
              </select>
            );
            const styleInput = (
              <input
                list={listId}
                value={v.style}
                placeholder="Family, Rival…"
                onChange={(e) => write({ style: e.target.value })}
                className={cell}
                style={{ color }}
                title="Relationship style: graphs can show or hide each style"
              />
            );
            const affinityInput = (
              <input
                type="number"
                min={AFFINITY_MIN}
                max={AFFINITY_MAX}
                value={v.affinity ?? ""}
                placeholder="—"
                onChange={(e) => write({ affinity: e.target.value === "" ? null : Number(e.target.value) })}
                className={`${cell} text-right tabular-nums ${v.affinity !== null && v.affinity < 0 ? "text-red-400" : v.affinity ? "text-emerald-400" : ""}`}
                title="Love/Hate affinity, -100 (hate) to 100 (love). Leave empty for none."
              />
            );
            const remove = (
              <button
                type="button"
                onClick={() => {
                  onChange(fields.filter((_, i) => i !== index));
                  playUiSound("delete");
                }}
                className="p-1 text-fw-muted/60 hover:text-red-400"
                title="Remove this relationship"
              >
                <Trash2 size={12} />
              </button>
            );
            return (
              <li key={index} className="group relative" style={{ boxShadow: `inset 3px 0 0 ${color}` }} data-relationship-row="">
                {compact ? (
                  <div className="py-1 pl-2.5 pr-1">
                    <div className="flex items-center gap-1">
                      <Icon size={12} className="shrink-0 text-fw-muted" />
                      {targetSelect}
                      {remove}
                    </div>
                    <div className="flex items-center gap-1 pl-4">
                      {styleInput}
                      <div className="w-14 shrink-0">{affinityInput}</div>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_4rem_1.5rem] items-center gap-2 py-1 pl-2.5 pr-1">
                    <div className="flex min-w-0 items-center gap-1">
                      <Icon size={12} className="shrink-0 text-fw-muted" />
                      {targetSelect}
                    </div>
                    {styleInput}
                    {affinityInput}
                    {remove}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <button
        type="button"
        onClick={add}
        className="flex items-center gap-1 text-[11px] px-2 py-0.5 bg-fw-panel border border-fw-border rounded hover:bg-fw-bg text-fw-accent transition-colors"
      >
        <Plus size={11} /> Add relationship
      </button>
    </div>
  );
}
