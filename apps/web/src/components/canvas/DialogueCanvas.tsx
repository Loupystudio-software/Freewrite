import React, { useState, useCallback, useMemo, useEffect, useRef } from "react";
import {
  ReactFlow,
  ReactFlowProvider,
  Background,
  Controls,
  ControlButton,
  MiniMap,
  BackgroundVariant,
  useReactFlow,
  useNodesInitialized,
  useNodesState,
  useEdgesState,
  useUpdateNodeInternals,
  experimental_useOnNodesChangeMiddleware as useOnNodesChangeMiddleware,
  type NodeChange,
  type NodeChangeset,
  useViewport,
  ViewportPortal,
  type Node,
  type Edge,
  type Connection as RFConnection,
  type FinalConnectionState,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";

import { isAutoLaidOut, isPlayerEntry, type Conversation, type Frame, type Link, type Project } from "@freewrite/core";
import {
  useConversationStore,
  dropUsesOtherParticipant,
  type NewEntryKind,
} from "../../stores/conversationStore";
import { useProjectStore } from "../../stores/projectStore";
import { nodeTypes } from "./nodes";
import { drawBarToolItem, entryToolItems, snapToolItem } from "./NodeToolbar";
import { ReadOnlyBadge } from "../collaboration/ReadOnlyBadge";
import {
  ReadOnlyContext,
  useCanEditFile,
  useLockedFiles,
  useCanvasLock,
} from "../../features/collaboration/roles";
import { CanvasContextMenu } from "./CanvasContextMenu";
import { LinkDropPopup } from "./LinkDropPopup";
import { useSettingsStore, CANVAS_GRID_SIZE } from "../../stores/settingsStore";
import { GraphFlowContext, dropPosition, useGraphFlow, type GraphFlow } from "../../features/canvas/flow";
import { jumpNodeId, jumpStubs, withoutFollowingStubs } from "../../features/canvas/jumpStubs";
import { playUiSound } from "../../features/audio/uiSounds";
import { gridNudge, snapBoxCenter, snapBoxOffset, type Point } from "../../features/canvas/grid";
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
import { FRAME_MIN } from "./nodes/FrameNode";
import { CanvasLockButton, MinimapIcon } from "./CanvasControlIcons";
import { v4 as uuidv4 } from "uuid";
import { BoardBackdrop } from "../drawing/BoardBackdrop";
import { DrawLayer, type DrawMode, type NewStroke } from "../drawing/DrawLayer";
import { penToolItems } from "../drawing/PenToolbar";
import { useEditorToolbar, type ToolGroup } from "../../features/toolbar/editorToolbar";
import { TempInkLayer } from "../drawing/TempInkLayer";
import { addTempStroke, useDrawInDialogues, useTempPen } from "../../features/drawing/tempInk";
import { getMoodboard, nextZ, useMoodboardStore } from "../../stores/moodboardStore";
import { toast } from "../../stores/feedbackStore";
import { useShallow } from "zustand/react/shallow";
import { useDuplicate } from "../../features/duplicate/duplicate";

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
  frame: "#64748b",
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
  /** Node groups: how many nodes sit inside. */
  memberCount?: number;
}

type Box = { x: number; y: number; w: number; h: number };
/** Size of a node as last measured on the canvas, or a typical entry size. */
type SizeOf = (id: string) => { w: number; h: number };
const DEFAULT_SIZE: SizeOf = () => ({ w: 200, h: 60 });

/** Room above the nodes for a node group's title bar, and around them. */
const FRAME_PAD = { side: 30, top: 50 };

function frameBox(f: Frame): Box {
  return { x: f.position.x, y: f.position.y, w: f.size.width, h: f.size.height };
}

/**
 * Whether a canvas item belongs to a node group: a node when its center is
 * inside the box, a group when it fits entirely inside.
 */
function insideBox(outer: Box, inner: Box, whole: boolean): boolean {
  if (whole) {
    return inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.w <= outer.x + outer.w && inner.y + inner.h <= outer.y + outer.h;
  }
  const cx = inner.x + inner.w / 2;
  const cy = inner.y + inner.h / 2;
  return cx >= outer.x && cy >= outer.y && cx <= outer.x + outer.w && cy <= outer.y + outer.h;
}

/** Ids of the entries, notes, conversation links and smaller node groups inside a node group. */
export function frameMembers(conv: Conversation, frame: Frame, sizeOf: SizeOf = DEFAULT_SIZE, flow: GraphFlow = "down"): string[] {
  const outer = frameBox(frame);
  const ids: string[] = [];
  for (const item of [...conv.entries, ...conv.notes, ...jumpStubs(conv, flow)]) {
    const { w, h } = sizeOf(item.id);
    if (insideBox(outer, { x: item.position.x, y: item.position.y, w, h }, false)) ids.push(item.id);
  }
  for (const other of conv.frames ?? []) {
    if (other.id !== frame.id && insideBox(outer, frameBox(other), true)) ids.push(other.id);
  }
  return ids;
}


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

/** Equal for canvas purposes: same value, or arrays / plain objects with the same members. */
function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => x === b[i]);
  if (!a || !b || typeof a !== "object" || typeof b !== "object" || Array.isArray(a) || Array.isArray(b)) return false;
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  for (const k of ka) {
    const x = (a as Record<string, unknown>)[k];
    const y = (b as Record<string, unknown>)[k];
    if (x === y) continue;
    // One level deeper: positions, the incoming-conversations list.
    if (Array.isArray(x) && Array.isArray(y) && x.length === y.length && x.every((v, i) => v === y[i])) continue;
    if (x && y && typeof x === "object" && typeof y === "object" && !Array.isArray(x) && !Array.isArray(y)) {
      const kx = Object.keys(x);
      if (kx.length === Object.keys(y).length && kx.every((kk) => (x as Record<string, unknown>)[kk] === (y as Record<string, unknown>)[kk])) continue;
    }
    return false;
  }
  return true;
}

/**
 * Rebuilding nodes and edges from the store makes new objects even for the
 * ones that didn't change, and React Flow redraws every node it is given anew.
 * This keeps the previous object (with its measured size) wherever the rebuilt
 * one has the same fields, so an edit redraws only the nodes it touched.
 */
function reuseUnchanged<T extends { id: string }>(prev: T[], next: T[]): T[] {
  const before = new Map(prev.map((item) => [item.id, item]));
  let allSame = prev.length === next.length;
  const out = next.map((item, i) => {
    const old = before.get(item.id);
    if (old && (Object.keys(item) as (keyof T)[]).every((k) => sameValue(old[k], item[k]))) {
      if (prev[i] !== old) allSame = false;
      return old;
    }
    allSame = false;
    return item;
  });
  return allSame ? prev : out;
}

function coreNodesToRF(
  conv: Conversation,
  project: Pick<Project, "actors" | "conversations"> | null,
  selectedNodeId: string | null,
  selectedLinkId: string | null,
  fx?: CanvasFx,
  remote?: RemoteSelections,
  sizeOf: SizeOf = DEFAULT_SIZE,
  flow: GraphFlow = "down"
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

  // Node groups come first and sit below everything, bigger ones below
  // smaller ones so a group drawn inside another stays reachable. The offset
  // keeps them below plain nodes even when selection lifts them by 1000.
  const frames = [...(conv.frames ?? [])].sort((a, b) => b.size.width * b.size.height - a.size.width * a.size.height);
  const nodes: Node[] = frames.map((frame, i) => ({
    id: frame.id,
    type: "frame",
    position: frame.position,
    width: frame.size.width,
    height: frame.size.height,
    zIndex: -2000 + i,
    dragHandle: ".fw-frame-handle",
    data: {
      coreNode: frame,
      memberCount: frameMembers(conv, frame, sizeOf, flow).filter((id) => !(conv.frames ?? []).some((f) => f.id === id)).length,
    } satisfies CanvasNodeData,
    selected: frame.id === selectedNodeId,
    connectable: false,
    className: cls(frame.id),
    style: remoteStyle(remote?.get(frame.id)),
  }));

  nodes.push(...conv.entries.map((entry) => ({
    id: entry.id,
    type: entry.kind === "start" ? "start" : entry.kind === "group" ? "group" : isPlayerEntry(entry, conv, actors) ? "player" : "entry",
    position: entry.position,
    data: { coreNode: entry, incoming: incoming.get(entry.id) } satisfies CanvasNodeData,
    selected: entry.id === selectedNodeId,
    deletable: entry.kind !== "start",
    className: cls(entry.id),
    style: remoteStyle(remote?.get(entry.id)),
  })));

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

  // Links into other conversations end in a stub, beside their source entry until moved.
  for (const { id, link, position } of jumpStubs(conv, flow)) {
    const target = project?.conversations.find((c) => c.id === link.destConversationId);
    const dest = target?.entries.find((e) => e.id === link.destEntryId);
    nodes.push({
      id,
      type: "jump",
      position,
      data: {
        coreNode: null,
        link,
        targetTitle: target?.title,
        targetText: dest ? (dest.kind === "start" ? "From the START" : dest.menuText || dest.dialogueText || dest.description) : undefined,
        targetConversationId: target?.id,
      } satisfies CanvasNodeData,
      // The stub and its line are one link: they are selected together.
      selected: link.id === selectedLinkId,
      connectable: false,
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
      target: external ? jumpNodeId(link.id) : link.destEntryId,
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
  const fileEditable = useCanEditFile(conversation.id);
  // The lock freezes the canvas for everyone; managers and the host toggle it.
  const canvasLock = useCanvasLock(conversation.id);
  const editable = fileEditable && !canvasLock.locked;
  const locked = useLockedFiles().has(conversation.id);
  const { selectedNodeId, setSelectedNodeId, selectedConnectionId, setSelectedConnectionId, addNode, addLinkedEntry, moveNodes, addFrame, removeNode, addConnection, removeConnection, focusNodeId, clearFocusNode } = useConversationStore(
    useShallow((s) => ({ selectedNodeId: s.selectedNodeId, setSelectedNodeId: s.setSelectedNodeId, selectedConnectionId: s.selectedConnectionId, setSelectedConnectionId: s.setSelectedConnectionId, addNode: s.addNode, addLinkedEntry: s.addLinkedEntry, moveNodes: s.moveNodes, addFrame: s.addFrame, removeNode: s.removeNode, addConnection: s.addConnection, removeConnection: s.removeConnection, focusNodeId: s.focusNodeId, clearFocusNode: s.clearFocusNode }))
  );

  const { screenToFlowPosition, fitView, setCenter, getInternalNode, getZoom, getNodes, getNode } = useReactFlow();
  // Only the parts of the project the nodes show: edits to documents, maps or
  // boards don't touch these, so they don't re-render the canvas.
  const actors = useProjectStore((s) => s.project?.actors);
  const conversations = useProjectStore((s) => s.project?.conversations);
  const project = useMemo(
    () => (actors && conversations ? { actors, conversations } : null),
    [actors, conversations]
  );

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
  const toggleSnapToGrid = useSettingsStore((s) => s.toggleSnapToGrid);
  const showMinimap = useSettingsStore((s) => s.showMinimap);
  const flow = useGraphFlow();
  const updateNodeInternals = useUpdateNodeInternals();
  const toggleMinimap = useSettingsStore((s) => s.toggleMinimap);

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

  // A link dropped with Ctrl held, waiting for its target to be picked.
  const [linkDrop, setLinkDrop] = useState<{ x: number; y: number; sourceId: string; flowPos: Point } | null>(null);
  useEffect(() => setLinkDrop(null), [conversation.id, editable]);

  const initialNodes = useMemo(
    () => coreNodesToRF(conversation, project, selectedNodeId, selectedConnectionId, undefined, undefined, DEFAULT_SIZE, flow),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const initialEdges = useMemo(
    () => coreConnectionsToRF(conversation),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  // Entries, notes and node groups are all canvas nodes.
  const canvasItems = useMemo(
    () => [...conversation.entries, ...conversation.notes, ...(conversation.frames ?? [])],
    [conversation.entries, conversation.notes, conversation.frames]
  );

  const [nodes, setNodes, applyNodesChange] = useNodesState(initialNodes);
  // Copies just made with Ctrl+D stay selected together, though the store
  // remembers one node at most, until the selection is changed.
  const copies = useRef<ReadonlySet<string> | null>(null);
  const onNodesChange = useCallback(
    (changes: NodeChangeset) => {
      for (const c of changes) if (c.type === "select") copies.current = null;
      applyNodesChange(changes);
    },
    [applyNodesChange]
  );
  const [edges, setEdges, onEdgesChange] = useEdgesState(initialEdges);

  // --- Grid snapping by node center ----------------------------------------
  // React Flow's own snapping aligns top-left corners, so it stays off and
  // moves are snapped here instead: the grabbed node's center lands on the
  // grid and the rest of the selection shifts by the same amount. Node groups
  // keep their corners on the grid, since their edges are what lines up.
  const dragAnchor = useRef<string | null>(null);
  // Last drawn size of each node. A node rebuilt from the store (selection,
  // remote edits) has no size until it is measured again, which can be in the
  // middle of a move.
  const measuredSizes = useRef(new Map<string, { width: number; height: number }>());
  const dragSnapOffset = useCallback(
    (id: string, pos: Point): Point => {
      if (!snapToGrid) return { x: 0, y: 0 };
      const node = getInternalNode(id) ?? getNode(id);
      const m = node?.measured;
      const size =
        node?.type === "frame"
          ? null
          : m?.width && m?.height
            ? { width: m.width, height: m.height }
            : (measuredSizes.current.get(id) ?? null);
      return snapBoxOffset(pos, size, CANVAS_GRID_SIZE);
    },
    [snapToGrid, getInternalNode, getNode]
  );

  useOnNodesChangeMiddleware(
    useCallback(
      (changes: NodeChange[]) => {
        if (!snapToGrid) return changes;
        const moves = changes.filter(
          (c): c is Extract<NodeChange, { type: "position" }> & { position: Point } =>
            c.type === "position" && !!c.position
        );
        if (!moves.length) return changes;
        const anchor = moves.find((c) => c.id === dragAnchor.current) ?? moves[0];
        let shift: Point;
        if (dragAnchor.current) {
          shift = dragSnapOffset(anchor.id, anchor.position);
        } else {
          // Arrow keys: React Flow nudges by 5px; step whole grid cells instead.
          const from = getNode(anchor.id)?.position;
          if (!from) return changes;
          const target = gridNudge(from, anchor.position, 5, CANVAS_GRID_SIZE);
          const off = dragSnapOffset(anchor.id, target);
          shift = { x: target.x + off.x - anchor.position.x, y: target.y + off.y - anchor.position.y };
        }
        if (!shift.x && !shift.y) return changes;
        return changes.map((c) =>
          c.type === "position" && c.position
            ? { ...c, position: { x: c.position.x + shift.x, y: c.position.y + shift.y } }
            : c
        );
      },
      [snapToGrid, dragSnapOffset, getNode]
    )
  );

  // New nodes only have a size once they are drawn, so they are put on the
  // grid by their center right after that.
  const pendingSnap = useRef(new Set<string>());
  const snapWhenMeasured = useCallback((id: string) => {
    if (id) pendingSnap.current.add(id);
  }, []);
  useEffect(() => {
    if (!pendingSnap.current.size) return;
    const positions: Record<string, Point> = {};
    for (const n of nodes) {
      if (!pendingSnap.current.has(n.id) || !n.measured?.width || !n.measured?.height) continue;
      pendingSnap.current.delete(n.id);
      if (!snapToGrid || n.type === "frame") continue;
      const next = snapBoxCenter(n.position, { width: n.measured.width, height: n.measured.height }, CANVAS_GRID_SIZE);
      if (next.x !== n.position.x || next.y !== n.position.y) positions[n.id] = next;
    }
    if (Object.keys(positions).length) moveNodes(positions);
  }, [nodes, snapToGrid, moveNodes]);

  // Imported conversations are laid out before their nodes have a size; once
  // drawn, the nodes still where the layout put them are centered on the grid.
  const settleAutoLayout = useConversationStore((s) => s.settleAutoLayout);
  useEffect(() => {
    if (!snapToGrid || !editable) return;
    const positions: Record<string, Point> = {};
    const entries = new Map(conversation.entries.map((e) => [e.id, e]));
    for (const n of nodes) {
      const entry = entries.get(n.id);
      if (!entry || !isAutoLaidOut(entry) || !n.measured?.width || !n.measured?.height) continue;
      const next = snapBoxCenter(entry.position, { width: n.measured.width, height: n.measured.height }, CANVAS_GRID_SIZE);
      if (next.x !== entry.position.x || next.y !== entry.position.y) positions[n.id] = next;
    }
    if (Object.keys(positions).length) settleAutoLayout(positions);
  }, [nodes, conversation.entries, snapToGrid, editable, settleAutoLayout]);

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
  const sizeOf = useCallback<SizeOf>((id) => {
    const box = boxes.current.get(id);
    return box ? { w: box.w, h: box.h } : DEFAULT_SIZE(id);
  }, []);

  useEffect(() => {
    for (const n of nodes) {
      if (n.measured?.width && n.measured?.height) {
        measuredSizes.current.set(n.id, { width: n.measured.width, height: n.measured.height });
      }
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

  // Once nodes are measured, recount what each node group holds (once per
  // conversation: re-running on every flip would drop a box selection).
  const measuredFor = useRef<string | null>(null);
  useEffect(() => {
    if (!nodesInitialized || measuredFor.current === conversation.id) return;
    measuredFor.current = conversation.id;
    if ((conversation.frames ?? []).length) setFxVersion((v) => v + 1);
  }, [nodesInitialized, conversation.id, conversation.frames]);

  // Synchronize when conversation data updates externally
  useEffect(() => {
    const next = coreNodesToRF(conversation, project, selectedNodeId, selectedConnectionId, fx.current, remoteSelections, sizeOf, flow);
    if (selectedNodeId || selectedConnectionId) copies.current = null;
    const together = copies.current;
    if (together) for (const n of next) n.selected = together.has(n.id);
    setNodes((prev) => reuseUnchanged(prev, next));
  }, [conversation, project, selectedNodeId, selectedConnectionId, setNodes, fxVersion, remoteSelections, sizeOf, flow]);

  // Handles moved to other sides: React Flow has to measure them again before edges follow.
  const lastFlow = useRef(flow);
  useEffect(() => {
    if (lastFlow.current === flow) return;
    lastFlow.current = flow;
    const frame = requestAnimationFrame(() => updateNodeInternals(getNodes().map((n) => n.id)));
    return () => cancelAnimationFrame(frame);
  }, [flow, updateNodeInternals, getNodes]);

  useEffect(() => {
    const next = coreConnectionsToRF(conversation, fx.current, selectedConnectionId);
    setEdges((prev) => reuseUnchanged(prev, next));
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

  // --- Node groups: dragging one carries the nodes inside it ---------------
  const carried = useRef<{ anchorId: string; anchor: { x: number; y: number }; start: Map<string, { x: number; y: number }> } | null>(
    null
  );

  const onNodeDragStart = useCallback(
    (_: unknown, node: Node, dragged: Node[]) => {
      dragAnchor.current = node.id;
      carried.current = null;
      const frames = (conversation.frames ?? []).filter((f) => dragged.some((d) => d.id === f.id));
      if (!frames.length) return;
      const draggedIds = new Set(dragged.map((d) => d.id));
      const start = new Map<string, { x: number; y: number }>();
      const byId = new Map(getNodes().map((n) => [n.id, n]));
      for (const frame of frames) {
        for (const id of frameMembers(conversation, frame, sizeOf, flow)) {
          const member = byId.get(id);
          if (member && !draggedIds.has(id)) start.set(id, { ...member.position });
        }
      }
      if (start.size) carried.current = { anchorId: node.id, anchor: { ...node.position }, start };
    },
    [conversation, getNodes, sizeOf, flow]
  );

  const onNodeDrag = useCallback(
    (_: unknown, node: Node) => {
      const c = carried.current;
      if (!c || node.id !== c.anchorId) return;
      const off = dragSnapOffset(node.id, node.position);
      const dx = node.position.x + off.x - c.anchor.x;
      const dy = node.position.y + off.y - c.anchor.y;
      setNodes((nds) =>
        nds.map((n) => {
          const from = c.start.get(n.id);
          return from ? { ...n, position: { x: from.x + dx, y: from.y + dy } } : n;
        })
      );
    },
    [setNodes, dragSnapOffset]
  );

  const onNodeDragStop = useCallback(
    (_: unknown, node: Node, dragged: Node[]) => {
      dragAnchor.current = null;
      const positions: Record<string, { x: number; y: number }> = {};
      // The drag reports raw pointer positions; store the snapped ones that
      // were on screen (same shift for the whole selection).
      const off = dragSnapOffset(node.id, node.position);
      const round = (p: { x: number; y: number }) => ({ x: Math.round(p.x + off.x), y: Math.round(p.y + off.y) });
      for (const n of dragged.length ? dragged : [node]) {
        positions[n.id] = round(n.position);
      }
      const c = carried.current;
      if (c) {
        const anchor = dragged.find((n) => n.id === c.anchorId) ?? node;
        const dx = anchor.position.x - c.anchor.x;
        const dy = anchor.position.y - c.anchor.y;
        for (const [id, from] of c.start) positions[id] = round({ x: from.x + dx, y: from.y + dy });
        carried.current = null;
      }
      moveNodes(withoutFollowingStubs(conversation.links, positions));
    },
    [conversation.links, moveNodes, dragSnapOffset]
  );

  // A box selection is dragged by its outline, which React Flow reports apart
  // from node drags; without these the move would not be saved.
  const onSelectionDragStart = useCallback(
    (e: unknown, dragged: Node[]) => dragged.length && onNodeDragStart(e, dragged[0], dragged),
    [onNodeDragStart]
  );
  const onSelectionDrag = useCallback(
    (e: unknown, dragged: Node[]) => dragged.length && onNodeDrag(e, dragged[0]),
    [onNodeDrag]
  );
  const onSelectionDragStop = useCallback(
    (e: unknown, dragged: Node[]) => dragged.length && onNodeDragStop(e, dragged[0], dragged),
    [onNodeDragStop]
  );

  /** Wraps a node group around the selected nodes (Ctrl+G, or the context menu). */
  const groupSelection = useCallback(() => {
    const picked = getNodes().filter((n) => n.selected);
    if (!picked.length) return false;
    const x0 = Math.min(...picked.map((n) => n.position.x));
    const y0 = Math.min(...picked.map((n) => n.position.y));
    const x1 = Math.max(...picked.map((n) => n.position.x + (n.measured?.width ?? n.width ?? 200)));
    const y1 = Math.max(...picked.map((n) => n.position.y + (n.measured?.height ?? n.height ?? 60)));
    addFrame({
      x: x0 - FRAME_PAD.side,
      y: y0 - FRAME_PAD.top,
      width: Math.max(FRAME_MIN.width, x1 - x0 + FRAME_PAD.side * 2),
      height: Math.max(FRAME_MIN.height, y1 - y0 + FRAME_PAD.top + FRAME_PAD.side),
    });
    return true;
  }, [getNodes, addFrame]);

  // Ctrl-drag (Cmd-drag on a Mac) on empty canvas draws a new node group.
  const wrapperRef = useRef<HTMLDivElement>(null);

  // --- Background moodboard and pen (#15, #22) -------------------------------
  const board = useProjectStore((s) => s.project?.moodboards?.find((b) => b.id === conversation.moodboardId));
  const boardEditable = useCanEditFile(board?.id ?? conversation.id);
  // Read-only collaborators get a temporary pen, only on an existing background.
  // The host can turn drawing on dialogues off for the whole room.
  const drawAllowed = useDrawInDialogues();
  const readerPen = useTempPen();
  const tempPen = drawAllowed && readerPen && !fileEditable && !canvasLock.locked && !!board;
  const canDraw = drawAllowed && ((editable && boardEditable) || tempPen);
  const [penMode, setPenMode] = useState<DrawMode | null>(null);
  // The drawing bar sits next to the node toolbar and can be switched off.
  const [penBar, setPenBar] = useState(() => localStorage.getItem("fw_pen_bar") !== "off");
  const togglePenBar = useCallback(() => {
    setPenBar((on) => {
      localStorage.setItem("fw_pen_bar", on ? "off" : "on");
      return !on;
    });
    setPenMode(null);
    playUiSound("click");
  }, []);
  const [boardHidden, setBoardHidden] = useState(false);
  const drawStyle = useMoodboardStore((s) => s.drawStyle);
  const setDrawStyle = useMoodboardStore((s) => s.setDrawStyle);
  const boardStrokes = useMemo(
    () => (board && !boardHidden ? [...board.strokes].sort((a, b) => a.z - b.z) : []),
    [board, boardHidden]
  );
  const choosePen = useCallback((m: DrawMode | null) => {
    setPenMode(m);
    if (m) setBoardHidden(false);
  }, []);
  const commitStroke = useCallback(
    (stroke: NewStroke) => {
      if (tempPen) {
        if (board) addTempStroke(board.id, stroke);
        return;
      }
      const { createMoodboard, put } = useMoodboardStore.getState();
      let id = conversation.moodboardId && getMoodboard(conversation.moodboardId) ? conversation.moodboardId : null;
      if (!id) {
        // First stroke on a conversation without a background: give it one.
        const title = `${conversation.title} board`;
        id = createMoodboard(title, { open: false });
        useConversationStore.getState().updateConversationDetails(conversation.id, { moodboardId: id });
        toast(`Your drawing went on a new moodboard, "${title}", now this conversation's background.`, "info");
      }
      const target = getMoodboard(id);
      if (!target) return;
      put(id, "strokes", [{ id: uuidv4(), ...stroke, z: nextZ(target) }]);
    },
    [conversation.id, conversation.moodboardId, conversation.title, tempPen, board]
  );
  const eraseStrokes = useCallback(
    (ids: string[]) => {
      if (board) useMoodboardStore.getState().remove(board.id, "strokes", ids);
    },
    [board]
  );
  // D pen, Shift+D highlighter, E eraser, Escape puts the pen down.
  useEffect(() => {
    if (!canDraw || !penBar) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName))) return;
      if (!wrapperRef.current?.isConnected) return;
      const k = e.key.toLowerCase();
      const next: DrawMode | null | undefined =
        k === "d" ? (e.shiftKey && !tempPen ? "highlight" : "draw") : k === "e" && !tempPen ? "eraser" : k === "escape" && penMode ? null : undefined;
      if (next === undefined) return;
      e.preventDefault();
      playUiSound("select");
      choosePen(next);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [canDraw, penBar, tempPen, penMode, choosePen]);
  const [draft, setDraft] = useState<{ from: { x: number; y: number }; to: { x: number; y: number } } | null>(null);
  useEffect(() => {
    const el = wrapperRef.current;
    if (!el || !editable) return;
    let drawing: { from: { x: number; y: number }; to: { x: number; y: number } } | null = null;
    let swallowClick = false;
    const onDown = (e: PointerEvent | MouseEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.button !== 0) return;
      const target = e.target as HTMLElement | null;
      if (!target?.classList.contains("react-flow__pane")) return;
      // Keep the canvas from panning or box-selecting.
      e.stopPropagation();
      e.preventDefault();
      if (e.type === "mousedown" || drawing) return;
      const p = screenToFlowPosition({ x: e.clientX, y: e.clientY });
      drawing = { from: p, to: p };
      setDraft(drawing);
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      window.addEventListener("keydown", onKey);
    };
    const onMove = (e: PointerEvent) => {
      if (!drawing) return;
      drawing = { ...drawing, to: screenToFlowPosition({ x: e.clientX, y: e.clientY }) };
      setDraft(drawing);
    };
    const stop = () => {
      drawing = null;
      setDraft(null);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("keydown", onKey);
    };
    const onUp = () => {
      const d = drawing;
      stop();
      if (!d) return;
      swallowClick = true;
      setTimeout(() => (swallowClick = false), 0);
      const a = placeOnGrid({ x: Math.min(d.from.x, d.to.x), y: Math.min(d.from.y, d.to.y) });
      const b = placeOnGrid({ x: Math.max(d.from.x, d.to.x), y: Math.max(d.from.y, d.to.y) });
      // A plain Ctrl-click (or a tiny box) creates nothing.
      if (b.x - a.x < 40 || b.y - a.y < 40) return;
      addFrame({
        x: a.x,
        y: a.y,
        width: Math.max(FRAME_MIN.width, b.x - a.x),
        height: Math.max(FRAME_MIN.height, b.y - a.y),
      });
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") stop();
    };
    // The click that ends a drawing would otherwise deselect the new group.
    const onClick = (e: MouseEvent) => {
      if (swallowClick) {
        e.stopPropagation();
        swallowClick = false;
      }
    };
    el.addEventListener("pointerdown", onDown, true);
    el.addEventListener("mousedown", onDown, true);
    el.addEventListener("click", onClick, true);
    return () => {
      stop();
      el.removeEventListener("pointerdown", onDown, true);
      el.removeEventListener("mousedown", onDown, true);
      el.removeEventListener("click", onClick, true);
    };
  }, [editable, screenToFlowPosition, placeOnGrid, addFrame]);

  // Ctrl+G groups the selected nodes.
  useEffect(() => {
    if (!editable) return;
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== "g" || e.shiftKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName))) return;
      if (!wrapperRef.current?.isConnected) return;
      if (groupSelection()) e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [editable, groupSelection]);

  // Ctrl+D copies the selected nodes, and with a node group what it holds.
  useDuplicate("editor", () => {
    const picked = getNodes().filter((n) => n.selected);
    if (!picked.length) return !!selectedConnectionId;
    if (dragAnchor.current) return true;
    if (!editable) {
      toast("This conversation is locked, so its nodes can't be duplicated.", "warning");
      return true;
    }
    const ids = new Set(picked.map((n) => n.id));
    const frames = (conversation.frames ?? []).filter((f) => ids.has(f.id));
    for (const frame of frames) for (const id of frameMembers(conversation, frame, sizeOf, flow)) ids.add(id);
    // Whole grid cells, so copies stay lined up. A group goes beside the
    // original: overlapping boxes would hold each other's nodes.
    let offset = { x: 2 * CANVAS_GRID_SIZE, y: 2 * CANVAS_GRID_SIZE };
    if (frames.length) {
      const left = Math.min(...frames.map((f) => f.position.x));
      const right = Math.max(...frames.map((f) => f.position.x + f.size.width));
      offset = { x: (Math.ceil((right - left) / CANVAS_GRID_SIZE) + 2) * CANVAS_GRID_SIZE, y: 0 };
    }
    const linkIds = new Set(conversation.links.filter((l) => ids.has(jumpNodeId(l.id))).map((l) => l.id));
    const added = useConversationStore.getState().duplicateNodes(ids, offset, linkIds);
    if (added.length > 1) {
      copies.current = new Set(added);
      setFxVersion((v) => v + 1);
    } else if (!added.length && picked.some((n) => n.type === "start")) {
      toast("A conversation has a single START, so it can't be duplicated.", "info");
    }
    return true;
  });

  const onNodesDelete = useCallback(
    (deletedNodes: Node[]) => {
      for (const n of deletedNodes) {
        // A conversation link goes with its line, in onEdgesDelete.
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
  // or with Shift the other participant (swappable in Settings). With Ctrl
  // (Cmd on a Mac) a form there picks an existing entry or conversation instead.
  const onConnectEnd = useCallback(
    (event: MouseEvent | TouchEvent, state: FinalConnectionState) => {
      if (!editable || state.isValid || state.toNode || !state.fromNode) return;
      if (state.fromHandle?.type !== "source") return;
      const point = "changedTouches" in event ? event.changedTouches[0] : event;
      if (!point) return;
      const target = (event.target as HTMLElement | null) ?? null;
      if (!target?.classList.contains("react-flow__pane")) return;
      const pos = screenToFlowPosition({ x: point.clientX, y: point.clientY });
      if (event.ctrlKey || event.metaKey) {
        setContextMenu(null);
        setLinkDrop({
          x: point.clientX,
          y: point.clientY,
          sourceId: state.fromNode.id,
          // Conversation links are narrower than entries.
          flowPos: placeOnGrid(dropPosition(flow, pos, 140)),
        });
        return;
      }
      const shift = "shiftKey" in event && event.shiftKey;
      snapWhenMeasured(
        addLinkedEntry(state.fromNode.id, placeOnGrid(dropPosition(flow, pos)), dropUsesOtherParticipant(shift))
      );
    },
    [editable, screenToFlowPosition, addLinkedEntry, placeOnGrid, snapWhenMeasured, flow]
  );

  const focusNode = useConversationStore((s) => s.focusNode);
  const onNodeClick = useCallback(
    (_: React.MouseEvent, node: Node) => {
      if (node.type === "jump") {
        setSelectedConnectionId((node.data as CanvasNodeData).link?.id ?? null);
      } else {
        setSelectedNodeId(node.id);
      }
      setContextMenu(null);
    },
    [setSelectedNodeId, setSelectedConnectionId]
  );

  const onNodeDoubleClick = useCallback(
    (_: React.MouseEvent, node: Node) => {
      if (node.type !== "jump") return;
      const { targetConversationId, link } = node.data as CanvasNodeData;
      if (targetConversationId && link) focusNode(targetConversationId, link.destEntryId);
    },
    [focusNode]
  );

  const onEdgeClick = useCallback(
    (_: React.MouseEvent, edge: Edge) => {
      setSelectedConnectionId(edge.id);
      setContextMenu(null);
    },
    [setSelectedConnectionId]
  );

  const onPaneClick = useCallback(() => {
    copies.current = null;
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
      snapWhenMeasured(addNode(type, placeOnGrid(centerPos)));
    },
    [addNode, screenToFlowPosition, placeOnGrid, snapWhenMeasured]
  );

  const handleAddNodeFromContext = useCallback(
    (type: NewEntryKind) => {
      if (contextMenu) {
        snapWhenMeasured(addNode(type, placeOnGrid(contextMenu.flowPos)));
      }
    },
    [addNode, contextMenu, placeOnGrid, snapWhenMeasured]
  );

  // N adds a note, like on a moodboard (#165).
  useEffect(() => {
    if (!editable) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.key.toLowerCase() !== "n") return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName))) return;
      if (!wrapperRef.current?.isConnected) return;
      e.preventDefault();
      handleAddNodeFromToolbar("note");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [editable, handleAddNodeFromToolbar]);

  const linkSource = linkDrop && conversation.entries.find((e) => e.id === linkDrop.sourceId);

  // The shared tool menu (#165): Add, Snap / Draw, then the pen when it's on.
  const toolGroups: ToolGroup[] = [];
  if (editable) {
    toolGroups.push({ id: "add", label: "Add", items: entryToolItems(handleAddNodeFromToolbar) });
    toolGroups.push({
      id: "options",
      items: [
        snapToolItem(snapToGrid, toggleSnapToGrid),
        ...(drawAllowed || board ? [drawBarToolItem(penBar, togglePenBar)] : []),
      ],
    });
  }
  if (penBar && (canDraw || board)) {
    toolGroups.push({
      id: "draw",
      items: penToolItems({
        tempPen,
        mode: canDraw ? penMode : null,
        onMode: choosePen,
        style: drawStyle,
        onStyle: setDrawStyle,
        boardTitle: board?.title ?? null,
        hidden: boardHidden,
        onToggleHidden: () => {
          setBoardHidden((h) => !h);
          setPenMode(null);
        },
        canDraw,
      }),
    });
  }
  useEditorToolbar(toolGroups, { top: editable ? 12 : 44 });

  return (
    <div
      ref={wrapperRef}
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
      {!fileEditable && <ReadOnlyBadge locked={locked} />}
      <GraphFlowContext.Provider value={flow}>
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onNodeDragStart={onNodeDragStart}
        onNodeDrag={onNodeDrag}
        onNodeDragStop={onNodeDragStop}
        onSelectionDragStart={onSelectionDragStart}
        onSelectionDrag={onSelectionDrag}
        onSelectionDragStop={onSelectionDragStop}
        onNodesDelete={onNodesDelete}
        onEdgesDelete={onEdgesDelete}
        onConnect={onConnect}
        onConnectEnd={onConnectEnd}
        isValidConnection={isValidConnection}
        nodesDraggable={editable}
        nodesConnectable={editable}
        edgesReconnectable={editable}
        onNodeClick={onNodeClick}
        onNodeDoubleClick={onNodeDoubleClick}
        onEdgeClick={onEdgeClick}
        onPaneClick={onPaneClick}
        onPaneContextMenu={onPaneContextMenu}
        deleteKeyCode={editable ? ["Backspace", "Delete"] : null}
        fitView
        proOptions={{ hideAttribution: true }}
        className="bg-fw-canvas"
        connectionLineStyle={{ stroke: "rgb(var(--fw-accent-hover))", strokeWidth: 2 }}
      >
        {board && !boardHidden && <BoardBackdrop board={board} dimmed={!penMode} />}
        {board && !boardHidden && <TempInkLayer boardId={board.id} zIndex={1} />}
        <DrawLayer
          target={wrapperRef}
          mode={canDraw ? penMode : null}
          style={drawStyle}
          strokes={boardStrokes}
          onCommit={commitStroke}
          onErase={eraseStrokes}
          hoverDelete={canDraw && !tempPen && !!board && !boardHidden}
        />
        <ViewportPortal>
          {ghosts.map((g) => (
            <DeleteGhost key={g.key} ghost={g} />
          ))}
          {draft && (
            <div
              className="fw-frame-draft"
              style={{
                left: Math.min(draft.from.x, draft.to.x),
                top: Math.min(draft.from.y, draft.to.y),
                width: Math.abs(draft.to.x - draft.from.x),
                height: Math.abs(draft.to.y - draft.from.y),
              }}
            />
          )}
          <CanvasPresence workspace={workspace} />
        </ViewportPortal>
        <Background
          variant={BackgroundVariant.Dots}
          gap={CANVAS_GRID_SIZE}
          size={1.2}
          color="rgb(var(--fw-canvas-dot))"
          bgColor="var(--fw-canvas-bg)"
        />
        <Controls className="fw-canvas-controls !bg-fw-panel !border-fw-border !fill-fw-text !shadow-md" showInteractive={false}>
          {/* Placed between zoom out and fit view by CSS order (index.css). */}
          <ControlButton
            onClick={toggleMinimap}
            className="fw-minimap-toggle"
            title={showMinimap ? "Hide minimap" : "Show minimap"}
            aria-label={showMinimap ? "Hide minimap" : "Show minimap"}
            aria-pressed={showMinimap}
          >
            <MinimapIcon hidden={!showMinimap} />
          </ControlButton>
          <CanvasLockButton lock={canvasLock} what="conversation" />
        </Controls>
        {showMinimap && (
          <MiniMap
            nodeColor={(n) => (n.type === "frame" ? "rgba(100, 116, 139, 0.25)" : NODE_COLORS[n.type ?? ""] ?? "#666666")}
            className="!bg-fw-panel !border-fw-border"
            maskColor="var(--fw-minimap-mask)"
          />
        )}
      </ReactFlow>
      </GraphFlowContext.Provider>

      <CanvasOffscreenPings workspace={workspace} />

      {linkDrop && linkSource && (
        <LinkDropPopup
          key={`${linkDrop.x},${linkDrop.y}`}
          x={linkDrop.x}
          y={linkDrop.y}
          source={linkSource}
          conversation={conversation}
          position={linkDrop.flowPos}
          onClose={(linkId) => {
            setLinkDrop(null);
            if (linkId) snapWhenMeasured(jumpNodeId(linkId));
          }}
        />
      )}

      {contextMenu && (
        <CanvasContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          onAddNode={editable ? handleAddNodeFromContext : undefined}
          onGroupSelection={
            editable && nodes.some((n) => n.selected) ? () => groupSelection() : undefined
          }
          onFitView={() => fitView({ duration: isMotionReduced() ? 0 : 300 })}
          onClose={() => setContextMenu(null)}
        />
      )}
    </div>
  );
}

export function DialogueCanvas({ conversation }: DialogueCanvasProps) {
  const canEdit = useCanEditFile(conversation.id);
  const { locked } = useCanvasLock(conversation.id);
  const editable = canEdit && !locked;
  return (
    <ReactFlowProvider>
      <ReadOnlyContext.Provider value={!editable}>
        <CanvasInner conversation={conversation} />
      </ReadOnlyContext.Provider>
    </ReactFlowProvider>
  );
}
