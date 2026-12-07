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
import { AlertTriangle, HeartHandshake, Plus, Trash2 } from "lucide-react";
import { ALL_GRAPH_KINDS } from "../../stores/relationshipStore";
import { KIND_LABELS, listEntities } from "../../features/relationships/relationships";
import { playUiSound } from "../../features/audio/uiSounds";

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
      {rows.map(({ f, index }) => {
        const v = parseRelationshipValue(f.value) ?? { table: null, ref: "", style: "", affinity: null, traits: {} };
        const targetId = v.ref ? resolve(v.table, v.ref) : null;
        const color = moodboardColor(resolveStyle(project.relationshipStyles, v.style || "Related").color);
        const write = (patch: Partial<typeof v>) => setValue(index, formatRelationshipValue({ ...v, ...patch }));
        return (
          <div key={index} className="rounded border border-fw-border bg-fw-bg/60 p-1.5 space-y-1" style={{ borderLeft: `3px solid ${color}` }}>
            <div className="flex items-center gap-1.5">
              <select
                value={targetId ?? ""}
                onChange={(e) => {
                  const ent = entities.find((x) => x.id === e.target.value);
                  if (ent) write(relationshipTargetRef(ent.kind, ent));
                }}
                className="min-w-0 flex-1 bg-fw-bg border border-fw-border rounded px-1.5 py-1 text-xs text-fw-text focus:outline-none focus:border-fw-accent"
                title={`Stored as ${f.title} = ${f.value}`}
              >
                {!targetId && <option value="">{v.ref ? `Missing: ${v.table ? `${v.table}:` : ""}${v.ref}` : "Pick a target…"}</option>}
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
              <button
                type="button"
                onClick={() => {
                  onChange(fields.filter((_, i) => i !== index));
                  playUiSound("delete");
                }}
                className="p-1 text-fw-muted hover:text-red-400"
                title="Remove this relationship"
              >
                <Trash2 size={12} />
              </button>
            </div>
            <div className={`flex items-center gap-1.5 ${compact ? "flex-wrap" : ""}`}>
              <input
                list={listId}
                value={v.style}
                placeholder="Style (Family, Rival…)"
                onChange={(e) => write({ style: e.target.value })}
                className="min-w-0 flex-1 bg-fw-bg border border-fw-border rounded px-1.5 py-1 text-xs text-fw-text focus:outline-none focus:border-fw-accent"
                title="Relationship style: graphs can show or hide each style"
              />
              <label className="flex items-center gap-1 text-[10px] text-fw-muted shrink-0" title="Love/Hate affinity, -100 (hate) to 100 (love). Leave empty for none.">
                <HeartHandshake size={11} />
                <input
                  type="number"
                  min={AFFINITY_MIN}
                  max={AFFINITY_MAX}
                  value={v.affinity ?? ""}
                  placeholder="—"
                  onChange={(e) => write({ affinity: e.target.value === "" ? null : Number(e.target.value) })}
                  className="w-12 bg-fw-bg border border-fw-border rounded px-1 py-1 text-xs text-fw-text focus:outline-none focus:border-fw-accent"
                />
              </label>
            </div>
            {!targetId && v.ref && (
              <div className="flex items-center gap-1 text-[10px] text-amber-400">
                <AlertTriangle size={10} /> Points to nothing in this project.
              </div>
            )}
          </div>
        );
      })}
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
