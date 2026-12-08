import React from "react";
import { Handle, type NodeProps } from "@xyflow/react";
import { flowHandles, useCanvasFlow } from "../../../features/canvas/flow";
import type { Entry } from "@freewrite/core";
import { Layers, Code, Sparkles } from "lucide-react";
import type { CanvasNodeData } from "../DialogueCanvas";

/**
 * A DS4U group entry: never spoken, it only gathers links under one
 * condition or script. Shown as a compact amber pill while it holds one line;
 * with a condition or script under the title it becomes a rounded box, so the
 * curved ends never cut into the text.
 */
export function GroupNodeComponent({ data, selected }: NodeProps) {
  const handles = flowHandles(useCanvasFlow());
  const node = (data as CanvasNodeData).coreNode as Entry;
  const label = node?.menuText || node?.description || "";
  const passthrough = node?.falseConditionAction === "Passthrough";
  const multiline = Boolean(node?.conditions || node?.script);

  return (
    <div
      className={`min-w-[160px] max-w-[240px] ${multiline ? "rounded-xl" : "rounded-full"} border bg-fw-panel px-3 py-1.5 text-xs text-fw-text transition-all ${
        passthrough ? "border-dashed" : ""
      } ${selected ? "border-amber-400 ring-2 ring-amber-400/40" : "border-amber-500/70 shadow-sm"}`}
    >
      <Handle type="target" position={handles.target} className="!w-2.5 !h-2.5 !bg-amber-400 !border-2 !border-fw-canvas" />
      <div className="flex min-w-0 items-center gap-1.5">
        <Layers size={12} className="text-amber-400 shrink-0" />
        <span className="font-semibold text-amber-400">Group</span>
        {label && <span className="min-w-0 truncate text-[11px] text-fw-text/80" title={label}>{label}</span>}
      </div>
      {multiline && (
        <div className="mt-1 flex min-w-0 flex-col gap-0.5 border-t border-amber-500/20 pt-1 font-mono text-[9px] text-fw-muted">
          {node.conditions && (
            <span className="flex min-w-0 items-center gap-1 text-amber-300/90" title={node.conditions}>
              <Code size={9} className="shrink-0" /> <span className="min-w-0 truncate">{node.conditions}</span>
            </span>
          )}
          {node.script && (
            <span className="flex min-w-0 items-center gap-1 text-sky-300/90" title={node.script}>
              <Sparkles size={9} className="shrink-0" /> <span className="min-w-0 truncate">{node.script}</span>
            </span>
          )}
        </div>
      )}
      <Handle type="source" position={handles.source} className="!w-2.5 !h-2.5 !bg-amber-400 !border-2 !border-fw-canvas" />
    </div>
  );
}
