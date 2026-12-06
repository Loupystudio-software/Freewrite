import React from "react";
import type { NewEntryKind } from "../../stores/conversationStore";
import { MessageSquare, UserCheck, GitBranch, StickyNote, Maximize2, BoxSelect } from "lucide-react";

interface CanvasContextMenuProps {
  x: number;
  y: number;
  /** Left out in a read-only view: only the view items are shown. */
  onAddNode?: (type: NewEntryKind) => void;
  /** Shown when nodes are selected: wraps a node group around them. */
  onGroupSelection?: () => void;
  onFitView: () => void;
  onClose: () => void;
}

export function CanvasContextMenu({
  x,
  y,
  onAddNode,
  onGroupSelection,
  onFitView,
  onClose,
}: CanvasContextMenuProps) {
  const menuItems: {
    type: NewEntryKind;
    label: string;
    icon: React.ReactNode;
  }[] = [
    { type: "entry", label: "Entry (NPC)", icon: <MessageSquare size={13} className="text-blue-400" /> },
    { type: "player", label: "Player entry", icon: <UserCheck size={13} className="text-purple-400" /> },
    { type: "group", label: "Group entry", icon: <GitBranch size={13} className="text-amber-400" /> },
    { type: "note", label: "Note", icon: <StickyNote size={13} className="text-yellow-400" /> },
  ];

  return (
    <div
      className="fw-pop-in fixed z-50 bg-fw-panel border border-fw-border rounded shadow-xl py-1 w-56 text-xs select-none"
      style={{ left: x, top: y }}
      onClick={(e) => e.stopPropagation()}
    >
      {onAddNode && (
      <>
      <div className="px-2.5 py-1 text-[10px] uppercase font-semibold text-fw-muted tracking-wider">
        Add
      </div>
      {menuItems.map((item) => (
        <button
          key={item.type}
          onClick={() => {
            onAddNode(item.type);
            onClose();
          }}
          className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-fw-bg text-fw-text text-left transition-colors"
        >
          {item.icon}
          <span>{item.label}</span>
        </button>
      ))}

      {onGroupSelection && (
        <button
          onClick={() => {
            onGroupSelection();
            onClose();
          }}
          className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-fw-bg text-fw-text text-left transition-colors"
          title="Draw a node group around the selected nodes (Ctrl+G)"
        >
          <BoxSelect size={13} className="text-slate-400" />
          <span>Group selected nodes</span>
          <span className="ml-auto text-[10px] text-fw-muted">Ctrl+G</span>
        </button>
      )}

      <div className="my-1 border-t border-fw-border" />
      <div className="px-2.5 pb-1 text-[10px] text-fw-muted">Ctrl-drag on the canvas to draw a node group.</div>
      <div className="my-1 border-t border-fw-border" />
      </>
      )}

      <button
        onClick={() => {
          onFitView();
          onClose();
        }}
        className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-fw-bg text-fw-muted hover:text-fw-text text-left transition-colors"
      >
        <Maximize2 size={13} />
        <span>Fit View</span>
      </button>
    </div>
  );
}
