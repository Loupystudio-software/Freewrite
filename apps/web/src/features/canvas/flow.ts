import { createContext, useContext, useEffect, useState } from "react";
import { Position } from "@xyflow/react";
import { collaborationManager } from "../collaboration/collaborationManager";
import { useSettingsStore } from "../../stores/settingsStore";

export * from "./flowTypes";
import type { GraphFlow } from "./flowTypes";

/** Sides of a node where links come in (target) and go out (source). */
export function flowHandles(flow: GraphFlow): { target: Position; source: Position } {
  switch (flow) {
    case "right":
      return { target: Position.Left, source: Position.Right };
    case "left":
      return { target: Position.Right, source: Position.Left };
    default:
      return { target: Position.Top, source: Position.Bottom };
  }
}

/**
 * Top-left corner of an entry created by dropping a link at `pos`, so the new
 * entry continues the flow from the drop point. `width` is its expected width.
 */
export function dropPosition(flow: GraphFlow, pos: { x: number; y: number }, width = 220): { x: number; y: number } {
  switch (flow) {
    case "right":
      return { x: pos.x, y: pos.y - 30 };
    case "left":
      return { x: pos.x - width, y: pos.y - 30 };
    default:
      return { x: pos.x - width / 2, y: pos.y };
  }
}

/** The flow in effect on the canvas, given to the node components. */
export const GraphFlowContext = createContext<GraphFlow>("down");

export function useCanvasFlow(): GraphFlow {
  return useContext(GraphFlowContext);
}

/** The room's flow when the host set one for everyone, else null; re-renders on change. */
export function useRoomGraphFlow(): GraphFlow | null {
  const [flow, setFlow] = useState<GraphFlow | null>(() => collaborationManager.getRoomGraphFlow());
  useEffect(() => {
    const update = () => setFlow(collaborationManager.getRoomGraphFlow());
    const offRoom = collaborationManager.onRoomChange(update);
    const offStatus = collaborationManager.onStatusChange(update);
    return () => {
      offRoom();
      offStatus();
    };
  }, []);
  return flow;
}

/** The flow to draw with: the room's when the host set one, else the local setting. */
export function useGraphFlow(): GraphFlow {
  const local = useSettingsStore((s) => s.graphFlow);
  return useRoomGraphFlow() ?? local;
}
