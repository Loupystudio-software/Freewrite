import React from "react";
import { FileText, Plus, Trash2 } from "lucide-react";
import { CustomFieldTypeSchema, presetField, presetsFor, type CustomField, type CustomFieldType, type FieldOwnerKind } from "@freewrite/core";
import { useProjectStore } from "../../stores/projectStore";
import { useFieldPresets } from "../../features/fields/fieldPresets";
import type { FieldEditor } from "../../features/presence/presence";
import { RemoteField } from "../presence/RemoteField";
import { EntityPicker } from "../naming/EntityPicker";
import type { NameOption } from "../lua/NamePicker";

const TYPES = CustomFieldTypeSchema.options;
const box = "bg-fw-bg border border-fw-border rounded px-1.5 py-1 text-[11px] text-fw-text focus:outline-none focus:border-fw-accent";

const isTrue = (v: string) => /^(true|1)$/i.test(v.trim());
const isNumber = (v: string) => v.trim() === "" || Number.isFinite(Number(v));

function newFieldTitle(fields: CustomField[]): string {
  const used = new Set(fields.map((f) => f.title));
  let title = "New Field";
  for (let n = 2; used.has(title); n++) title = `New Field ${n}`;
  return title;
}

/** Actor, Item and Location fields hold the DS4U ID of what they point to. */
function EntityValue({ field, onChange }: { field: CustomField; onChange: (value: string) => void }) {
  const project = useProjectStore((s) => s.project);
  const list = field.type === "Actor" ? project?.actors : field.type === "Item" ? project?.items : project?.locations;
  const options: NameOption[] = [{ value: "", label: "(None)", flat: true }];
  for (const x of list ?? []) {
    if (typeof x.externalId === "number") options.push({ value: String(x.externalId), label: x.name || `#${x.externalId}` });
    else options.push({ value: x.id, label: `${x.name} (needs a DS4U ID)`, disabled: true });
  }
  // DS4U writes -1 for "none".
  const value = field.value.trim() === "-1" ? "" : field.value.trim();
  if (!options.some((o) => o.value === value)) options.push({ value, label: `Missing: ${value}`, flat: true });
  return (
    <EntityPicker
      ariaLabel={`Value of ${field.title}`}
      value={value}
      options={options}
      onChange={onChange}
      className="w-full !text-[11px] !py-1 !px-1.5"
    />
  );
}

/** The control that fits a field's type. */
export function FieldValue({ field, onChange, placeholder = "Value" }: { field: CustomField; onChange: (value: string) => void; placeholder?: string }) {
  const label = `Value of ${field.title}`;
  switch (field.type) {
    case "Boolean":
      return (
        <label className="flex items-center gap-1.5 py-1 text-[11px] text-fw-muted cursor-pointer">
          <input
            type="checkbox"
            aria-label={label}
            checked={isTrue(field.value)}
            onChange={(e) => onChange(e.target.checked ? "True" : "False")}
            className="accent-fw-accent"
          />
          {isTrue(field.value) ? "True" : "False"}
        </label>
      );
    case "Actor":
    case "Item":
    case "Location":
      return <EntityValue field={field} onChange={onChange} />;
    default: {
      const bad = field.type === "Number" && !isNumber(field.value);
      return (
        <input
          type="text"
          inputMode={field.type === "Number" ? "decimal" : undefined}
          aria-label={label}
          aria-invalid={bad || undefined}
          title={bad ? "This is not a number. DS4U reads it as 0." : undefined}
          value={field.value}
          placeholder={field.type === "Files" ? "[file.png;other.png]" : placeholder}
          onChange={(e) => onChange(e.target.value)}
          className={`w-full ${box}${bad ? " !border-red-500" : ""}`}
        />
      );
    }
  }
}

interface CustomFieldsEditorProps {
  fields: CustomField[] | undefined;
  /** What has the fields, to offer the project's presets for it. */
  kind: FieldOwnerKind;
  onChange: (fields: CustomField[]) => void;
  /** Fields edited somewhere else (relationships). They keep their place in the list. */
  hide?: (field: CustomField) => boolean;
  /** One line per field, for the wide windows. */
  wide?: boolean;
  empty?: string;
  /** Collaborators in each field (`custom:<index>`), from useRemoteFields(). */
  remote?: Map<string, FieldEditor>;
}

/** The custom fields of any asset: name, DS4U type, and a control that fits the type. */
export function CustomFieldsEditor({ fields: given, kind, onChange, hide, wide, empty, remote }: CustomFieldsEditorProps) {
  const fields = given ?? [];
  const presets = presetsFor(useFieldPresets(), kind, fields);
  const patch = (index: number, p: Partial<CustomField>) => onChange(fields.map((f, i) => (i === index ? { ...f, ...p } : f)));
  const setType = (index: number, type: CustomFieldType) => {
    const value = type === "Boolean" ? (isTrue(fields[index].value) ? "True" : "False") : fields[index].value;
    patch(index, { type, value });
  };
  const shown = fields.map((f, index) => ({ f, index })).filter(({ f }) => !hide?.(f));

  return (
    <div>
      <div className="flex items-center justify-between mb-2">
        <span className="text-[11px] font-semibold text-fw-muted uppercase tracking-wider flex items-center gap-1.5">
          <FileText size={12} />
          Custom fields
        </span>
        <button
          type="button"
          onClick={() => onChange([...fields, { title: newFieldTitle(fields), type: "Text", value: "" }])}
          className="flex items-center gap-1 text-[10px] px-1.5 py-0.5 bg-fw-bg border border-fw-border rounded hover:bg-fw-panel text-fw-accent transition-colors"
        >
          <Plus size={10} /> Add field
        </button>
      </div>
      {presets.length > 0 && (
        <div className="flex flex-wrap gap-1 mb-2">
          {presets.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => onChange([...fields, presetField(p)])}
              title={`Add the ${p.title} field`}
              className="flex items-center gap-1 text-[10px] px-1.5 py-0.5 border border-dashed border-fw-border rounded text-fw-muted hover:text-fw-text hover:border-fw-accent transition-colors"
            >
              <Plus size={9} /> {p.title}
            </button>
          ))}
        </div>
      )}
      {shown.length === 0 ? (
        <div className="text-[11px] text-fw-muted py-1.5 px-2 italic bg-fw-bg/40 rounded border border-dashed border-fw-border">
          {empty ?? "No custom fields."}
        </div>
      ) : (
        <div className="space-y-1.5">
          {shown.map(({ f, index }) => (
            <RemoteField
              key={index}
              field={`custom:${index}`}
              who={remote?.get(`custom:${index}`)}
              className={`grid items-center gap-1.5 p-1.5 bg-fw-panel border border-fw-border rounded ${
                wide ? "grid-cols-[minmax(0,1fr)_100px_minmax(0,1fr)_auto]" : "grid-cols-[88px_minmax(0,1fr)_auto]"
              }`}
            >
              <input
                type="text"
                value={f.title}
                aria-label="Field name"
                placeholder="Field name"
                title={f.title.trim() ? undefined : "A field needs a name to be exported."}
                onChange={(e) => patch(index, { title: e.target.value })}
                className={`min-w-0 ${box}${wide ? "" : " col-span-2"}${f.title.trim() ? "" : " !border-amber-500"}`}
              />
              <button
                type="button"
                onClick={() => onChange(fields.filter((_, i) => i !== index))}
                className={`p-1 text-fw-muted hover:text-red-400 transition-colors${wide ? " order-last" : ""}`}
                title="Remove field"
                aria-label={`Remove ${f.title}`}
              >
                <Trash2 size={12} />
              </button>
              <select
                value={f.type}
                aria-label={`Type of ${f.title}`}
                onChange={(e) => setType(index, e.target.value as CustomFieldType)}
                className={`min-w-0 w-full ${box}`}
              >
                {TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
              <div className={`min-w-0${wide ? "" : " col-span-2"}`}>
                <FieldValue field={f} onChange={(value) => patch(index, { value })} />
              </div>
            </RemoteField>
          ))}
        </div>
      )}
    </div>
  );
}
