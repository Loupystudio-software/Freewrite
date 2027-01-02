import { removeEmptyDs4uFields, startingFields, type CustomField, type FieldOwnerKind, type FieldPreset } from "@freewrite/core";
import { useProjectStore } from "../../stores/projectStore";
import { collaborationManager } from "../collaboration/collaborationManager";
import { writeProject } from "../collaboration/writeProject";

const NONE: FieldPreset[] = [];

export function useFieldPresets(): FieldPreset[] {
  return useProjectStore((s) => s.project?.fieldPresets) ?? NONE;
}

/** The custom fields something new starts with: only the presets set to be added by themselves. */
export function newRecordFields(kind: FieldOwnerKind): CustomField[] {
  return startingFields(useProjectStore.getState().project?.fieldPresets, kind);
}

/** Takes the empty DS4U fields off everything in the project; returns how many there were. */
export function cleanEmptyFields(): number {
  const before = useProjectStore.getState().project;
  if (!before) return 0;
  const { project, count } = removeEmptyDs4uFields(before, (id) => collaborationManager.canEditFile(id));
  if (!count) return 0;
  writeProject(before, project);
  return count;
}
