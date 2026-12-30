import React from "react";
import { useProjectStore } from "../../stores/projectStore";
import { useConversationStore } from "../../stores/conversationStore";
import { useDocumentStore } from "../../stores/documentStore";
import { useLocationStore } from "../../stores/locationStore";
import { useMoodboardStore } from "../../stores/moodboardStore";
import { MoodboardInspector } from "../inspector/MoodboardInspector";
import { RelationshipInspector } from "../inspector/RelationshipInspector";
import { PROJECT_GRAPH_ID, useRelationshipStore } from "../../stores/relationshipStore";
import { FrameInspector, NodeInspector, NoteInspector } from "../inspector/NodeInspector";
import { ConversationInspector } from "../inspector/ConversationInspector";
import { DocumentInspector } from "../inspector/DocumentInspector";
import { LocationInspector } from "../inspector/LocationInspector";
import { ConnectionInspector } from "../inspector/ConnectionInspector";
import { LanguageSwitch } from "../translation/LanguageSwitch";
import { PresenceAvatars } from "../presence/PresenceAvatars";
import { useCanEditFile } from "../../features/collaboration/roles";
import { useShallow } from "zustand/react/shallow";

export function Inspector() {
  const { project, updateProjectMeta } = useProjectStore(
    useShallow((s) => ({ project: s.project, updateProjectMeta: s.updateProjectMeta }))
  );
  const { activeConversationId, selectedNodeId, selectedConnectionId } = useConversationStore(
    useShallow((s) => ({ activeConversationId: s.activeConversationId, selectedNodeId: s.selectedNodeId, selectedConnectionId: s.selectedConnectionId }))
  );
  const { activeDocumentId, viewMode } = useDocumentStore(
    useShallow((s) => ({ activeDocumentId: s.activeDocumentId, viewMode: s.viewMode }))
  );
  const { activeLocationId, selectedElementId } = useLocationStore(
    useShallow((s) => ({ activeLocationId: s.activeLocationId, selectedElementId: s.selectedElementId }))
  );
  const activeMoodboardId = useMoodboardStore((s) => s.activeMoodboardId);
  const activeBoard = viewMode === "moodboard" ? project?.moodboards?.find((b) => b.id === activeMoodboardId) : undefined;
  const activeGraphId = useRelationshipStore((s) => s.activeGraphId);
  const graphId =
    viewMode === "relationships" &&
    activeGraphId &&
    (activeGraphId === PROJECT_GRAPH_ID || project?.relationshipGraphs?.some((g) => g.id === activeGraphId))
      ? activeGraphId
      : null;

  const activeConv = project?.conversations.find((c) => c.id === activeConversationId);
  const selectedNode =
    activeConv?.entries.find((n) => n.id === selectedNodeId) ??
    activeConv?.notes.find((n) => n.id === selectedNodeId) ??
    activeConv?.frames?.find((f) => f.id === selectedNodeId);
  const selectedConnection = selectedNode
    ? undefined
    : activeConv?.links.find((c) => c.id === selectedConnectionId);
  const activeDoc = project?.documents?.find((d) => d.id === activeDocumentId);
  const activeLoc = project?.locations?.find((l) => l.id === activeLocationId);
  const selectedLocElement = activeLoc?.elements?.find(
    (el) => el.id === selectedElementId
  );

  // The file whose fields this panel edits; null for project-wide settings.
  const fileId =
    graphId
      ? graphId === PROJECT_GRAPH_ID
        ? null
        : graphId
      : activeBoard
      ? activeBoard.id
      : viewMode === "location" && activeLoc
      ? activeLoc.id
      : viewMode === "document" && activeDoc
      ? activeDoc.id
      : activeConv?.id ?? null;
  const editable = useCanEditFile(fileId);

  if (!project) {
    return (
      <div className="fw-chrome w-72 bg-fw-panel border-l border-fw-border flex flex-col shrink-0 select-none">
        <div className="px-3 py-2 border-b border-fw-border">
          <span className="text-xs font-semibold text-fw-muted uppercase tracking-wider">
            Inspector
          </span>
        </div>
        <div className="flex-1 flex items-center justify-center">
          <span className="text-xs text-fw-muted">No project loaded</span>
        </div>
      </div>
    );
  }

  return (
    <div data-search-root="inspector" className="fw-chrome w-72 bg-fw-panel border-l border-fw-border flex flex-col shrink-0">
      <div className="px-3 py-2 border-b border-fw-border flex items-center gap-2">
        <span className="text-xs font-semibold text-fw-muted uppercase tracking-wider">
          Inspector
        </span>
        <PresenceAvatars
          workspace={
            graphId
              ? `rel:${graphId}`
              : activeBoard
              ? `mood:${activeBoard.id}`
              : viewMode === "location" && activeLoc
              ? `loc:${activeLoc.id}`
              : viewMode === "document" && activeDoc
              ? `doc:${activeDoc.id}`
              : activeConv
              ? `conv:${activeConv.id}`
              : null
          }
          highlightNodeId={viewMode === "canvas" ? selectedNode?.id : null}
        />
        <span className="text-[10px] text-fw-muted/70 ml-auto">
          {graphId
            ? "Relationship graph"
            : activeBoard
            ? "Moodboard"
            : viewMode === "location" && activeLoc
            ? selectedLocElement
              ? "Map Element"
              : "Location"
            : viewMode === "document" && activeDoc
            ? "Document"
            : selectedNode
            ? "kind" in selectedNode ? "Entry" : "size" in selectedNode ? "Node group" : "Note"
            : selectedConnection
            ? "Link"
            : activeConv
            ? "Conversation"
            : "Project"}
        </span>
      </div>

      {/* Outside the fieldset: people who can't edit can still read translations. */}
      {viewMode === "canvas" && selectedNode && "kind" in selectedNode && selectedNode.kind !== "group" && (
        <LanguageSwitch className="px-3 py-1.5 border-b border-fw-border" />
      )}

      {/* Keyed wrapper so each new subject slides in. A disabled fieldset
          turns every field inside read-only when the user can't edit. */}
      <fieldset
        disabled={!editable}
        key={
          graphId
            ? `rel:${graphId}`
            : activeBoard
            ? `mood:${activeBoard.id}`
            : viewMode === "location" && activeLoc
            ? `loc:${selectedLocElement?.id ?? activeLoc.id}`
            : viewMode === "document" && activeDoc
            ? `doc:${activeDoc.id}`
            : selectedNode
            ? `node:${selectedNode.id}`
            : selectedConnection
            ? `link:${selectedConnection.id}`
            : activeConv
            ? `conv:${activeConv.id}`
            : "project"
        }
        className="fw-panel-swap flex-1 flex flex-col min-h-0 min-w-0 border-0 p-0 m-0"
      >
      {graphId ? (
        <RelationshipInspector key={graphId} graphId={graphId} project={project} />
      ) : activeBoard ? (
        <MoodboardInspector key={activeBoard.id} board={activeBoard} project={project} />
      ) : viewMode === "location" && activeLoc ? (
        <LocationInspector
          key={selectedLocElement ? selectedLocElement.id : activeLoc.id}
          location={activeLoc}
          selectedElement={selectedLocElement}
          project={project}
        />
      ) : viewMode === "document" && activeDoc ? (
        <DocumentInspector key={activeDoc.id} document={activeDoc} project={project} />
      ) : selectedNode ? (
        "kind" in selectedNode ? (
          <NodeInspector key={selectedNode.id} node={selectedNode} conversation={activeConv!} />
        ) : "size" in selectedNode ? (
          <FrameInspector key={selectedNode.id} frame={selectedNode} />
        ) : (
          <NoteInspector key={selectedNode.id} note={selectedNode} />
        )
      ) : selectedConnection && activeConv ? (
        <ConnectionInspector key={selectedConnection.id} connection={selectedConnection} conversation={activeConv} />
      ) : activeConv ? (
        <ConversationInspector key={activeConv.id} conversation={activeConv} />
      ) : (
        /* Project Inspector */
        <div className="flex-1 overflow-y-auto p-3 space-y-3 text-xs">
          <div>
            <label className="text-fw-muted block mb-1">Project Name</label>
            <input
              className="w-full bg-fw-bg border border-fw-border rounded-sm px-2 py-1 text-fw-text focus:outline-none focus:border-fw-accent"
              value={project.project.name}
              onChange={(e) => updateProjectMeta({ name: e.target.value })}
            />
          </div>
          <div>
            <label className="text-fw-muted block mb-1">Author</label>
            <input
              className="w-full bg-fw-bg border border-fw-border rounded-sm px-2 py-1 text-fw-text focus:outline-none focus:border-fw-accent"
              value={project.project.author}
              onChange={(e) => updateProjectMeta({ author: e.target.value })}
            />
          </div>
          <div>
            <label className="text-fw-muted block mb-1">Description</label>
            <textarea
              className="w-full bg-fw-bg border border-fw-border rounded-sm px-2 py-1 text-fw-text focus:outline-none focus:border-fw-accent resize-none leading-relaxed"
              rows={3}
              value={project.project.description}
              onChange={(e) => updateProjectMeta({ description: e.target.value })}
            />
          </div>
          <hr className="border-fw-border" />
          <div className="space-y-1.5 text-[11px]">
            <div className="flex justify-between">
              <span className="text-fw-muted">ID:</span>
              <span
                className="text-fw-muted/70 font-mono truncate max-w-36"
                title={project.project.id}
              >
                {project.project.id.slice(0, 8)}…
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-fw-muted">Created:</span>
              <span className="text-fw-muted/70">
                {new Date(project.project.createdAt).toLocaleDateString()}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-fw-muted">Actors:</span>
              <span className="text-fw-muted/70">{project.actors.length}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-fw-muted">Conversations:</span>
              <span className="text-fw-muted/70">{project.conversations.length}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-fw-muted">Variables:</span>
              <span className="text-fw-muted/70">{project.variables.length}</span>
            </div>
          </div>
        </div>
      )}
      </fieldset>
    </div>
  );
}
