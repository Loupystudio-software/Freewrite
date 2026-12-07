import { useConversationStore } from "../../stores/conversationStore";
import { useDocumentStore } from "../../stores/documentStore";
import { useLocationStore } from "../../stores/locationStore";
import type { EntityLinkTarget } from "./markdownRenderer";

/**
 * Opens what an entity link ([[kind:id|label]]) points to. Shared by documents
 * and canvas notes. Actors, items and variables have no view to open yet.
 */
export function openEntityLink(target: EntityLinkTarget): void {
  const { openConversation, setSelectedNodeId } = useConversationStore.getState();
  const { setViewMode } = useDocumentStore.getState();
  if (target.kind === "conv") {
    openConversation(target.id);
    setViewMode("canvas");
  } else if (target.kind === "node") {
    openConversation(target.id);
    if (target.secondaryId) setSelectedNodeId(target.secondaryId);
    setViewMode("canvas");
  } else if (target.kind === "loc") {
    useLocationStore.getState().openLocation(target.id);
  }
}
