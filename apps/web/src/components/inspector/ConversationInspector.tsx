import React from "react";
import type { Conversation } from "@freewrite/core";
import { useProjectStore } from "../../stores/projectStore";
import { useConversationStore } from "../../stores/conversationStore";
import { useMoodboardStore } from "../../stores/moodboardStore";
import { ExternalLink } from "lucide-react";
import { useShallow } from "zustand/react/shallow";

interface ConversationInspectorProps {
  conversation: Conversation;
}

export function ConversationInspector({ conversation }: ConversationInspectorProps) {
  // Goes through the conversation store so collaborators get the change (#68).
  const updateConversation = useConversationStore((s) => s.updateConversationDetails);
  const project = useProjectStore((s) => s.project);
  const playerEntries = conversation.entries.filter(
    (e) => e.kind === "entry" && project?.actors.find((a) => a.id === e.actorId)?.isPlayer
  ).length;
  const crossLinks = conversation.links.filter((l) => l.destConversationId && l.destConversationId !== conversation.id).length;

  return (
    <div className="flex-1 overflow-y-auto p-3 space-y-4 text-xs">
      <div>
        <span className="text-[10px] uppercase font-bold text-fw-muted tracking-wider">
          Conversation
        </span>
        <h3 className="text-sm font-semibold text-fw-text truncate">
          {conversation.title}
        </h3>
      </div>

      <div className="flex justify-between items-center bg-fw-bg p-2 rounded border border-fw-border/60 text-[11px]">
        <span className="text-fw-muted">DS4U Conversation ID:</span>
        <span className="font-mono text-amber-400 font-bold">
          #{conversation.externalId ?? "Auto"}
        </span>
      </div>

      <div className="space-y-3">
        <div>
          <label className="text-fw-muted block mb-1">Title</label>
          <input
            type="text"
            value={conversation.title}
            onChange={(e) =>
              updateConversation(conversation.id, { title: e.target.value })
            }
            className="w-full bg-fw-bg border border-fw-border rounded px-2 py-1 text-fw-text focus:outline-none focus:border-fw-accent"
          />
        </div>

        <div>
          <label className="text-fw-muted block mb-1">Description</label>
          <textarea
            rows={3}
            value={conversation.description}
            onChange={(e) =>
              updateConversation(conversation.id, { description: e.target.value })
            }
            placeholder="Context or synopsis for this dialogue..."
            className="w-full bg-fw-bg border border-fw-border rounded px-2 py-1.5 text-fw-text focus:outline-none focus:border-fw-accent resize-none leading-relaxed"
          />
        </div>

        <div>
          <label className="text-fw-muted block mb-1">Primary Actor</label>
          <select
            value={conversation.actorId || ""}
            onChange={(e) =>
              updateConversation(conversation.id, {
                actorId: e.target.value ? e.target.value : null,
              })
            }
            className="w-full bg-fw-bg border border-fw-border rounded px-2 py-1.5 text-fw-text focus:outline-none focus:border-fw-accent"
          >
            <option value="">(None)</option>
            {project?.actors.map((actor) => (
              <option key={actor.id} value={actor.id}>
                {actor.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="text-fw-muted block mb-1">Conversant</label>
          <select
            value={conversation.conversantId || ""}
            onChange={(e) =>
              updateConversation(conversation.id, {
                conversantId: e.target.value ? e.target.value : null,
              })
            }
            className="w-full bg-fw-bg border border-fw-border rounded px-2 py-1.5 text-fw-text focus:outline-none focus:border-fw-accent"
          >
            <option value="">(None)</option>
            {project?.actors.map((actor) => (
              <option key={actor.id} value={actor.id}>
                {actor.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="text-fw-muted block mb-1">Location</label>
          <select
            value={conversation.locationId || ""}
            onChange={(e) =>
              updateConversation(conversation.id, {
                locationId: e.target.value ? e.target.value : null,
              })
            }
            className="w-full bg-fw-bg border border-fw-border rounded px-2 py-1.5 text-fw-text focus:outline-none focus:border-fw-accent"
          >
            <option value="">(None)</option>
            {(project?.locations || []).map((loc) => (
              <option key={loc.id} value={loc.id}>
                {loc.name}
              </option>
            ))}
          </select>
        </div>

        <BackgroundPicker conversation={conversation} />
      </div>

      <hr className="border-fw-border" />

      {/* Statistics */}
      <div className="space-y-1.5 text-[11px]">
        <div className="flex justify-between">
          <span className="text-fw-muted">Entries:</span>
          <span className="font-semibold text-fw-text">{conversation.entries.length - 1}</span>
        </div>
        <div className="flex justify-between">
          <span className="text-fw-muted">Player entries:</span>
          <span className="font-semibold text-fw-text">{playerEntries}</span>
        </div>
        <div className="flex justify-between">
          <span className="text-fw-muted">Links:</span>
          <span className="font-semibold text-fw-text">{conversation.links.length}</span>
        </div>
        <div className="flex justify-between">
          <span className="text-fw-muted">Links to other conversations:</span>
          <span className="font-semibold text-fw-text">{crossLinks}</span>
        </div>
        <div className="flex justify-between">
          <span className="text-fw-muted">Notes:</span>
          <span className="font-semibold text-fw-text">{conversation.notes.length}</span>
        </div>
      </div>
    </div>
  );
}

const NEW_BOARD = "__new__";

/** The moodboard shown behind this conversation's nodes, also where its pen draws (#15). */
function BackgroundPicker({ conversation }: { conversation: Conversation }) {
  const updateConversation = useConversationStore((s) => s.updateConversationDetails);
  const project = useProjectStore((s) => s.project);
  const { createMoodboard, openMoodboard } = useMoodboardStore(
    useShallow((s) => ({ createMoodboard: s.createMoodboard, openMoodboard: s.openMoodboard }))
  );
  const boards = project?.moodboards ?? [];
  const current = boards.find((b) => b.id === conversation.moodboardId);
  return (
    <div>
      <label className="text-fw-muted block mb-1">Background moodboard</label>
      <div className="flex gap-1">
        <select
          value={current?.id ?? ""}
          onChange={(e) => {
            const v = e.target.value;
            const id = v === NEW_BOARD ? createMoodboard(`${conversation.title} board`, { open: false }) : v || null;
            updateConversation(conversation.id, { moodboardId: id });
          }}
          className="min-w-0 flex-1 bg-fw-bg border border-fw-border rounded px-2 py-1.5 text-fw-text focus:outline-none focus:border-fw-accent"
        >
          <option value="">(None)</option>
          {boards.map((b) => (
            <option key={b.id} value={b.id}>
              {b.title}
            </option>
          ))}
          <option value={NEW_BOARD}>+ New moodboard</option>
        </select>
        {current && (
          <button
            type="button"
            onClick={() => openMoodboard(current.id)}
            title="Open this moodboard"
            className="shrink-0 rounded border border-fw-border px-2 text-fw-muted hover:text-fw-text hover:border-fw-accent"
          >
            <ExternalLink size={12} />
          </button>
        )}
      </div>
      <p className="mt-1 text-[10px] text-fw-muted/70 leading-relaxed">
        Shown behind the nodes. The canvas pen draws on it, and it can be shared by several conversations.
      </p>
    </div>
  );
}
