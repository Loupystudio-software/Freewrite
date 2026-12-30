import { setTranslation, type CustomField, type TranslationRow } from "@freewrite/core";
import { useConversationStore } from "../../stores/conversationStore";
import { useProjectStore } from "../../stores/projectStore";

/** Writes a translation into the actor, quest or entry of any conversation it belongs to. */
export function writeTranslation(row: TranslationRow, code: string, value: string): void {
  const { project, updateActor, updateItem } = useProjectStore.getState();
  if (!project) return;
  // From the project as it is now: a collaborator may have changed the record since the row was drawn.
  const written = (fields: CustomField[]) => ({ fields: setTranslation(fields, row.text, code, value) });
  if (row.kind === "actor") {
    const actor = project.actors.find((a) => a.id === row.recordId);
    if (actor) updateActor(actor.id, written(actor.fields));
  } else if (row.kind === "item") {
    const item = project.items.find((i) => i.id === row.recordId);
    if (item) updateItem(item.id, written(item.fields));
  } else {
    const entry = project.conversations.find((c) => c.id === row.file.id)?.entries.find((e) => e.id === row.recordId);
    if (entry) useConversationStore.getState().updateEntry(row.file.id, entry.id, written(entry.fields));
  }
}
