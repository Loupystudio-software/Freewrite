import React from "react";
import type { Moodboard, Project } from "@freewrite/core";
import { MessageSquare } from "lucide-react";
import { useMoodboardStore } from "../../stores/moodboardStore";
import { useConversationStore } from "../../stores/conversationStore";

/** Details of the open moodboard, and the conversations showing it as their background. */
export function MoodboardInspector({ board, project }: { board: Moodboard; project: Project }) {
  const updateMoodboard = useMoodboardStore((s) => s.updateMoodboard);
  const openConversation = useConversationStore((s) => s.openConversation);
  const usedBy = project.conversations.filter((c) => c.moodboardId === board.id);
  const count = (type: string) => board.items.filter((i) => i.type === type).length;
  const stats: [string, number][] = [
    ["Notes", count("note")],
    ["Pictures", count("image")],
    ["Videos", count("video")],
    ["Websites", count("website")],
    ["Drawings", board.strokes.length],
    ["Links", board.links.length],
  ];
  return (
    <div className="flex-1 overflow-y-auto p-3 space-y-3 text-xs">
      <div>
        <label className="text-fw-muted block mb-1">Title</label>
        <input
          className="w-full bg-fw-bg border border-fw-border rounded-sm px-2 py-1 text-fw-text focus:outline-none focus:border-fw-accent"
          value={board.title}
          onChange={(e) => e.target.value.trim() && updateMoodboard(board.id, { title: e.target.value })}
        />
      </div>
      <div>
        <label className="text-fw-muted block mb-1">Description</label>
        <textarea
          className="w-full bg-fw-bg border border-fw-border rounded-sm px-2 py-1 text-fw-text focus:outline-none focus:border-fw-accent resize-none leading-relaxed"
          rows={3}
          value={board.description}
          onChange={(e) => updateMoodboard(board.id, { description: e.target.value })}
        />
      </div>
      <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px]">
        {stats.map(([label, n]) => (
          <div key={label} className="flex justify-between">
            <span className="text-fw-muted">{label}</span>
            <span className="text-fw-muted/70">{n}</span>
          </div>
        ))}
      </div>
      <hr className="border-fw-border" />
      <div>
        <div className="text-fw-muted mb-1.5">Background of</div>
        {usedBy.length === 0 ? (
          <div className="text-[11px] text-fw-muted/70 leading-relaxed">
            No conversation yet. Pick this board under Background in a conversation's inspector, or draw on a conversation with its pen.
          </div>
        ) : (
          <ul className="space-y-0.5">
            {usedBy.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  onClick={() => openConversation(c.id)}
                  className="w-full flex items-center gap-1.5 rounded-sm px-1.5 py-1 text-left text-fw-text hover:bg-fw-bg"
                >
                  <MessageSquare size={12} className="shrink-0 opacity-70" />
                  <span className="truncate">{c.title}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <hr className="border-fw-border" />
      <div className="text-[11px] text-fw-muted/80 leading-relaxed space-y-1">
        <div className="font-semibold text-fw-muted">Shortcuts</div>
        <div>V select · H hand · D draw · Shift+D highlighter · E eraser · A link · N note · I picture · M video · W website</div>
        <div>Double-click empty space for a note. Paste or drop pictures, videos and web links. [ and ] change the stacking order. Ctrl+D duplicates the selection.</div>
      </div>
    </div>
  );
}
