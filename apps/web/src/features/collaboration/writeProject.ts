import type { Project } from "@freewrite/core";
import { useProjectStore } from "../../stores/projectStore";
import { collaborationManager } from "./collaborationManager";

/** Puts a change that touches many records at once into the open project, and sends it to the session. */
export function writeProject(before: Project, project: Project): void {
  // Actors, quests, languages and conversation details are sent by the manager itself.
  useProjectStore.setState({ project, isDirty: true, saveStatus: "unsaved" });
  project.locations.forEach((l, i) => {
    if (l !== before.locations[i]) collaborationManager.syncLocation(l);
  });
  project.conversations.forEach((c, i) => {
    const old = before.conversations[i];
    if (c === old) return;
    c.entries.forEach((e, j) => {
      if (e !== old.entries[j]) collaborationManager.syncEntry(c.id, e);
    });
  });
}
