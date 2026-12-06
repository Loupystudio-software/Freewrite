import React, { useState, useCallback, useMemo, useEffect, useRef } from "react";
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
  useViewport,
  ViewportPortal,
  type Node,
  type Edge,
  type Connection as RFConnection,
  type FinalConnectionState,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";

import { isPlayerEntry, type Conversation, type Link, type Project } from "@freewrite/core";
import {
  useConversationStore,
  dropUsesOtherParticipant,
  type NewEntryKind,
} from "../../stores/conversationStore";
import { useProjectStore } from "../../stores/projectStore";
import { nodeTypes } from "./nodes";
import { NodeToolbar } from "./NodeToolbar";
import { ReadOnlyBadge } from "../collaboration/ReadOnlyBadge";
import {
  ReadOnlyContext,
  useCanEditFile,
  useLockedFiles,
} from "../../features/collaboration/roles";
import { CanvasContextMenu } from "./CanvasContextMenu";
import { useSettingsStore, CANVAS_GRID_SIZE } from "../../stores/settingsStore";
import { playUiSound } from "../../features/audio/uiSounds";
import { collaborationManager } from "../../features/collaboration/collaborationManager";
import {
  distanceGain,
  reportAction,
  reportCursor,
  useCollaboratorsIn,
  useRemoteRipples,
  useRemoteSelections,
} from "../../features/presence/presence";
import { RemoteCursors } from "../presence/RemoteCursors";
import { OffscreenPings } from "../presence/OffscreenPings";
import { isMotionReduced } from "../../features/motion/motion";

interface DialogueCanvasProps {
  conversation: Conversation;
}

/** Accent color per node type, shared by the minimap and the delete ghost. */
const NODE_COLORS: Record<string, string> = {
  start: "#4ade80",
  entry: "#4f8ef7",
  player: "#a78bfa",
  group: "#fbbf24",
  note: "#eab308",
  jump: "#f59e0b",
};

/** Data handed to the node components. */
export interface CanvasNodeData {
  [key: string]: unknown;
  /** Entry (start, entry, group) or note. */
  coreNode: unknown;
  /** Conversations whose links lead into this entry. */
  incoming?: string[];
  /** Jump stubs: the link and where it goes. */
  link?: Link;
  targetTitle?: string;
  targetText?: string;
  targetConversationId?: string;
}

// Down and to the right of the source, clear of the entries usually placed below it.
const JUMP_OFFSET = { x: 300, y: 110 };

/** Above this many nodes appearing at once (a load or a sync), skip the effects. */
const BULK_CHANGE = 12;

/** Short-lived CSS effect classes, keyed by node or edge id. */
interface CanvasFx {
  enter: Set<string>;
  pulse: Set<string>;
  newEdges: Set<string>;
}

function nodeClass(id: string, fx: CanvasFx): string | undefined {
  const cls = [fx.enter.has(id) && "fw-node-enter", fx.pulse.has(id) && "fw-node-pulse"]
    .filter(Boolean)
    .join(" ");
  return cls || undefined;
}

/** Nodes collaborators have selected, by node id. */
type RemoteSelections = Map<string, { name: string; color: string }>;

function remoteStyle(who?: { name: string; color: string }): React.CSSProperties | undefined {
  return who
    ? ({ "--fw-remote-color": who.color, "--fw-remote-name": JSON.stringify(who.name) } as React.CSSProperties)
    : undefined;
}

function coreNodesToRF(
  conv: Conversation,
  project: Project | null,
  selectedNodeId: string | null,
  fx?: CanvasFx,
  remote?: RemoteSelections
): Node[] {
  const actors = project?.actors ?? [];
  const incoming = new Map<string, string[]>();
  for (const other of project?.conversations ?? []) {
    if (other.id === conv.id) continue;
    for (const l of other.links) {
      if (l.destConversationId !== conv.id) continue;
      const list = incoming.get(l.destEntryId) ?? [];
      if (!list.includes(other.title)) list.push(other.title);
      incoming.set(l.destEntryId, list);
    }
  }
  const cls = (id: string) =>
    [fx ? nodeClass(id, fx) : undefined, remote?.get(id) && "fw-remote-selected"].filter(Boolean).join(" ") || undefined;

  const nodes: Node[] = conv.entries.map((entry) => ({
    id: entry.id,
    type: entry.kind === "start" ? "start" : entry.kind === "group" ? "group" : isPlayerEntry(entry, conv, actors) ? "player" : "entry",
    position: entry.position,
    data: { coreNode: entry, incoming: incoming.get(entry.id) } satisfies CanvasNodeData,
    selected: entry.id === selectedNodeId,
    deletable: entry.kind !== "start",
    className: cls(entry.id),
    style: remoteStyle(remote?.get(entry.id)),
  }));

  for (const note of conv.notes) {
    nodes.push({
      id: note.id,
      type: "note",
      position: note.position,
      data: { coreNode: note } satisfies CanvasNodeData,
      selected: note.id === selectedNodeId,
      connectable: false,
      className: cls(note.id),
      style: remoteStyle(remote?.get(note.id)),
    });
  }

  // Links into other conversations end in a stub below their source entry.
  const stubsPerSource = new Map<string, number>();
  for (const link of conv.links) {
    if (!link.destConversationId || link.destConversationId === conv.id) continue;
    const source = conv.entries.find((e) => e.id === link.sourceEntryId);
    if (!source) continue;
    const n = stubsPerSource.get(source.id) ?? 0;
    stubsPerSource.set(source.id, n + 1);
    const target = project?.conversations.find((c) => c.id === link.destConversationId);
    const dest = target?.entries.find((e) => e.id === link.destEntryId);
    nodes.push({
      id: `jump:${link.id}`,
      type: "jump",
      position: { x: source.position.x + JUMP_OFFSET.x, y: source.position.y + JUMP_OFFSET.y + n * 56 },
      data: {
        coreNode: null,
        link,
        targetTitle: target?.title,
        targetText: dest ? (dest.kind === "start" ? "START" : dest.menuText || dest.dialogueText || dest.description) : undefined,
        targetConversationId: target?.id,
      } satisfies CanvasNodeData,
      draggable: false,
      connectable: false,
      deletable: false,
      selectable: false,
    });
  }
  return nodes;
}

const PRIORITY_LABEL: Record<string, string> = {
  Low: "low",
  BelowNormal: "below",
  AboveNormal: "above",
  High: "high",
};

function coreConnectionsToRF(conv: Conversation, fx?: CanvasFx, selectedId?: string | null): Edge[] {
  return conv.links.map((link) => {
    const selected = link.id === selectedId;
    const external = !!link.destConversationId && link.destConversationId !== conv.id;
    const label = PRIORITY_LABEL[link.priority];
    const strong = link.priority === "High" || link.priority === "AboveNormal";
    const weak = link.priority === "Low" || link.priority === "BelowNormal";
    return {
      id: link.id,
      source: link.sourceEntryId,
      target: external ? `jump:${link.id}` : link.destEntryId,
      type: "smoothstep",
      selected,
      style: {
        stroke: external ? "rgb(var(--c-amber-400))" : "rgb(var(--fw-accent))",
        strokeWidth: (selected ? 3 : 1.8) + (strong ? 0.8 : 0) - (weak ? 0.6 : 0),
        strokeDasharray: weak ? "4 4" : undefined,
        opacity: weak ? 0.8 : 1,
      },
      label,
      labelStyle: { fill: "rgb(var(--fw-muted))", fontSize: 9, fontFamily: "monospace", fontWeight: 600 },
      labelBgStyle: { fill: "rgb(var(--fw-panel))" },
      labelBgPadding: [4, 2] as [number, number],
      labelBgBorderRadius: 3,
      animated: false,
      className: fx?.newEdges.has(link.id) ? "fw-edge-new" : undefined,
    };
  });
}

interface Ghost {
  key: number;
  x: number;
  y: number;
  width: number;
  height: number;
  color: string;
}

const SPARK_DIRECTIONS = Array.from({ length: 8 }, (_, i) => {
  const angle = (i / 8) * Math.PI * 2;
  return { dx: Math.cos(angle) * 34, dy: Math.sin(angle) * 34 };
});

/**
 * Collaborators' cursors and click ripples. Its own component so that cursor
 * moves and pans re-render only this layer, not the whole canvas.
 */
function CanvasPresence({ workspace }: { workspace: string }) {
  const { zoom } = useViewport();
  const others = useCollaboratorsIn(workspace);
  const ripples = useRemoteRipples(workspace, zoom);
  return <RemoteCursors collaborators={others} workspace={workspace} ripples={ripples} zoom={zoom} />;
}

/** Edge markers for collaborators' clicks outside the visible part of the canvas. */
function CanvasOffscreenPings({ workspace }: { workspace: string }) {
  const { x, y, zoom } = useViewport();
  return (
    <OffscreenPings workspace={workspace} toScreen={(p) => ({ x: p.x * zoom + x, y: p.y * zoom + y })} />
  );
}

/** The outline a deleted node leaves behind, shrinking away with a few sparks. */
function DeleteGhost({ ghost }: { ghost: Ghost }) {
  return (
    <div style={{ color: ghost.color }}>
      <div
        className="fw-node-ghost"
        style={{ left: ghost.x, top: ghost.y, width: ghost.width, height: ghost.height }}
      />
      {SPARK_DIRECTIONS.map((d, i) => (
        <span
          key={i}
          className="fw-spark"
          style={
            {
              left: ghost.x + ghost.width / 2,
              top: ghost.y + ghost.height / 2,
              "--dx": `${d.dx}px`,
              "--dy": `${d.dy}px`,
            } as React.CSSProperties
          }
        />
      ))}
    </div>
  );
}

function CanvasInner({ conversation }: DialogueCanvasProps) {
  const editable = useCanEditFile(conversation.id);
  const locked = useLockedFiles().has(conversation.id);
  const {
    selectedNodeId,
    setSelectedNodeId,
    selectedConnectionId,
    setSelectedConnectionId,
    addNode,
    addLinkedEntry,
    moveNode,
    removeNode,
    addConnection,
    removeConnection,
    focusNodeId,
    clearFocusNode,
  } = useConversationStore();

  const { screenToFlowPosition, fitView, setCenter, getInternalNode, getZoom } = useReactFlow();
  const project = useProjectStore((s) => s.project);

  // --- Collaborators: cursors, clicks and selections -----------------------
  const workspace = `conv:${conversation.id}`;
  const selections = useRemoteSelections(workspace);
  const remoteSelections = useMemo<RemoteSelections>(() => {
    const map: RemoteSelections = new Map();
    for (const sel of selections) {
      const prev = map.get(sel.id);
      map.set(sel.id, prev ? { color: prev.color, name: `${prev.name}, ${sel.name}` } : sel);
    }
    return map;
  }, [selections]);

  const trackPointer = useCallback(
    (e: React.PointerEvent) =>
      reportCursor(workspace, screenToFlowPosition({ x: e.clientX, y: e.clientY })),
    [workspace, screenToFlowPosition]
  );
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
    () => coreNodesToRF(conversation, project, selectedNodeId),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const initialEdges = useMemo(
    () => coreConnectionsToRF(conversation),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  // Entries and notes are both canvas nodes.
  const canvasItems = useMemo(
    () => [...conversation.entries, ...conversation.notes],
    [conversation.entries, conversation.notes]
  );

  const [nodes, setNodes, onNodesChange] = useNodesState(initialNodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(initialEdges);

  // --- Create / delete / connect effects -----------------------------------
  const fx = useRef<CanvasFx>({ enter: new Set(), pulse: new Set(), newEdges: new Set() });
  const [fxVersion, setFxVersion] = useState(0);
  const [ghosts, setGhosts] = useState<Ghost[]>([]);
  const ghostKey = useRef(0);
  const seen = useRef({
    conversationId: conversation.id,
    nodeIds: new Set(canvasItems.map((n) => n.id)),
    edgeIds: new Set(conversation.links.map((c) => c.id)),
  });
  // Last known box of every node, so a deleted one can leave a ghost behind.
  const boxes = useRef(new Map<string, { x: number; y: number; w: number; h: number; type?: string }>());

  useEffect(() => {
    for (const n of nodes) {
      boxes.current.set(n.id, {
        x: n.position.x,
        y: n.position.y,
        w: n.measured?.width ?? 200,
        h: n.measured?.height ?? 60,
        type: n.type,
      });
    }
  }, [nodes]);

  const flash = useCallback((set: Set<string>, ids: string[], ms: number) => {
    if (ids.length === 0) return;
    ids.forEach((id) => set.add(id));
    setFxVersion((v) => v + 1);
    setTimeout(() => {
      ids.forEach((id) => set.delete(id));
      setFxVersion((v) => v + 1);
    }, ms);
  }, []);

  useEffect(() => {
    const prev = seen.current;
    const nodeIds = new Set(canvasItems.map((n) => n.id));
    const edgeIds = new Set(conversation.links.map((c) => c.id));
    seen.current = { conversationId: conversation.id, nodeIds, edgeIds };
    // Switching conversations is not an edit: no effects, no sounds.
    if (prev.conversationId !== conversation.id) {
      boxes.current.clear();
      return;
    }

    const added = [...nodeIds].filter((id) => !prev.nodeIds.has(id));
    const removed = [...prev.nodeIds].filter((id) => !nodeIds.has(id));
    const newEdges = conversation.links.filter((c) => !prev.edgeIds.has(c.id));
    const removedEdges = [...prev.edgeIds].filter((id) => !edgeIds.has(id));
    if (added.length > BULK_CHANGE || removed.length > BULK_CHANGE) return;

    const animate = !isMotionReduced();
    // Changes a collaborator made play at the collaborators' volume.
    const remote = performance.now() - collaborationManager.lastRemoteChangeAt < 200;
    // A collaborator's edit far from your pointer can sound quieter (setting).
    const soundAt = (pos?: { x: number; y: number }) => ({
      remote,
      gain: remote && pos ? distanceGain(`conv:${conversation.id}`, pos, getZoom()) : 1,
    });
    const nodePos = (id?: string) => canvasItems.find((n) => n.id === id)?.position;
    if (added.length) {
      if (animate) flash(fx.current.enter, added, 400);
      playUiSound("create", soundAt(nodePos(added[0])));
    }
    if (removed.length) {
      if (animate) {
        const fresh: Ghost[] = [];
        for (const id of removed) {
          const box = boxes.current.get(id);
          if (!box) continue;
          fresh.push({
            key: ++ghostKey.current,
            x: box.x,
            y: box.y,
            width: box.w,
            height: box.h,
            color: NODE_COLORS[box.type ?? ""] ?? "#888888",
          });
        }
        if (fresh.length) {
          setGhosts((g) => [...g, ...fresh]);
          const keys = new Set(fresh.map((g) => g.key));
          setTimeout(() => setGhosts((g) => g.filter((x) => !keys.has(x.key))), 480);
        }
      }
      removed.forEach((id) => boxes.current.delete(id));
      const box = boxes.current.get(removed[0]);
      playUiSound("delete", soundAt(box));
    }
    if (newEdges.length && newEdges.length <= BULK_CHANGE) {
      if (animate) {
        flash(fx.current.newEdges, newEdges.map((c) => c.id), 950);
        flash(fx.current.pulse, newEdges.map((c) => c.destEntryId), 700);
      }
      playUiSound("connect", soundAt(nodePos(newEdges[0].destEntryId)));
    } else if (removedEdges.length && !removed.length) {
      // Edges that went away with a deleted node are covered by the delete sound.
      playUiSound("disconnect", soundAt());
    }
  }, [conversation.id, canvasItems, conversation.links, flash, getZoom]);

  // Synchronize when conversation data updates externally
  useEffect(() => {
    setNodes(coreNodesToRF(conversation, project, selectedNodeId, fx.current, remoteSelections));
  }, [conversation, project, selectedNodeId, setNodes, fxVersion, remoteSelections]);

  useEffect(() => {
    setEdges(coreConnectionsToRF(conversation, fx.current, selectedConnectionId));
  }, [conversation, setEdges, fxVersion, selectedConnectionId]);

  // Center the view on a node requested from outside the canvas (e.g. the warning list).
  useEffect(() => {
    if (!focusNodeId || !nodesInitialized) return;
    const frame = requestAnimationFrame(() => {
      const internal = getInternalNode(focusNodeId);
      if (internal) {
        const { x, y } = internal.internals.positionAbsolute;
        const width = internal.measured.width ?? 0;
        const height = internal.measured.height ?? 0;
        const reduced = isMotionReduced();
        setCenter(x + width / 2, y + height / 2, {
          zoom: Math.max(getZoom(), 1),
          duration: reduced ? 0 : 300,
        });
        if (!reduced) {
          flash(fx.current.pulse, [focusNodeId], 700);
        }
      }
      clearFocusNode();
    });
    return () => cancelAnimationFrame(frame);
  }, [focusNodeId, nodesInitialized, getInternalNode, setCenter, getZoom, clearFocusNode, flash]);

  const onNodeDragStop = useCallback(
    (_: unknown, node: Node) => {
      if (node.type === "jump") return;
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
        if (n.type !== "jump") removeNode(n.id);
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

  /** DS4U links never go into START, and notes take no links. */
  const isValidConnection = useCallback(
    (c: RFConnection | Edge) => {
      const dest = conversation.entries.find((e) => e.id === c.target);
      return !!dest && dest.kind !== "start" && c.source !== c.target;
    },
    [conversation.entries]
  );

  // A link dropped on empty canvas creates a linked entry there: same actor,
  // or with Shift the other participant (swappable in Settings).
  const onConnectEnd = useCallback(
    (event: MouseEvent | TouchEvent, state: FinalConnectionState) => {
      if (!editable || state.isValid || state.toNode || !state.fromNode) return;
      if (state.fromHandle?.type !== "source") return;
      const point = "changedTouches" in event ? event.changedTouches[0] : event;
      if (!point) return;
      const target = (event.target as HTMLElement | null) ?? null;
      if (!target?.classList.contains("react-flow__pane")) return;
      const pos = screenToFlowPosition({ x: point.clientX, y: point.clientY });
      const shift = "shiftKey" in event && event.shiftKey;
      addLinkedEntry(state.fromNode.id, placeOnGrid({ x: pos.x - 110, y: pos.y }), dropUsesOtherParticipant(shift));
    },
    [editable, screenToFlowPosition, addLinkedEntry, placeOnGrid]
  );

  const focusNode = useConversationStore((s) => s.focusNode);
  const onNodeClick = useCallback(
    (_: React.MouseEvent, node: Node) => {
      if (node.type === "jump") {
        const data = node.data as CanvasNodeData;
        if (data.targetConversationId && data.link) focusNode(data.targetConversationId, data.link.destEntryId);
        return;
      }
      setSelectedNodeId(node.id);
      setContextMenu(null);
    },
    [setSelectedNodeId, focusNode]
  );

  const onEdgeClick = useCallback(
    (_: React.MouseEvent, edge: Edge) => {
      setSelectedConnectionId(edge.id);
      setContextMenu(null);
    },
    [setSelectedConnectionId]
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
    (type: NewEntryKind) => {
      const centerPos = screenToFlowPosition({
        x: window.innerWidth / 2,
        y: window.innerHeight / 2,
      });
      addNode(type, placeOnGrid(centerPos));
    },
    [addNode, screenToFlowPosition, placeOnGrid]
  );

  const handleAddNodeFromContext = useCallback(
    (type: NewEntryKind) => {
      if (contextMenu) {
        addNode(type, placeOnGrid(contextMenu.flowPos));
      }
    },
    [addNode, contextMenu, placeOnGrid]
  );

  return (
    <div
      className="w-full h-full relative"
      onContextMenu={(e) => e.preventDefault()}
      onPointerMove={trackPointer}
      onPointerLeave={() => reportCursor(workspace, null)}
      onPointerDown={(e) =>
        reportAction(
          workspace,
          screenToFlowPosition({ x: e.clientX, y: e.clientY }),
          e.button === 2 ? "context" : "click"
        )
      }
      onDoubleClickCapture={(e) =>
        reportAction(workspace, screenToFlowPosition({ x: e.clientX, y: e.clientY }), "dblclick")
      }
    >
      {editable ? (
        <NodeToolbar onAddNode={handleAddNodeFromToolbar} />
      ) : (
        <ReadOnlyBadge locked={locked} />
      )}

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
        onConnectEnd={onConnectEnd}
        isValidConnection={isValidConnection}
        nodesDraggable={editable}
        nodesConnectable={editable}
        edgesReconnectable={editable}
        onNodeClick={onNodeClick}
        onEdgeClick={onEdgeClick}
        onPaneClick={onPaneClick}
        onPaneContextMenu={onPaneContextMenu}
        deleteKeyCode={editable ? ["Backspace", "Delete"] : null}
        snapToGrid={snapToGrid}
        snapGrid={[CANVAS_GRID_SIZE, CANVAS_GRID_SIZE]}
        fitView
        proOptions={{ hideAttribution: true }}
        className="bg-fw-canvas"
        connectionLineStyle={{ stroke: "rgb(var(--fw-accent-hover))", strokeWidth: 2 }}
      >
        <ViewportPortal>
          {ghosts.map((g) => (
            <DeleteGhost key={g.key} ghost={g} />
          ))}
          <CanvasPresence workspace={workspace} />
        </ViewportPortal>
        <Background
          variant={BackgroundVariant.Dots}
          gap={CANVAS_GRID_SIZE}
          size={1.2}
          color="rgb(var(--fw-canvas-dot))"
          bgColor="var(--fw-canvas-bg)"
        />
        <Controls className="!bg-fw-panel !border-fw-border !fill-fw-text !shadow-md" />
        <MiniMap
          nodeColor={(n) => NODE_COLORS[n.type ?? ""] ?? "#666666"}
          className="!bg-fw-panel !border-fw-border"
          maskColor="var(--fw-minimap-mask)"
        />
      </ReactFlow>

      <CanvasOffscreenPings workspace={workspace} />

      {contextMenu && (
        <CanvasContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          onAddNode={editable ? handleAddNodeFromContext : undefined}
          onFitView={() => fitView({ duration: isMotionReduced() ? 0 : 300 })}
          onClose={() => setContextMenu(null)}
        />
      )}
    </div>
  );
}

export function DialogueCanvas({ conversation }: DialogueCanvasProps) {
  const editable = useCanEditFile(conversation.id);
  return (
    <ReactFlowProvider>
      <ReadOnlyContext.Provider value={!editable}>
        <CanvasInner conversation={conversation} />
      </ReadOnlyContext.Provider>
    </ReactFlowProvider>
  );
}
