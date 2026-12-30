// Deleting an actor or a location, with everything that pointed at it.
import { countReferencesTo, type Project } from "@freewrite/core";
import { useProjectStore } from "../../stores/projectStore";
import { collaborationManager } from "../collaboration/collaborationManager";

const canChange = (fileId: string) => collaborationManager.canEditFile(fileId);

/** Sends the conversations and locations that lost a reference (actors and quests go with the project's globals). */
function sendCleaned(before: Project | null, after: Project | null): void {
  if (!before || !after) return;
  const conversations = new Map(before.conversations.map((c) => [c.id, c]));
  for (const conv of after.conversations) {
    const old = conversations.get(conv.id);
    if (!old || old === conv) continue;
    collaborationManager.syncConversation(conv);
    conv.entries.forEach((entry, i) => {
      if (entry !== old.entries[i]) collaborationManager.syncEntry(conv.id, entry);
    });
  }
  const locations = new Map((before.locations ?? []).map((l) => [l.id, l]));
  for (const loc of after.locations ?? []) if (locations.get(loc.id) !== loc) collaborationManager.syncLocation(loc);
}

export function deleteActor(id: string): void {
  const before = useProjectStore.getState().project;
  useProjectStore.getState().removeActor(id, canChange);
  sendCleaned(before, useProjectStore.getState().project);
}

/** Removes a location from the project and the room. The location store closes its editor. */
export function removeLocationEverywhere(id: string): void {
  const before = useProjectStore.getState().project;
  useProjectStore.getState().removeLocation(id, canChange);
  collaborationManager.removeLocation(id);
  sendCleaned(before, useProjectStore.getState().project);
}

/** For the question before deleting a location: what else changes. "" when nothing does. */
export function locationUses(id: string): string {
  const project = useProjectStore.getState().project;
  const uses = project ? countReferencesTo(project, "location", id) : 0;
  return uses ? ` ${uses} ${uses === 1 ? "place that uses it" : "places that use it"} will have no location.` : "";
}
