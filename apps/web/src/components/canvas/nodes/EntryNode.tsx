import React, { useState, useContext } from "react";
import { ReadOnlyContext } from "../../../features/collaboration/roles";
import { Handle, type NodeProps } from "@xyflow/react";
import { RichTextPreview } from "../../richtext/RichTextPreview";
import { flowHandles, useCanvasFlow } from "../../../features/canvas/flow";
import type { Entry } from "@freewrite/core";
import { MessageSquare, UserCheck, Code, Sparkles, LogIn } from "lucide-react";
import type { CanvasNodeData } from "../DialogueCanvas";
import { useProjectStore } from "../../../stores/projectStore";
import { useConversationStore } from "../../../stores/conversationStore";
import { shownActorName } from "../../../features/naming/actorNames";
import { useSettingsStore } from "../../../stores/settingsStore";

/**
 * A DS4U dialogue entry. Player entries (spoken by an actor marked as the
 * player) get the purple response look; everything else is the blue line.
 */
export function EntryNodeComponent({ data, selected, type }: NodeProps) {
  const handles = flowHandles(useCanvasFlow());
  const { coreNode, incoming } = data as CanvasNodeData;
  const node = coreNode as Entry;
  const isPlayer = type === "player";
  // Narrow picks (an id, an actor) so typing elsewhere doesn't redraw every node.
  const activeConversationId = useConversationStore((s) => s.activeConversationId);
  const convActorId = useProjectStore(
    (s) => s.project?.conversations.find((c) => c.id === activeConversationId)?.actorId
  );
  const speakerId = node?.actorId ?? convActorId ?? null;
  const speaker = useProjectStore((s) => s.project?.actors.find((a) => a.id === speakerId));
  const speakerName = speaker && shownActorName(speaker);
  const actorColor = speaker?.color || (isPlayer ? "#a78bfa" : "#3b82f6");
  const c = isPlayer
    ? { bg: "bg-[var(--fw-node-response)]", border: "border-purple-500/70", ring: "border-purple-400 ring-2 ring-purple-400/40", text: "text-purple-400", line: "border-purple-500/30", handle: "!bg-purple-400", input: "border-purple-500/50" }
    : { bg: "bg-[var(--fw-node-dialogue)]", border: "border-blue-500/70", ring: "border-blue-400 ring-2 ring-blue-400/40", text: "text-blue-400", line: "border-blue-500/30", handle: "!bg-blue-400", input: "border-blue-500/50" };
  const passthrough = node?.falseConditionAction === "Passthrough";
  const updateNode = useConversationStore((s) => s.updateNode);
  const editField = useSettingsStore((s) => s.inlineDialogueField);
  const [editing, setEditing] = useState(false);
  const readOnly = useContext(ReadOnlyContext);
  const editLabel = editField === "menuText" ? "choice line" : "spoken line";

  return (
    <div
      onDoubleClick={(e) => {
        e.stopPropagation();
        if (!readOnly) setEditing(true);
      }}
      className={`relative min-w-[220px] max-w-[280px] rounded border ${c.bg} p-2.5 text-xs text-fw-text transition-all ${
        passthrough ? "border-dashed" : ""
      } ${selected ? c.ring : `${c.border} shadow-sm`}`}
    >
      <Handle
        type="target"
        position={handles.target}
        className={`!w-2.5 !h-2.5 ${c.handle} !border-2 !border-fw-canvas`}
      />

      {incoming && incoming.length > 0 && (
        <div
          className="absolute -top-2.5 left-2 max-w-[42%] flex items-center gap-1 rounded-full border border-amber-500/50 bg-fw-panel px-1.5 text-[9px] text-amber-300"
          title={`Linked from: ${incoming.join(", ")}`}
        >
          <LogIn size={9} className="shrink-0" />
          <span className="truncate">{incoming.length === 1 ? incoming[0] : `${incoming.length} conversations`}</span>
        </div>
      )}

      <div className={`flex items-center justify-between border-b ${c.line} pb-1 mb-1.5`}>
        <div className={`flex items-center gap-1.5 font-semibold ${c.text}`}>
          {isPlayer ? <UserCheck size={12} /> : <MessageSquare size={12} />}
          <span>{isPlayer ? "Player" : "Entry"}</span>
          {node?.externalId !== undefined && node.externalId !== null && (
            <span className="text-[10px] text-amber-400 font-mono">#{node.externalId}</span>
          )}
        </div>
        <div className="flex items-center gap-1 truncate max-w-[120px]">
          {speaker && (
            <div
              className="w-3.5 h-3.5 rounded-full flex items-center justify-center text-[8px] font-bold text-white shrink-0 shadow-sm"
              style={{ backgroundColor: actorColor }}
            >
              {speakerName!.slice(0, 1).toUpperCase()}
            </div>
          )}
          <span className="text-[11px] font-medium text-fw-text truncate" title={speaker?.name}>
            {speaker ? speakerName : speakerId ? "Actor" : "No actor"}
          </span>
        </div>
      </div>

      {editing ? (
        <div>
          <div className="text-[9px] text-blue-300/60 mb-0.5">Editing {editLabel}</div>
          <textarea
            autoFocus
            rows={editField === "menuText" ? 2 : 4}
            value={node?.[editField] || ""}
            onChange={(e) => updateNode(node.id, { [editField]: e.target.value })}
            onBlur={() => setEditing(false)}
            onKeyDown={(e) => {
              if (e.key === "Escape") setEditing(false);
              e.stopPropagation();
            }}
            className={`nodrag nowheel w-full bg-[var(--fw-node-dialogue-input)] border ${c.input} rounded p-1.5 text-[11px] text-fw-text focus:outline-none resize-y leading-relaxed`}
            placeholder={editField === "menuText" ? "Choice preview in player menu..." : "Write dialogue..."}
          />
        </div>
      ) : (
        <div
          className="text-[11px] text-fw-text/90 line-clamp-3 leading-relaxed whitespace-pre-wrap break-words min-h-[1.5rem]"
          title={`Double-click to edit the ${editLabel}`}
        >
          {isPlayer && node?.menuText && (
            <span className="mr-1 text-[10px] text-purple-300/80" title="Menu text">[<RichTextPreview text={node.menuText} />]</span>
          )}
          {node?.dialogueText ? <RichTextPreview text={node.dialogueText} /> : (
            <span className="italic text-fw-muted">{node?.script ? "Script only" : node?.sequence ? "Sequence only" : "Empty entry"}</span>
          )}
        </div>
      )}

      {/* Indicators row */}
      {(node?.conditions || node?.script || node?.sequence) && (
        <div className="flex items-center gap-1 mt-1.5 pt-1 border-t border-fw-border/30 text-[9px] font-mono text-fw-muted">
          {node.conditions && (
            <span className="flex items-center gap-0.5 text-amber-400/90" title={`Lua Condition: ${node.conditions}${passthrough ? " (Passthrough when false)" : ""}`}>
              <Code size={10} /> {passthrough ? "Cond ↷" : "Cond"}
            </span>
          )}
          {node.script && (
            <span className="flex items-center gap-0.5 text-sky-400/90" title={`Lua Script: ${node.script}`}>
              <Sparkles size={10} /> Script
            </span>
          )}
          {node.sequence && (
            <span className="text-purple-400/80 truncate max-w-[80px]" title={`Sequence: ${node.sequence}`}>
              Seq
            </span>
          )}
        </div>
      )}

      <Handle
        type="source"
        position={handles.source}
        className={`!w-2.5 !h-2.5 ${c.handle} !border-2 !border-fw-canvas`}
      />
    </div>
  );
}
