import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ReactFlow,
  ReactFlowProvider,
  Background,
  BackgroundVariant,
  Controls,
  ControlButton,
  ConnectionMode,
  MiniMap,
  ViewportPortal,
  useNodesInitialized,
  useReactFlow,
  useViewport,
  type Connection,
  type Edge,
  type EdgeChangeset,
  type Node,
  type NodeChangeset,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { v4 as uuidv4 } from "uuid";
import { duplicateMoodboardParts, moodboardColor, type Moodboard, type MoodboardFrame, type MoodboardItem, type MoodboardItemType, type MoodboardLink, type MoodboardStroke, type Project } from "@freewrite/core";
import {
  Film,
  Globe,
  Hand,
  Image as ImageIcon,
  MousePointer2,
  Spline,
  StickyNote,
  Upload,
  X,
} from "lucide-react";
import { isMotionReduced } from "../../features/motion/motion";
import { useMoodboardStore, nextZ, projectBoardOps, type MoodboardTool } from "../../stores/moodboardStore";
import { ReadOnlyContext, useCanEditFile, useCanvasLock, useLockedFiles } from "../../features/collaboration/roles";
import { ReadOnlyBadge } from "../collaboration/ReadOnlyBadge";
import { BoardContext, BoardProjectContext, moodboardNodeTypes, type BoardContextValue } from "./MoodboardNodes";
import { LinkStylePopover, moodboardEdgeTypes } from "./MoodboardLinkEdge";
import type { BoardOps } from "../../features/drawing/boardParts";
import { EditorToolbar } from "../toolbar/EditorToolbar";
import { DrawLayer, type NewStroke } from "../drawing/DrawLayer";
import { strokeBox } from "../drawing/StrokeSvg";
import { ColorSwatches, SizePicker } from "../drawing/StylePanel";
import { boardFrameMembers, fitSize, groupBoxAround, itemDisplaySize, mediaKind, translatePoints, videoSize } from "../../features/drawing/drawing";
import { imageFileToData, imageUrlSize, MAX_VIDEO_BYTES, videoFileToData, videoUrlSize } from "../../features/drawing/mediaFiles";
import { playUiSound } from "../../features/audio/uiSounds";
import { toast } from "../../stores/feedbackStore";
import { reportAction, reportCursor, useCollaboratorsIn, useRemoteRipples } from "../../features/presence/presence";
import { RemoteCursors } from "../presence/RemoteCursors";
import { CANVAS_GRID_SIZE, useSettingsStore } from "../../stores/settingsStore";
import { FRAME_COLORS, FRAME_MIN, FrameHostContext, FrameNodeComponent, frameRgb, type FrameHost } from "../canvas/nodes/FrameNode";
import { CanvasLockButton, MinimapIcon } from "../canvas/CanvasControlIcons";
import { addTempStroke, useTempPen } from "../../features/drawing/tempInk";
import { TempInkLayer } from "../drawing/TempInkLayer";
import { giphyMediaUrl } from "../../features/richtext/markdownInline";
import { normalizeWebsiteUrl } from "../../features/embeds/websiteEmbed";
import { useShallow } from "zustand/react/shallow";
import { useDuplicate } from "../../features/duplicate/duplicate";
import { useEditorToolbar, type ToolGroup, type ToolItem, type ToolTone } from "../../features/toolbar/editorToolbar";
import { PEN_TOOLS } from "../drawing/PenToolbar";

const NODE_TYPE: Record<MoodboardItemType, string> = { note: "mbNote", image: "mbImage", video: "mbVideo", website: "mbWebsite" };
/** A new website node: a laptop-ish page (#163). */
const WEBSITE_SIZE = { width: 640, height: 420 };
const nodeTypes = { ...moodboardNodeTypes, frame: FrameNodeComponent };
const NOTE_SIZE = { width: 200, height: 160 };
const MEDIA_SIDE = 360;
const FIT = { padding: 0.3, maxZoom: 1 };
/** In pixels: clear of the tool menu at the top, and of captions at the bottom. */
const COMPACT_FIT = { padding: { top: 44, right: 16, bottom: 24, left: 16 }, maxZoom: 1 };

/** Moodboard tools in the shared tool menu (#165), ids shared with other editors where the tool is the same. */
interface ToolDef {
  tool: MoodboardTool;
  id: string;
  label: string;
  key: string;
  icon: React.ReactNode;
  tone?: ToolTone;
}

const POINTER_TOOLS: ToolDef[] = [
  { tool: "select", id: "select", label: "Select", key: "V", icon: <MousePointer2 size={14} /> },
  { tool: "hand", id: "hand", label: "Hand", key: "H", icon: <Hand size={14} /> },
  { tool: "link", id: "link", label: "Link items", key: "A", icon: <Spline size={14} /> },
];

const ADD_TOOLS: ToolDef[] = [
  { tool: "note", id: "add-note", label: "Note", key: "N", icon: <StickyNote size={12} />, tone: "yellow" },
  { tool: "image", id: "add-picture", label: "Picture", key: "I", icon: <ImageIcon size={12} />, tone: "sky" },
  { tool: "video", id: "add-video", label: "Video", key: "M", icon: <Film size={12} />, tone: "rose" },
  { tool: "website", id: "add-website", label: "Website", key: "W", icon: <Globe size={12} />, tone: "teal" },
];

function typingInField(target: EventTarget | null): boolean {
  const t = target as HTMLElement | null;
  return !!t && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName));
}

function strokeNode(stroke: MoodboardStroke, selected: boolean, editable: boolean): Node {
  const box = strokeBox(stroke);
  return {
    id: stroke.id,
    type: "mbStroke",
    position: { x: box.x, y: box.y },
    width: box.width,
    height: box.height,
    zIndex: stroke.z,
    selected,
    draggable: editable,
    connectable: false,
    className: "fw-stroke-node",
    data: { stroke },
  };
}

function itemNode(item: MoodboardItem, selected: boolean, editable: boolean, entering: boolean): Node {
  const size = itemDisplaySize(item.type, item.size);
  return {
    id: item.id,
    type: NODE_TYPE[item.type],
    position: item.position,
    width: size.width,
    height: size.height,
    zIndex: item.z,
    selected,
    draggable: editable,
    className: entering ? "fw-node-enter" : undefined,
    data: { item },
  };
}

/**
 * Group boxes, behind everything: bigger ones below smaller ones so a group
 * drawn inside another stays reachable. Selection lifts a node by 1000, so
 * the offset keeps them below items even then.
 */
function frameNodes(board: Moodboard, sel: Set<string>): Node[] {
  const frames = [...(board.frames ?? [])].sort((a, b) => b.size.width * b.size.height - a.size.width * a.size.height);
  return frames.map((frame, i) => {
    const m = boardFrameMembers(board, frame);
    return {
      id: frame.id,
      type: "frame",
      position: frame.position,
      width: frame.size.width,
      height: frame.size.height,
      zIndex: -1_000_000 + i,
      dragHandle: ".fw-frame-handle",
      selected: sel.has(frame.id),
      connectable: false,
      data: { coreNode: frame, memberCount: m.items.length + m.strokes.length },
    };
  });
}

interface InnerProps {
  board: Moodboard;
  /** Where edits go. Must keep its identity between renders. */
  ops: BoardOps;
  /**
   * The small board of the welcome screen's quick notes (#180): it isn't part
   * of the open project or a session, brings its own tool menu, and only takes
   * keys and pastes while the pointer or the focus is on it.
   */
  compact?: boolean;
}

/** Apart from Inner, since the quick notes board has no project to copy in. */
function DuplicateKey({ run }: { run: () => boolean }) {
  useDuplicate("editor", run);
  return null;
}

function Inner({ board, ops, compact = false }: InnerProps) {
  const roleCanEdit = useCanEditFile(board.id);
  const canEditFile = compact || roleCanEdit;
  // The lock freezes the board for everyone; managers and the host toggle it.
  const canvasLock = useCanvasLock(board.id);
  const viewLocked = !compact && canvasLock.locked;
  const editable = canEditFile && !viewLocked;
  const locked = useLockedFiles().has(board.id);
  const { getBoard, put, patch, remove } = ops;
  const { tool, setTool, drawStyle, setDrawStyle, updateMoodboard } = useMoodboardStore(
    useShallow((s) => ({ tool: s.tool, setTool: s.setTool, drawStyle: s.drawStyle, setDrawStyle: s.setDrawStyle, updateMoodboard: s.updateMoodboard }))
  );
  const showMinimap = useSettingsStore((s) => s.showMinimap);
  const toggleMinimap = useSettingsStore((s) => s.toggleMinimap);
  // Read-only collaborators keep a temporary pen (fades, never saved).
  const tempPen = useTempPen() && !canEditFile && !viewLocked;
  const activeTool: MoodboardTool = editable
    ? tool
    : tool === "hand" || (tempPen && tool === "draw")
    ? tool
    : "select";
  const { screenToFlowPosition, fitView, setCenter, getZoom } = useReactFlow();
  const nodesInitialized = useNodesInitialized();
  const wrapperRef = useRef<HTMLDivElement>(null);
  const workspace = `mood:${board.id}`;
  const [editRequest, setEditRequest] = useState<string | null>(null);
  const [videoAt, setVideoAt] = useState<{ x: number; y: number } | null>(null);
  const [websiteAt, setWebsiteAt] = useState<{ x: number; y: number } | null>(null);
  const hovered = useRef(false);
  /** Whether window-wide keys and pastes are meant for this board. */
  const hasAttention = useCallback(() => {
    const el = wrapperRef.current;
    if (!el?.isConnected) return false;
    return !compact || hovered.current || el.contains(document.activeElement);
  }, [compact]);
  const imageInput = useRef<HTMLInputElement>(null);
  const imageAt = useRef<{ x: number; y: number } | null>(null);
  const entering = useRef<Set<string>>(new Set());

  // --- Nodes and edges, rebuilt from the board, keeping local selection -----
  const [nodes, setNodes] = useState<Node[]>([]);
  const [edges, setEdges] = useState<Edge[]>([]);
  const selectedRef = useRef<Set<string>>(new Set());
  const dragging = useRef(false);

  useEffect(() => {
    if (dragging.current) return;
    const sel = selectedRef.current;
    // Kinds from a newer Freewrite (synced live, so never schema-checked) are skipped.
    const items = board.items.filter((i) => NODE_TYPE[i.type]).sort((a, b) => a.z - b.z);
    setNodes([
      ...frameNodes(board, sel),
      ...items.map((i) => itemNode(i, sel.has(i.id), editable, entering.current.has(i.id))),
      ...board.strokes.map((s) => strokeNode(s, sel.has(s.id), editable)),
    ]);
    entering.current.clear();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [board.items, board.strokes, board.frames, editable]);

  useEffect(() => {
    const sel = selectedRef.current;
    setEdges(
      board.links.map((l) => ({
        id: l.id,
        source: l.sourceId,
        target: l.targetId,
        type: "mbLink",
        selected: sel.has(l.id),
        zIndex: 100000,
        data: { link: l },
      }))
    );
  }, [board.links]);

  // Select and center on an item asked for from outside the board (search).
  const focusItemId = useMoodboardStore((s) => (compact ? null : s.focusItemId));
  useEffect(() => {
    if (!focusItemId || !nodesInitialized) return;
    const frame = requestAnimationFrame(() => {
      const box = board.items.find((i) => i.id === focusItemId) ?? board.frames.find((f) => f.id === focusItemId);
      if (box) {
        selectedRef.current = new Set([box.id]);
        setNodes((ns) => ns.map((n) => (!!n.selected === (n.id === box.id) ? n : { ...n, selected: n.id === box.id })));
        setEdges((es) => es.map((e) => (e.selected ? { ...e, selected: false } : e)));
        void setCenter(box.position.x + box.size.width / 2, box.position.y + box.size.height / 2, {
          zoom: Math.max(getZoom(), 0.8),
          duration: isMotionReduced() ? 0 : 300,
        });
      }
      useMoodboardStore.getState().clearFocusItem();
    });
    return () => cancelAnimationFrame(frame);
  }, [focusItemId, nodesInitialized, board.items, board.frames, setCenter, getZoom]);

  const onNodesChange = useCallback((changes: NodeChangeset) => {
    for (const c of changes) {
      if (c.type === "select") {
        if (c.selected) selectedRef.current.add(c.id);
        else selectedRef.current.delete(c.id);
      }
    }
    setNodes((ns) => changes.applyTo(ns));
  }, []);

  const onEdgesChange = useCallback((changes: EdgeChangeset) => {
    for (const c of changes) {
      if (c.type === "select") {
        if (c.selected) selectedRef.current.add(c.id);
        else selectedRef.current.delete(c.id);
      }
    }
    setEdges((es) => changes.applyTo(es));
  }, []);

  // --- Dragging: a group box carries what sits inside it ----------------------
  const carried = useRef<{ anchorId: string; anchor: { x: number; y: number }; start: Map<string, { x: number; y: number }> } | null>(
    null
  );

  const onNodeDragStart = useCallback(
    (_e: unknown, node: Node, dragged: Node[]) => {
      dragging.current = true;
      carried.current = null;
      playUiSound("drag");
      const current = getBoard(board.id) ?? board;
      const frames = (current.frames ?? []).filter((f) => dragged.some((d) => d.id === f.id));
      if (!frames.length) return;
      const draggedIds = new Set(dragged.map((d) => d.id));
      const byId = new Map(nodes.map((n) => [n.id, n]));
      const start = new Map<string, { x: number; y: number }>();
      for (const frame of frames) {
        const m = boardFrameMembers(current, frame);
        for (const id of [...m.items, ...m.strokes, ...m.frames]) {
          const member = byId.get(id);
          if (member && !draggedIds.has(id)) start.set(id, { ...member.position });
        }
      }
      if (start.size) carried.current = { anchorId: node.id, anchor: { ...node.position }, start };
    },
    [board, getBoard, nodes]
  );

  const onNodeDrag = useCallback((_e: unknown, node: Node) => {
    const c = carried.current;
    if (!c || node.id !== c.anchorId) return;
    const dx = node.position.x - c.anchor.x;
    const dy = node.position.y - c.anchor.y;
    setNodes((nds) =>
      nds.map((n) => {
        const from = c.start.get(n.id);
        return from ? { ...n, position: { x: from.x + dx, y: from.y + dy } } : n;
      })
    );
  }, []);

  const onNodeDragStop = useCallback(
    (_e: unknown, node: Node, dragged: Node[]) => {
      dragging.current = false;
      const moved = new Map<string, { x: number; y: number }>();
      for (const n of dragged.length ? dragged : [node]) moved.set(n.id, n.position);
      const c = carried.current;
      carried.current = null;
      if (c) {
        const anchor = dragged.find((n) => n.id === c.anchorId) ?? node;
        const dx = anchor.position.x - c.anchor.x;
        const dy = anchor.position.y - c.anchor.y;
        for (const [id, from] of c.start) moved.set(id, { x: from.x + dx, y: from.y + dy });
      }
      const current = getBoard(board.id) ?? board;
      const itemPatches: Record<string, Partial<MoodboardItem>> = {};
      const strokePatches: Record<string, Partial<MoodboardStroke>> = {};
      const framePatches: Record<string, Partial<MoodboardFrame>> = {};
      for (const [id, p] of moved) {
        const rounded = { x: Math.round(p.x), y: Math.round(p.y) };
        const s = current.strokes.find((x) => x.id === id);
        if (s) {
          const box = strokeBox(s);
          const dx = p.x - box.x;
          const dy = p.y - box.y;
          if (dx || dy) strokePatches[id] = { points: translatePoints(s.points, dx, dy) };
        } else if ((current.frames ?? []).some((f) => f.id === id)) {
          framePatches[id] = { position: rounded };
        } else {
          itemPatches[id] = { position: rounded };
        }
      }
      patch(board.id, "items", itemPatches);
      patch(board.id, "strokes", strokePatches);
      patch(board.id, "frames", framePatches);
      playUiSound("drop");
    },
    [board, getBoard, patch]
  );

  const onNodesDelete = useCallback(
    (deleted: Node[]) => {
      const strokes = deleted.filter((n) => n.type === "mbStroke").map((n) => n.id);
      // Removing a group box leaves what was inside it.
      const frames = deleted.filter((n) => n.type === "frame").map((n) => n.id);
      const items = deleted.filter((n) => n.type !== "mbStroke" && n.type !== "frame").map((n) => n.id);
      remove(board.id, "strokes", strokes);
      remove(board.id, "frames", frames);
      remove(board.id, "items", items);
      for (const n of deleted) selectedRef.current.delete(n.id);
      playUiSound("delete");
    },
    [board.id, remove]
  );

  const onEdgesDelete = useCallback(
    (deleted: Edge[]) => {
      remove(board.id, "links", deleted.map((e) => e.id));
      playUiSound("delete");
    },
    [board.id, remove]
  );

  // --- Creating things --------------------------------------------------------
  const addItem = useCallback(
    (type: MoodboardItemType, at: { x: number; y: number }, opts: Partial<MoodboardItem> = {}) => {
      const current = getBoard(board.id) ?? board;
      const size = opts.size ?? NOTE_SIZE;
      const item: MoodboardItem = {
        id: uuidv4(),
        type,
        // `at` is where the pointer was: center the item on it.
        position: { x: Math.round(at.x - size.width / 2), y: Math.round(at.y - size.height / 2) },
        size,
        text: "",
        url: "",
        color: type === "note" ? "yellow" : null,
        z: nextZ(current),
        ...opts,
      };
      entering.current.add(item.id);
      selectedRef.current = new Set([item.id]);
      put(board.id, "items", [item]);
      playUiSound("create");
      return item.id;
    },
    [board, getBoard, put]
  );

  const viewCenter = useCallback(() => {
    const r = wrapperRef.current?.getBoundingClientRect();
    if (!r) return { x: 0, y: 0 };
    return screenToFlowPosition({ x: r.left + r.width / 2, y: r.top + r.height / 2 });
  }, [screenToFlowPosition]);

  const addNote = useCallback(
    (at: { x: number; y: number }, text = "") => {
      const id = addItem("note", at, { text });
      if (!text) setEditRequest(id);
    },
    [addItem]
  );

  const addImageFile = useCallback(
    async (file: File, at: { x: number; y: number }) => {
      try {
        const { url, width, height } = await imageFileToData(file);
        addItem("image", at, { url, size: fitSize(width, height, MEDIA_SIDE), text: "" });
      } catch (err) {
        toast(err instanceof Error ? err.message : "Couldn't add that picture.", "error");
      }
    },
    [addItem]
  );

  const addVideoFile = useCallback(
    async (file: File, at: { x: number; y: number }) => {
      const url = await videoFileToData(file);
      if (!url) {
        toast(
          `That video is over ${Math.round(MAX_VIDEO_BYTES / 1024 / 1024)} MB. Paste a link to it instead (YouTube or a direct video URL).`,
          "warning"
        );
        return;
      }
      const natural = await videoUrlSize(url);
      addItem("video", at, { url, size: videoSize(natural?.width, natural?.height) });
    },
    [addItem]
  );

  const addUrl = useCallback(
    async (link: string, at: { x: number; y: number }, pages = true): Promise<boolean> => {
      // A Giphy page link becomes the GIF itself.
      const url = giphyMediaUrl(link.trim()) ?? link;
      const kind = mediaKind(url);
      if (kind === "image") {
        const { width, height } = await imageUrlSize(url);
        addItem("image", at, { url, size: fitSize(width, height, MEDIA_SIDE) });
        return true;
      }
      if (kind === "youtube") {
        addItem("video", at, { url, size: videoSize() });
        return true;
      }
      if (kind === "video") {
        const natural = await videoUrlSize(url);
        addItem("video", at, { url, size: videoSize(natural?.width, natural?.height) });
        return true;
      }
      // Any other web address becomes a live page (#163). Only full http(s)
      // links: a pasted "example.com" in a sentence stays a note.
      if (pages && /^https?:\/\/\S+$/i.test(link.trim())) {
        const page = normalizeWebsiteUrl(link);
        if (page) {
          addItem("website", at, { url: page, size: WEBSITE_SIZE });
          return true;
        }
      }
      return false;
    },
    [addItem]
  );

  const addFiles = useCallback(
    (files: File[], at: { x: number; y: number }) => {
      files.forEach((f, i) => {
        const p = { x: at.x + i * 24, y: at.y + i * 24 };
        if (f.type.startsWith("image/")) void addImageFile(f, p);
        else if (f.type.startsWith("video/")) void addVideoFile(f, p);
      });
    },
    [addImageFile, addVideoFile]
  );

  const addWebsite = useCallback(
    (raw: string, at: { x: number; y: number }): boolean => {
      const url = normalizeWebsiteUrl(raw);
      if (!url) return false;
      addItem("website", at, { url, size: WEBSITE_SIZE });
      return true;
    },
    [addItem]
  );

  const onConnect = useCallback(
    (c: Connection) => {
      if (!c.source || !c.target || c.source === c.target) return;
      const link: MoodboardLink = {
        id: uuidv4(),
        sourceId: c.source,
        targetId: c.target,
        label: "",
        color: "grey",
        style: "solid",
        arrow: "end",
        width: 2.5,
      };
      // Select the new link, so its style panel opens right away (as in tldraw).
      selectedRef.current = new Set([link.id]);
      setNodes((ns) => ns.map((n) => (n.selected ? { ...n, selected: false } : n)));
      put(board.id, "links", [link]);
      playUiSound("connect");
      setTool("select");
    },
    [board.id, put, setTool]
  );

  // --- Drawing ----------------------------------------------------------------
  const commitStroke = useCallback(
    (s: NewStroke) => {
      const current = getBoard(board.id) ?? board;
      put(board.id, "strokes", [{ id: uuidv4(), ...s, z: nextZ(current) }]);
    },
    [board, getBoard, put]
  );
  const eraseStrokes = useCallback((ids: string[]) => remove(board.id, "strokes", ids), [board.id, remove]);
  const sortedStrokes = useMemo(() => [...board.strokes].sort((a, b) => a.z - b.z), [board.strokes]);
  const drawMode = activeTool === "draw" || activeTool === "highlight" || activeTool === "eraser" ? activeTool : null;
  const commitTemp = useCallback((s: NewStroke) => addTempStroke(board.id, s), [board.id]);

  // --- Group boxes (#113): Ctrl-drag on empty board, Ctrl+G around the selection
  const addFrame = useCallback(
    (box: { x: number; y: number; width: number; height: number }) => {
      const frame: MoodboardFrame = {
        id: uuidv4(),
        title: "Group",
        color: null,
        position: { x: Math.round(box.x), y: Math.round(box.y) },
        size: { width: Math.round(box.width), height: Math.round(box.height) },
      };
      selectedRef.current = new Set([frame.id]);
      setNodes((ns) => ns.map((n) => (n.selected ? { ...n, selected: false } : n)));
      put(board.id, "frames", [frame]);
      playUiSound("create");
    },
    [board.id, put]
  );

  const groupSelection = useCallback(() => {
    const picked = nodes.filter((n) => n.selected);
    const box = groupBoxAround(
      picked.map((n) => ({
        x: n.position.x,
        y: n.position.y,
        width: n.measured?.width ?? n.width ?? 0,
        height: n.measured?.height ?? n.height ?? 0,
      })),
      undefined,
      FRAME_MIN
    );
    if (!box) return false;
    addFrame(box);
    return true;
  }, [nodes, addFrame]);

  const [frameDraft, setFrameDraft] = useState<{ from: { x: number; y: number }; to: { x: number; y: number } } | null>(null);
  const canGroup = editable && (activeTool === "select" || activeTool === "hand");
  useEffect(() => {
    const el = wrapperRef.current;
    if (!el || !canGroup) return;
    let drawing: { from: { x: number; y: number }; to: { x: number; y: number } } | null = null;
    let swallowClick = false;
    const onDown = (e: PointerEvent | MouseEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.button !== 0) return;
      const target = e.target as HTMLElement | null;
      if (!target?.classList.contains("react-flow__pane")) return;
      // Keep the board from panning or box-selecting.
      e.stopPropagation();
      e.preventDefault();
      if (e.type === "mousedown" || drawing) return;
      const p = screenToFlowPosition({ x: e.clientX, y: e.clientY });
      drawing = { from: p, to: p };
      setFrameDraft(drawing);
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      window.addEventListener("keydown", onKey);
    };
    const onMove = (e: PointerEvent) => {
      if (!drawing) return;
      drawing = { ...drawing, to: screenToFlowPosition({ x: e.clientX, y: e.clientY }) };
      setFrameDraft(drawing);
    };
    const stop = () => {
      drawing = null;
      setFrameDraft(null);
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
      const x = Math.min(d.from.x, d.to.x);
      const y = Math.min(d.from.y, d.to.y);
      const w = Math.abs(d.to.x - d.from.x);
      const h = Math.abs(d.to.y - d.from.y);
      // A plain Ctrl-click (or a tiny box) creates nothing.
      if (w < 40 || h < 40) return;
      addFrame({ x, y, width: Math.max(FRAME_MIN.width, w), height: Math.max(FRAME_MIN.height, h) });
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
  }, [canGroup, screenToFlowPosition, addFrame]);

  // Ctrl+G groups the selection.
  useEffect(() => {
    if (!editable) return;
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== "g" || e.shiftKey || e.altKey) return;
      if (typingInField(e.target) || !hasAttention()) return;
      if (groupSelection()) e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [editable, groupSelection, hasAttention]);

  // Ctrl+D copies the selection, and with a group box what it holds.
  const duplicateSelection = useCallback(() => {
    const current = getBoard(board.id) ?? board;
    const ids = new Set(nodes.filter((n) => n.selected).map((n) => n.id));
    if (!ids.size) return edges.some((e) => e.selected);
    if (dragging.current) return true;
    if (!editable) {
      toast("This moodboard is locked, so its items can't be duplicated.", "warning");
      return true;
    }
    const frames = (current.frames ?? []).filter((f) => ids.has(f.id));
    for (const frame of frames) {
      const m = boardFrameMembers(current, frame);
      for (const id of [...m.items, ...m.strokes, ...m.frames]) ids.add(id);
    }
    // A group goes beside the original: overlapping boxes would hold each other's items.
    const offset = frames.length
      ? {
          x: Math.max(...frames.map((f) => f.position.x + f.size.width)) - Math.min(...frames.map((f) => f.position.x)) + 40,
          y: 0,
        }
      : { x: 40, y: 40 };
    const parts = duplicateMoodboardParts(current, ids, offset);
    const added = [...parts.items, ...parts.strokes, ...parts.frames].map((x) => x.id);
    parts.items.forEach((i) => entering.current.add(i.id));
    selectedRef.current = new Set(added);
    // An empty write would still count as an edit.
    if (parts.frames.length) put(board.id, "frames", parts.frames);
    if (parts.items.length) put(board.id, "items", parts.items);
    if (parts.strokes.length) put(board.id, "strokes", parts.strokes);
    if (parts.links.length) put(board.id, "links", parts.links);
    playUiSound("create");
    return true;
  }, [board, getBoard, nodes, edges, editable, put]);

  const frameHost: FrameHost = useMemo(
    () => ({ update: (id, p) => patch(board.id, "frames", { [id]: p }), noun: "item" }),
    [board.id, patch]
  );
  const selectedFrame = (board.frames ?? []).find((f) => nodes.find((n) => n.id === f.id)?.selected) ?? null;

  // --- Pane clicks: one-shot tools place their item, then hand back Select ---
  const onPaneClick = useCallback(
    (e: React.MouseEvent) => {
      const at = screenToFlowPosition({ x: e.clientX, y: e.clientY });
      if (activeTool === "note") {
        addNote(at);
        setTool("select");
      } else if (activeTool === "image") {
        imageAt.current = at;
        imageInput.current?.click();
        setTool("select");
      } else if (activeTool === "video") {
        setVideoAt(at);
        setTool("select");
      } else if (activeTool === "website") {
        setWebsiteAt(at);
        setTool("select");
      }
    },
    [activeTool, addNote, screenToFlowPosition, setTool]
  );

  // --- Keyboard shortcuts (tldraw's where they exist) -------------------------
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (typingInField(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
      if (!hasAttention()) return;
      const k = e.key.toLowerCase();
      const map: Record<string, MoodboardTool> = { v: "select", h: "hand", d: "draw", e: "eraser", a: "link", n: "note", i: "image", m: "video", w: "website" };
      let next = map[k];
      if (k === "d" && e.shiftKey) next = "highlight";
      if (k === "escape") next = "select";
      if (next && (editable || next === "select" || next === "hand" || (tempPen && next === "draw"))) {
        e.preventDefault();
        if (next !== useMoodboardStore.getState().tool) playUiSound("select");
        setTool(next);
        if (next === "image") {
          imageAt.current = null;
          imageInput.current?.click();
          setTool("select");
        }
        if (next === "video") {
          setVideoAt(viewCenter());
          setTool("select");
        }
        if (next === "website") {
          setWebsiteAt(viewCenter());
          setTool("select");
        }
        return;
      }
      // [ and ] send the selection back or bring it forward.
      if ((e.key === "[" || e.key === "]") && editable) {
        const current = getBoard(board.id);
        if (!current) return;
        const sel = selectedRef.current;
        const zs = [...current.items.map((i) => i.z), ...current.strokes.map((s) => s.z)];
        const z = e.key === "]" ? Math.max(0, ...zs) + 1 : Math.min(0, ...zs) - 1;
        const items = Object.fromEntries(current.items.filter((i) => sel.has(i.id)).map((i) => [i.id, { z }]));
        const strokes = Object.fromEntries(current.strokes.filter((s) => sel.has(s.id)).map((s) => [s.id, { z }]));
        patch(board.id, "items", items);
        patch(board.id, "strokes", strokes);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [board.id, editable, tempPen, getBoard, patch, setTool, viewCenter, hasAttention]);

  // Paste pictures, video links, or text as a note.
  useEffect(() => {
    if (!editable) return;
    const onPaste = (e: ClipboardEvent) => {
      if (typingInField(e.target) || !hasAttention()) return;
      const data = e.clipboardData;
      if (!data) return;
      const files = Array.from(data.files).filter((f) => /^(image|video)\//.test(f.type));
      const at = viewCenter();
      if (files.length) {
        e.preventDefault();
        addFiles(files, at);
        return;
      }
      const text = data.getData("text/plain").trim();
      if (!text) return;
      e.preventDefault();
      void addUrl(text, at).then((added) => {
        if (!added) addNote(at, text);
      });
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [editable, addFiles, addUrl, addNote, viewCenter, hasAttention]);

  // --- Style panel: pen style, or the color of what is selected ---------------
  const selectedItems = board.items.filter((i) => nodes.find((n) => n.id === i.id)?.selected);
  const selectedStrokes = board.strokes.filter((s) => nodes.find((n) => n.id === s.id)?.selected);
  const selectedNotes = selectedItems.filter((i) => i.type === "note");
  const showStyle = (tempPen && drawMode === "draw") || (editable && (drawMode === "draw" || drawMode === "highlight" || selectedNotes.length > 0 || selectedStrokes.length > 0));
  const styleColor = drawMode
    ? drawStyle.color
    : selectedStrokes[0]?.color ?? selectedNotes[0]?.color ?? null;
  const applyColor = (color: string) => {
    if (drawMode) setDrawStyle({ color });
    patch(board.id, "items", Object.fromEntries(selectedNotes.map((i) => [i.id, { color }])));
    patch(board.id, "strokes", Object.fromEntries(selectedStrokes.map((s) => [s.id, { color }])));
  };
  const applySize = (size: number) => {
    if (drawMode) setDrawStyle({ size });
    patch(board.id, "strokes", Object.fromEntries(selectedStrokes.map((s) => [s.id, { size }])));
  };

  const ctx: BoardContextValue = useMemo(
    () => ({
      boardId: board.id,
      ops,
      readOnly: !editable,
      linking: activeTool === "link",
      editRequest,
      clearEditRequest: () => setEditRequest(null),
    }),
    [board.id, ops, editable, activeTool, editRequest]
  );

  const empty = board.items.length === 0 && board.strokes.length === 0;
  // Fit only a board that opens with content: on an empty one, React Flow
  // would zoom onto the first stroke as it is drawn.
  const [fitOnOpen] = useState(!empty);
  const fitOptions = compact ? COMPACT_FIT : FIT;
  // The small board changes size with the settings and Focus: keep it framed.
  useEffect(() => {
    const el = wrapperRef.current;
    if (!compact || !el) return;
    let first = true;
    const observer = new ResizeObserver(() => {
      if (first) first = false;
      else if (fitOnOpen) void fitView(COMPACT_FIT);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [compact, fitOnOpen, fitView]);
  // A pen left on would still be on in the next board that opens.
  useEffect(() => {
    if (!compact) return;
    setTool("select");
    return () => setTool("select");
  }, [compact, setTool]);

  // --- Shared tool menu (#165) ------------------------------------------------
  const chooseTool = (t: MoodboardTool) => {
    playUiSound("select");
    if (t === "image") {
      imageAt.current = null;
      imageInput.current?.click();
      return;
    }
    if (t === "video") {
      setVideoAt(viewCenter());
      return;
    }
    if (t === "website") {
      setWebsiteAt(viewCenter());
      return;
    }
    setTool(t);
  };
  const toolItem = (d: ToolDef, variant: "tool" | "button"): ToolItem => ({
    id: d.id,
    label: d.label,
    shortcut: d.key,
    icon: d.icon,
    tone: d.tone,
    variant,
    pressed: variant === "tool" || d.tool === "note" ? activeTool === d.tool : undefined,
    onClick: () => chooseTool(d.tool),
  });
  const toolGroups: ToolGroup[] = [];
  if (canEditFile || tempPen) {
    // A locked board only pans and selects; a reader's pen is temporary.
    const pointer = viewLocked || tempPen ? POINTER_TOOLS.slice(0, 2) : POINTER_TOOLS;
    toolGroups.push({ id: "pointer", items: pointer.map((d) => toolItem(d, "tool")) });
    if (!viewLocked && !tempPen) toolGroups.push({ id: "add", label: "Add", items: ADD_TOOLS.map((d) => toolItem(d, "button")) });
    if (!viewLocked) {
      const pens = tempPen ? PEN_TOOLS.slice(0, 1) : PEN_TOOLS;
      toolGroups.push({
        id: "draw",
        items: pens.map((m) => ({
          ...toolItem({ tool: m.mode, id: m.id, label: m.label, key: m.key, icon: m.icon }, "tool"),
          title: tempPen ? `Temporary pen (${m.key}): others see it for a short while, it is never saved` : undefined,
          className: tempPen ? "fw-temp-pen" : undefined,
        })),
      });
    }
  }
  useEditorToolbar(toolGroups, { top: compact ? 6 : canEditFile ? 12 : 44 });

  return (
    <BoardContext.Provider value={ctx}>
    <ReadOnlyContext.Provider value={!editable}>
    <FrameHostContext.Provider value={frameHost}>
      {!compact && <DuplicateKey run={duplicateSelection} />}
      <div
        ref={wrapperRef}
        className={`fw-moodboard fw-mb-tool-${activeTool} w-full h-full relative`}
        onPointerEnter={() => (hovered.current = true)}
        onPointerMove={(e) => {
          if (!compact) reportCursor(workspace, screenToFlowPosition({ x: e.clientX, y: e.clientY }));
        }}
        onPointerLeave={() => {
          hovered.current = false;
          if (!compact) reportCursor(workspace, null);
        }}
        onPointerDownCapture={(e) => {
          // While a button is held (drag, resize, selection box), pages and
          // players can't take the pointer: a node selected by this very press
          // goes live under the cursor, and its frame would swallow the drag
          // and the release (#162, #163). Presses on a player itself pass.
          if ((e.target as HTMLElement).tagName === "VIDEO") return;
          const el = wrapperRef.current;
          if (!el) return;
          el.classList.add("fw-mb-pointer-busy");
          const done = () => {
            el.classList.remove("fw-mb-pointer-busy");
            window.removeEventListener("pointerup", done, true);
            window.removeEventListener("pointercancel", done, true);
          };
          window.addEventListener("pointerup", done, true);
          window.addEventListener("pointercancel", done, true);
        }}
        onPointerDown={(e) => {
          if (!compact) reportAction(workspace, screenToFlowPosition({ x: e.clientX, y: e.clientY }), e.button === 2 ? "context" : "click");
        }}
        onDoubleClick={(e) => {
          // Double-click on empty canvas: a new note there (tldraw makes text).
          if (!editable || activeTool !== "select") return;
          if (!(e.target as HTMLElement).classList.contains("react-flow__pane")) return;
          addNote(screenToFlowPosition({ x: e.clientX, y: e.clientY }));
        }}
        // The welcome screen around a small board has its own "drop to open".
        onDragEnter={(e) => {
          if (compact) e.stopPropagation();
        }}
        onDragLeave={(e) => {
          if (compact) e.stopPropagation();
        }}
        onDragOver={(e) => {
          if (editable && e.dataTransfer.types.includes("Files")) e.preventDefault();
          if (compact) e.stopPropagation();
        }}
        onDrop={(e) => {
          if (!editable) return;
          if (compact) {
            // Anything that isn't a picture or a video (a project file) is for it.
            const dropped = Array.from(e.dataTransfer.files);
            if (dropped.length && !dropped.some((f) => /^(image|video)\//.test(f.type))) return;
            e.stopPropagation();
          }
          e.preventDefault();
          const at = screenToFlowPosition({ x: e.clientX, y: e.clientY });
          const files = Array.from(e.dataTransfer.files);
          if (files.length) addFiles(files, at);
          else {
            const url = e.dataTransfer.getData("text/uri-list") || e.dataTransfer.getData("text/plain");
            if (url) void addUrl(url.trim(), at);
          }
        }}
      >
        {!canEditFile && <ReadOnlyBadge locked={locked} />}
        {compact ? (
          <EditorToolbar />
        ) : (
          <BoardTitle board={board} editable={canEditFile} belowTools={toolGroups.length > 0} onRename={(title) => updateMoodboard(board.id, { title })} />
        )}

        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          edgeTypes={moodboardEdgeTypes}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onNodeDragStart={onNodeDragStart}
          onNodeDrag={onNodeDrag}
          onNodeDragStop={onNodeDragStop}
          onNodesDelete={onNodesDelete}
          onEdgesDelete={onEdgesDelete}
          onConnect={onConnect}
          onPaneClick={onPaneClick}
          connectionMode={ConnectionMode.Loose}
          connectionRadius={40}
          nodesDraggable={editable && activeTool === "select"}
          nodesConnectable={editable && activeTool === "link"}
          elementsSelectable={activeTool === "select" || activeTool === "link"}
          selectionOnDrag={activeTool === "select"}
          panOnDrag={activeTool === "hand" ? true : [1, 2]}
          zoomOnDoubleClick={false}
          deleteKeyCode={editable ? ["Backspace", "Delete"] : null}
          minZoom={0.1}
          maxZoom={6}
          fitView={fitOnOpen}
          fitViewOptions={fitOptions}
          proOptions={{ hideAttribution: true }}
          className="bg-fw-canvas"
          connectionLineStyle={{ stroke: "rgb(var(--fw-accent-hover))", strokeWidth: 2.5, strokeDasharray: "6 5" }}
        >
          <Background variant={BackgroundVariant.Dots} gap={CANVAS_GRID_SIZE} size={1.2} color="rgb(var(--fw-canvas-dot))" bgColor="var(--fw-canvas-bg)" />
          <Controls className="fw-canvas-controls !bg-fw-panel !border-fw-border !fill-fw-text !shadow-md" showInteractive={false} showZoom={!compact} fitViewOptions={fitOptions}>
            {!compact && (
              <>
                {/* Placed between zoom out and fit view, and the lock last, by CSS order (index.css). */}
                <ControlButton
                  onClick={toggleMinimap}
                  className="fw-minimap-toggle"
                  title={showMinimap ? "Hide minimap" : "Show minimap"}
                  aria-label={showMinimap ? "Hide minimap" : "Show minimap"}
                  aria-pressed={showMinimap}
                >
                  <MinimapIcon hidden={!showMinimap} />
                </ControlButton>
                <CanvasLockButton lock={canvasLock} what="moodboard" />
              </>
            )}
          </Controls>
          {showMinimap && !compact && (
            <MiniMap
              nodeColor={minimapColor}
              className="!bg-fw-panel !border-fw-border"
              maskColor="var(--fw-minimap-mask)"
              pannable
              zoomable
            />
          )}
          <ViewportPortal>
            {frameDraft && (
              <div
                className="fw-frame-draft"
                style={{
                  left: Math.min(frameDraft.from.x, frameDraft.to.x),
                  top: Math.min(frameDraft.from.y, frameDraft.to.y),
                  width: Math.abs(frameDraft.to.x - frameDraft.from.x),
                  height: Math.abs(frameDraft.to.y - frameDraft.from.y),
                }}
              />
            )}
            {!compact && <BoardPresence workspace={workspace} />}
          </ViewportPortal>
          <TempInkLayer boardId={board.id} zIndex={6} />
          <DrawLayer
            target={wrapperRef}
            mode={editable || (tempPen && drawMode === "draw") ? drawMode : null}
            style={drawStyle}
            strokes={sortedStrokes}
            onCommit={editable ? commitStroke : commitTemp}
            onErase={eraseStrokes}
            hoverDelete={false}
          />
        </ReactFlow>

        {empty && (
          <div className="fw-mb-empty absolute inset-0 flex items-center justify-center pointer-events-none select-none">
            <div className="text-center text-fw-muted">
              <div className="text-sm font-medium mb-1">An empty moodboard</div>
              <div className="text-xs opacity-70">
                {editable
                  ? "Draw with D, double-click for a note, or drop and paste pictures, videos and web links."
                  : tempPen
                  ? "Nothing here yet. Your temporary pen (D) shows to others for a short while."
                  : "Nothing here yet."}
              </div>
            </div>
          </div>
        )}

        <SelectedLinkPanel board={board} selectedId={edges.find((e) => e.selected)?.id ?? null} within={compact ? wrapperRef : undefined} />

        {editable && selectedFrame && !showStyle && (
          <FrameStylePanel frame={selectedFrame} onChange={(p) => frameHost.update(selectedFrame.id, p)} />
        )}

        {showStyle && (
          <div className="fw-mb-style-panel fw-pop-in fw-draw-ignore absolute top-3 right-3 z-10 w-44 rounded-lg border border-fw-border bg-fw-panel/95 backdrop-blur p-2 shadow-lg space-y-2" style={{ transformOrigin: "top right" }}>
            <ColorSwatches value={styleColor} onChange={applyColor} />
            {(drawMode || selectedStrokes.length > 0) && (
              <SizePicker value={drawMode ? drawStyle.size : selectedStrokes[0]?.size ?? drawStyle.size} onChange={applySize} />
            )}
          </div>
        )}

        <input
          ref={imageInput}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={(e) => {
            const files = Array.from(e.target.files ?? []);
            e.target.value = "";
            addFiles(files, imageAt.current ?? viewCenter());
          }}
        />

        {videoAt && (
          <VideoDialog
            onClose={() => setVideoAt(null)}
            onUrl={async (url) => {
              const ok = await addUrl(url, videoAt, false);
              if (ok) setVideoAt(null);
              else toast("That link isn't a video Freewrite can play: use YouTube or a direct .mp4/.webm link.", "warning");
            }}
            onFile={(file) => {
              void addVideoFile(file, videoAt);
              setVideoAt(null);
            }}
          />
        )}

        {websiteAt && (
          <WebsiteDialog
            onClose={() => setWebsiteAt(null)}
            onUrl={(url) => {
              if (addWebsite(url, websiteAt)) setWebsiteAt(null);
              else toast("That doesn't look like a web address.", "error");
            }}
          />
        )}

      </div>
    </FrameHostContext.Provider>
    </ReadOnlyContext.Provider>
    </BoardContext.Provider>
  );
}

/** Height of LinkStylePopover with its gap under the line. */
const LINK_PANEL_HEIGHT = 200;

/** The selected link's style panel, following the link as the canvas pans and zooms. */
function SelectedLinkPanel({ board, selectedId, within }: {
  board: Moodboard;
  selectedId: string | null;
  /** Keeps the panel inside this element, for a board too small to let it hang out. */
  within?: React.RefObject<HTMLElement>;
}) {
  const { x, y, zoom } = useViewport();
  const link = board.links.find((l) => l.id === selectedId);
  if (!link) return null;
  const a = board.items.find((i) => i.id === link.sourceId);
  const b = board.items.find((i) => i.id === link.targetId);
  if (!a || !b) return null;
  const mid = {
    x: (a.position.x + a.size.width / 2 + b.position.x + b.size.width / 2) / 2,
    y: (a.position.y + a.size.height / 2 + b.position.y + b.size.height / 2) / 2,
  };
  const at = { x: mid.x * zoom + x, y: mid.y * zoom + y };
  const box = within?.current;
  if (box) {
    at.x = Math.max(110, Math.min(at.x, box.clientWidth - 110));
    at.y = Math.max(0, Math.min(at.y, box.clientHeight - LINK_PANEL_HEIGHT));
  }
  return <LinkStylePopover key={link.id} link={link} at={at} />;
}

function BoardPresence({ workspace }: { workspace: string }) {
  const { zoom } = useViewport();
  const others = useCollaboratorsIn(workspace);
  const ripples = useRemoteRipples(workspace, zoom);
  return <RemoteCursors collaborators={others} workspace={workspace} ripples={ripples} zoom={zoom} />;
}

/** The board's name, top left; under the tool menu's row when there are tools, so a narrow view doesn't overlap them. */
function BoardTitle({ board, editable, belowTools, onRename }: { board: Moodboard; editable: boolean; belowTools: boolean; onRename: (t: string) => void }) {
  const [title, setTitle] = useState(board.title);
  useEffect(() => setTitle(board.title), [board.title]);
  return (
    <div className={`fw-draw-ignore absolute ${belowTools ? "top-14" : "top-3"} left-3 z-10 flex items-center gap-2 rounded-lg border border-fw-border bg-fw-panel/90 backdrop-blur px-2 py-1 shadow`}>
      <span className="text-[10px] font-semibold uppercase tracking-wider text-fw-muted">Moodboard</span>
      <input
        value={title}
        disabled={!editable}
        onChange={(e) => setTitle(e.target.value)}
        onBlur={() => {
          const t = title.trim();
          if (t && t !== board.title) onRename(t);
          else setTitle(board.title);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          if (e.key === "Escape") {
            setTitle(board.title);
            (e.target as HTMLInputElement).blur();
          }
        }}
        className="w-48 bg-transparent text-xs font-medium text-fw-text focus:outline-none disabled:opacity-100"
      />
    </div>
  );
}

/** Title and color of the selected group box, top right like the note style panel. */
function FrameStylePanel({ frame, onChange }: { frame: MoodboardFrame; onChange: (p: Partial<MoodboardFrame>) => void }) {
  const [title, setTitle] = useState(frame.title);
  useEffect(() => setTitle(frame.title), [frame.id, frame.title]);
  const commit = () => {
    const t = title.trim() || "Group";
    if (t !== frame.title) onChange({ title: t });
    else setTitle(frame.title);
  };
  return (
    <div
      className="fw-mb-style-panel fw-pop-in fw-draw-ignore absolute top-3 right-3 z-10 w-44 rounded-lg border border-fw-border bg-fw-panel/95 backdrop-blur p-2 shadow-lg space-y-2 text-xs"
      style={{ transformOrigin: "top right" }}
    >
      <input
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        }}
        aria-label="Group title"
        className="w-full rounded border border-fw-border bg-fw-bg px-2 py-1 text-fw-text focus:outline-none focus:border-fw-accent"
      />
      <div className="flex flex-wrap gap-1.5">
        {FRAME_COLORS.map((c) => {
          const active = (frame.color ?? "slate") === c;
          return (
            <button
              key={c}
              type="button"
              onClick={() => onChange({ color: c === "slate" ? null : c })}
              title={c}
              aria-pressed={active}
              className={`h-5 w-5 rounded-full border-2 transition-transform hover:scale-110 ${active ? "border-fw-text" : "border-transparent"}`}
              style={{ background: frameRgb({ color: c }, 400) }}
            />
          );
        })}
      </div>
    </div>
  );
}

/** Minimap colors: notes in their color, pictures and videos grey, strokes in ink, groups faint. */
function minimapColor(n: Node): string {
  if (n.type === "frame") return "rgba(100, 116, 139, 0.25)";
  if (n.type === "mbStroke") return moodboardColor((n.data as { stroke?: MoodboardStroke }).stroke?.color, "grey");
  const item = (n.data as { item?: MoodboardItem }).item;
  if (item?.type === "note") return moodboardColor(item.color, "yellow");
  return "#64748b";
}

function VideoDialog({ onClose, onUrl, onFile }: { onClose: () => void; onUrl: (url: string) => void; onFile: (f: File) => void }) {
  const [url, setUrl] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);
  return createPortal(
    <div className="fw-modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm" onClick={onClose}>
      <div className="fw-modal-panel w-96 rounded border border-fw-border bg-fw-panel shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-4 py-2.5 border-b border-fw-border">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-fw-text">
            <Film size={14} className="text-fw-accent" /> Add a video
          </div>
          <button onClick={onClose} className="text-fw-muted hover:text-fw-text" aria-label="Close">
            <X size={15} />
          </button>
        </div>
        <form
          className="p-4 space-y-3 text-xs"
          onSubmit={(e) => {
            e.preventDefault();
            if (url.trim()) onUrl(url.trim());
          }}
        >
          <div>
            <label className="block text-fw-muted mb-1">YouTube or video link</label>
            <input
              autoFocus
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://www.youtube.com/watch?v=… or https://…/clip.mp4"
              className="w-full rounded border border-fw-border bg-fw-bg px-2.5 py-1.5 text-fw-text focus:outline-none focus:border-fw-accent"
            />
          </div>
          <div className="flex items-center justify-between gap-2 pt-1">
            <button
              type="button"
              onClick={() => fileInput.current?.click()}
              className="flex items-center gap-1.5 rounded border border-fw-border px-3 py-1.5 text-fw-muted hover:text-fw-text"
              title={`Embed a video file (up to ${Math.round(MAX_VIDEO_BYTES / 1024 / 1024)} MB) in the project`}
            >
              <Upload size={12} /> From a file…
            </button>
            <button type="submit" disabled={!url.trim()} className="rounded bg-fw-accent px-3 py-1.5 font-medium text-white hover:bg-fw-accent-hover disabled:opacity-50">
              Add video
            </button>
          </div>
          <input
            ref={fileInput}
            type="file"
            accept="video/*"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) onFile(f);
            }}
          />
        </form>
      </div>
    </div>,
    document.body
  );
}

/** Asks for the address of a new website node (#163). */
function WebsiteDialog({ onClose, onUrl }: { onClose: () => void; onUrl: (url: string) => void }) {
  const [url, setUrl] = useState("");
  return createPortal(
    <div className="fw-modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm" onClick={onClose}>
      <div className="fw-modal-panel w-96 rounded border border-fw-border bg-fw-panel shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-4 py-2.5 border-b border-fw-border">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-fw-text">
            <Globe size={14} className="text-fw-accent" /> Add a website
          </div>
          <button onClick={onClose} className="text-fw-muted hover:text-fw-text" aria-label="Close">
            <X size={15} />
          </button>
        </div>
        <form
          className="p-4 space-y-3 text-xs"
          onSubmit={(e) => {
            e.preventDefault();
            if (url.trim()) onUrl(url.trim());
          }}
        >
          <div>
            <label className="block text-fw-muted mb-1">Web address</label>
            <input
              autoFocus
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://example.com"
              spellCheck={false}
              className="w-full rounded border border-fw-border bg-fw-bg px-2.5 py-1.5 font-mono text-fw-text focus:outline-none focus:border-fw-accent"
            />
            <div className="mt-1.5 text-[10px] text-fw-muted">
              The page shows live on the board. Sites that refuse to be embedded show a link card instead.
            </div>
          </div>
          <div className="flex justify-end pt-1">
            <button type="submit" disabled={!url.trim()} className="rounded bg-fw-accent px-3 py-1.5 font-medium text-white hover:bg-fw-accent-hover disabled:opacity-50">
              Add website
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
}

export function MoodboardEditor({ board }: { board: Moodboard; project: Project }) {
  return (
    <div className="flex-1 relative overflow-hidden">
      <ReactFlowProvider>
        <Inner board={board} ops={projectBoardOps} />
      </ReactFlowProvider>
    </div>
  );
}

/** A small moodboard that isn't part of the open project (quick notes, #180). */
export function CompactMoodboard({ board, ops, project }: { board: Moodboard; ops: BoardOps; project: Project }) {
  return (
    <ReactFlowProvider>
      <BoardProjectContext.Provider value={project}>
        <Inner board={board} ops={ops} compact />
      </BoardProjectContext.Provider>
    </ReactFlowProvider>
  );
}
