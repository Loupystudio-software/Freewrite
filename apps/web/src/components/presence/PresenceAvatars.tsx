import React from "react";
import { useCollaboratorsIn } from "../../features/presence/presence";

/**
 * Small stacked avatars of the collaborators who have this workspace open.
 * A collaborator with `highlightNodeId` selected gets a ring: they are on the
 * same node as you.
 */
export function PresenceAvatars({
  workspace,
  highlightNodeId,
}: {
  workspace: string | null;
  highlightNodeId?: string | null;
}) {
  const here = useCollaboratorsIn(workspace);
  if (here.length === 0) return null;
  return (
    <div className="flex items-center -space-x-1.5" aria-label="Collaborators here">
      {here.slice(0, 5).map((c) => {
        const same = !!highlightNodeId && c.selectedNodeId === highlightNodeId;
        return (
          <div
            key={c.clientId}
            className={`w-5 h-5 rounded-full flex items-center justify-center text-[8px] font-bold text-white border border-fw-panel ${
              same ? "ring-2 ring-offset-1 ring-offset-fw-panel" : ""
            }`}
            style={{ backgroundColor: c.color, ["--tw-ring-color" as string]: c.color }}
            title={same ? `${c.name} is on this node too` : `${c.name} is here`}
          >
            {c.name.slice(0, 2).toUpperCase()}
          </div>
        );
      })}
      {here.length > 5 && (
        <span className="pl-2 text-[10px] text-fw-muted">+{here.length - 5}</span>
      )}
    </div>
  );
}
