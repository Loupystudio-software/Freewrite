import React, { createContext, memo, useContext, useEffect, useRef, useState } from "react";
import { Handle, NodeResizeControl, NodeResizer, Position, ResizeControlVariant, type NodeProps } from "@xyflow/react";
import { moodboardColor, type MoodboardItem, type MoodboardStroke, type Project } from "@freewrite/core";
import { Film, Globe, Image as ImageIcon, RotateCw } from "lucide-react";
import { useProjectStore } from "../../stores/projectStore";
import { projectBoardOps } from "../../stores/moodboardStore";
import type { BoardOps } from "../../features/drawing/boardParts";
import { MarkdownRenderer } from "../documents/markdownRenderer";
import { handleMarkdownKeyDown } from "../../features/richtext/markdownEditing";
import { openEntityLink } from "../documents/entityLinks";
import { StrokeSvg, strokeBox } from "../drawing/StrokeSvg";
import { mediaKind, VIDEO_MIN_SIDE } from "../../features/drawing/drawing";
import { youTubeEmbed } from "../../features/drawing/mediaFiles";
import { normalizeWebsiteUrl, websiteLabel } from "../../features/embeds/websiteEmbed";
import { OpenButton, useWebsiteView, WebsiteBody } from "../documents/WebsiteSection";
import { toast } from "../../stores/feedbackStore";

/** What every moodboard node needs from the editor around it. */
export interface BoardContextValue {
  boardId: string;
  /** Where edits go: the open project, or the quick notes file. */
  ops: BoardOps;
  readOnly: boolean;
  /** Link tool on: the whole node is a place to start or end a link. */
  linking: boolean;
  /** Note to open for editing as soon as it mounts (a new note). */
  editRequest: string | null;
  clearEditRequest: () => void;
}

export const BoardContext = createContext<BoardContextValue>({
  boardId: "",
  ops: projectBoardOps,
  readOnly: true,
  linking: false,
  editRequest: null,
  clearEditRequest: () => {},
});

/** The project a board comes from when it isn't the open one (quick notes). */
export const BoardProjectContext = createContext<Project | null>(null);

export interface ItemNodeData {
  [key: string]: unknown;
  item: MoodboardItem;
}

export interface StrokeNodeData {
  [key: string]: unknown;
  stroke: MoodboardStroke;
}

/**
 * With the link tool, a node is one big handle: drag from it to another node
 * to link them (connection mode is loose, so any handle can end a link).
 */
function LinkHandles() {
  const { linking } = useContext(BoardContext);
  return (
    <Handle
      type="source"
      position={Position.Top}
      isConnectable={linking}
      className={`fw-mb-link-handle${linking ? " fw-mb-link-handle-on" : ""}`}
    />
  );
}

/** Resizes an item and commits its new box when the drag ends. */
function ItemResizer({ item, selected, keepAspectRatio = false, minWidth = 60, minHeight = 40 }: {
  item: MoodboardItem;
  selected: boolean;
  keepAspectRatio?: boolean;
  minWidth?: number;
  minHeight?: number;
}) {
  const { boardId, ops: { patch }, readOnly } = useContext(BoardContext);
  return (
    <NodeResizer
      isVisible={selected && !readOnly}
      minWidth={minWidth}
      minHeight={minHeight}
      keepAspectRatio={keepAspectRatio}
      lineClassName="fw-mb-resize-line"
      handleClassName="fw-mb-resize-handle"
      onResizeEnd={(_e, p) =>
        patch(boardId, "items", {
          [item.id]: { position: { x: p.x, y: p.y }, size: { width: Math.round(p.width), height: Math.round(p.height) } },
        })
      }
    />
  );
}

export const NoteItemNode = memo(function NoteItemNode({ data, selected }: NodeProps) {
  const { item } = data as ItemNodeData;
  const { boardId, ops: { patch }, readOnly, editRequest, clearEditRequest } = useContext(BoardContext);
  const ownProject = useContext(BoardProjectContext);
  const openProject = useProjectStore((s) => s.project);
  const project = ownProject ?? openProject;
  const [editing, setEditing] = useState(false);
  // The text being typed lives here: the node's data only catches up a frame
  // later, which would otherwise swallow fast keystrokes.
  const [draft, setDraft] = useState(item.text);
  useEffect(() => {
    if (!editing) setDraft(item.text);
  }, [item.text, editing]);
  const color = moodboardColor(item.color, "yellow");

  useEffect(() => {
    if (editRequest === item.id && !readOnly) {
      setEditing(true);
      clearEditRequest();
    }
  }, [editRequest, item.id, readOnly, clearEditRequest]);

  return (
    <div
      className={`fw-mb-note h-full w-full rounded-md flex flex-col overflow-hidden text-fw-text transition-shadow ${
        selected ? "fw-mb-selected" : ""
      }`}
      style={{ ["--note" as string]: color }}
      onDoubleClick={(e) => {
        e.stopPropagation();
        if (!readOnly) setEditing(true);
      }}
    >
      <ItemResizer item={item} selected={selected} />
      <LinkHandles />
      {editing ? (
        <textarea
          autoFocus
          value={draft}
          onChange={(e) => {
            setDraft(e.target.value);
            patch(boardId, "items", { [item.id]: { text: e.target.value } });
          }}
          onBlur={() => setEditing(false)}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === "Escape" || (e.key === "Enter" && (e.ctrlKey || e.metaKey))) setEditing(false);
            else handleMarkdownKeyDown(e);
          }}
          placeholder="Write something… (Markdown)"
          className="nodrag nowheel flex-1 w-full resize-none bg-transparent p-3 text-[13px] leading-relaxed text-fw-text focus:outline-none"
        />
      ) : item.text.trim() && project ? (
        <div className="fw-note-markdown flex-1 overflow-hidden p-3 text-[13px] leading-relaxed break-words">
          <MarkdownRenderer content={item.text} project={project} onEntityClick={ownProject ? undefined : openEntityLink} />
        </div>
      ) : (
        <div className="flex-1 p-3 text-[13px] italic text-fw-muted">{readOnly ? "" : "Double-click to write"}</div>
      )}
    </div>
  );
});

function Caption({ item }: { item: MoodboardItem }) {
  if (!item.text.trim()) return null;
  return (
    <div className="absolute left-0 right-0 top-full mt-1 text-center text-[11px] text-fw-muted truncate pointer-events-none">
      {item.text}
    </div>
  );
}

export const ImageItemNode = memo(function ImageItemNode({ data, selected }: NodeProps) {
  const { item } = data as ItemNodeData;
  const [failed, setFailed] = useState(false);
  return (
    <div className={`fw-mb-media relative h-full w-full rounded-md ${selected ? "fw-mb-selected" : ""}`}>
      <ItemResizer item={item} selected={selected} keepAspectRatio minWidth={40} minHeight={30} />
      <LinkHandles />
      {item.url && !failed ? (
        <img
          src={item.url}
          alt={item.text || "Picture"}
          draggable={false}
          onError={() => setFailed(true)}
          className="h-full w-full rounded-md object-cover select-none pointer-events-none"
        />
      ) : (
        <div className="h-full w-full rounded-md border border-dashed border-fw-border flex flex-col items-center justify-center gap-1 text-fw-muted text-[11px]">
          <ImageIcon size={18} />
          {failed ? "Picture not found" : "No picture"}
        </div>
      )}
      <Caption item={item} />
    </div>
  );
});

/**
 * Video resizing: corners keep the video's shape, edges stretch one side
 * (handy for a letterboxed clip or a cropped YouTube frame).
 */
function VideoResizer({ item, selected }: { item: MoodboardItem; selected: boolean }) {
  const { boardId, ops: { patch }, readOnly } = useContext(BoardContext);
  if (!selected || readOnly) return null;
  const commit = (_e: unknown, p: { x: number; y: number; width: number; height: number }) =>
    patch(boardId, "items", {
      [item.id]: { position: { x: p.x, y: p.y }, size: { width: Math.round(p.width), height: Math.round(p.height) } },
    });
  const common = { minWidth: VIDEO_MIN_SIDE, minHeight: VIDEO_MIN_SIDE, onResizeEnd: commit };
  return (
    <>
      {(["top", "right", "bottom", "left"] as const).map((pos) => (
        <NodeResizeControl
          key={pos}
          position={pos}
          variant={ResizeControlVariant.Line}
          className="fw-mb-resize-line fw-mb-resize-large"
          {...common}
        />
      ))}
      {(["top-left", "top-right", "bottom-left", "bottom-right"] as const).map((pos) => (
        <NodeResizeControl
          key={pos}
          position={pos}
          keepAspectRatio
          className="fw-mb-resize-handle fw-mb-resize-large"
          {...common}
        />
      ))}
    </>
  );
}

export const VideoItemNode = memo(function VideoItemNode({ data, selected }: NodeProps) {
  const { item } = data as ItemNodeData;
  const { linking, readOnly } = useContext(BoardContext);
  const kind = mediaKind(item.url);
  const embed = kind === "youtube" ? youTubeEmbed(item.url) : null;
  // A video only takes the pointer once selected, so a click on it selects
  // the node and a drag moves it, like any other item.
  const live = selected && !linking;
  return (
    <div className={`fw-mb-media relative h-full w-full rounded-md bg-black ${selected ? "fw-mb-selected" : ""}`}>
      <LinkHandles />
      {embed ? (
        <iframe
          src={embed}
          title={item.text || "Video"}
          allow="encrypted-media; picture-in-picture; fullscreen"
          allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
          className="block h-full w-full rounded-md border-0 nodrag"
          style={{ pointerEvents: live ? "auto" : "none" }}
        />
      ) : item.url ? (
        <video
          src={item.url}
          controls={live}
          preload="metadata"
          playsInline
          className="block h-full w-full rounded-md object-contain nodrag"
          style={{ pointerEvents: live ? "auto" : "none" }}
        />
      ) : (
        <div className="h-full w-full rounded-md flex flex-col items-center justify-center gap-1 text-fw-muted text-[11px]">
          <Film size={18} />
          No video
        </div>
      )}
      {/* Grip to move the video while its controls have the pointer. It stops
          short of the corners so the resize handles stay reachable. */}
      {live && (
        <div className="fw-mb-video-grip absolute -top-6 left-4 right-4 h-5 flex items-center justify-center gap-1 rounded-t-md text-[10px] text-fw-muted cursor-move">
          {readOnly ? "drag here to move" : "drag here to move · corners resize · edges stretch"}
        </div>
      )}
      {/* Last, so the handles sit above the player. */}
      <VideoResizer item={item} selected={selected} />
      <Caption item={item} />
    </div>
  );
});

/** Smallest box a website node can be resized to. */
export const WEBSITE_NODE_MIN = { width: 220, height: 150 };

/**
 * A live web page (#163), with the same embed as a document Website section.
 * Like a video, the page only takes the pointer once the node is selected.
 */
export const WebsiteItemNode = memo(function WebsiteItemNode({ data, selected }: NodeProps) {
  const { item } = data as ItemNodeData;
  const { boardId, ops: { patch }, linking, readOnly } = useContext(BoardContext);
  const view = useWebsiteView(item.url);
  const [reloadKey, setReloadKey] = useState(0);
  const [draft, setDraft] = useState(item.url);
  const [editing, setEditing] = useState(false);
  useEffect(() => {
    if (!editing) setDraft(item.url);
  }, [item.url, editing]);
  const live = selected && !linking;
  const canEdit = live && !readOnly;

  const commit = () => {
    setEditing(false);
    const next = draft.trim();
    if (!next || next === item.url) {
      setDraft(item.url);
      return;
    }
    const url = normalizeWebsiteUrl(next);
    if (!url) {
      toast("That doesn't look like a web address.", "error");
      setDraft(item.url);
      return;
    }
    setDraft(url);
    if (url !== item.url) patch(boardId, "items", { [item.id]: { url } });
  };

  return (
    <div className={`fw-mb-media fw-mb-website relative h-full w-full rounded-md ${selected ? "fw-mb-selected" : ""}`}>
      <LinkHandles />
      <div className="flex h-full w-full flex-col overflow-hidden rounded-md border border-fw-border bg-fw-panel">
        <div className="flex h-7 shrink-0 items-center gap-1 border-b border-fw-border/60 bg-fw-bg/60 px-2 text-[11px] text-fw-muted">
          <Globe size={12} className="shrink-0 text-sky-400" />
          {canEdit ? (
            <input
              value={draft}
              onChange={(e) => {
                setEditing(true);
                setDraft(e.target.value);
              }}
              onFocus={() => setEditing(true)}
              onBlur={commit}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                if (e.key === "Escape") {
                  setDraft(item.url);
                  setEditing(false);
                  (e.target as HTMLInputElement).blur();
                }
              }}
              placeholder="https://example.com"
              spellCheck={false}
              className="nodrag nopan min-w-0 flex-1 rounded bg-transparent px-1 py-0.5 font-mono text-[11px] text-fw-text focus:bg-fw-bg focus:outline-none"
            />
          ) : (
            <span className="min-w-0 flex-1 truncate px-1 font-mono" title={view.url ?? undefined}>
              {view.url ? websiteLabel(view.url) : "No address"}
            </span>
          )}
          {live && view.framed && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setReloadKey((k) => k + 1);
              }}
              className="nodrag shrink-0 rounded p-1 hover:bg-fw-panel hover:text-fw-text"
              title="Reload the page"
            >
              <RotateCw size={11} />
            </button>
          )}
          {live && view.url && (
            <span className="nodrag shrink-0">
              <OpenButton url={view.url} />
            </span>
          )}
        </div>
        <div className={`min-h-0 flex-1 ${live ? "nodrag nowheel" : ""}`}>
          <WebsiteBody
            view={view}
            title={item.text}
            reloadKey={reloadKey}
            interactive={live}
            emptyHint={readOnly ? "No website set yet." : "Select this node and type a web address above."}
          />
        </div>
      </div>
      {live && (
        <div className="fw-mb-video-grip absolute -top-6 left-4 right-4 h-5 flex items-center justify-center gap-1 rounded-t-md text-[10px] text-fw-muted cursor-move">
          {readOnly ? "drag here to move" : "drag here to move · drag the edges to resize"}
        </div>
      )}
      {/* Last, so the handles sit above the page. */}
      <ItemResizer item={item} selected={selected} minWidth={WEBSITE_NODE_MIN.width} minHeight={WEBSITE_NODE_MIN.height} />
      <Caption item={item} />
    </div>
  );
});

export const StrokeNode = memo(function StrokeNode({ data, selected }: NodeProps) {
  const { stroke } = data as StrokeNodeData;
  return <StrokeSvg stroke={stroke} box={strokeBox(stroke)} selected={selected} />;
});

export const moodboardNodeTypes = {
  mbNote: NoteItemNode,
  mbImage: ImageItemNode,
  mbVideo: VideoItemNode,
  mbWebsite: WebsiteItemNode,
  mbStroke: StrokeNode,
};
