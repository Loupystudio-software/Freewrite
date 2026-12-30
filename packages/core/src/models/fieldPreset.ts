import { z } from "zod";
import { CustomFieldTypeSchema, type CustomField } from "./customField.js";
import { NameSchema } from "./name.js";

/** What a field preset can be for. Quests and items share a list but not their fields. */
export const FieldOwnerKindSchema = z.enum(["actor", "quest", "item", "location", "conversation", "entry", "document"]);
export type FieldOwnerKind = z.infer<typeof FieldOwnerKindSchema>;

/**
 * A custom field the project uses often. It is offered where fields are
 * added; nothing gets it by itself unless `automatic` is on.
 */
export const FieldPresetSchema = z.object({
  id: z.string(),
  title: NameSchema,
  type: CustomFieldTypeSchema.default("Text"),
  value: z.string().default(""),
  kinds: z.array(FieldOwnerKindSchema).default([]),
  /** Also put on everything created from now on. */
  automatic: z.boolean().default(false),
});
export type FieldPreset = z.infer<typeof FieldPresetSchema>;

/** Fields DS4U knows by name, to add as presets. */
export const DS4U_FIELD_PRESETS: readonly (Omit<FieldPreset, "id" | "automatic"> & { description: string })[] = [
  { title: "Pictures", type: "Files", value: "[]", kinds: ["quest", "item", "location", "conversation", "entry"], description: "Picture files, as [one.png;two.png]" },
  { title: "Audio Files", type: "Files", value: "[]", kinds: ["entry"], description: "Voice or sound files of a line" },
  { title: "Video File", type: "Text", value: "", kinds: ["entry"], description: "Video of a line" },
  { title: "Parenthetical", type: "Text", value: "", kinds: ["entry"], description: "How a line is said" },
  { title: "Response Menu Sequence", type: "Text", value: "", kinds: ["entry"], description: "Sequence played while the choices are shown" },
  { title: "Display Name", type: "Text", value: "", kinds: ["actor", "quest"], description: "Name players see instead of the real one" },
  { title: "Group", type: "Text", value: "", kinds: ["quest"], description: "Heading a quest is listed under in the quest log" },
  { title: "Trackable", type: "Boolean", value: "True", kinds: ["quest"], description: "Whether players can track the quest" },
  { title: "Abandonable", type: "Boolean", value: "True", kinds: ["quest"], description: "Whether players can give the quest up" },
];

/** Presets a record of this kind doesn't have yet. */
export function presetsFor(presets: readonly FieldPreset[], kind: FieldOwnerKind, fields: readonly CustomField[] = []): FieldPreset[] {
  return presets.filter((p) => p.title.trim() && p.kinds.includes(kind) && !fields.some((f) => f.title === p.title));
}

export const presetField = (p: Pick<FieldPreset, "title" | "type" | "value">): CustomField => ({ title: p.title, type: p.type, value: p.value });

/** The fields a new record starts with: none, unless the project has automatic presets. */
export function startingFields(presets: readonly FieldPreset[] | undefined, kind: FieldOwnerKind): CustomField[] {
  const out: CustomField[] = [];
  for (const p of presets ?? []) if (p.automatic && presetsFor([p], kind, out).length) out.push(presetField(p));
  return out;
}

const DS4U_DEFAULTS = new Set(["Pictures", "Audio Files", "Video File", "Parenthetical", "Response Menu Sequence"]);

/**
 * A field Unity puts on every record of a new database that nobody filled in.
 * Imports don't show these as custom fields.
 */
export function isEmptyDs4uDefault(field: Pick<CustomField, "title" | "value">): boolean {
  return DS4U_DEFAULTS.has(field.title) && ["", "[]"].includes(field.value.trim());
}
