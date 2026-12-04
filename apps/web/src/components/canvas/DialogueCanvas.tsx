import React, { useState, useCallback, useMemo, useEffect } from "react";
import {
  ReactFlow,
  ReactFlowProvider,
  Background,
  Controls,
  MiniMap,
  BackgroundVariant,
  useReactFlow,
  useNodesInitialized,
  useNodesState,
  useEdgesState,
  type Node,
  type Edge,
  type Connection as RFConnection,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";

import type { AnyDialogueNode, Connection, Conversation } from "@freewrite/core";
import { useConversationStore } from "../../stores/conversationStore";
import { nodeTypes } from "./nodes";
import { NodeToolbar } from "./NodeToolbar";
import { CanvasContextMenu } from "./CanvasContextMenu";
import { useSettingsStore, CANVAS_GRID_SIZE } from "../../stores/settingsStore";

interface DialogueCanvasProps {
  conversation: Conversation;
}

function coreNodesToRF(
  nodes: AnyDialogueNode[],
  selectedNodeId: string | null
): Node[] {
  return nodes.map((node) => ({
    id: node.id,
    type: node.type,
    position: node.position,
    data: { coreNode: node },
    selected: node.id === selectedNodeId,
  }));
}

function coreConnectionsToRF(connections: Connection[]): Edge[] {
  return connections.map((conn) => ({
    id: conn.id,
    source: conn.sourceNodeId,
    target: conn.targetNodeId,
    type: "smoothstep",
    style: { stroke: "#4f8ef7", strokeWidth: 1.8 },
    animated: false,
  }));
}

function CanvasInner({ conversation }: DialogueCanvasProps) {
  const {
    selectedNodeId,
    setSelectedNodeId,
    addNode,
    moveNode,
    removeNode,
    addConnection,
    removeConnection,
    focusNodeId,
    clearFocusNode,
  } = useConversationStore();

  const { screenToFlowPosition, fitView, setCenter, getInternalNode, getZoom } = useReactFlow();
  const nodesInitialized = useNodesInitialized();
  const snapToGrid = useSettingsStore((s) => s.snapToGrid);

  const placeOnGrid = useCallback(
    (pos: { x: number; y: number }) =>
      snapToGrid
        ? {
            x: Math.round(pos.x / CANVAS_GRID_SIZE) * CANVAS_GRID_SIZE,
            y: Math.round(pos.y / CANVAS_GRID_SIZE) * CANVAS_GRID_SIZE,
          }
        : { x: Math.round(pos.x), y: Math.round(pos.y) },
    [snapToGrid]
  );

  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    flowPos: { x: number; y: number };
  } | null>(null);

  const initialNodes = useMemo(
    () => coreNodesToRF(conversation.nodes, selectedNodeId),
    [conversation.nodes, selectedNodeId]
  );

  const initialEdges = useMemo(
    () => coreConnectionsToRF(conversation.connections),
    [conversation.connections]
  );

  const [nodes, setNodes, onNodesChange] = useNodesState(initialNodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(initialEdges);

  // Synchronize when conversation data updates externally
  useEffect(() => {
    setNodes(coreNodesToRF(conversation.nodes, selectedNodeId));
  }, [conversation.nodes, selectedNodeId, setNodes]);

  useEffect(() => {
    setEdges(coreConnectionsToRF(conversation.connections));
  }, [conversation.connections, setEdges]);

  // Center the view on a node requested from outside the canvas (e.g. the warning list).
  useEffect(() => {
    if (!focusNodeId || !nodesInitialized) return;
    const frame = requestAnimationFrame(() => {
      const internal = getInternalNode(focusNodeId);
      if (internal) {
        const { x, y } = internal.internals.positionAbsolute;
        const width = internal.measured.width ?? 0;
        const height = internal.measured.height ?? 0;
        setCenter(x + width / 2, y + height / 2, {
          zoom: Math.max(getZoom(), 1),
          duration: 300,
        });
      }
      clearFocusNode();
    });
    return () => cancelAnimationFrame(frame);
  }, [focusNodeId, nodesInitialized, getInternalNode, setCenter, getZoom, clearFocusNode]);

  const onNodeDragStop = useCallback(
    (_: unknown, node: Node) => {
      moveNode(node.id, {
        x: Math.round(node.position.x),
        y: Math.round(node.position.y),
      });
    },
    [moveNode]
  );

  const onNodesDelete = useCallback(
    (deletedNodes: Node[]) => {
      for (const n of deletedNodes) {
        removeNode(n.id);
      }
    },
    [removeNode]
  );

  const onEdgesDelete = useCallback(
    (deletedEdges: Edge[]) => {
      for (const e of deletedEdges) {
        removeConnection(e.id);
      }
    },
    [removeConnection]
  );

  const onConnect = useCallback(
    (connection: RFConnection) => {
      if (connection.source && connection.target) {
        addConnection(connection.source, connection.target);
      }
    },
    [addConnection]
  );

  const onNodeClick = useCallback(
    (_: React.MouseEvent, node: Node) => {
      setSelectedNodeId(node.id);
      setContextMenu(null);
    },
    [setSelectedNodeId]
  );

  const onPaneClick = useCallback(() => {
    setSelectedNodeId(null);
    setContextMenu(null);
  }, [setSelectedNodeId]);

  const onPaneContextMenu = useCallback(
    (event: MouseEvent | React.MouseEvent) => {
      event.preventDefault();
      const flowPos = screenToFlowPosition({
        x: event.clientX,
        y: event.clientY,
      });

      setContextMenu({
        x: event.clientX,
        y: event.clientY,
        flowPos,
      });
    },
    [screenToFlowPosition]
  );

  const handleAddNodeFromToolbar = useCallback(
    (type: AnyDialogueNode["type"]) => {
      const centerPos = screenToFlowPosition({
        x: window.innerWidth / 2,
        y: window.innerHeight / 2,
      });
      addNode(type, placeOnGrid(centerPos));
    },
    [addNode, screenToFlowPosition, placeOnGrid]
  );

  const handleAddNodeFromContext = useCallback(
    (type: AnyDialogueNode["type"]) => {
      if (contextMenu) {
        addNode(type, placeOnGrid(contextMenu.flowPos));
      }
    },
    [addNode, contextMenu, placeOnGrid]
  );

  return (
    <div className="w-full h-full relative" onContextMenu={(e) => e.preventDefault()}>
      <NodeToolbar onAddNode={handleAddNodeFromToolbar} />

      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onNodeDragStop={onNodeDragStop}
        onNodesDelete={onNodesDelete}
        onEdgesDelete={onEdgesDelete}
        onConnect={onConnect}
        onNodeClick={onNodeClick}
        onPaneClick={onPaneClick}
        onPaneContextMenu={onPaneContextMenu}
        deleteKeyCode={["Backspace", "Delete"]}
        snapToGrid={snapToGrid}
        snapGrid={[CANVAS_GRID_SIZE, CANVAS_GRID_SIZE]}
        fitView
        proOptions={{ hideAttribution: true }}
        className="bg-[#1a1a1a]"
      >
        <Background variant={BackgroundVariant.Dots} gap={CANVAS_GRID_SIZE} size={1.2} color="#333333" />
        <Controls className="!bg-[#1f1f1f] !border-fw-border !fill-fw-text !shadow-md" />
        <MiniMap
          nodeColor={(n) => {
            switch (n.type) {
              case "start":
                return "#4ade80";
              case "dialogue":
                return "#4f8ef7";
              case "player_response":
                return "#a78bfa";
              case "condition":
                return "#fbbf24";
              case "action":
                return "#f87171";
              case "end":
                return "#ef4444";
              default:
                return "#666666";
            }
          }}
          className="!bg-[#1f1f1f] !border-fw-border"
          maskColor="rgba(0, 0, 0, 0.6)"
        />
      </ReactFlow>

      {contextMenu && (
        <CanvasContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          onAddNode={handleAddNodeFromContext}
          onFitView={() => fitView({ duration: 300 })}
          onClose={() => setContextMenu(null)}
        />
      )}
    </div>
  );
}

export function DialogueCanvas({ conversation }: DialogueCanvasProps) {
  return (
    <ReactFlowProvider>
      <CanvasInner conversation={conversation} />
    </ReactFlowProvider>
  );
}
