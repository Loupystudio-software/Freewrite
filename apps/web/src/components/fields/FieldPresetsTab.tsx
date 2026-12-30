import React, { useMemo } from "react";
import { v4 as uuidv4 } from "uuid";
import { Plus, Trash2 } from "lucide-react";
import {
  CustomFieldTypeSchema,
  DS4U_FIELD_PRESETS,
  FieldOwnerKindSchema,
  removeEmptyDs4uFields,
  type CustomFieldType,
  type FieldOwnerKind,
  type FieldPreset,
} from "@freewrite/core";
import { useProjectStore } from "../../stores/projectStore";
import { confirmAction, toast } from "../../stores/feedbackStore";
import { playUiSound } from "../../features/audio/uiSounds";
import { cleanEmptyFields, useFieldPresets } from "../../features/fields/fieldPresets";
import { FieldValue } from "./CustomFieldsEditor";

const KIND_LABELS: Record<FieldOwnerKind, string> = {
  actor: "Actors",
  quest: "Quests",
  item: "Items",
  location: "Locations",
  conversation: "Conversations",
  entry: "Entries",
  document: "Documents",
};
const box = "bg-fw-bg border border-fw-border rounded px-2 py-1 text-xs text-fw-text focus:outline-none focus:border-fw-accent";

/** Scripting > Fields: the custom fields the project uses often. Nothing gets one without being asked. */
export function FieldPresetsTab() {
  const project = useProjectStore((s) => s.project);
  const update = useProjectStore((s) => s.updateFieldPresets);
  const presets = useFieldPresets();
  const emptyCount = useMemo(() => (project ? removeEmptyDs4uFields(project).count : 0), [project]);

  const add = (preset: Omit<FieldPreset, "id" | "automatic">) => {
    const { title, type, value, kinds } = preset;
    update([...presets, { id: uuidv4(), title, type, value, kinds: [...kinds], automatic: false }]);
    playUiSound("create");
  };
  const patch = (id: string, p: Partial<FieldPreset>) => update(presets.map((x) => (x.id === id ? { ...x, ...p } : x)));

  const addOwn = () => {
    let title = "New Field";
    for (let n = 2; presets.some((p) => p.title === title); n++) title = `New Field ${n}`;
    add({ title, type: "Text", value: "", kinds: ["actor"] });
  };

  const clean = async () => {
    const ok = await confirmAction({
      title: `Remove ${emptyCount.toLocaleString()} empty ${emptyCount === 1 ? "field" : "fields"}?`,
      message:
        "Pictures, Audio Files, Video File, Parenthetical and Response Menu Sequence are taken off everything that has nothing in them. Fields with a value, or in your presets, stay.",
      confirmLabel: "Remove",
      danger: true,
    });
    if (!ok) return;
    const n = cleanEmptyFields();
    playUiSound("delete");
    toast(`${n.toLocaleString()} empty ${n === 1 ? "field" : "fields"} removed.`, "success");
  };

  const available = DS4U_FIELD_PRESETS.filter((d) => !presets.some((p) => p.title === d.title));

  return (
    <div className="fw-panel-swap flex-1 overflow-y-auto p-4 space-y-4">
      <p className="text-fw-muted leading-relaxed">
        Fields added here are offered next to “Add field” on the things you tick. Nothing gets them by itself unless you turn on “Add to new
        ones”.
      </p>

      {available.length > 0 && (
        <div>
          <div className="mb-1.5 text-fw-muted">Dialogue System fields</div>
          <div className="flex flex-wrap gap-1.5">
            {available.map((d) => (
              <button
                key={d.title}
                type="button"
                data-sound="off"
                onClick={() => add(d)}
                title={d.description}
                className="flex items-center gap-1 px-2 py-1 border border-dashed border-fw-border rounded text-fw-text hover:border-fw-accent hover:bg-fw-bg transition-colors"
              >
                <Plus size={11} /> {d.title}
              </button>
            ))}
          </div>
        </div>
      )}

      <div>
        <div className="mb-1.5 flex items-center justify-between">
          <span className="text-fw-muted">Preset fields of this project</span>
          <button
            type="button"
            data-sound="off"
            onClick={addOwn}
            className="flex items-center gap-1 px-2 py-1 rounded bg-fw-accent text-white hover:bg-fw-accent-hover transition-colors"
          >
            <Plus size={12} /> New preset
          </button>
        </div>
        {presets.length === 0 && (
          <div className="py-3 px-3 italic text-fw-muted bg-fw-bg/40 rounded border border-dashed border-fw-border">No preset fields yet.</div>
        )}
        <div className="space-y-2">
          {presets.map((p) => (
            <div key={p.id} data-preset={p.title} className="p-2.5 bg-fw-bg/40 border border-fw-border rounded space-y-2">
              <div className="grid grid-cols-[minmax(0,1fr)_110px_minmax(0,1fr)_auto] items-center gap-2">
                <input
                  aria-label="Preset name"
                  value={p.title}
                  placeholder="Field name"
                  onChange={(e) => patch(p.id, { title: e.target.value })}
                  className={`min-w-0 ${box}${p.title.trim() ? "" : " !border-amber-500"}`}
                />
                <select
                  aria-label={`Type of ${p.title}`}
                  value={p.type}
                  onChange={(e) => {
                    const type = e.target.value as CustomFieldType;
                    patch(p.id, { type, value: type === "Boolean" ? "False" : type === "Files" ? "[]" : "" });
                  }}
                  className={`min-w-0 ${box}`}
                >
                  {CustomFieldTypeSchema.options
                    .filter((t) => t !== "Localization")
                    .map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                </select>
                <div className="min-w-0" title="Value it starts with">
                  <FieldValue field={p} placeholder="Starting value" onChange={(value) => patch(p.id, { value })} />
                </div>
                <button
                  type="button"
                  data-sound="off"
                  onClick={() => {
                    update(presets.filter((x) => x.id !== p.id));
                    playUiSound("delete");
                  }}
                  title="Remove this preset. Fields already added from it stay."
                  aria-label={`Remove preset ${p.title}`}
                  className="p-1 text-fw-muted hover:text-red-400 transition-colors"
                >
                  <Trash2 size={13} />
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {FieldOwnerKindSchema.options.map((k) => {
                  const on = p.kinds.includes(k);
                  return (
                    <button
                      key={k}
                      type="button"
                      aria-pressed={on}
                      onClick={() => patch(p.id, { kinds: on ? p.kinds.filter((x) => x !== k) : [...p.kinds, k] })}
                      className={`px-2 py-0.5 rounded-full border text-[11px] transition-colors ${
                        on ? "bg-fw-accent/20 border-fw-accent text-fw-text" : "border-fw-border text-fw-muted hover:text-fw-text"
                      }`}
                    >
                      {KIND_LABELS[k]}
                    </button>
                  );
                })}
                <label className="ml-auto flex items-center gap-1.5 text-[11px] text-fw-muted cursor-pointer" title="Everything created from now on starts with this field">
                  <input
                    type="checkbox"
                    checked={p.automatic}
                    onChange={(e) => patch(p.id, { automatic: e.target.checked })}
                    className="accent-fw-accent"
                  />
                  Add to new ones
                </label>
              </div>
            </div>
          ))}
        </div>
      </div>

      {emptyCount > 0 && (
        <div className="flex items-center gap-3 p-3 border border-fw-border rounded">
          <p className="flex-1 text-fw-muted leading-relaxed">
            This project has {emptyCount.toLocaleString()} empty {emptyCount === 1 ? "field" : "fields"} that Unity put there, such as Pictures
            and Audio Files.
          </p>
          <button
            type="button"
            data-sound="off"
            onClick={() => void clean()}
            className="shrink-0 px-2.5 py-1.5 border border-fw-border rounded text-fw-text hover:bg-fw-bg transition-colors"
          >
            Remove empty fields…
          </button>
        </div>
      )}
    </div>
  );
}
