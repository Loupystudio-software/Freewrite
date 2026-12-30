import React from "react";
import { Handle, type NodeProps } from "@xyflow/react";
import { flowHandles, useCanvasFlow } from "../../../features/canvas/flow";
import { CornerDownRight } from "lucide-react";
import type { CanvasNodeData } from "../DialogueCanvas";

/**
 * The end of a link into another conversation (DS4U IsConnector).
 * Moves and selects like any node; a double-click opens the destination
 * conversation on the target entry (DialogueCanvas onNodeDoubleClick).
 */
export function JumpNodeComponent({ data, selected }: NodeProps) {
  const handles = flowHandles(useCanvasFlow());
  const { targetTitle, targetText } = data as CanvasNodeData;
  return (
    // nopan: on a read-only canvas, keeps the double-click from also zooming.
    <div
      className={`nopan max-w-[220px] rounded border border-dashed bg-fw-panel px-2 py-1 text-[11px] text-amber-300 transition-all ${
        selected ? "border-amber-400 ring-2 ring-amber-400/40" : "border-amber-500/70 hover:border-amber-400"
      }`}
      title={targetTitle ? "Double-click to open the linked conversation" : "The linked conversation no longer exists"}
    >
      <Handle type="target" position={handles.target} className="!w-2 !h-2 !bg-amber-400 !border-2 !border-fw-canvas" />
      <div className="flex items-center gap-1">
        <CornerDownRight size={11} className="shrink-0" />
        <span className="truncate font-semibold">{targetTitle ?? "Missing conversation"}</span>
      </div>
      {targetText && <div className="truncate text-[10px] text-fw-muted">{targetText}</div>}
    </div>
  );
}
