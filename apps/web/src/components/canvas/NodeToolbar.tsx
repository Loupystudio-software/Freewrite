import React from "react";
import type { NewEntryKind } from "../../stores/conversationStore";
import { MessageSquare, UserCheck, GitBranch, StickyNote, Grid3x3, Palette } from "lucide-react";
import type { ToolItem, ToolTone } from "../../features/toolbar/editorToolbar";

/** The DS4U entry kinds a writer adds by hand (START comes with the conversation). */
export const ENTRY_BUTTONS: {
  type: NewEntryKind;
  label: string;
  title: string;
  icon: React.ReactNode;
  tone: ToolTone;
  shortcut?: string;
}[] = [
  {
    type: "entry",
    label: "Entry",
    title: "Add an entry spoken by the conversation's NPC",
    icon: <MessageSquare size={12} />,
    tone: "blue",
  },
  {
    type: "player",
    label: "Player entry",
    title: "Add an entry spoken by the player (a response menu item)",
    icon: <UserCheck size={12} />,
    tone: "purple",
  },
  {
    type: "group",
    label: "Group entry",
    title: "Add a group entry (DS4U IsGroup): never shown, groups links behind one condition. To box nodes together on the canvas, Ctrl-drag instead.",
    icon: <GitBranch size={12} />,
    tone: "amber",
  },
  {
    type: "note",
    label: "Note",
    title: "Add a note for the team, never exported (N)",
    icon: <StickyNote size={12} />,
    tone: "yellow",
    shortcut: "N",
  },
];

/** The dialogue canvas's "Add" tools for the shared tool menu (#165). A note shares its id with the moodboard's. */
export function entryToolItems(onAddNode: (type: NewEntryKind) => void): ToolItem[] {
  return ENTRY_BUTTONS.map((b) => ({
    id: b.type === "note" ? "add-note" : `add-${b.type}`,
    label: b.label,
    title: b.title,
    shortcut: b.shortcut,
    icon: b.icon,
    tone: b.tone,
    variant: "button",
    onClick: () => onAddNode(b.type),
  }));
}

/** Snap to grid, shared by every editor that snaps. */
export function snapToolItem(on: boolean, toggle: () => void, title?: string): ToolItem {
  return {
    id: "snap",
    label: "Snap",
    title: title ?? (on ? "Snap to grid: on" : "Snap to grid: off"),
    icon: <Grid3x3 size={12} />,
    variant: "button",
    pressed: on,
    onClick: toggle,
  };
}

/** Shows or hides the dialogue canvas's drawing tools. */
export function drawBarToolItem(on: boolean, toggle: () => void): ToolItem {
  return {
    id: "draw-bar",
    label: "Draw",
    title: on ? "Hide the drawing tools" : "Show the drawing tools (pen and background moodboard)",
    icon: <Palette size={12} />,
    variant: "button",
    tone: on ? "pink" : undefined,
    pressed: on,
    onClick: toggle,
  };
}
