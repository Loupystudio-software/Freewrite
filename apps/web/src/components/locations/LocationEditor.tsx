import React, { useEffect, useRef, useState } from "react";
import { toast } from "../../stores/feedbackStore";
import { useDuplicate } from "../../features/duplicate/duplicate";
import { imageFileToData, MAX_MAP_IMAGE_SIDE } from "../../features/drawing/mediaFiles";
import {
  MousePointer2,
  Square,
  Circle,
  Hexagon,
  Spline,
  MapPin,
  Link2,
  ImagePlus,
  Eye,
  EyeOff,
  Lock,
  Unlock,
  ArrowUp,
  ArrowDown,
  Trash2,
  Grid,
  Layers,
  Check,
  X,
  ChevronRight,
} from "lucide-react";
import { useCanEditFile, useLockedFiles } from "../../features/collaboration/roles";
import { useEditorToolbar, type ToolGroup, type ToolItem, type ToolTone } from "../../features/toolbar/editorToolbar";
import { ViewControls, zoomControls } from "../toolbar/ViewControls";
import { ToolbarDock } from "../toolbar/EditorToolbar";
import { ReadOnlyBadge } from "../collaboration/ReadOnlyBadge";
import { snapToolItem } from "../canvas/NodeToolbar";
import { playUiSound } from "../../features/audio/uiSounds";
import type {
  Location,
  LocationElement,
  LocationPoint,
  Project,
} from "@freewrite/core";
import { useLocationStore, type LocationTool } from "../../stores/locationStore";
import { useConversationStore } from "../../stores/conversationStore";
import { useDocumentStore } from "../../stores/documentStore";
import {
  reportAction,
  reportCursor,
  useCollaboratorsIn,
  useRemoteFields,
  useRemoteRipples,
  useRemoteSelections,
  type FieldEditor,
} from "../../features/presence/presence";
import { RemoteCursors } from "../presence/RemoteCursors";
import { RemoteField, remoteVars } from "../presence/RemoteField";
import { OffscreenPings } from "../presence/OffscreenPings";
import { mapBackground } from "../../features/theme/themes";
import { snapBoxCenter, zoomAround } from "../../features/canvas/grid";
import { useShallow } from "zustand/react/shallow";

interface LocationEditorProps {
  location: Location;
  project: Project;
}

const GRID_SIZE = 20;

export function LocationEditor({ location, project }: LocationEditorProps) {
  const { selectedElementId, activeTool, setActiveTool, setSelectedElementId, openLocation, updateLocation, addElement, updateElement, removeElement, reorderElement, toggleElementVisibility, toggleElementLock } = useLocationStore(
    useShallow((s) => ({ selectedElementId: s.selectedElementId, activeTool: s.activeTool, setActiveTool: s.setActiveTool, setSelectedElementId: s.setSelectedElementId, openLocation: s.openLocation, updateLocation: s.updateLocation, addElement: s.addElement, updateElement: s.updateElement, removeElement: s.removeElement, reorderElement: s.reorderElement, toggleElementVisibility: s.toggleElementVisibility, toggleElementLock: s.toggleElementLock }))
  );

  const { openConversation } = useConversationStore(
    useShallow((s) => ({ openConversation: s.openConversation }))
  );
  const { openDocument, setViewMode } = useDocumentStore(
    useShallow((s) => ({ openDocument: s.openDocument, setViewMode: s.setViewMode }))
  );

  const [zoom, setZoom] = useState(1);
  const workspace = `loc:${location.id}`;
  const remoteSelected = useRemoteSelections(workspace);
  const [pan, setPan] = useState({ x: 80, y: 60 });
  const [showGrid, setShowGrid] = useState(true);
  const [snapToGrid, setSnapToGrid] = useState(true);
  const [showLayers, setShowLayers] = useState(true);

  // Drawing & dragging state
  const [drawingPoints, setDrawingPoints] = useState<LocationPoint[]>([]);
  const [hoverPoint, setHoverPoint] = useState<LocationPoint | null>(null);
  const [dragBox, setDragBox] = useState<{
    start: LocationPoint;
    current: LocationPoint;
  } | null>(null);

  const dragStateRef = useRef<{
    mode: "pan" | "move" | "resize";
    elementId?: string;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
    origW: number;
    origH: number;
    origPoints?: LocationPoint[];
    isPin?: boolean;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  // Without edit rights (read-only role or a locked location) the map can be
  // viewed, panned and zoomed, but not changed.
  const editable = useCanEditFile(location.id);
  const fileLocked = useLockedFiles().has(location.id);
  useEffect(() => {
    if (!editable && activeTool !== "select") setActiveTool("select");
  }, [editable, activeTool, setActiveTool]);

  // Delete key removes the selected shape, same as the layer list's delete button.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Delete" || e.repeat) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.isContentEditable ||
          target.closest("input, textarea, select, [contenteditable='true']"))
      ) {
        return;
      }
      if (!editable || !selectedElementId || dragStateRef.current) return;
      if (!location.elements.some((el) => el.id === selectedElementId)) return;
      e.preventDefault();
      removeElement(location.id, selectedElementId);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [editable, selectedElementId, location.id, location.elements, removeElement]);

  // Ctrl+D copies the selected shape.
  useDuplicate("editor", () => {
    if (!location.elements.some((el) => el.id === selectedElementId)) return false;
    if (dragStateRef.current) return true;
    if (!editable) {
      toast("This location is locked, so its shapes can't be duplicated.", "warning");
      return true;
    }
    useLocationStore.getState().duplicateElement(location.id, selectedElementId!);
    playUiSound("create");
    return true;
  });

  // Zoom keeps a point of the view still: the window center for the buttons
  // and keys, the pointer for the mouse wheel. Reads the latest view from a ref
  // so fast wheel ticks between renders don't zoom from a stale pan.
  const viewRef = useRef({ zoom, pan });
  viewRef.current = { zoom, pan };
  const zoomAt = (next: (z: number) => number, anchor?: { x: number; y: number }) => {
    const { zoom: z, pan: p } = viewRef.current;
    const nextZoom = Math.min(3, Math.max(0.25, Number(next(z).toFixed(2))));
    if (nextZoom === z) return;
    const rect = viewportRef.current?.getBoundingClientRect();
    const point = anchor ?? (rect ? { x: rect.width / 2, y: rect.height / 2 } : { x: 0, y: 0 });
    const nextPan = zoomAround(p, z, nextZoom, point);
    viewRef.current = { zoom: nextZoom, pan: nextPan };
    setZoom(nextZoom);
    setPan(nextPan);
  };
  // Center on an element asked for from outside the map (search).
  const focusElementId = useLocationStore((s) => s.focusElementId);
  useEffect(() => {
    if (!focusElementId) return;
    const el = location.elements.find((e) => e.id === focusElementId);
    const rect = viewportRef.current?.getBoundingClientRect();
    if (el && rect) {
      const xs = el.points.length ? el.points.map((p) => p.x) : [el.x, el.x + el.width];
      const ys = el.points.length ? el.points.map((p) => p.y) : [el.y, el.y + el.height];
      const { zoom: z } = viewRef.current;
      const next = {
        x: rect.width / 2 - ((Math.min(...xs) + Math.max(...xs)) / 2) * z,
        y: rect.height / 2 - ((Math.min(...ys) + Math.max(...ys)) / 2) * z,
      };
      viewRef.current = { zoom: z, pan: next };
      setPan(next);
    }
    useLocationStore.getState().clearFocusElement();
  }, [focusElementId, location.elements]);

  const zoomIn = () => zoomAt((z) => z + 0.15);
  const zoomOut = () => zoomAt((z) => z - 0.15);

  // + / - zoom around the window center, like the buttons.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.isContentEditable ||
          target.closest("input, textarea, select, [contenteditable='true']"))
      ) {
        return;
      }
      if (e.key === "+" || e.key === "=") zoomIn();
      else if (e.key === "-" || e.key === "_") zoomOut();
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  const snap = (val: number) =>
    snapToGrid ? Math.round(val / GRID_SIZE) * GRID_SIZE : Math.round(val);

  const clientToWorld = (clientX: number, clientY: number): LocationPoint => {
    const rect = viewportRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return {
      x: (clientX - rect.left - pan.x) / zoom,
      y: (clientY - rect.top - pan.y) / zoom,
    };
  };

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    // Scaled down like moodboard pictures (with more room for detail), so a
    // photo straight from a camera doesn't weigh tens of megabytes in the project.
    imageFileToData(file, MAX_MAP_IMAGE_SIDE)
      .then(({ url }) => {
        addElement(location.id, {
          type: "image",
          name: file.name.replace(/\.[^.]+$/, ""),
          x: 0,
          y: 0,
          width: 800,
          height: 600,
          imageUrl: url,
          opacity: 1,
          zIndex: 0,
        });
        setActiveTool("select");
      })
      .catch((err: unknown) => toast(err instanceof Error ? err.message : "Couldn't read that picture.", "error"));
  };

  const finishPolyOrPath = () => {
    if (drawingPoints.length < 2) {
      setDrawingPoints([]);
      return;
    }
    const type = activeTool === "zone_polygon" ? "zone_polygon" : "path";
    if (type === "zone_polygon" && drawingPoints.length < 3) {
      setDrawingPoints([]);
      return;
    }
    addElement(location.id, {
      type,
      points: withoutRepeatedPoints(drawingPoints),
      x: 0,
      y: 0,
    });
    setDrawingPoints([]);
    setHoverPoint(null);
    setActiveTool("select");
  };

  const handleCanvasMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    // Middle click or Alt+click pans
    if (e.button === 1 || (e.button === 0 && e.altKey)) {
      e.preventDefault();
      dragStateRef.current = {
        mode: "pan",
        startClientX: e.clientX,
        startClientY: e.clientY,
        origX: pan.x,
        origY: pan.y,
        origW: 0,
        origH: 0,
      };
      return;
    }

    if (e.button !== 0) return;

    const pt = clientToWorld(e.clientX, e.clientY);
    const sx = snap(pt.x);
    const sy = snap(pt.y);

    if (activeTool === "select") {
      setSelectedElementId(null);
      dragStateRef.current = {
        mode: "pan",
        startClientX: e.clientX,
        startClientY: e.clientY,
        origX: pan.x,
        origY: pan.y,
        origW: 0,
        origH: 0,
      };
      return;
    }

    if (activeTool === "spot" || activeTool === "link") {
      addElement(location.id, {
        type: activeTool,
        x: sx,
        y: sy,
        width: 32,
        height: 32,
        opacity: 1,
      });
      setActiveTool("select");
      return;
    }

    if (activeTool === "zone_rect" || activeTool === "zone_circle") {
      setDragBox({ start: { x: sx, y: sy }, current: { x: sx, y: sy } });
      return;
    }

    if (activeTool === "zone_polygon" || activeTool === "path") {
      // A double-click finishes the shape, but its two clicks would also drop
      // two points on the same spot: skip repeats so the last segment keeps
      // its direction (the path arrow follows it).
      setDrawingPoints((prev) => {
        const last = prev[prev.length - 1];
        if (last && last.x === sx && last.y === sy) return prev;
        return [...prev, { x: sx, y: sy }];
      });
    }
  };

  const handleCanvasMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const pt = clientToWorld(e.clientX, e.clientY);

    if (activeTool === "zone_polygon" || activeTool === "path") {
      setHoverPoint({ x: snap(pt.x), y: snap(pt.y) });
    }

    if (dragBox) {
      setDragBox({
        ...dragBox,
        current: { x: snap(pt.x), y: snap(pt.y) },
      });
      return;
    }

    const drag = dragStateRef.current;
    if (!drag) return;

    const dx = (e.clientX - drag.startClientX) / zoom;
    const dy = (e.clientY - drag.startClientY) / zoom;

    if (drag.mode === "pan") {
      setPan({
        x: drag.origX + (e.clientX - drag.startClientX),
        y: drag.origY + (e.clientY - drag.startClientY),
      });
    } else if (!editable) {
      return;
    } else if (drag.mode === "move" && drag.elementId) {
      if (drag.origPoints && drag.origPoints.length > 0) {
        const sdx = snap(dx);
        const sdy = snap(dy);
        updateElement(location.id, drag.elementId, {
          points: drag.origPoints.map((p) => ({ x: p.x + sdx, y: p.y + sdy })),
        });
      } else {
        // Sized shapes snap by their center, like canvas nodes. Spots and
        // links are already stored by their center.
        const x = drag.origX + dx;
        const y = drag.origY + dy;
        const sized = drag.origW > 0 && drag.origH > 0 && !drag.isPin;
        const pos = !snapToGrid
          ? { x: Math.round(x), y: Math.round(y) }
          : snapBoxCenter({ x, y }, sized ? { width: drag.origW, height: drag.origH } : null, GRID_SIZE);
        updateElement(location.id, drag.elementId, pos);
      }
    } else if (drag.mode === "resize" && drag.elementId) {
      updateElement(location.id, drag.elementId, {
        width: Math.max(24, snap(drag.origW + dx)),
        height: Math.max(24, snap(drag.origH + dy)),
      });
    }
  };

  const handleCanvasMouseUp = () => {
    if (dragBox) {
      const x = Math.min(dragBox.start.x, dragBox.current.x);
      const y = Math.min(dragBox.start.y, dragBox.current.y);
      const w = Math.abs(dragBox.current.x - dragBox.start.x);
      const h = Math.abs(dragBox.current.y - dragBox.start.y);
      addElement(location.id, {
        type: activeTool === "zone_circle" ? "zone_circle" : "zone_rect",
        x,
        y,
        width: w < 20 ? 180 : w,
        height: h < 20 ? 140 : h,
      });
      setDragBox(null);
      setActiveTool("select");
    }
    dragStateRef.current = null;
  };

  const handleElementMouseDown = (
    e: React.MouseEvent,
    el: LocationElement
  ) => {
    if (activeTool !== "select") return;
    // Only the left button grabs a shape. Middle click (and anything else)
    // falls through to the canvas, which pans.
    if (e.button !== 0) return;
    e.stopPropagation();
    setSelectedElementId(el.id);
    if (el.locked || !editable) return;

    dragStateRef.current = {
      mode: "move",
      elementId: el.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origX: el.x,
      origY: el.y,
      origW: el.width,
      origH: el.height,
      origPoints: el.points?.length ? el.points.map((p) => ({ ...p })) : undefined,
      isPin: el.type === "spot" || el.type === "link",
    };
  };

  const handleElementDoubleClick = (el: LocationElement) => {
    if (el.linkedEntityType === "location" && el.linkedEntityId) {
      openLocation(el.linkedEntityId);
    } else if (el.linkedEntityType === "conversation" && el.linkedEntityId) {
      openConversation(el.linkedEntityId);
      setViewMode("canvas");
    } else if (el.linkedEntityType === "document" && el.linkedEntityId) {
      openDocument(el.linkedEntityId);
    }
  };

  const handleWheel = (e: React.WheelEvent) => {
    if (e.ctrlKey || Math.abs(e.deltaY) > 0) {
      const factor = e.deltaY < 0 ? 1.1 : 0.9;
      const rect = viewportRef.current?.getBoundingClientRect();
      zoomAt((z) => z * factor, rect ? { x: e.clientX - rect.left, y: e.clientY - rect.top } : undefined);
    }
  };

  const parentLoc = location.parentId
    ? project.locations?.find((l) => l.id === location.parentId)
    : null;

  const sortedElements = [...(location.elements || [])].sort(
    (a, b) => a.zIndex - b.zIndex
  );

  // The shared tool menu (#165): Layers, Select, Add (shapes, pins, map), Snap / Grid.
  const pickTool = (id: LocationTool) => {
    playUiSound("select");
    setDrawingPoints([]);
    setActiveTool(id);
  };
  const shapeTool = (id: LocationTool, label: string, title: string, icon: React.ReactNode, tone: ToolTone): ToolItem => ({
    id: `loc-${id}`,
    label,
    title,
    icon,
    tone,
    variant: "button",
    pressed: activeTool === id,
    onClick: () => pickTool(id),
  });
  const toolGroups: ToolGroup[] = [
    {
      id: "view",
      items: [
        {
          id: "side-panel",
          label: "Layers",
          title: showLayers ? "Hide the layer list" : "Show the layer list",
          icon: <Layers size={12} />,
          variant: "button",
          pressed: showLayers,
          onClick: () => setShowLayers((v) => !v),
        },
      ],
    },
  ];
  if (editable) {
    toolGroups.push(
      {
        id: "pointer",
        items: [
          {
            id: "select",
            label: "Select",
            title: "Select and move (V)",
            shortcut: "V",
            icon: <MousePointer2 size={14} />,
            variant: "tool",
            pressed: activeTool === "select",
            onClick: () => pickTool("select"),
          },
        ],
      },
      {
        id: "add",
        label: "Add",
        items: [
          shapeTool("zone_rect", "Zone", "Rectangular zone", <Square size={12} />, "emerald"),
          shapeTool("zone_circle", "Circle", "Circular zone", <Circle size={12} />, "emerald"),
          shapeTool("zone_polygon", "Polygon", "Polygon zone: click each corner, double-click to finish", <Hexagon size={12} />, "emerald"),
          shapeTool("path", "Path", "Path or route: click each point, double-click to finish", <Spline size={12} />, "sky"),
          shapeTool("spot", "Spot", "Spot or pin", <MapPin size={12} />, "rose"),
          shapeTool("link", "Portal", "Link or portal to another location, conversation or document", <Link2 size={12} />, "violet"),
          {
            id: "add-map",
            label: "Map",
            title: "Import a background map or concept art",
            icon: <ImagePlus size={12} />,
            tone: "teal",
            variant: "button",
            onClick: () => fileInputRef.current?.click(),
          },
        ],
      },
      {
        id: "options",
        items: [
          snapToolItem(snapToGrid, () => setSnapToGrid((v) => !v), snapToGrid ? "Snap to the 20 px grid: on" : "Snap to the 20 px grid: off"),
          {
            id: "grid",
            label: "Grid",
            title: showGrid ? "Hide the grid" : "Show the grid",
            icon: <Grid size={12} />,
            variant: "button",
            pressed: showGrid,
            onClick: () => setShowGrid((v) => !v),
          },
        ],
      }
    );
  }
  useEditorToolbar(toolGroups, { docked: true });

  // V picks Select, like on a moodboard.
  useEffect(() => {
    if (!editable) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.key.toLowerCase() !== "v") return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || t.closest("input, textarea, select"))) return;
      e.preventDefault();
      setDrawingPoints([]);
      setActiveTool("select");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [editable, setActiveTool]);

  return (
    <div className="fw-backdrop-tinted flex-1 flex flex-col h-full bg-fw-bg overflow-hidden select-none">
      {/* Location Top Bar */}
      <div className="h-11 bg-fw-panel border-b border-fw-border px-3 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          {parentLoc && (
            <button
              onClick={() => openLocation(parentLoc.id)}
              className="flex items-center gap-1 text-xs text-fw-muted hover:text-fw-accent transition-colors shrink-0"
              title={`Go to parent location: ${parentLoc.name}`}
            >
              <span>{parentLoc.name}</span>
              <ChevronRight size={12} />
            </button>
          )}

          <LocationNameField workspace={workspace}>
            <input
              readOnly={!editable}
              value={location.name}
              onChange={(e) =>
                updateLocation(location.id, { name: e.target.value })
              }
              className="bg-transparent text-sm font-semibold text-white focus:outline-none focus:bg-fw-bg px-2 py-1 rounded border border-transparent focus:border-fw-border min-w-[140px]"
            />
          </LocationNameField>

          <span className="text-[10px] uppercase tracking-wider px-2 py-0.5 rounded bg-fw-bg border border-fw-border text-fw-muted">
            Location Map
          </span>
        </div>

        {/* Drawing Helper Banner */}
        {(activeTool === "zone_polygon" || activeTool === "path") && (
          <div className="flex items-center gap-2 px-2.5 py-1 rounded bg-fw-accent/20 border border-fw-accent/50 text-xs text-fw-text">
            <span>
              Click to place vertices ({drawingPoints.length} placed)
            </span>
            <button
              onClick={finishPolyOrPath}
              disabled={
                drawingPoints.length < (activeTool === "zone_polygon" ? 3 : 2)
              }
              className="flex items-center gap-1 px-2 py-0.5 bg-fw-accent text-white rounded text-[11px] disabled:opacity-40"
            >
              <Check size={11} /> Finish
            </button>
            <button
              onClick={() => {
                setDrawingPoints([]);
                setActiveTool("select");
              }}
              className="flex items-center gap-1 px-1.5 py-0.5 bg-fw-bg text-fw-muted hover:text-white rounded text-[11px]"
            >
              <X size={11} /> Cancel
            </button>
          </div>
        )}

        <ToolbarDock />
      </div>

      {/* Main Editor Body */}
      <div className="flex-1 flex overflow-hidden">
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          onChange={handleImageUpload}
          className="hidden"
        />

        {/* Layer Navigator (Articy Z-Order) */}
        {showLayers && (
          <div className="w-52 bg-fw-panel/70 border-r border-fw-border flex flex-col shrink-0">
            <div className="px-3 py-2 text-[10px] font-semibold uppercase tracking-wider text-fw-muted border-b border-fw-border/60">
              Layers / Z-Order ({sortedElements.length})
            </div>
            <fieldset
              disabled={!editable}
              className="flex-1 overflow-y-auto p-1.5 space-y-0.5 min-w-0 border-0 m-0"
            >
              {sortedElements.length === 0 ? (
                <div className="text-[11px] text-fw-muted/60 text-center py-4 px-2">
                  Use the tools above to draw Zones, Paths, Spots, Portals, or import a Map Image.
                </div>
              ) : (
                [...sortedElements].reverse().map((el) => {
                  const isSelected = el.id === selectedElementId;
                  return (
                    <div
                      key={el.id}
                      onClick={() => setSelectedElementId(el.id)}
                      className={`group flex items-center justify-between gap-1 px-2 py-1 rounded text-xs cursor-pointer transition-colors ${
                        isSelected
                          ? "bg-fw-bg text-fw-accent font-medium border border-fw-accent/40"
                          : "text-fw-text hover:bg-fw-bg/60"
                      }`}
                    >
                      <div className="flex items-center gap-1.5 min-w-0 flex-1">
                        <span
                          className="w-2.5 h-2.5 rounded-sm shrink-0"
                          style={{ backgroundColor: el.color }}
                        />
                        <span className="truncate">{el.name}</span>
                        {remoteSelected
                          .filter((r) => r.id === el.id)
                          .slice(0, 1)
                          .map((r) => (
                            <span
                              key={r.id}
                              className="fw-remote-dot w-2 h-2 rounded-full shrink-0"
                              style={{ background: r.color }}
                              title={`${remoteSelected.filter((x) => x.id === el.id).map((x) => x.name).join(", ")} editing`}
                            />
                          ))}
                      </div>
                      <div
                        className="flex items-center gap-0.5 shrink-0"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          onClick={() =>
                            toggleElementVisibility(location.id, el.id)
                          }
                          className="p-0.5 text-fw-muted hover:text-fw-text"
                          title={el.visible ? "Hide Layer" : "Show Layer"}
                        >
                          {el.visible ? <Eye size={11} /> : <EyeOff size={11} />}
                        </button>
                        <button
                          onClick={() => toggleElementLock(location.id, el.id)}
                          className={`p-0.5 ${
                            el.locked
                              ? "text-amber-400"
                              : "text-fw-muted hover:text-fw-text"
                          }`}
                          title={el.locked ? "Unlock Layer" : "Lock Layer"}
                        >
                          {el.locked ? <Lock size={11} /> : <Unlock size={11} />}
                        </button>
                        <button
                          onClick={() => reorderElement(location.id, el.id, "up")}
                          className="p-0.5 text-fw-muted hover:text-fw-text opacity-0 group-hover:opacity-100"
                          title="Bring Forward"
                        >
                          <ArrowUp size={11} />
                        </button>
                        <button
                          onClick={() =>
                            reorderElement(location.id, el.id, "down")
                          }
                          className="p-0.5 text-fw-muted hover:text-fw-text opacity-0 group-hover:opacity-100"
                          title="Send Backward"
                        >
                          <ArrowDown size={11} />
                        </button>
                        <button
                          onClick={() => removeElement(location.id, el.id)}
                          className="p-0.5 text-fw-muted hover:text-fw-error opacity-0 group-hover:opacity-100"
                          title="Delete"
                        >
                          <Trash2 size={11} />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </fieldset>
          </div>
        )}

        {/* Interactive Spatial Canvas */}
        <div
          ref={viewportRef}
          onMouseDown={handleCanvasMouseDown}
          onMouseMove={handleCanvasMouseMove}
          onMouseUp={handleCanvasMouseUp}
          onPointerMove={(e) => reportCursor(workspace, clientToWorld(e.clientX, e.clientY))}
          onPointerLeave={() => reportCursor(workspace, null)}
          onPointerDown={(e) =>
            reportAction(workspace, clientToWorld(e.clientX, e.clientY), e.button === 2 ? "context" : "click")
          }
          onDoubleClick={(e) => {
            reportAction(workspace, clientToWorld(e.clientX, e.clientY), "dblclick");
            if (activeTool === "zone_polygon" || activeTool === "path") {
              finishPolyOrPath();
            }
          }}
          onWheel={handleWheel}
          data-fw-trail-bounds
          className="flex-1 relative overflow-hidden"
          style={{
            backgroundColor: mapBackground(location.backgroundColor),
            backgroundImage: showGrid
              ? `linear-gradient(to right, var(--fw-map-grid, rgba(255,255,255,0.05)) 1px, transparent 1px),
                 linear-gradient(to bottom, var(--fw-map-grid, rgba(255,255,255,0.05)) 1px, transparent 1px)`
              : undefined,
            backgroundSize: showGrid
              ? `${GRID_SIZE * zoom}px ${GRID_SIZE * zoom}px`
              : undefined,
            // Grid parallax (#164) only moves the grid, never the map content.
            backgroundPosition: `calc(${pan.x}px + var(--fw-parallax-x, 0px)) calc(${pan.y}px + var(--fw-parallax-y, 0px))`,
            cursor: activeTool === "select" ? "default" : "crosshair",
          }}
        >
          {!editable && <ReadOnlyBadge locked={fileLocked} />}
          <ViewControls
            controls={zoomControls(zoomIn, zoomOut, () => {
              setZoom(1);
              setPan({ x: 80, y: 60 });
            }, "Reset view")}
          />
          <OffscreenPings
            workspace={workspace}
            toScreen={(p) => ({ x: p.x * zoom + pan.x, y: p.y * zoom + pan.y })}
          />
          {/* World Transform Container */}
          <div
            style={{
              transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
              transformOrigin: "0 0",
              position: "absolute",
              inset: 0,
              pointerEvents: "none",
            }}
          >
            {/* Background Images & Rect/Circle Zones & Spots/Links */}
            {sortedElements.map((el) => {
              if (!el.visible) return null;
              const isSelected = el.id === selectedElementId;

              if (el.type === "image") {
                return (
                  <div
                    key={el.id}
                    data-fw-draggable
                    onMouseDown={(e) => handleElementMouseDown(e, el)}
                    style={{
                      position: "absolute",
                      left: el.x,
                      top: el.y,
                      width: el.width,
                      height: el.height,
                      opacity: el.opacity,
                      pointerEvents: el.locked ? "none" : "auto",
                      outline: isSelected ? "2px solid #4f8ef7" : "none",
                    }}
                  >
                    {el.imageUrl ? (
                      <img
                        src={el.imageUrl}
                        alt={el.name}
                        draggable={false}
                        className="w-full h-full object-contain pointer-events-none"
                      />
                    ) : (
                      <div className="w-full h-full border border-dashed border-fw-border flex items-center justify-center text-xs text-fw-muted">
                        No image URL
                      </div>
                    )}
                    {isSelected && !el.locked && (
                      <div
                        onMouseDown={(e) => {
                          if (e.button !== 0) return;
                          e.stopPropagation();
                          dragStateRef.current = {
                            mode: "resize",
                            elementId: el.id,
                            startClientX: e.clientX,
                            startClientY: e.clientY,
                            origX: el.x,
                            origY: el.y,
                            origW: el.width,
                            origH: el.height,
                          };
                        }}
                        className="absolute -right-1.5 -bottom-1.5 w-3 h-3 bg-fw-accent border border-white rounded-sm cursor-nwse-resize"
                      />
                    )}
                  </div>
                );
              }

              if (el.type === "zone_rect" || el.type === "zone_circle") {
                return (
                  <div
                    key={el.id}
                    data-fw-draggable
                    onMouseDown={(e) => handleElementMouseDown(e, el)}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      handleElementDoubleClick(el);
                    }}
                    style={{
                      position: "absolute",
                      left: el.x,
                      top: el.y,
                      width: el.width,
                      height: el.height,
                      borderRadius: el.type === "zone_circle" ? "9999px" : "4px",
                      border: `2px ${isSelected ? "solid" : "dashed"} ${el.color}`,
                      backgroundColor: `${el.color}${Math.round(el.opacity * 255)
                        .toString(16)
                        .padStart(2, "0")}`,
                      pointerEvents: "auto",
                      cursor: el.locked ? "default" : "move",
                      boxShadow: isSelected
                        ? "0 0 0 2px rgba(79,142,247,0.45)"
                        : undefined,
                    }}
                    className="flex items-center justify-center"
                  >
                    <span className="px-2 py-0.5 rounded bg-black/65 text-[11px] font-semibold text-white pointer-events-none truncate max-w-[90%]">
                      {el.name}
                    </span>
                    {isSelected && !el.locked && (
                      <div
                        onMouseDown={(e) => {
                          if (e.button !== 0) return;
                          e.stopPropagation();
                          dragStateRef.current = {
                            mode: "resize",
                            elementId: el.id,
                            startClientX: e.clientX,
                            startClientY: e.clientY,
                            origX: el.x,
                            origY: el.y,
                            origW: el.width,
                            origH: el.height,
                          };
                        }}
                        className="absolute -right-1.5 -bottom-1.5 w-3 h-3 bg-fw-accent border border-white rounded-sm cursor-nwse-resize"
                      />
                    )}
                  </div>
                );
              }

              if (el.type === "spot" || el.type === "link") {
                const isLink = el.type === "link";
                return (
                  <div
                    key={el.id}
                    data-fw-draggable
                    onMouseDown={(e) => handleElementMouseDown(e, el)}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      handleElementDoubleClick(el);
                    }}
                    style={{
                      position: "absolute",
                      left: el.x - 14,
                      top: el.y - 14,
                      pointerEvents: "auto",
                      cursor: el.locked ? "default" : "move",
                    }}
                    className="flex flex-col items-center group"
                    title={
                      el.linkedEntityId
                        ? `${el.name} (Double-click to open linked ${el.linkedEntityType})`
                        : el.name
                    }
                  >
                    <div
                      className={`w-7 h-7 rounded-full flex items-center justify-center border-2 shadow-lg transition-transform ${
                        isSelected ? "scale-110 ring-2 ring-white" : ""
                      }`}
                      style={{
                        backgroundColor: el.color,
                        borderColor: "#ffffff",
                      }}
                    >
                      {isLink ? (
                        <Link2 size={13} className="text-white" />
                      ) : (
                        <MapPin size={13} className="text-white" />
                      )}
                    </div>
                    <span className="mt-1 px-1.5 py-0.5 rounded bg-black/75 text-[10px] text-white whitespace-nowrap">
                      {el.name}
                    </span>
                  </div>
                );
              }

              return null;
            })}

            {/* SVG Layer for Polygons, Paths, and Active Drawing Preview */}
            <svg
              style={{
                position: "absolute",
                left: -5000,
                top: -5000,
                width: 10000,
                height: 10000,
                overflow: "visible",
                pointerEvents: "none",
              }}
              viewBox="-5000 -5000 10000 10000"
            >

              {sortedElements.map((el) => {
                if (!el.visible) return null;
                const isSelected = el.id === selectedElementId;

                if (el.type === "zone_polygon" && el.points.length >= 3) {
                  const ptsStr = el.points.map((p) => `${p.x},${p.y}`).join(" ");
                  const cx =
                    el.points.reduce((s, p) => s + p.x, 0) / el.points.length;
                  const cy =
                    el.points.reduce((s, p) => s + p.y, 0) / el.points.length;
                  return (
                    <g
                      key={el.id}
                      style={{ pointerEvents: "auto", cursor: el.locked ? "default" : "move" }}
                    data-fw-draggable
                    onMouseDown={(e) => handleElementMouseDown(e as any, el)}
                      onDoubleClick={(e) => {
                        e.stopPropagation();
                        handleElementDoubleClick(el);
                      }}
                    >
                      <polygon
                        points={ptsStr}
                        fill={el.color}
                        fillOpacity={el.opacity}
                        stroke={isSelected ? "#ffffff" : el.color}
                        strokeWidth={isSelected ? 3 : 2}
                        strokeDasharray={isSelected ? undefined : "6 4"}
                      />
                      <text
                        x={cx}
                        y={cy}
                        textAnchor="middle"
                        fill="#ffffff"
                        fontSize="12"
                        fontWeight="bold"
                        style={{ pointerEvents: "none" }}
                      >
                        {el.name}
                      </text>
                    </g>
                  );
                }

                if (el.type === "path" && el.points.length >= 2) {
                  // Paths saved before the fix can end on a repeated point, which
                  // leaves the arrow without a direction (it then points right).
                  const pts = withoutRepeatedPoints(el.points);
                  const ptsStr = pts.map((p) => `${p.x},${p.y}`).join(" ");
                  const markerId = `fw-path-arrow-${el.id}`;
                  return (
                    <g
                      key={el.id}
                      style={{ pointerEvents: "auto", cursor: el.locked ? "default" : "move" }}
                    data-fw-draggable
                    onMouseDown={(e) => handleElementMouseDown(e as any, el)}
                    >
                      <defs>
                        <marker
                          id={markerId}
                          markerWidth="8"
                          markerHeight="8"
                          refX="6"
                          refY="3"
                          orient="auto"
                        >
                          <path d="M0,0 L0,6 L6,3 z" fill={el.color} />
                        </marker>
                      </defs>
                      <polyline
                        points={ptsStr}
                        fill="none"
                        stroke={isSelected ? "#ffffff" : el.color}
                        strokeWidth={isSelected ? 4 : 3}
                        strokeDasharray="8 4"
                        markerEnd={pts.length >= 2 ? `url(#${markerId})` : undefined}
                      />
                      {el.points.map((p, i) => (
                        <circle
                          key={i}
                          cx={p.x}
                          cy={p.y}
                          r={4}
                          fill={el.color}
                          stroke="#ffffff"
                          strokeWidth={1.5}
                        />
                      ))}
                    </g>
                  );
                }

                return null;
              })}

              {/* Active Drag Box Preview */}
              {dragBox && (
                <rect
                  x={Math.min(dragBox.start.x, dragBox.current.x)}
                  y={Math.min(dragBox.start.y, dragBox.current.y)}
                  width={Math.abs(dragBox.current.x - dragBox.start.x)}
                  height={Math.abs(dragBox.current.y - dragBox.start.y)}
                  rx={activeTool === "zone_circle" ? 9999 : 4}
                  fill="#4f8ef7"
                  fillOpacity={0.25}
                  stroke="#4f8ef7"
                  strokeWidth={2}
                  strokeDasharray="4 4"
                />
              )}

              {/* Active Polygon / Path Drawing Preview */}
              {drawingPoints.length > 0 && (
                <g>
                  <polyline
                    points={[
                      ...drawingPoints,
                      ...(hoverPoint ? [hoverPoint] : []),
                    ]
                      .map((p) => `${p.x},${p.y}`)
                      .join(" ")}
                    fill={
                      activeTool === "zone_polygon" ? "rgba(139,92,246,0.2)" : "none"
                    }
                    stroke="#a78bfa"
                    strokeWidth={2}
                    strokeDasharray="5 5"
                  />
                  {drawingPoints.map((p, i) => (
                    <circle
                      key={i}
                      cx={p.x}
                      cy={p.y}
                      r={4}
                      fill="#a78bfa"
                      stroke="#ffffff"
                      strokeWidth={1.5}
                    />
                  ))}
                </g>
              )}
            </svg>
            <RemoteElementMarks workspace={workspace} elements={sortedElements} />
            <LocationPresence workspace={workspace} zoom={zoom} />
          </div>
        </div>
      </div>
    </div>
  );
}

/** Collaborators' cursors and clicks on this map, in world coordinates. */
function LocationPresence({ workspace, zoom }: { workspace: string; zoom: number }) {
  const others = useCollaboratorsIn(workspace);
  const ripples = useRemoteRipples(workspace, zoom);
  return <RemoteCursors collaborators={others} workspace={workspace} ripples={ripples} zoom={zoom} />;
}

function LocationNameField({ workspace, children }: { workspace: string; children: React.ReactNode }) {
  const fields = useRemoteFields(workspace);
  return (
    <RemoteField field="name" who={fields.get("name")} className="flex fw-tag-below">
      {children}
    </RemoteField>
  );
}

/** Spots and links are drawn as a 28px pin centered on (x, y). */
const PIN_RADIUS = 18;

/**
 * Shapes and entities collaborators have selected: a ring in their color with
 * their name, like nodes in dialogue view (#72). Drawn in world coordinates
 * above the elements, never catching the pointer.
 */
function RemoteElementMarks({ workspace, elements }: { workspace: string; elements: LocationElement[] }) {
  const selections = useRemoteSelections(workspace);
  const byId = new Map<string, FieldEditor>();
  for (const sel of selections) {
    const prev = byId.get(sel.id);
    byId.set(sel.id, prev ? { color: prev.color, name: `${prev.name}, ${sel.name}` } : sel);
  }
  if (byId.size === 0) return null;
  return (
    <>
      {elements.map((el) => {
        const who = byId.get(el.id);
        if (!who || !el.visible) return null;
        const style = remoteVars(who);
        if (el.type === "spot" || el.type === "link") {
          return (
            <div
              key={el.id}
              className="fw-remote-mark fw-round"
              style={{ ...style, left: el.x - PIN_RADIUS, top: el.y - PIN_RADIUS, width: PIN_RADIUS * 2, height: PIN_RADIUS * 2 }}
            />
          );
        }
        if (el.type === "zone_polygon" || el.type === "path") {
          if (el.points.length < 2) return null;
          const xs = el.points.map((p) => p.x);
          const ys = el.points.map((p) => p.y);
          const minX = Math.min(...xs);
          const minY = Math.min(...ys);
          const pts = el.points.map((p) => `${p.x - minX + 8},${p.y - minY + 8}`).join(" ");
          const Shape = el.type === "path" ? "polyline" : "polygon";
          return (
            <div
              key={el.id}
              className="fw-remote-mark fw-bare"
              style={{
                ...style,
                left: minX - 8,
                top: minY - 8,
                width: Math.max(...xs) - minX + 16,
                height: Math.max(...ys) - minY + 16,
              }}
            >
              <svg width="100%" height="100%" style={{ overflow: "visible" }}>
                <Shape
                  points={pts}
                  fill="none"
                  stroke={who.color}
                  strokeWidth={el.type === "path" ? 7 : 5}
                  strokeOpacity={0.85}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
              </svg>
            </div>
          );
        }
        const pad = 4;
        return (
          <div
            key={el.id}
            className={`fw-remote-mark ${el.type === "zone_circle" ? "fw-round" : ""}`}
            style={{ ...style, left: el.x - pad, top: el.y - pad, width: el.width + pad * 2, height: el.height + pad * 2 }}
          />
        );
      })}
    </>
  );
}

/** Drops points that repeat the one before them, so every segment has a direction. */
function withoutRepeatedPoints(points: LocationPoint[]): LocationPoint[] {
  return points.filter((p, i) => i === 0 || p.x !== points[i - 1].x || p.y !== points[i - 1].y);
}
