// Closing the current project and going back to the welcome screen (issue #151),
// without closing the app. One way in: the top bar button, F5 / Ctrl+R in the
// page, and the same keys caught by the desktop window (see apps/desktop main.cjs).
import { useProjectStore } from "../../stores/projectStore";
import { useConversationStore } from "../../stores/conversationStore";
import { useDocumentStore } from "../../stores/documentStore";
import { useLocationStore } from "../../stores/locationStore";
import { useMoodboardStore } from "../../stores/moodboardStore";
import { useRelationshipStore } from "../../stores/relationshipStore";
import { chooseAction, confirmAction } from "../../stores/feedbackStore";
import { collaborationManager } from "../collaboration/collaborationManager";
import { canUseProjectFiles } from "../collaboration/fileAccess";
import { playUiSound } from "../audio/uiSounds";

const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);

/** The keybind as shown in tooltips. */
export const CLOSE_PROJECT_KEYS = isMac ? "F5 or ⌘R" : "F5 or Ctrl+R";

/** F5 or Ctrl/Cmd+R, without Shift or Alt (Ctrl+Shift+R stays a real reload). */
export function isCloseProjectKey(e: { key: string; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; altKey: boolean }): boolean {
  if (e.shiftKey || e.altKey) return false;
  if (e.key === "F5") return !e.ctrlKey && !e.metaKey;
  return (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "r";
}

let closing = false;

/**
 * Asks about unsaved changes and a live session when needed, then closes the
 * project. Resolves true when it closed.
 */
export async function requestCloseProject(): Promise<boolean> {
  const store = useProjectStore.getState();
  if (!store.project || closing) return false;
  closing = true;
  try {
    const name = store.project.project.name;
    const live = collaborationManager.status === "connected" || collaborationManager.status === "connecting";
    const leaveNote = live ? " You will also leave the live session." : "";

    // A collaborator who can't save has nothing to save: the host keeps the file (#78).
    if (store.isDirty && canUseProjectFiles()) {
      const choice = await chooseAction({
        title: "Save changes before closing?",
        message: `"${name}" has changes that haven't been saved. They will be lost if you close it without saving.${leaveNote}`,
        confirmLabel: "Save",
        alternateLabel: "Close without saving",
        alternateDanger: true,
      });
      if (choice === "cancel") return false;
      if (choice === "confirm") {
        try {
          await useProjectStore.getState().saveToHandle();
        } catch {
          return false; // useAppFeedback reports the failure.
        }
        // Still dirty when the save picker was cancelled: stay.
        if (useProjectStore.getState().isDirty) return false;
      }
    } else if (live) {
      const ok = await confirmAction({
        title: "Close the project?",
        message: `You will leave the live session on "${name}" and go back to the welcome screen.`,
        confirmLabel: "Close and leave",
      });
      if (!ok) return false;
    }

    closeProjectNow();
    return true;
  } finally {
    closing = false;
  }
}

/** Closes without asking. */
export function closeProjectNow(): void {
  const status = collaborationManager.status;
  if (status === "connected" || status === "connecting") collaborationManager.disconnect();

  useConversationStore.getState().closeConversation();
  useDocumentStore.getState().closeDocument();
  useLocationStore.getState().closeLocation();
  useMoodboardStore.getState().closeMoodboard();
  useRelationshipStore.getState().closeGraph();

  useProjectStore.setState({
    project: null,
    isDirty: false,
    saveStatus: "none",
    lastSaved: null,
    fileHandle: null,
    validationResult: null,
    migrationWarnings: [],
  });
  playUiSound("foldClose");
}
