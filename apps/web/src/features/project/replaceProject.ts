// Asked before another project takes the place of the open one: opening a file,
// creating a project, or importing one. (Joining a room asks in collaborationManager,
// closing the project in closeProject.ts.)
import { useProjectStore } from "../../stores/projectStore";
import { chooseAction } from "../../stores/feedbackStore";
import { collaborationManager } from "../collaboration/collaborationManager";

/**
 * Offers to save changes, and asks what happens to a live session. Resolves
 * false when the open project should stay. Load the new project right after
 * it resolves true.
 */
export async function confirmReplaceProject(nextName: string): Promise<boolean> {
  const { project, isDirty } = useProjectStore.getState();
  if (!project) return true;
  if (isDirty) {
    const choice = await chooseAction({
      title: "Save changes first?",
      message: `"${project.project.name}" has changes that haven't been saved. They will be lost if you open "${nextName}" without saving.`,
      confirmLabel: "Save",
      alternateLabel: "Don't save",
      alternateDanger: true,
    });
    if (choice === "cancel") return false;
    if (choice === "confirm") {
      try {
        await useProjectStore.getState().saveToHandle();
      } catch {
        return false; // useAppFeedback reports the failure.
      }
      // Still dirty when the save picker was closed: stay.
      if (useProjectStore.getState().isDirty) return false;
    }
  }
  if (collaborationManager.status !== "disconnected") {
    const choice = await chooseAction({
      title: "You're in a live session",
      message: `Leave the session and open "${nextName}" on your own, or give it to everyone in the room? In the room it replaces "${project.project.name}".`,
      confirmLabel: "Leave the session",
      alternateLabel: "Give it to the room",
    });
    if (choice === "cancel") return false;
    if (choice === "alternate") collaborationManager.shareNextProject();
  }
  return true;
}
