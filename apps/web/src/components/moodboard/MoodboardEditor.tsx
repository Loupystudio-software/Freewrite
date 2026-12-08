import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ReactFlow,
  ReactFlowProvider,
  Background,
  BackgroundVariant,
  Controls,
  ConnectionMode,
  ViewportPortal,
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
import type { Moodboard, MoodboardItem, MoodboardItemType, MoodboardLink, MoodboardStroke, Project } from "@freewrite/core";
import {
  Eraser,
  Film,
  Hand,
  Highlighter,
  Image as ImageIcon,
  MousePointer2,
  Pencil,
  Spline,
  StickyNote,
  Upload,
  X,
} from "lucide-react";
import { useMoodboardStore, nextZ, getMoodboard, type MoodboardTool } from "../../stores/moodboardStore";
import { useCanEditFile, useLockedFiles } from "../../features/collaboration/roles";
import { ReadOnlyBadge } from "../collaboration/ReadOnlyBadge";
import { BoardContext, moodboardNodeTypes, type BoardContextValue } from "./MoodboardNodes";
import { LinkStylePopover, moodboardEdgeTypes } from "./MoodboardLinkEdge";
import { DrawLayer, type NewStroke } from "../drawing/DrawLayer";
import { strokeBox } from "../drawing/StrokeSvg";
import { ColorSwatches, SizePicker } from "../drawing/StylePanel";
import { fitSize, itemDisplaySize, mediaKind, translatePoints, videoSize } from "../../features/drawing/drawing";
import { imageFileToData, imageUrlSize, MAX_VIDEO_BYTES, videoFileToData, videoUrlSize } from "../../features/drawing/mediaFiles";
import { playUiSound } from "../../features/audio/uiSounds";
import { toast } from "../../stores/feedbackStore";
import { reportAction, reportCursor, useCollaboratorsIn, useRemoteRipples } from "../../features/presence/presence";
import { RemoteCursors } from "../presence/RemoteCursors";
import { CANVAS_GRID_SIZE } from "../../stores/settingsStore";
import { addTempStroke, useTempPen } from "../../features/drawing/tempInk";
import { TempInkLayer } from "../drawing/TempInkLayer";
import { giphyMediaUrl } from "../../features/richtext/markdownInline";

const NODE_TYPE: Record<MoodboardItemType, string> = { note: "mbNote", image: "mbImage", video: "mbVideo" };
const NOTE_SIZE = { width: 200, height: 160 };
const MEDIA_SIDE = 360;

interface ToolDef {
  tool: MoodboardTool;
  label: string;
  key: string;
  icon: React.ReactNode;
}

const TOOLS: (ToolDef | "sep")[] = [
  { tool: "select", label: "Select", key: "V", icon: <MousePointer2 size={16} /> },
  { tool: "hand", label: "Hand", key: "H", icon: <Hand size={16} /> },
  "sep",
  { tool: "draw", label: "Draw", key: "D", icon: <Pencil size={16} /> },
  { tool: "highlight", label: "Highlighter", key: "Shift+D", icon: <Highlighter size={16} /> },
  { tool: "eraser", label: "Eraser", key: "E", icon: <Eraser size={16} /> },
  { tool: "link", label: "Link items", key: "A", icon: <Spline size={16} /> },
  "sep",
  { tool: "note", label: "Note", key: "N", icon: <StickyNote size={16} /> },
  { tool: "image", label: "Picture", key: "I", icon: <ImageIcon size={16} /> },
  { tool: "video", label: "Video", key: "M", icon: <Film size={16} /> },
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

function Inner({ board }: { board: Moodboard }) {
  const editable = useCanEditFile(board.id);
  const locked = useLockedFiles().has(board.id);
  const { tool, setTool, drawStyle, setDrawStyle, put, patch, remove, updateMoodboard } = useMoodboardStore();
  // Read-only collaborators keep a temporary pen (fades, never saved).
  const tempPen = useTempPen() && !editable;
  const activeTool: MoodboardTool = editable
    ? tool
    : tool === "hand" || (tempPen && tool === "draw")
    ? tool
    : "select";
  const { screenToFlowPosition } = useReactFlow();
  const wrapperRef = useRef<HTMLDivElement>(null);
  const workspace = `mood:${board.id}`;
  const [editRequest, setEditRequest] = useState<string | null>(null);
  const [videoAt, setVideoAt] = useState<{ x: number; y: number } | null>(null);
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
    const items = [...board.items].sort((a, b) => a.z - b.z);
    setNodes([
      ...items.map((i) => itemNode(i, sel.has(i.id), editable, entering.current.has(i.id))),
      ...board.strokes.map((s) => strokeNode(s, sel.has(s.id), editable)),
    ]);
    entering.current.clear();
  }, [board.items, board.strokes, editable]);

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

  const onNodeDragStart = useCallback(() => {
    dragging.current = true;
    playUiSound("drag");
  }, []);

  const onNodeDragStop = useCallback(
    (_e: MouseEvent | TouchEvent, _n: Node, dragged: Node[]) => {
      dragging.current = false;
      const itemPatches: Record<string, Partial<MoodboardItem>> = {};
      const strokePatches: Record<string, Partial<MoodboardStroke>> = {};
      for (const n of dragged) {
        if (n.type === "mbStroke") {
          const s = board.strokes.find((x) => x.id === n.id);
          if (!s) continue;
          const box = strokeBox(s);
          const dx = n.position.x - box.x;
          const dy = n.position.y - box.y;
          if (dx || dy) strokePatches[n.id] = { points: translatePoints(s.points, dx, dy) };
        } else {
          itemPatches[n.id] = { position: { x: Math.round(n.position.x), y: Math.round(n.position.y) } };
        }
      }
      patch(board.id, "items", itemPatches);
      patch(board.id, "strokes", strokePatches);
      playUiSound("drop");
    },
    [board.id, board.strokes, patch]
  );

  const onNodesDelete = useCallback(
    (deleted: Node[]) => {
      const strokes = deleted.filter((n) => n.type === "mbStroke").map((n) => n.id);
      const items = deleted.filter((n) => n.type !== "mbStroke").map((n) => n.id);
      remove(board.id, "strokes", strokes);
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
      const current = getMoodboard(board.id) ?? board;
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
    [board, put]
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
    async (link: string, at: { x: number; y: number }): Promise<boolean> => {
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
      const current = getMoodboard(board.id) ?? board;
      put(board.id, "strokes", [{ id: uuidv4(), ...s, z: nextZ(current) }]);
    },
    [board, put]
  );
  const eraseStrokes = useCallback((ids: string[]) => remove(board.id, "strokes", ids), [board.id, remove]);
  const sortedStrokes = useMemo(() => [...board.strokes].sort((a, b) => a.z - b.z), [board.strokes]);
  const drawMode = activeTool === "draw" || activeTool === "highlight" || activeTool === "eraser" ? activeTool : null;
  const commitTemp = useCallback((s: NewStroke) => addTempStroke(board.id, s), [board.id]);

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
      }
    },
    [activeTool, addNote, screenToFlowPosition, setTool]
  );

  // --- Keyboard shortcuts (tldraw's where they exist) -------------------------
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (typingInField(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
      if (!wrapperRef.current?.isConnected) return;
      const k = e.key.toLowerCase();
      const map: Record<string, MoodboardTool> = { v: "select", h: "hand", d: "draw", e: "eraser", a: "link", n: "note", i: "image", m: "video" };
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
        return;
      }
      // [ and ] send the selection back or bring it forward.
      if ((e.key === "[" || e.key === "]") && editable) {
        const current = getMoodboard(board.id);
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
  }, [board.id, editable, tempPen, patch, setTool, viewCenter]);

  // Paste pictures, video links, or text as a note.
  useEffect(() => {
    if (!editable) return;
    const onPaste = (e: ClipboardEvent) => {
      if (typingInField(e.target) || !wrapperRef.current?.isConnected) return;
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
  }, [editable, addFiles, addUrl, addNote, viewCenter]);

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
      readOnly: !editable,
      linking: activeTool === "link",
      editRequest,
      clearEditRequest: () => setEditRequest(null),
    }),
    [board.id, editable, activeTool, editRequest]
  );

  const empty = board.items.length === 0 && board.strokes.length === 0;
  // Fit only a board that opens with content: on an empty one, React Flow
  // would zoom onto the first stroke as it is drawn.
  const [fitOnOpen] = useState(!empty);

  return (
    <BoardContext.Provider value={ctx}>
      <div
        ref={wrapperRef}
        className={`fw-moodboard fw-mb-tool-${activeTool} w-full h-full relative`}
        onPointerMove={(e) => reportCursor(workspace, screenToFlowPosition({ x: e.clientX, y: e.clientY }))}
        onPointerLeave={() => reportCursor(workspace, null)}
        onPointerDown={(e) =>
          reportAction(workspace, screenToFlowPosition({ x: e.clientX, y: e.clientY }), e.button === 2 ? "context" : "click")
        }
        onDoubleClick={(e) => {
          // Double-click on empty canvas: a new note there (tldraw makes text).
          if (!editable || activeTool !== "select") return;
          if (!(e.target as HTMLElement).classList.contains("react-flow__pane")) return;
          addNote(screenToFlowPosition({ x: e.clientX, y: e.clientY }));
        }}
        onDragOver={(e) => {
          if (editable && e.dataTransfer.types.includes("Files")) e.preventDefault();
        }}
        onDrop={(e) => {
          if (!editable) return;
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
        {!editable && <ReadOnlyBadge locked={locked} />}
        <BoardTitle board={board} editable={editable} onRename={(title) => updateMoodboard(board.id, { title })} />

        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={moodboardNodeTypes}
          edgeTypes={moodboardEdgeTypes}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onNodeDragStart={onNodeDragStart}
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
          fitViewOptions={{ padding: 0.3, maxZoom: 1 }}
          proOptions={{ hideAttribution: true }}
          className="bg-fw-canvas"
          connectionLineStyle={{ stroke: "rgb(var(--fw-accent-hover))", strokeWidth: 2.5, strokeDasharray: "6 5" }}
        >
          <Background variant={BackgroundVariant.Dots} gap={CANVAS_GRID_SIZE} size={1.2} color="rgb(var(--fw-canvas-dot))" bgColor="var(--fw-canvas-bg)" />
          <Controls className="fw-canvas-controls !bg-fw-panel !border-fw-border !fill-fw-text !shadow-md" showInteractive={false} />
          <ViewportPortal>
            <BoardPresence workspace={workspace} />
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
                  ? "Draw with D, double-click for a note, or drop and paste pictures and video links."
                  : tempPen
                  ? "Nothing here yet. Your temporary pen (D) shows to others for a short while."
                  : "Nothing here yet."}
              </div>
            </div>
          </div>
        )}

        {(editable || tempPen) && (
          <Toolbar
            tempPen={tempPen}
            tool={activeTool}
            onTool={(t) => {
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
              setTool(t);
            }}
          />
        )}

        <SelectedLinkPanel board={board} selectedId={edges.find((e) => e.selected)?.id ?? null} />

        {showStyle && (
          <div className="fw-pop-in fw-draw-ignore absolute top-3 right-3 z-10 w-44 rounded-lg border border-fw-border bg-fw-panel/95 backdrop-blur p-2 shadow-lg space-y-2" style={{ transformOrigin: "top right" }}>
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
              const ok = await addUrl(url, videoAt);
              if (ok) setVideoAt(null);
              else toast("That link isn't a video Freewrite can play: use YouTube or a direct .mp4/.webm link.", "warning");
            }}
            onFile={(file) => {
              void addVideoFile(file, videoAt);
              setVideoAt(null);
            }}
          />
        )}

      </div>
    </BoardContext.Provider>
  );
}

/** The selected link's style panel, following the link as the canvas pans and zooms. */
function SelectedLinkPanel({ board, selectedId }: { board: Moodboard; selectedId: string | null }) {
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
  return <LinkStylePopover key={link.id} link={link} at={{ x: mid.x * zoom + x, y: mid.y * zoom + y }} />;
}

function BoardPresence({ workspace }: { workspace: string }) {
  const { zoom } = useViewport();
  const others = useCollaboratorsIn(workspace);
  const ripples = useRemoteRipples(workspace, zoom);
  return <RemoteCursors collaborators={others} workspace={workspace} ripples={ripples} zoom={zoom} />;
}

function BoardTitle({ board, editable, onRename }: { board: Moodboard; editable: boolean; onRename: (t: string) => void }) {
  const [title, setTitle] = useState(board.title);
  useEffect(() => setTitle(board.title), [board.title]);
  return (
    <div className="fw-draw-ignore absolute top-3 left-3 z-10 flex items-center gap-2 rounded-lg border border-fw-border bg-fw-panel/90 backdrop-blur px-2 py-1 shadow">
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

const TEMP_TOOLS: (ToolDef | "sep")[] = [
  { tool: "select", label: "Select", key: "V", icon: <MousePointer2 size={16} /> },
  { tool: "hand", label: "Hand", key: "H", icon: <Hand size={16} /> },
  "sep",
  { tool: "draw", label: "Temporary pen: others see it for a short while, it is never saved", key: "D", icon: <Pencil size={16} /> },
];

function Toolbar({ tool, onTool, tempPen }: { tool: MoodboardTool; onTool: (t: MoodboardTool) => void; tempPen: boolean }) {
  const tools = tempPen ? TEMP_TOOLS : TOOLS;
  return (
    <div className="fw-mb-toolbar fw-draw-ignore absolute bottom-4 left-1/2 -translate-x-1/2 z-10 flex items-center gap-0.5 rounded-xl border border-fw-border bg-fw-panel/95 backdrop-blur p-1 shadow-xl">
      {tools.map((t, i) =>
        t === "sep" ? (
          <div key={`sep-${i}`} className="w-px self-stretch bg-fw-border mx-1 my-1" />
        ) : (
          <button
            key={t.tool}
            type="button"
            onClick={() => onTool(t.tool)}
            aria-pressed={tool === t.tool}
            title={`${t.label} (${t.key})`}
            className={`fw-mb-tool relative h-9 w-9 ${tempPen && t.tool === "draw" ? "fw-temp-pen " : ""} rounded-lg flex items-center justify-center transition-colors ${
              tool === t.tool ? "bg-fw-accent text-white shadow-inner" : "text-fw-text hover:bg-fw-bg"
            }`}
          >
            {t.icon}
          </button>
        )
      )}
    </div>
  );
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

export function MoodboardEditor({ board }: { board: Moodboard; project: Project }) {
  return (
    <div className="flex-1 relative overflow-hidden">
      <ReactFlowProvider>
        <Inner board={board} />
      </ReactFlowProvider>
    </div>
  );
}
