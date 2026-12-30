// Projects imported before empty DS4U fields were left out still show them on
// every record. This takes them out, on request.

import type { CustomField } from "../../models/customField.js";
import type { Project } from "../../models/entry.js";
import { isEmptyDs4uDefault, type FieldOwnerKind } from "../../models/fieldPreset.js";

type Record_ = { fields: CustomField[]; metadata: Record<string, unknown> };
interface HiddenField {
  title: string;
  value: string;
  type: string;
  typeString: string;
}

/**
 * The project without its empty DS4U default fields, and how many there were.
 * Those from an .asset file are kept aside, so its export writes them back.
 * Fields the project has a preset for stay. Unchanged records stay the same objects.
 */
export function removeEmptyDs4uFields(project: Project, canEdit: (fileId: string) => boolean = () => true): { project: Project; count: number } {
  let count = 0;
  const clean = <T extends Record_>(record: T, kind: FieldOwnerKind): T => {
    const wanted = (f: CustomField) => !isEmptyDs4uDefault(f) || project.fieldPresets.some((p) => p.title === f.title && p.kinds.includes(kind));
    const removed = record.fields.filter((f) => !wanted(f));
    if (!removed.length) return record;
    count += removed.length;
    const meta = record.metadata?.ds4u as { fieldTypes?: Record<string, { type: string; typeString: string }>; hiddenFields?: HiddenField[] } | undefined;
    const hidden = removed.flatMap((f) => {
      const type = meta?.fieldTypes?.[f.title];
      return type ? [{ title: f.title, value: f.value, type: type.type, typeString: type.typeString }] : [];
    });
    return {
      ...record,
      fields: record.fields.filter(wanted),
      metadata: hidden.length ? { ...record.metadata, ds4u: { ...meta, hiddenFields: [...(meta?.hiddenFields ?? []), ...hidden] } } : record.metadata,
    };
  };
  const cleaned: Project = {
    ...project,
    actors: project.actors.map((a) => clean(a, "actor")),
    items: project.items.map((i) => clean(i, i.isItem ? "item" : "quest")),
    locations: project.locations.map((l) => (canEdit(l.id) ? clean(l, "location") : l)),
    conversations: project.conversations.map((c) => {
      if (!canEdit(c.id)) return c;
      const own = clean(c, "conversation");
      const entries = c.entries.map((e) => clean(e, "entry"));
      return entries.some((e, i) => e !== c.entries[i]) ? { ...own, entries } : own;
    }),
  };
  return count ? { project: cleaned, count } : { project, count };
}
