import type { Connection, Conversation } from "@freewrite/core";
import { ArrowRight, Code, Info, Trash2 } from "lucide-react";
import { useConversationStore } from "../../stores/conversationStore";
import { LuaField } from "../lua/LuaField";

function nodeLabel(conv: Conversation, id: string): string {
  const n = conv.nodes.find((x) => x.id === id);
  if (!n) return "(missing)";
  const text =
    n.type === "dialogue"
      ? n.dialogueText
      : n.type === "player_response"
        ? n.responseText || n.menuText
        : n.type === "start" || n.type === "end"
          ? n.label || n.type
          : n.type;
  const short = (text || n.type).slice(0, 40);
  return text && text.length > 40 ? `${short}…` : short;
}

/** Properties of a link between two nodes: priority and a Lua condition. */
export function ConnectionInspector({ connection, conversation }: { connection: Connection; conversation: Conversation }) {
  const { updateConnection, removeConnection, setSelectedConnectionId } = useConversationStore();

  return (
    <div className="flex-1 overflow-y-auto p-3 space-y-3 text-xs">
      <div className="flex items-center gap-1.5 text-fw-text">
        <span className="truncate flex-1" title={nodeLabel(conversation, connection.sourceNodeId)}>
          {nodeLabel(conversation, connection.sourceNodeId)}
        </span>
        <ArrowRight size={12} className="text-fw-muted shrink-0" />
        <span className="truncate flex-1 text-right" title={nodeLabel(conversation, connection.targetNodeId)}>
          {nodeLabel(conversation, connection.targetNodeId)}
        </span>
      </div>

      <div>
        <label className="text-fw-muted block mb-1">Priority (higher is tried first)</label>
        <input
          type="number"
          value={connection.priority ?? 0}
          onChange={(e) => updateConnection(connection.id, { priority: Math.trunc(Number(e.target.value)) || 0 })}
          className="w-full bg-fw-bg border border-fw-border rounded px-2 py-1 text-fw-text focus:outline-none focus:border-fw-accent"
        />
      </div>

      <LuaField
        kind="condition"
        name="Link condition (Lua)"
        label={
          <>
            <Code size={12} className="text-amber-400" />
            Link condition (Lua)
          </>
        }
        hint={<>empty = always</>}
        value={connection.conditionsString ?? ""}
        onChange={(conditionsString) => updateConnection(connection.id, { conditionsString })}
        placeholder='Variable["Gold"] >= 10'
      />

      <div className="flex gap-1.5 text-[10px] text-fw-muted bg-fw-bg/60 border border-dashed border-fw-border rounded p-2 leading-relaxed">
        <Info size={12} className="shrink-0 mt-px" />
        <span>
          The simulator only follows this link when its condition is true. DS4U and Chat Mapper have no link conditions,
          so exports leave it out: put the check in the next node's Conditions if the game needs it.
        </span>
      </div>

      <div className="pt-2 border-t border-fw-border flex justify-end">
        <button
          onClick={() => {
            removeConnection(connection.id);
            setSelectedConnectionId(null);
          }}
          className="flex items-center gap-1 px-2 py-1 rounded border border-fw-border text-fw-muted hover:text-fw-error hover:border-fw-error/60"
        >
          <Trash2 size={11} /> Delete link
        </button>
      </div>
    </div>
  );
}
