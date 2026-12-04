import React from "react";
import { useCollaboratorsIn, useCursorFx } from "../../features/presence/presence";
import { useSettingsStore } from "../../stores/settingsStore";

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
  const fx = useCursorFx();
  const effects = useSettingsStore((s) => s.actionEffects);
  const streakFx = useSettingsStore((s) => s.streakEffect);
  if (here.length === 0) return null;
  return (
    <div className="flex items-center -space-x-1.5" aria-label="Collaborators here">
      {here.slice(0, 5).map((c) => {
        const same = !!highlightNodeId && c.selectedNodeId === highlightNodeId;
        const typing = effects && fx.get(c.clientId)?.typing;
        return (
          <div
            key={c.clientId}
            className={`relative w-5 h-5 rounded-full flex items-center justify-center text-[8px] font-bold text-white border border-fw-panel ${
              same ? "ring-2 ring-offset-1 ring-offset-fw-panel" : ""
            } ${streakFx && c.streak ? "fw-avatar-streak" : ""}`}
            style={{ backgroundColor: c.color, ["--tw-ring-color" as string]: c.color }}
            title={same ? `${c.name} is on this node too` : `${c.name} is here`}
          >
            {c.name.slice(0, 2).toUpperCase()}
            {typing && (
              <span
                className="absolute -bottom-1.5 left-1/2 -translate-x-1/2 px-0.5 rounded-sm leading-none"
                style={{ backgroundColor: c.color }}
                aria-label={`${c.name} is typing`}
              >
                <span className="fw-typing-dots" />
              </span>
            )}
          </div>
        );
      })}
      {here.length > 5 && (
        <span className="pl-2 text-[10px] text-fw-muted">+{here.length - 5}</span>
      )}
    </div>
  );
}
