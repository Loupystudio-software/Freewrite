import { useEffect } from "react";
import { useProjectStore } from "../../stores/projectStore";
import { useSettingsStore } from "../../stores/settingsStore";
import { toast } from "../../stores/feedbackStore";
import { playUiSound } from "../audio/uiSounds";
import { collaborationManager, type Collaborator } from "../collaboration/collaborationManager";

/**
 * App-wide sound and notification feedback for events that are not tied to one
 * component: saving, and collaborators joining or leaving.
 */
export function useAppFeedback(): void {
  useEffect(() => {
    return useProjectStore.subscribe((state, prev) => {
      if (prev.saveStatus !== "saving") return;
      if (state.saveStatus === "saved") playUiSound("success");
      if (state.saveStatus === "failed") toast("The project could not be saved.", "error");
    });
  }, []);

  useEffect(() => {
    let known = new Map<number, Collaborator>(
      collaborationManager.collaborators.map((c) => [c.clientId, c])
    );
    const unsubCollab = collaborationManager.onCollaboratorsChange((list) => {
      const next = new Map(list.map((c) => [c.clientId, c]));
      if (useSettingsStore.getState().collabAlerts) {
        for (const [id, c] of next) {
          if (!known.has(id)) toast(`${c.name} joined the session`, "join");
        }
        for (const [id, c] of known) {
          if (!next.has(id)) toast(`${c.name} left the session`, "leave");
        }
      }
      known = next;
    });

    let lastStatus = collaborationManager.status;
    const unsubStatus = collaborationManager.onStatusChange((status) => {
      if (status === lastStatus) return;
      if (status === "connected") toast("Connected to the collaboration room", "success");
      else if (status === "disconnected" && lastStatus === "connected") {
        // Everyone else is gone with the connection; don't announce each of them.
        known = new Map();
        toast("Disconnected from the collaboration room", "info");
      }
      lastStatus = status;
    });

    return () => {
      unsubCollab();
      unsubStatus();
    };
  }, []);
}
