import React from "react";
import { Handle, type NodeProps } from "@xyflow/react";
import { flowHandles, useCanvasFlow } from "../../../features/canvas/flow";
import { CornerDownRight } from "lucide-react";
import type { CanvasNodeData } from "../DialogueCanvas";

/**
 * The end of a link into another conversation (DS4U IsConnector).
 * Clicking it opens the destination conversation on the target entry.
 */
export function JumpNodeComponent({ data }: NodeProps) {
  const handles = flowHandles(useCanvasFlow());
  const { targetTitle, targetText } = data as CanvasNodeData;
  return (
    <div
      className="max-w-[220px] cursor-pointer rounded border border-dashed border-amber-500/70 bg-fw-panel px-2 py-1 text-[11px] text-amber-300 hover:border-amber-400"
      title="Open the linked conversation"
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
