import type { TextTarget } from "@freewrite/core";
import { useConversationStore } from "../../stores/conversationStore";
import { useDocumentStore } from "../../stores/documentStore";
import { useLocationStore } from "../../stores/locationStore";
import { useMoodboardStore } from "../../stores/moodboardStore";
import { useRelationshipStore } from "../../stores/relationshipStore";
import { useSearchStore } from "../../stores/searchStore";
import { useTranslationStore } from "../../stores/translationStore";

/** Opens the place a text lives in, and selects what holds it. */
export function openTarget(target: TextTarget, language?: string): void {
  if (language) useTranslationStore.getState().showLanguage(language);
  // Closes the dialogs a previous jump opened; AppShell opens the target's own.
  useSearchStore.getState().set({ dialogFocus: { target } });
  const conversations = useConversationStore.getState();
  const documents = useDocumentStore.getState();
  const locations = useLocationStore.getState();
  switch (target.type) {
    case "conversation":
      conversations.openConversation(target.id);
      break;
    case "node":
      conversations.focusNode(target.conversationId, target.id);
      break;
    case "document":
      if (documents.activeDocumentId !== target.id || documents.viewMode !== "document") documents.openDocument(target.id);
      break;
    case "section":
      if (documents.activeDocumentId !== target.documentId || documents.viewMode !== "document") {
        documents.openDocument(target.documentId);
      }
      documents.revealSection(target.id);
      break;
    case "location":
      locations.openLocation(target.id);
      break;
    case "element":
      if (locations.activeLocationId !== target.locationId || documents.viewMode !== "location") {
        locations.openLocation(target.locationId);
      }
      locations.focusElement(target.id);
      break;
    case "moodboard":
      useMoodboardStore.getState().openMoodboard(target.id);
      break;
    case "boardItem":
      useMoodboardStore.getState().focusItem(target.moodboardId, target.id);
      break;
    case "graph":
      useRelationshipStore.getState().openGraph(target.id);
      break;
    case "project":
      // The project's own fields show when nothing is open.
      documents.setViewMode("canvas");
      conversations.closeConversation();
      break;
    // Actors, quests and items, variables and scripting open in their dialogs.
  }
}
