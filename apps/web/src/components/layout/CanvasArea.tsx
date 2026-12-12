import React from "react";
import { useProjectStore } from "../../stores/projectStore";
import { useConversationStore } from "../../stores/conversationStore";
import { useDocumentStore } from "../../stores/documentStore";
import { useLocationStore } from "../../stores/locationStore";
import { DialogueCanvas } from "../canvas/DialogueCanvas";
import { DocumentEditor } from "../documents/DocumentEditor";
import { LocationEditor } from "../locations/LocationEditor";
import { MoodboardEditor } from "../moodboard/MoodboardEditor";
import { useMoodboardStore } from "../../stores/moodboardStore";
import { RelationshipGraphEditor } from "../relationships/RelationshipGraphEditor";
import { PROJECT_GRAPH_ID, useRelationshipStore } from "../../stores/relationshipStore";
import { MessageSquarePlus, FileText, MapPin } from "lucide-react";
import { useShallow } from "zustand/react/shallow";
import { EditorToolbar } from "../toolbar/EditorToolbar";

interface CanvasAreaProps {
  onNewConversation?: () => void;
  onNewDocument?: () => void;
  onNewLocation?: () => void;
}

/**
 * The center view, with the shared tool menu above whichever editor is open
 * (#165): it outlives the editors so it can animate from one's tools to the next.
 */
export function CanvasArea(props: CanvasAreaProps) {
  return (
    <div className="flex-1 relative flex min-w-0 min-h-0 overflow-hidden">
      <CenterView {...props} />
      <EditorToolbar />
    </div>
  );
}

function CenterView({
  onNewConversation,
  onNewDocument,
  onNewLocation,
}: CanvasAreaProps) {
  const activeConversationId = useConversationStore((s) => s.activeConversationId);
  const { activeDocumentId, viewMode } = useDocumentStore(
    useShallow((s) => ({ activeDocumentId: s.activeDocumentId, viewMode: s.viewMode }))
  );
  const activeLocationId = useLocationStore((s) => s.activeLocationId);
  const activeMoodboardId = useMoodboardStore((s) => s.activeMoodboardId);
  const activeGraphId = useRelationshipStore((s) => s.activeGraphId);
  // Each file is selected on its own, so an edit elsewhere in the project
  // doesn't re-render the open editor. The dialogue canvas never needs the
  // whole project here; the other editors still take it.
  const hasProject = useProjectStore((s) => !!s.project);
  const project = useProjectStore((s) => (viewMode === "canvas" ? null : s.project));
  const activeBoard = useProjectStore((s) => s.project?.moodboards?.find((b) => b.id === activeMoodboardId));
  const activeConv = useProjectStore((s) => s.project?.conversations.find((c) => c.id === activeConversationId));
  const activeDoc = useProjectStore((s) => s.project?.documents?.find((d) => d.id === activeDocumentId));
  const activeLoc = useProjectStore((s) => s.project?.locations?.find((l) => l.id === activeLocationId));

  if (!hasProject) {
    return (
      <div
        className="fw-backdrop-tinted flex-1 relative overflow-hidden"
        style={{
          backgroundImage: `
            linear-gradient(to right, var(--fw-empty-grid) 1px, transparent 1px),
            linear-gradient(to bottom, var(--fw-empty-grid) 1px, transparent 1px)
          `,
          backgroundSize: "24px 24px",
          backgroundPosition: "var(--fw-parallax-x, 0px) var(--fw-parallax-y, 0px)",
          backgroundColor: "rgb(var(--fw-surface))",
        }}
      >
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
          <div className="text-center select-none">
            <div className="text-fw-muted text-sm font-medium mb-1">
              Open or create a project to begin
            </div>
            <div className="text-fw-muted/60 text-xs">
              Use the sidebar to start writing branching dialogue
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (project && viewMode === "document" && activeDoc) {
    return <DocumentEditor key={activeDoc.id} document={activeDoc} project={project} />;
  }

  if (project && viewMode === "moodboard" && activeBoard) {
    return <MoodboardEditor key={activeBoard.id} board={activeBoard} project={project} />;
  }

  if (
    project &&
    viewMode === "relationships" &&
    activeGraphId &&
    (activeGraphId === PROJECT_GRAPH_ID || project.relationshipGraphs?.some((g) => g.id === activeGraphId))
  ) {
    return <RelationshipGraphEditor key={activeGraphId} graphId={activeGraphId} project={project} />;
  }

  if (project && viewMode === "location" && activeLoc) {
    return <LocationEditor key={activeLoc.id} location={activeLoc} project={project} />;
  }

  if (!activeConv) {
    return (
      <div
        className="fw-backdrop-tinted flex-1 relative overflow-hidden"
        style={{
          backgroundImage: `
            linear-gradient(to right, var(--fw-empty-grid) 1px, transparent 1px),
            linear-gradient(to bottom, var(--fw-empty-grid) 1px, transparent 1px)
          `,
          backgroundSize: "24px 24px",
          backgroundPosition: "var(--fw-parallax-x, 0px) var(--fw-parallax-y, 0px)",
          backgroundColor: "rgb(var(--fw-surface))",
        }}
      >
        <div className="absolute inset-0 flex items-center justify-center">
          <div className="text-center select-none flex flex-col items-center">
            <div className="text-fw-muted text-sm font-medium mb-1">
              No conversation or document selected
            </div>
            <div className="text-fw-muted/60 text-xs mb-4">
              Select an item from the sidebar or create a new one
            </div>
            <div className="flex items-center gap-2">
              {onNewConversation && (
                <button
                  onClick={onNewConversation}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-fw-accent text-white rounded text-xs hover:bg-fw-accent-hover transition-colors shadow"
                >
                  <MessageSquarePlus size={14} />
                  <span>New Conversation</span>
                </button>
              )}
              {onNewDocument && (
                <button
                  onClick={onNewDocument}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-sky-600 text-white rounded text-xs hover:bg-sky-500 transition-colors shadow"
                >
                  <FileText size={14} />
                  <span>New Document</span>
                </button>
              )}
              {onNewLocation && (
                <button
                  onClick={onNewLocation}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 text-white rounded text-xs hover:bg-emerald-500 transition-colors shadow"
                >
                  <MapPin size={14} />
                  <span>New Location</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 relative overflow-hidden">
      <DialogueCanvas key={activeConv.id} conversation={activeConv} />
    </div>
  );
}
