import { useEffect, useState } from "react";
import { collaborationManager } from "./collaborationManager";
import { toast } from "../../stores/feedbackStore";

// Project file actions in a collaboration session (issue #78). Only the host
// and managers may save, open, import, export or create a project; everyone
// else keeps seeing the options, and gets an error asking the host for the files.
// Offline every action is allowed (you are the host of your own project).

export type ProjectFileAction = "save" | "saveAs" | "open" | "import" | "export" | "new";

const ACTION_TEXT: Record<ProjectFileAction, string> = {
  save: "save the project",
  saveAs: "save the project",
  open: "open a project",
  import: "import into the project",
  export: "export the project",
  new: "create a new project",
};

/** Whether the local user may use project file actions right now. */
export function canUseProjectFiles(): boolean {
  return collaborationManager.can("files");
}

/** The host's display name, when they are in the room. */
function hostName(): string | null {
  const hostId = collaborationManager.room?.hostUserId;
  if (!hostId) return null;
  return collaborationManager.collaborators.find((c) => c.userId === hostId)?.name?.trim() || null;
}

/** The message shown to someone who isn't allowed the action. */
export function projectFilesDeniedMessage(action: ProjectFileAction): string {
  const host = hostName();
  const who = host ? `Ask ${host} (the host)` : "Ask the host";
  return `Only the host or a manager can ${ACTION_TEXT[action]} during a collaboration session. ${who} to save and send you the files.`;
}

/**
 * Call before a project file action. Returns true when it may go ahead;
 * otherwise shows the error (toast + error sound), shakes the control that
 * was used, if given, and returns false.
 */
export function guardProjectFiles(action: ProjectFileAction, control?: Element | null): boolean {
  if (canUseProjectFiles()) return true;
  toast(projectFilesDeniedMessage(action), "error");
  if (control instanceof HTMLElement) {
    control.classList.remove("fw-denied");
    void control.offsetWidth; // restart the animation on repeated clicks
    control.classList.add("fw-denied");
    control.addEventListener("animationend", () => control.classList.remove("fw-denied"), { once: true });
  }
  return false;
}

/** Tooltip suffix for file actions the local user can't use in this session. */
export const HOST_ONLY_HINT = " (host or manager only in this session)";

/** Re-renders when the local user's right to use project file actions changes. */
export function useCanUseProjectFiles(): boolean {
  const [allowed, setAllowed] = useState(canUseProjectFiles);
  useEffect(() => collaborationManager.onRoomChange(() => setAllowed(canUseProjectFiles())), []);
  return allowed;
}
