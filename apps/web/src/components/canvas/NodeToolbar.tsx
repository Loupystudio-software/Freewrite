import React from "react";
import { useSettingsStore } from "../../stores/settingsStore";
import type { NewEntryKind } from "../../stores/conversationStore";
import { MessageSquare, UserCheck, GitBranch, StickyNote, Grid3x3, Palette } from "lucide-react";
import { useShallow } from "zustand/react/shallow";

interface NodeToolbarProps {
  onAddNode: (type: NewEntryKind) => void;
  /** Whether the drawing bar (pen, background moodboard) shows beside this toolbar. */
  drawingOn?: boolean;
  onToggleDrawing?: () => void;
}

/** The DS4U entry kinds a writer adds by hand (START comes with the conversation). */
export const ENTRY_BUTTONS: {
  type: NewEntryKind;
  label: string;
  title: string;
  icon: React.ReactNode;
  color: string;
}[] = [
  {
    type: "entry",
    label: "Entry",
    title: "Add an entry spoken by the conversation's NPC",
    icon: <MessageSquare size={12} />,
    color: "hover:bg-blue-500/20 hover:text-blue-400 border-blue-700/40",
  },
  {
    type: "player",
    label: "Player entry",
    title: "Add an entry spoken by the player (a response menu item)",
    icon: <UserCheck size={12} />,
    color: "hover:bg-purple-500/20 hover:text-purple-400 border-purple-700/40",
  },
  {
    type: "group",
    label: "Group entry",
    title: "Add a group entry (DS4U IsGroup): never shown, groups links behind one condition. To box nodes together on the canvas, Ctrl-drag instead.",
    icon: <GitBranch size={12} />,
    color: "hover:bg-amber-500/20 hover:text-amber-400 border-amber-700/40",
  },
  {
    type: "note",
    label: "Note",
    title: "Add a note for the team (never exported)",
    icon: <StickyNote size={12} />,
    color: "hover:bg-yellow-500/20 hover:text-yellow-400 border-yellow-700/40",
  },
];

export function NodeToolbar({ onAddNode, drawingOn, onToggleDrawing }: NodeToolbarProps) {
  const { snapToGrid, toggleSnapToGrid } = useSettingsStore(
    useShallow((s) => ({ snapToGrid: s.snapToGrid, toggleSnapToGrid: s.toggleSnapToGrid }))
  );
  const buttons = ENTRY_BUTTONS;

  return (
    <div className="flex items-center gap-1 bg-fw-panel/90 backdrop-blur border border-fw-border rounded p-1 shadow-lg">
      <span className="text-[11px] font-semibold text-fw-muted uppercase px-2 tracking-wider">
        Add
      </span>
      {buttons.map((b) => (
        <button
          key={b.type}
          onClick={() => onAddNode(b.type)}
          className={`flex items-center gap-1.5 px-2.5 py-1 text-xs text-fw-text rounded border transition-colors ${b.color}`}
          title={b.title}
        >
          {b.icon}
          <span>{b.label}</span>
        </button>
      ))}
      <div className="w-px self-stretch bg-fw-border mx-1" />
      <button
        onClick={toggleSnapToGrid}
        aria-pressed={snapToGrid}
        className={`flex items-center gap-1.5 px-2 py-1 text-xs rounded border transition-colors ${
          snapToGrid
            ? "bg-fw-accent/20 text-fw-accent border-fw-accent/50"
            : "text-fw-muted border-fw-border hover:text-fw-text"
        }`}
        title={snapToGrid ? "Snap to grid: on" : "Snap to grid: off"}
      >
        <Grid3x3 size={12} />
        <span>Snap</span>
      </button>
      {onToggleDrawing && (
        <button
          onClick={onToggleDrawing}
          aria-pressed={!!drawingOn}
          className={`flex items-center gap-1.5 px-2 py-1 text-xs rounded border transition-colors ${
            drawingOn
              ? "bg-pink-500/20 text-pink-400 border-pink-500/50"
              : "text-fw-muted border-fw-border hover:text-fw-text"
          }`}
          title={drawingOn ? "Hide the drawing tools" : "Show the drawing tools (pen and background moodboard)"}
        >
          <Palette size={12} />
          <span>Draw</span>
        </button>
      )}
    </div>
  );
}
