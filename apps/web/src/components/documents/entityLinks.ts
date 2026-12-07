import { useConversationStore } from "../../stores/conversationStore";
import { useDocumentStore } from "../../stores/documentStore";
import { useLocationStore } from "../../stores/locationStore";
import { useRelationshipStore } from "../../stores/relationshipStore";
import type { EntityLinkTarget } from "./markdownRenderer";

/**
 * Opens what an entity link ([[kind:id|label]]) points to. Shared by documents
 * and canvas notes. Actors and quests/items open selected in the project's
 * relationship graph; variables have no view to open yet.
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
  } else if (target.kind === "rel") {
    useRelationshipStore.getState().openGraph(target.id);
  } else if (target.kind === "actor" || target.kind === "item") {
    // Actors and quests have no view of their own: show them in the project's relationship graph.
    const rel = useRelationshipStore.getState();
    rel.openGraph("project");
    rel.select(target.id);
  }
}
