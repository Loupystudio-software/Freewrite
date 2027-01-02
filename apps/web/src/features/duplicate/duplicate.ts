// Ctrl+D (Cmd+D on a Mac) duplicates what is selected. Editors and windows
// that have a selection say how to copy it with useDuplicate; with nothing
// selected, or after a click in the sidebar, the open file itself is copied.
import { useEffect, useRef } from "react";
import { duplicateConversation, duplicateDocument, duplicateLocation, duplicateMoodboard, nextCopyName } from "@freewrite/core";
import { v4 as uuidv4 } from "uuid";
import { useProjectStore } from "../../stores/projectStore";
import { useConversationStore } from "../../stores/conversationStore";
import { useDocumentStore } from "../../stores/documentStore";
import { useLocationStore } from "../../stores/locationStore";
import { getMoodboard, useMoodboardStore } from "../../stores/moodboardStore";
import { getRelationshipGraph, useRelationshipStore } from "../../stores/relationshipStore";
import { toast } from "../../stores/feedbackStore";
import { collaborationManager } from "../collaboration/collaborationManager";

/** Copies the selection. False when nothing is selected there. */
type Duplicator = () => boolean;
type Scope = "editor" | "dialog";

const duplicators: { scope: Scope; run: Duplicator }[] = [];

/** Handles Ctrl+D while the component is shown. A window ("dialog") takes it over the editor below. */
export function useDuplicate(scope: Scope, run: Duplicator): void {
  const latest = useRef(run);
  latest.current = run;
  useEffect(() => {
    const entry = { scope, run: () => latest.current() };
    duplicators.push(entry);
    return () => {
      duplicators.splice(duplicators.indexOf(entry), 1);
    };
  }, [scope]);
}

/** Brings the row or block of a new copy into view, by its data attribute. */
export function revealCopy(attribute: string, id: string): void {
  requestAnimationFrame(() => document.querySelector(`[${attribute}="${id}"]`)?.scrollIntoView({ block: "nearest" }));
}

/** Copies the open conversation, document, board, graph or map, and opens the copy. */
function duplicateOpenFile(): void {
  const { project, addConversation, addDocument, addLocation, setMoodboards, setRelationshipGraphs } = useProjectStore.getState();
  if (!project) return;
  const done = (id: string, name: string) => {
    toast(`Duplicated as "${name}".`, "success");
    revealCopy("data-file-id", id);
  };
  // These three share the Documents list, so their copies are numbered together.
  const documentTitles = () => [...project.documents, ...(project.moodboards ?? []), ...(project.relationshipGraphs ?? [])].map((d) => d.title);

  switch (useDocumentStore.getState().viewMode) {
    case "canvas": {
      const store = useConversationStore.getState();
      const conv = project.conversations.find((c) => c.id === store.activeConversationId);
      if (!conv) return;
      const copy = duplicateConversation(conv, project.conversations);
      addConversation(copy);
      collaborationManager.syncConversation(copy);
      store.openConversation(copy.id);
      return done(copy.id, copy.title);
    }
    case "document": {
      const store = useDocumentStore.getState();
      const doc = project.documents.find((d) => d.id === store.activeDocumentId);
      if (!doc) return;
      const copy = duplicateDocument(doc, project.documents, documentTitles());
      addDocument(copy);
      collaborationManager.syncDocument(copy);
      store.openDocument(copy.id);
      return done(copy.id, copy.title);
    }
    case "location": {
      const store = useLocationStore.getState();
      const location = project.locations.find((l) => l.id === store.activeLocationId);
      if (!location) return;
      const copy = duplicateLocation(location, project.locations);
      addLocation(copy);
      collaborationManager.syncLocation(copy);
      store.openLocation(copy.id);
      return done(copy.id, copy.name);
    }
    case "moodboard": {
      const store = useMoodboardStore.getState();
      const board = getMoodboard(store.activeMoodboardId);
      if (!board) return;
      const copy = duplicateMoodboard(board, documentTitles());
      setMoodboards((boards) => [...boards, copy]);
      collaborationManager.syncMoodboard(copy);
      store.openMoodboard(copy.id);
      return done(copy.id, copy.title);
    }
    case "relationships": {
      const store = useRelationshipStore.getState();
      // The project-wide graph is a view, not a file.
      const graph = getRelationshipGraph(store.activeGraphId);
      if (!graph) return;
      const now = new Date().toISOString();
      const copy = { ...graph, id: uuidv4(), title: nextCopyName(graph.title, documentTitles()), createdAt: now, updatedAt: now };
      setRelationshipGraphs((graphs) => [...graphs, copy]);
      collaborationManager.syncRelationshipGraph(copy);
      store.openGraph(copy.id);
      return done(copy.id, copy.title);
    }
  }
}

const isMac = /Mac|iPhone|iPad/.test(navigator.platform);
const inTextField = (el: Element | null) =>
  !!el && ((el as HTMLElement).isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName));

/** Listens for Ctrl+D while a project is open. */
export function useDuplicateShortcut(): void {
  useEffect(() => {
    // Picking a file in the sidebar means the file, not what is selected inside it.
    let sidebarLast = false;
    const onPointerDown = (e: PointerEvent) => {
      sidebarLast = !!(e.target as Element | null)?.closest?.("[data-sidebar]");
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.isComposing || e.key.toLowerCase() !== "d") return;
      if (!useProjectStore.getState().project) return;
      const typing = inTextField(document.activeElement);
      // On a Mac, Control+D in a text field deletes the next letter.
      if (isMac && !e.metaKey && typing) return;
      // Never the browser's bookmark window, even with nothing to copy.
      e.preventDefault();
      if (e.repeat) return;
      const windows = document.querySelectorAll(".fw-modal-backdrop").length;
      if (windows > 1) return;
      const scope: Scope = windows ? "dialog" : "editor";
      const run = duplicators.filter((d) => d.scope === scope).pop()?.run;
      if (windows && !run) return;
      if (!collaborationManager.can("edit")) {
        toast("Your role is read-only: you can't duplicate anything.", "warning");
        return;
      }
      // Some fields only save when left. The copy takes over from there, so
      // typing on never lands in the original; a window's fields show the copy.
      const field = typing ? (document.activeElement as HTMLElement) : null;
      field?.blur();
      const handled = !!run && (!!windows || !sidebarLast || typing) && run();
      if (windows) field?.focus();
      else if (!handled) duplicateOpenFile();
    };
    window.addEventListener("pointerdown", onPointerDown, true);
    // Captured: note editors keep their keys to themselves.
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, []);
}
