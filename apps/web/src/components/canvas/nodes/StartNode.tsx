import React from "react";
import { Handle, type NodeProps } from "@xyflow/react";
import { flowHandles, useCanvasFlow } from "../../../features/canvas/flow";
import type { Entry } from "@freewrite/core";
import { Play, Code, Sparkles } from "lucide-react";
import type { CanvasNodeData } from "../DialogueCanvas";

/** The conversation's START entry (DS4U entry 0). */
export function StartNodeComponent({ data, selected }: NodeProps) {
  const handles = flowHandles(useCanvasFlow());
  const node = (data as CanvasNodeData).coreNode as Entry;

  return (
    <div
      className={`min-w-[180px] rounded border bg-[var(--fw-node-start)] p-2 text-xs text-fw-text transition-all ${
        selected ? "border-green-400 ring-2 ring-green-400/40" : "border-green-600/80 shadow-sm"
      }`}
    >
      <div className="flex items-center gap-1.5 font-semibold text-green-400">
        <Play size={12} fill="currentColor" />
        <span className="uppercase tracking-wider">Start</span>
        <span className="ml-auto flex items-center gap-1 text-[9px] font-mono font-normal">
          {node?.conditions && (
            <span className="flex items-center gap-0.5 text-amber-400/90" title={`Condition: ${node.conditions}`}>
              <Code size={10} /> Cond
            </span>
          )}
          {node?.script && (
            <span className="flex items-center gap-0.5 text-sky-400/90" title={`Script: ${node.script}`}>
              <Sparkles size={10} /> Script
            </span>
          )}
          {node?.sequence && (
            <span className="text-purple-400/80" title={`Sequence: ${node.sequence}`}>Seq</span>
          )}
        </span>
      </div>

      <Handle
        type="source"
        position={handles.source}
        className="!w-2.5 !h-2.5 !bg-green-400 !border-2 !border-fw-canvas"
      />
    </div>
  );
}
