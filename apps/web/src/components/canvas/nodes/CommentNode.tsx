import React, { useState, useContext } from "react";
import { ReadOnlyContext } from "../../../features/collaboration/roles";
import { type NodeProps } from "@xyflow/react";
import type { CommentNode as CoreCommentNode } from "@freewrite/core";
import { StickyNote } from "lucide-react";
import { useConversationStore } from "../../../stores/conversationStore";

export function CommentNodeComponent({ data, selected }: NodeProps) {
  const node = (data as { coreNode: CoreCommentNode }).coreNode;
  const updateNode = useConversationStore((s) => s.updateNode);
  const [editing, setEditing] = useState(false);
  const readOnly = useContext(ReadOnlyContext);

  return (
    <div
      onDoubleClick={(e) => {
        e.stopPropagation();
        if (!readOnly) setEditing(true);
      }}
      className={`min-w-[180px] max-w-[260px] rounded border bg-[var(--fw-node-comment)] p-2.5 text-xs text-fw-text transition-all ${
        selected ? "border-yellow-400 ring-2 ring-yellow-400/40" : "border-yellow-600/50 shadow-sm"
      }`}
    >
      <div className="flex items-center justify-between gap-1.5 font-semibold text-yellow-500/90 border-b border-yellow-500/20 pb-1 mb-1.5">
        <div className="flex items-center gap-1.5">
          <StickyNote size={12} />
          <span>Comment</span>
        </div>
        {!editing && (
          <span className="text-[9px] font-normal text-yellow-500/50">
            2x click to edit
          </span>
        )}
      </div>

      {editing ? (
        <textarea
          autoFocus
          rows={4}
          value={node?.text || ""}
          onChange={(e) => updateNode(node.id, { text: e.target.value })}
          onBlur={() => setEditing(false)}
          onKeyDown={(e) => {
            if (e.key === "Escape") setEditing(false);
            e.stopPropagation();
          }}
          className="nodrag nowheel w-full bg-[var(--fw-node-comment-input)] border border-yellow-500/50 rounded p-1.5 text-[11px] text-yellow-100 focus:outline-none resize-y leading-relaxed"
          placeholder="Write comment..."
        />
      ) : (
        <div className="text-[11px] text-yellow-100/80 italic leading-relaxed whitespace-pre-wrap break-words">
          {node?.text || "Empty comment"}
        </div>
      )}
    </div>
  );
}
