import React, { useRef, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  Plus,
  Trash2,
  ArrowUp,
  ArrowDown,
  AtSign,
  Eye,
  Edit3,
  Columns,
  ListTree,
  CheckSquare,
  Table as TableIcon,
  Clapperboard,
  FileText,
  AlertCircle,
  GitBranch,
  ChevronsUpDown,
  Lock,
  Palette,
  MessageSquare,
  Network,
  Globe,
  Music,
  BookOpen,
} from "lucide-react";
import { ReferenceSection } from "./ReferenceSection";
import { ToolbarDock } from "../toolbar/EditorToolbar";
import { useEditorToolbar, type ToolGroup, type ToolItem } from "../../features/toolbar/editorToolbar";
import { WebsiteSection } from "./WebsiteSection";
import { MusicScore } from "./MusicScore";
import { ABC_GUIDE_URL } from "../../features/music/abc";
import type {
  DocumentSection,
  DocumentSectionType,
  NarrativeDocument,
  Project,
} from "@freewrite/core";
import { useDocumentStore } from "../../stores/documentStore";
import { useConversationStore } from "../../stores/conversationStore";
import { useProjectStore } from "../../stores/projectStore";
import { collaborationManager } from "../../features/collaboration/collaborationManager";
import { MarkdownRenderer } from "./markdownRenderer";
import { EntityReferenceModal } from "./EntityReferenceModal";
import { openEntityLink } from "./entityLinks";
import { convertSectionToConversation } from "./convertToFlow";
import { confirmAction, toast } from "../../stores/feedbackStore";
import { playUiSound } from "../../features/audio/uiSounds";
import { useCanEditFile, useLockedFiles } from "../../features/collaboration/roles";
import { useRemoteFields, type FieldEditor } from "../../features/presence/presence";
import { RemoteField, remoteVars } from "../presence/RemoteField";
import { toggleTodoLine } from "../../features/richtext/markdownInline";
import { handleMarkdownKeyDown } from "../../features/richtext/markdownEditing";
import { useShallow } from "zustand/react/shallow";
import { revealCopy, useDuplicate } from "../../features/duplicate/duplicate";

interface DocumentEditorProps {
  document: NarrativeDocument;
  project: Project;
}

type EditorMode = "edit" | "split" | "present";

/** Quick inserts for ABC notation in Music sections. */
const MUSIC_SNIPPETS = [
  { label: "|", text: " | ", title: "Bar line" },
  { label: "|: :|", text: " |: :| ", title: "Repeat" },
  { label: "z", text: "z2 ", title: "Rest (z, with a length)" },
  { label: '"C"', text: '"C"', title: "Chord symbol above the next note" },
  { label: "[CEG]", text: "[CEG]2 ", title: "Notes played together" },
  { label: "V:", text: "\nV:2 clef=bass\n", title: "New voice (another staff)" },
  { label: "w:", text: "\nw: ly-rics un-der the notes\n", title: "Lyrics for the line above" },
];

const SECTION_TYPE_META: Record<
  DocumentSectionType,
  { label: string; icon: React.ReactNode; badgeClass: string }
> = {
  text: {
    label: "Text",
    icon: <FileText size={12} />,
    badgeClass: "bg-slate-800 text-slate-300 border-slate-700",
  },
  todo: {
    label: "Checklist",
    icon: <CheckSquare size={12} />,
    badgeClass: "bg-emerald-950/60 text-emerald-300 border-emerald-800/60",
  },
  table: {
    label: "Table",
    icon: <TableIcon size={12} />,
    badgeClass: "bg-cyan-950/60 text-cyan-300 border-cyan-800/60",
  },
  screenplay: {
    label: "Screenplay",
    icon: <Clapperboard size={12} />,
    badgeClass: "bg-purple-950/60 text-purple-300 border-purple-800/60",
  },
  callout: {
    label: "Callout",
    icon: <AlertCircle size={12} />,
    badgeClass: "bg-amber-950/60 text-amber-300 border-amber-800/60",
  },
  moodboard: {
    label: "Moodboard",
    icon: <Palette size={12} />,
    badgeClass: "bg-pink-950/60 text-pink-300 border-pink-800/60",
  },
  conversation: {
    label: "Dialogue",
    icon: <MessageSquare size={12} />,
    badgeClass: "bg-blue-950/60 text-blue-300 border-blue-800/60",
  },
  relationships: {
    label: "Relationships",
    icon: <Network size={12} />,
    badgeClass: "bg-violet-950/60 text-violet-300 border-violet-800/60",
  },
  website: {
    label: "Website",
    icon: <Globe size={12} />,
    badgeClass: "bg-sky-950/60 text-sky-300 border-sky-800/60",
  },
  music: {
    label: "Music",
    icon: <Music size={12} />,
    badgeClass: "bg-teal-950/60 text-teal-300 border-teal-800/60",
  },
};

/** Sections that show a moodboard or a dialogue instead of Markdown (dialogues also in screenplays). */
const isReferenceSection = (type: DocumentSectionType) =>
  type === "moodboard" || type === "conversation" || type === "relationships";

/** Sections drawn by their own component instead of the Markdown editor. */
const hasOwnBody = (type: DocumentSectionType) => isReferenceSection(type) || type === "website";

export function DocumentEditor({ document, project }: DocumentEditorProps) {
  const { activeSectionId, setActiveSectionId, updateDocument, addSection, updateSection, removeSection, moveSection, toggleSectionCollapse, collapseAllSections, setViewMode } = useDocumentStore(
    useShallow((s) => ({ activeSectionId: s.activeSectionId, setActiveSectionId: s.setActiveSectionId, updateDocument: s.updateDocument, addSection: s.addSection, updateSection: s.updateSection, removeSection: s.removeSection, moveSection: s.moveSection, toggleSectionCollapse: s.toggleSectionCollapse, collapseAllSections: s.collapseAllSections, setViewMode: s.setViewMode }))
  );

  const { openConversation } = useConversationStore(
    useShallow((s) => ({ openConversation: s.openConversation }))
  );
  const { addConversation } = useProjectStore(
    useShallow((s) => ({ addConversation: s.addConversation }))
  );

  const [chosenMode, setMode] = useState<EditorMode>("split");
  // Without edit rights (read-only role, or a locked file) the document opens
  // in present mode, and folding sections only changes the local view.
  const editable = useCanEditFile(document.id);
  // Fields collaborators are typing in, keyed "title" or "<sectionId>:<part>".
  const remoteFields = useRemoteFields(`doc:${document.id}`);
  const sectionEditors = (sectionId: string): FieldEditor | undefined => {
    let found: FieldEditor | undefined;
    for (const [key, who] of remoteFields) {
      if (!key.startsWith(`${sectionId}:`)) continue;
      found = found ? { color: found.color, name: `${found.name}, ${who.name}` } : who;
    }
    return found;
  };
  const locked = useLockedFiles().has(document.id);
  const mode: EditorMode = editable ? chosenMode : "present";
  const [localFold, setLocalFold] = useState<Record<string, boolean>>({});
  // Music sections showing their score in edit mode (split and present always do).
  const [musicPreview, setMusicPreview] = useState<Record<string, boolean>>({});
  // A search match opened in a folded section unfolds it for this person only.
  const revealed = useDocumentStore((s) => s.revealedSectionId);
  const revealSection = useDocumentStore((s) => s.revealSection);
  const isFolded = (s: DocumentSection) => (editable ? !!s.collapsed : localFold[s.id] ?? !!s.collapsed);
  const isCollapsed = (s: DocumentSection) => s.id !== revealed && isFolded(s);
  const toggleCollapse = (docId: string, sectionId: string) => {
    if (sectionId === revealed) {
      revealSection(null);
      const shown = document.sections.find((x) => x.id === sectionId);
      if (shown && isFolded(shown)) return;
    }
    if (editable) return toggleSectionCollapse(docId, sectionId);
    const sec = document.sections.find((x) => x.id === sectionId);
    if (sec) setLocalFold((f) => ({ ...f, [sectionId]: !isCollapsed(sec) }));
  };
  const collapseAll = (docId: string, collapsed: boolean) => {
    revealSection(null);
    if (editable) return collapseAllSections(docId, collapsed);
    setLocalFold(Object.fromEntries(document.sections.map((x) => [x.id, collapsed])));
  };
  const [showOutline, setShowOutline] = useState(true);
  const [refTargetSectionId, setRefTargetSectionId] = useState<string | null>(null);
  const [convertedBanner, setConvertedBanner] = useState<string | null>(null);

  const sectionRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const textareaRefs = useRef<Record<string, HTMLTextAreaElement | null>>({});

  const allCollapsed =
    document.sections.length > 0 && document.sections.every((s) => isCollapsed(s));

  const handleScrollToSection = (sectionId: string) => {
    setActiveSectionId(sectionId);
    const el = sectionRefs.current[sectionId];
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  const handleInsertSnippet = (sectionId: string, snippet: string) => {
    const section = document.sections.find((s) => s.id === sectionId);
    if (!section) return;
    const ta = textareaRefs.current[sectionId];
    if (ta) {
      const start = ta.selectionStart ?? section.content.length;
      const end = ta.selectionEnd ?? section.content.length;
      const nextContent =
        section.content.slice(0, start) + snippet + section.content.slice(end);
      updateSection(document.id, sectionId, { content: nextContent });
      requestAnimationFrame(() => {
        ta.focus();
        const cursor = start + snippet.length;
        ta.setSelectionRange(cursor, cursor);
      });
    } else {
      updateSection(document.id, sectionId, {
        content: section.content ? `${section.content}\n${snippet}` : snippet,
      });
    }
  };

  const handleToggleTodoLine = (section: DocumentSection, lineIndex: number) => {
    if (!editable) return;
    const content = toggleTodoLine(section.content, lineIndex);
    if (content !== section.content) updateSection(document.id, section.id, { content });
  };

  const handleEntityClick = openEntityLink;

  const handleConvertToFlow = (section: DocumentSection) => {
    const conv = convertSectionToConversation(
      section.title || document.title,
      section.content,
      project
    );
    addConversation(conv);
    collaborationManager.syncConversation(conv);
    setConvertedBanner(`Converted "${section.title}" to Flow "${conv.title}" (${conv.entries.length - 1} entries).`);
    openConversation(conv.id);
    setViewMode("canvas");
  };

  // Ctrl+D copies the selected section below itself.
  useDuplicate("editor", () => {
    if (!document.sections.some((s) => s.id === activeSectionId)) return false;
    if (!editable) {
      toast("This document is locked, so its sections can't be duplicated.", "warning");
      return true;
    }
    const id = useDocumentStore.getState().duplicateSection(document.id, activeSectionId!);
    playUiSound("create");
    revealCopy("data-section-id", id);
    return true;
  });

  // The shared tool menu (#165): Outline, Edit / Split / Present, Add section.
  const modeItem = (m: EditorMode, label: string, title: string, icon: React.ReactNode): ToolItem => ({
    id: `doc-mode-${m}`,
    label,
    title,
    icon,
    variant: "button",
    pressed: mode === m,
    onClick: () => setMode(m),
  });
  const toolGroups: ToolGroup[] = [
    {
      id: "view",
      items: [
        {
          id: "side-panel",
          label: "Outline",
          title: showOutline ? "Hide the document outline" : "Show the document outline",
          icon: <ListTree size={12} />,
          variant: "button",
          pressed: showOutline,
          onClick: () => setShowOutline((v) => !v),
        },
      ],
    },
  ];
  if (editable) {
    toolGroups.push(
      {
        id: "mode",
        items: [
          modeItem("edit", "Edit", "Edit mode", <Edit3 size={12} />),
          modeItem("split", "Split", "Split edit and preview", <Columns size={12} />),
          modeItem("present", "Present", "Presentation / reader mode", <Eye size={12} />),
        ],
      },
      {
        id: "add",
        label: "Add",
        items: [
          {
            id: "add-section",
            label: "Section",
            title: "Add a new text section",
            icon: <Plus size={12} />,
            tone: "sky",
            variant: "button",
            onClick: () => addSection(document.id, { type: "text" }),
          },
        ],
      }
    );
  }
  useEditorToolbar(toolGroups, { docked: true });

  return (
    <div className="fw-backdrop-tinted flex-1 flex flex-col h-full bg-fw-bg overflow-hidden select-text">
      {/* Document Top Toolbar */}
      <div className="h-11 bg-fw-panel border-b border-fw-border px-3 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <RemoteField
            field="title"
            who={remoteFields.get("title")}
            className="flex min-w-[160px] flex-1 max-w-md fw-tag-below"
          >
            <input
              readOnly={!editable}
              value={document.title}
              onChange={(e) =>
                updateDocument(document.id, { title: e.target.value })
              }
              className="bg-transparent text-sm font-semibold text-fw-strong focus:outline-none focus:bg-fw-bg px-2 py-1 rounded border border-transparent focus:border-fw-border w-full"
              placeholder="Document Title"
            />
          </RemoteField>

          <span className="text-[10px] uppercase tracking-wider px-2 py-0.5 rounded bg-fw-bg border border-fw-border text-fw-muted shrink-0">
            {document.category.replace("_", " ")}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {!editable && (
            <span
              className="flex items-center gap-1 px-2 py-0.5 text-[11px] text-fw-muted"
              title={locked ? "Only managers and the host can edit a locked document" : "Your role is read-only"}
            >
              {locked ? <Lock size={12} className="text-amber-400" /> : <Eye size={12} />}
              {locked ? "Locked" : "Read-only"}
            </span>
          )}
          <button
            onClick={() => collapseAll(document.id, !allCollapsed)}
            className="flex items-center gap-1 px-2 py-1 text-xs text-fw-muted hover:text-fw-text bg-fw-bg border border-fw-border rounded transition-colors"
            title={allCollapsed ? "Expand All Sections" : "Collapse All Sections"}
          >
            <ChevronsUpDown size={13} />
            <span className="hidden md:inline">
              {allCollapsed ? "Expand All" : "Collapse All"}
            </span>
          </button>
          <ToolbarDock />
        </div>
      </div>

      {convertedBanner && (
        <div className="bg-emerald-950/60 border-b border-emerald-800/60 px-4 py-1.5 text-xs text-emerald-300 flex items-center justify-between">
          <span>{convertedBanner}</span>
          <button
            onClick={() => setConvertedBanner(null)}
            className="text-emerald-400 hover:underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Main Workspace: Outline + Modular Sections */}
      <div className="flex-1 flex overflow-hidden">
        {/* Outline / Table of Contents */}
        {showOutline && (
          <div className="w-52 bg-fw-panel/60 border-r border-fw-border flex flex-col shrink-0 overflow-y-auto">
            <div className="px-3 py-2 text-[10px] font-semibold uppercase tracking-wider text-fw-muted border-b border-fw-border/60">
              Document Outline ({document.sections.length})
            </div>
            <div className="p-1.5 space-y-0.5 flex-1">
              {document.sections.length === 0 ? (
                <div className="text-[11px] text-fw-muted/60 px-2 py-3 text-center">
                  No sections yet
                </div>
              ) : (
                document.sections.map((sec) => {
                  const isSelected = sec.id === activeSectionId;
                  const editing = sectionEditors(sec.id);
                  const indent =
                    sec.level === 1 ? "pl-2" : sec.level === 2 ? "pl-5" : "pl-8";
                  return (
                    <button
                      key={sec.id}
                      onClick={() => handleScrollToSection(sec.id)}
                      className={`w-full flex items-center gap-1.5 ${indent} pr-2 py-1 rounded text-left text-xs transition-colors ${
                        isSelected
                          ? "bg-fw-bg text-fw-accent font-medium"
                          : "text-fw-muted hover:text-fw-text hover:bg-fw-bg/50"
                      }`}
                    >
                      {isCollapsed(sec) ? (
                        <ChevronRight size={11} className="shrink-0 opacity-60" />
                      ) : (
                        <ChevronDown size={11} className="shrink-0 opacity-60" />
                      )}
                      <span className="truncate flex-1">
                        {sec.title || "Untitled Section"}
                      </span>
                      {editing && (
                        <span
                          className="fw-remote-dot w-2 h-2 rounded-full shrink-0"
                          style={{ background: editing.color }}
                          title={`${editing.name} editing`}
                        />
                      )}
                    </button>
                  );
                })
              )}
            </div>

            {/* Quick Add Section Types */}
            <div className="p-2 border-t border-fw-border/60 space-y-1">
              <div className="text-[10px] uppercase tracking-wider text-fw-muted px-1 mb-1">
                Quick Insert
              </div>
              <div className="grid grid-cols-2 gap-1">
                <button
                  onClick={() =>
                    addSection(document.id, {
                      title: "Action Checklist",
                      type: "todo",
                    })
                  }
                  className="flex items-center gap-1 px-1.5 py-1 text-[11px] bg-fw-bg border border-fw-border rounded text-fw-muted hover:text-fw-text"
                >
                  <CheckSquare size={11} /> Todo
                </button>
                <button
                  onClick={() =>
                    addSection(document.id, {
                      title: "Data Table",
                      type: "table",
                    })
                  }
                  className="flex items-center gap-1 px-1.5 py-1 text-[11px] bg-fw-bg border border-fw-border rounded text-fw-muted hover:text-fw-text"
                >
                  <TableIcon size={11} /> Table
                </button>
                <button
                  onClick={() =>
                    addSection(document.id, {
                      title: "Scene Dialogue",
                      type: "screenplay",
                    })
                  }
                  className="flex items-center gap-1 px-1.5 py-1 text-[11px] bg-fw-bg border border-fw-border rounded text-purple-300 hover:text-purple-200"
                >
                  <Clapperboard size={11} /> Screenplay
                </button>
                <button
                  onClick={() => addSection(document.id, { title: "Website", type: "website" })}
                  className="flex items-center gap-1 px-1.5 py-1 text-[11px] bg-fw-bg border border-fw-border rounded text-sky-300 hover:text-sky-200"
                >
                  <Globe size={11} /> Website
                </button>
                <button
                  onClick={() => addSection(document.id, { title: "Dialogue", type: "conversation" })}
                  className="flex items-center gap-1 px-1.5 py-1 text-[11px] bg-fw-bg border border-fw-border rounded text-blue-300 hover:text-blue-200"
                >
                  <MessageSquare size={11} /> Dialogue
                </button>
                {/* Every document can hold every section type. */}
                <button
                  onClick={() => addSection(document.id, { title: "Moodboard", type: "moodboard" })}
                  className="flex items-center gap-1 px-1.5 py-1 text-[11px] bg-fw-bg border border-fw-border rounded text-pink-300 hover:text-pink-200"
                >
                  <Palette size={11} /> Moodboard
                </button>
                <button
                  onClick={() =>
                    addSection(document.id, { title: "Relationships", type: "relationships", linkedEntityIds: ["project"] })
                  }
                  className="flex items-center gap-1 px-1.5 py-1 text-[11px] bg-fw-bg border border-fw-border rounded text-violet-300 hover:text-violet-200"
                >
                  <Network size={11} /> Relations
                </button>
                <button
                  onClick={() => addSection(document.id, { title: "Music", type: "music" })}
                  className="flex items-center gap-1 px-1.5 py-1 text-[11px] bg-fw-bg border border-fw-border rounded text-teal-300 hover:text-teal-200"
                >
                  <Music size={11} /> Music
                </button>
                {/* 10 buttons in every category: keeps the 2-column grid even. */}
                <button
                  onClick={() => addSection(document.id, { type: "text" })}
                  className="flex items-center gap-1 px-1.5 py-1 text-[11px] bg-fw-bg border border-fw-border rounded text-fw-muted hover:text-fw-text"
                >
                  <FileText size={11} /> Text
                </button>
                <button
                  onClick={() => addSection(document.id, { title: "Note", type: "callout" })}
                  className="flex items-center gap-1 px-1.5 py-1 text-[11px] bg-fw-bg border border-fw-border rounded text-amber-300 hover:text-amber-200"
                >
                  <AlertCircle size={11} /> Callout
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Document Page Canvas */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-8 py-6">
          <div className="max-w-4xl mx-auto space-y-4 pb-20">
            {document.sections.length === 0 ? (
              <div className="border border-dashed border-fw-border rounded-lg p-10 text-center">
                <div className="text-sm text-fw-muted mb-3">
                  This document has no chapters or sections yet.
                </div>
                <button
                  onClick={() => addSection(document.id, { title: "Chapter 1" })}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-fw-accent text-white rounded text-xs hover:bg-fw-accent-hover"
                >
                  <Plus size={14} /> Add First Section
                </button>
              </div>
            ) : (
              document.sections.map((section, idx) => {
                const isSelected = section.id === activeSectionId;
                const editing = sectionEditors(section.id);
                const typeMeta = SECTION_TYPE_META[section.type] || SECTION_TYPE_META.text;
                const levelIndent =
                  section.level === 1
                    ? ""
                    : section.level === 2
                    ? "ml-4"
                    : "ml-8";
                const titleSize =
                  section.level === 1
                    ? "text-base font-bold"
                    : section.level === 2
                    ? "text-sm font-semibold"
                    : "text-xs font-semibold uppercase tracking-wide";

                return (
                  <div
                    key={section.id}
                    data-section-id={section.id}
                    ref={(el) => {
                      sectionRefs.current[section.id] = el;
                    }}
                    onClick={() => setActiveSectionId(section.id)}
                    className={`${levelIndent} rounded-md border transition-colors ${
                      section.type === "callout"
                        ? "bg-amber-950/15 border-amber-800/50"
                        : "bg-fw-panel border-fw-border"
                    } ${isSelected ? "ring-1 ring-fw-accent/60" : ""} ${editing ? "fw-remote-within" : ""}`}
                    style={remoteVars(editing)}
                  >
                    {/* Collapsible Section Header (Articy:Draft style: click title/bar to collapse) */}
                    <div
                      onClick={() =>
                        toggleCollapse(document.id, section.id)
                      }
                      className="flex items-center justify-between gap-2 px-3 py-2 cursor-pointer hover:bg-fw-bg/40 rounded-t-md select-none"
                      title="Click to collapse or expand section"
                    >
                      <div className="flex items-center gap-2 min-w-0 flex-1">
                        {isCollapsed(section) ? (
                          <ChevronRight size={15} className="text-fw-muted shrink-0" />
                        ) : (
                          <ChevronDown size={15} className="text-fw-muted shrink-0" />
                        )}

                        {mode === "present" ? (
                          <span className={`${titleSize} text-fw-strong truncate`}>
                            {section.title || "Untitled Section"}
                          </span>
                        ) : (
                          <RemoteField
                            field={`${section.id}:title`}
                            who={remoteFields.get(`${section.id}:title`)}
                            className="flex min-w-[120px] flex-1"
                          >
                            <input
                              value={section.title}
                              onClick={(e) => e.stopPropagation()}
                              onChange={(e) =>
                                updateSection(document.id, section.id, {
                                  title: e.target.value,
                                })
                              }
                              className={`bg-transparent ${titleSize} text-fw-strong focus:outline-none focus:bg-fw-bg px-1.5 py-0.5 rounded w-full`}
                              placeholder="Section title..."
                            />
                          </RemoteField>
                        )}

                        <span
                          className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] border shrink-0 ${typeMeta.badgeClass}`}
                        >
                          {typeMeta.icon}
                          <span>{typeMeta.label}</span>
                        </span>
                      </div>

                      {/* Section Actions */}
                      {mode !== "present" && (
                        <div
                          className="flex items-center gap-1 shrink-0"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <RemoteField
                            field={`${section.id}:level`}
                            who={remoteFields.get(`${section.id}:level`)}
                            className="inline-flex"
                          >
                            <select
                              value={section.level}
                              onChange={(e) =>
                                updateSection(document.id, section.id, {
                                  level: Number(e.target.value),
                                })
                              }
                              className="bg-fw-bg border border-fw-border rounded text-[10px] text-fw-muted px-1 py-0.5 focus:outline-none"
                              title="Heading Level"
                            >
                              <option value={1}>H1</option>
                              <option value={2}>H2</option>
                              <option value={3}>H3</option>
                            </select>
                          </RemoteField>

                          <RemoteField
                            field={`${section.id}:type`}
                            who={remoteFields.get(`${section.id}:type`)}
                            className="inline-flex"
                          >
                            <select
                              value={section.type}
                              onChange={(e) =>
                                updateSection(document.id, section.id, {
                                  type: e.target.value as DocumentSectionType,
                                })
                              }
                              className="bg-fw-bg border border-fw-border rounded text-[10px] text-fw-muted px-1 py-0.5 focus:outline-none"
                              title="Section Type"
                            >
                              <option value="text">Text</option>
                              <option value="todo">Checklist</option>
                              <option value="table">Table</option>
                              <option value="screenplay">Screenplay</option>
                              <option value="callout">Callout</option>
                              <option value="website">Website</option>
                              <option value="conversation">Dialogue</option>
                              <option value="moodboard">Moodboard</option>
                              <option value="relationships">Relationships</option>
                              <option value="music">Music</option>
                            </select>
                          </RemoteField>

                          {section.type === "screenplay" && (
                            <button
                              onClick={() => handleConvertToFlow(section)}
                              className="flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] bg-purple-950/70 text-purple-300 border border-purple-700/60 hover:bg-purple-900/80 transition-colors"
                              title="Articy Convert-to-Flow: Create a branching Conversation from this script"
                            >
                              <GitBranch size={11} />
                              <span>To Flow</span>
                            </button>
                          )}

                          <button
                            onClick={() => moveSection(document.id, section.id, "up")}
                            disabled={idx === 0}
                            className="p-1 text-fw-muted hover:text-fw-text disabled:opacity-30"
                            title="Move Section Up"
                          >
                            <ArrowUp size={12} />
                          </button>
                          <button
                            onClick={() => moveSection(document.id, section.id, "down")}
                            disabled={idx === document.sections.length - 1}
                            className="p-1 text-fw-muted hover:text-fw-text disabled:opacity-30"
                            title="Move Section Down"
                          >
                            <ArrowDown size={12} />
                          </button>
                          <button
                            onClick={() => {
                              void confirmAction({
                                title: "Delete section?",
                                message: `"${section.title || "Untitled"}" will be removed from this document.`,
                                confirmLabel: "Delete",
                                danger: true,
                              }).then((ok) => {
                                if (!ok) return;
                                removeSection(document.id, section.id);
                                playUiSound("delete");
                              });
                            }}
                            className="p-1 text-fw-muted hover:text-fw-error"
                            title="Delete Section"
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Section Body (Hidden when collapsed) */}
                    {!isCollapsed(section) && (
                      <div className="border-t border-fw-border/60">
                        {isReferenceSection(section.type) && (
                          <ReferenceSection
                            section={section}
                            project={project}
                            canPick={editable && mode !== "present"}
                            onPick={(id) =>
                              updateSection(document.id, section.id, { linkedEntityIds: id ? [id] : [] })
                            }
                          />
                        )}
                        {section.type === "website" && (
                          <WebsiteSection
                            section={section}
                            canEdit={editable && mode !== "present"}
                            who={remoteFields.get(`${section.id}:content`)}
                            onChange={(patch) => updateSection(document.id, section.id, patch)}
                          />
                        )}
                        {/* Music toolbar: snippets, preview toggle, notation guide */}
                        {mode !== "present" && section.type === "music" && (
                          <div className="flex items-center gap-1 px-3 py-1 bg-fw-bg/50 border-b border-fw-border/40 text-[11px] text-fw-muted flex-wrap">
                            {MUSIC_SNIPPETS.map((s) => (
                              <button
                                key={s.label}
                                type="button"
                                onClick={() => handleInsertSnippet(section.id, s.text)}
                                className="px-1.5 py-0.5 hover:text-fw-text hover:bg-fw-panel rounded font-mono"
                                title={s.title}
                              >
                                {s.label}
                              </button>
                            ))}
                            <a
                              href={ABC_GUIDE_URL}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="flex items-center gap-1 px-1.5 py-0.5 hover:text-fw-text hover:bg-fw-panel rounded no-underline text-fw-muted"
                              title="How to write ABC notation (opens in your browser)"
                            >
                              <BookOpen size={11} /> ABC guide
                            </a>
                            {mode === "edit" && (
                              <button
                                type="button"
                                onClick={() =>
                                  setMusicPreview((p) => ({ ...p, [section.id]: !p[section.id] }))
                                }
                                className={`ml-auto flex items-center gap-1 px-2 py-0.5 border rounded transition-colors ${
                                  musicPreview[section.id]
                                    ? "bg-fw-accent/20 border-fw-accent text-fw-text"
                                    : "bg-fw-panel border-fw-border hover:text-fw-text hover:border-fw-accent"
                                }`}
                                title="Show the score under the notation"
                              >
                                <Eye size={11} />
                                <span>Preview</span>
                              </button>
                            )}
                          </div>
                        )}
                        {/* Formatting & Entity Linking Bar in Edit/Split */}
                        {mode !== "present" && !hasOwnBody(section.type) && section.type !== "music" && (
                          <div className="flex items-center gap-1 px-3 py-1 bg-fw-bg/50 border-b border-fw-border/40 text-[11px] text-fw-muted flex-wrap">
                            <button
                              type="button"
                              onClick={() =>
                                handleInsertSnippet(section.id, "**bold** ")
                              }
                              className="px-1.5 py-0.5 hover:text-fw-text hover:bg-fw-panel rounded font-bold"
                              title="Bold"
                            >
                              B
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                handleInsertSnippet(section.id, "*italic* ")
                              }
                              className="px-1.5 py-0.5 hover:text-fw-text hover:bg-fw-panel rounded italic"
                              title="Italic"
                            >
                              I
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                handleInsertSnippet(section.id, "\n- [ ] Task item")
                              }
                              className="px-1.5 py-0.5 hover:text-fw-text hover:bg-fw-panel rounded flex items-center gap-1"
                              title="Insert Checklist Item"
                            >
                              <CheckSquare size={11} /> Todo
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                handleInsertSnippet(
                                  section.id,
                                  "\n| Col 1 | Col 2 |\n| --- | --- |\n| A | B |"
                                )
                              }
                              className="px-1.5 py-0.5 hover:text-fw-text hover:bg-fw-panel rounded flex items-center gap-1"
                              title="Insert Markdown Table"
                            >
                              <TableIcon size={11} /> Table
                            </button>
                            <button
                              type="button"
                              onClick={() => setRefTargetSectionId(section.id)}
                              className="ml-auto flex items-center gap-1 px-2 py-0.5 bg-fw-panel border border-fw-border rounded text-fw-accent hover:text-fw-strong hover:border-fw-accent transition-colors"
                              title="Link Actor, Conversation, Node, Quest, or Variable"
                            >
                              <AtSign size={11} />
                              <span>Link Entity</span>
                            </button>
                          </div>
                        )}

                        {!hasOwnBody(section.type) && (
                        <div
                          className={`grid ${
                            mode === "split"
                              ? "grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-fw-border/60"
                              : "grid-cols-1"
                          }`}
                        >
                          {mode !== "present" && (
                            <RemoteField
                              field={`${section.id}:content`}
                              who={remoteFields.get(`${section.id}:content`)}
                              className="m-3"
                            >
                              <textarea
                                ref={(el) => {
                                  textareaRefs.current[section.id] = el;
                                }}
                                value={section.content}
                                onChange={(e) =>
                                  updateSection(document.id, section.id, {
                                    content: e.target.value,
                                  })
                                }
                                onKeyDown={(e) => {
                                  // Lists, to-dos and tables continue on Enter (not screenplay or ABC).
                                  if (section.type !== "screenplay" && section.type !== "music") handleMarkdownKeyDown(e);
                                }}
                                rows={Math.max(
                                  4,
                                  Math.min(18, section.content.split("\n").length + 1)
                                )}
                                placeholder={
                                  section.type === "screenplay"
                                    ? "GUARD: Halt! Who goes there?\n(The guard raises his lantern.)\nPLAYER: Just passing through."
                                    : section.type === "music"
                                    ? "X:1\nT:Title\nM:4/4\nL:1/8\nK:C\nCDEF GABc |"
                                    : "Write Markdown content here..."
                                }
                                className="block w-full bg-fw-bg/60 border border-fw-border/60 rounded p-2.5 text-xs font-mono text-fw-text focus:outline-none focus:border-fw-accent resize-y leading-relaxed"
                              />
                            </RemoteField>
                          )}

                          {section.type === "music" &&
                            (mode === "split" || mode === "present" || musicPreview[section.id]) && (
                            <div className="p-4 bg-fw-panel/40 min-w-0">
                              <MusicScore abc={section.content} />
                            </div>
                          )}
                          {section.type !== "music" && (mode === "split" || mode === "present") && (
                            <div className="p-4 bg-fw-panel/40">
                              <MarkdownRenderer
                                content={section.content}
                                sectionType={section.type as "text" | "todo" | "table" | "screenplay" | "callout"}
                                project={project}
                                onToggleTodo={(lineIdx) =>
                                  handleToggleTodoLine(section, lineIdx)
                                }
                                onEntityClick={handleEntityClick}
                              />
                            </div>
                          )}
                        </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}

            {/* Add Section Footer */}
            {mode !== "present" && document.sections.length > 0 && (
              <div className="flex items-center justify-center gap-2 pt-2">
                <button
                  onClick={() => addSection(document.id, { type: "text" })}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-xs bg-fw-panel border border-fw-border rounded hover:border-fw-accent text-fw-muted hover:text-fw-text transition-colors"
                >
                  <Plus size={13} /> Add Text Section
                </button>
                {document.category !== "gdd" && (
                <button
                  onClick={() =>
                    addSection(document.id, {
                      title: "New Scene",
                      type: "screenplay",
                    })
                  }
                  className="flex items-center gap-1.5 px-3 py-1.5 text-xs bg-fw-panel border border-fw-border rounded hover:border-purple-500 text-purple-300/90 hover:text-purple-200 transition-colors"
                >
                  <Clapperboard size={13} /> Add Screenplay Scene
                </button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Entity Reference Picker Modal */}
      {refTargetSectionId && (
        <EntityReferenceModal
          project={project}
          onSelect={(token) => handleInsertSnippet(refTargetSectionId, token)}
          onClose={() => setRefTargetSectionId(null)}
        />
      )}
    </div>
  );
}
