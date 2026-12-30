import {
  Braces, Clapperboard, Compass, FileText, Film, FolderCog, List, MapPin, MessageSquare, Network, Palette, Sliders, StickyNote, Tag, User,
  type LucideIcon,
} from "lucide-react";
import type { SearchGroup, SearchKind, TextFileType } from "@freewrite/core";

export const GROUP_LABELS: Record<SearchGroup, string> = { dialogue: "Dialogue", documents: "Documents", other: "Other" };

export const KIND_META: Record<SearchKind, { label: string; icon: LucideIcon; color: string }> = {
  dialogueText: { label: "Dialogue text", icon: MessageSquare, color: "text-purple-400" },
  menuText: { label: "Menu text", icon: List, color: "text-indigo-400" },
  lua: { label: "Lua", icon: Braces, color: "text-amber-400" },
  sequence: { label: "Sequences", icon: Film, color: "text-sky-400" },
  notes: { label: "Titles & notes", icon: StickyNote, color: "text-yellow-400" },
  gdd: { label: "GDD", icon: FileText, color: "text-blue-400" },
  screenplay: { label: "Screenplays", icon: Clapperboard, color: "text-cyan-400" },
  map: { label: "Maps", icon: MapPin, color: "text-teal-400" },
  moodboard: { label: "Moodboards", icon: Palette, color: "text-pink-400" },
  graph: { label: "Relationship graphs", icon: Network, color: "text-violet-400" },
  actor: { label: "Actors", icon: User, color: "text-blue-400" },
  item: { label: "Quests & items", icon: Compass, color: "text-amber-400" },
  variable: { label: "Variables", icon: Sliders, color: "text-cyan-400" },
  field: { label: "Custom fields", icon: Tag, color: "text-emerald-400" },
  scripting: { label: "Scripting", icon: Braces, color: "text-amber-400" },
  project: { label: "Project", icon: FolderCog, color: "text-fw-accent" },
};

export const FILE_META: Record<TextFileType, { icon: LucideIcon; color: string }> = {
  conversation: KIND_META.dialogueText,
  document: KIND_META.gdd,
  location: KIND_META.map,
  moodboard: KIND_META.moodboard,
  graph: KIND_META.graph,
  actors: KIND_META.actor,
  items: KIND_META.item,
  variables: KIND_META.variable,
  scripting: KIND_META.scripting,
  project: KIND_META.project,
};
