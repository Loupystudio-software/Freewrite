import React, { useEffect, useMemo, useState } from "react";
import { guardProjectFiles, useCanUseProjectFiles, HOST_ONLY_HINT } from "../../features/collaboration/fileAccess";
import { type Conversation, type Location, type Moodboard, type NarrativeDocument, type RelationshipGraph } from "@freewrite/core";
import {
  ChevronRight,
  Folder,
  FolderOpen,
  FilePlus,
  Plus,
  Trash2,
  MessageSquare,
  FileText,
  MapPin,
  Lock,
  Unlock,
  Palette,
  Network,
  X,
} from "lucide-react";
import { CLOSE_PROJECT_KEYS, requestCloseProject } from "../../features/project/closeProject";
import { useProjectStore } from "../../stores/projectStore";
import { useConversationStore } from "../../stores/conversationStore";
import { useDocumentStore } from "../../stores/documentStore";
import { useLocationStore } from "../../stores/locationStore";
import { useMoodboardStore } from "../../stores/moodboardStore";
import { PROJECT_GRAPH_ID, useRelationshipStore } from "../../stores/relationshipStore";
import { pickAndOpenFile } from "../../features/welcome/openFile";
import { playFoldSound, playUiSound } from "../../features/audio/uiSounds";
import { toast, confirmAction } from "../../stores/feedbackStore";
import { collaborationManager } from "../../features/collaboration/collaborationManager";
import { roleCan, useLockedFiles, useMyRole } from "../../features/collaboration/roles";
import {
  useFileOccupants,
  useHoverTypingSound,
  useSidebarRumbles,
  type FileOccupant,
  type Rumble,
} from "../../features/presence/presence";
import { useSettingsStore } from "../../stores/settingsStore";
import { safeColor } from "../../features/cursors/cursorSkins";
import {
  buildPathTree,
  CONVERSATION_SEPARATOR,
  leavesOf,
  NAME_SEPARATOR,
  splitPath,
  type PathNode,
} from "../../features/naming/pathTree";
import { useShallow } from "zustand/react/shallow";
import { sameItemsBy, useProjectSelector } from "../../stores/projectSelectors";

const sameConversations = sameItemsBy<Conversation>("id", "title");
const sameDocuments = sameItemsBy<NarrativeDocument>("id", "title");
const sameBoards = sameItemsBy<Moodboard>("id", "title");
const sameGraphs = sameItemsBy<RelationshipGraph>("id", "title");
const sameLocations = sameItemsBy<Location>("id", "name", "parentId", "color");

/** Pixels each folder level is indented by. */
const INDENT = 12;

/** Fold-state keys of the folders around a name ("doc:Lore" for "Lore/Elves"). */
function ancestorKeys(prefix: string, name: string | undefined, separator: string): string[] {
  if (!name) return [];
  const parts = splitPath(name, separator).slice(0, -1);
  return parts.map((_, i) => prefix + parts.slice(0, i + 1).join(separator));
}

/**
 * Names that hold "/" nest in folders, like DS4U's conversation picker:
 * "PHONE/LoveLetter" sits in a "PHONE" folder. Conversations, documents and
 * locations all use it; `groupKey` keeps each section's fold state apart.
 */
function PathTree<T>({
  node,
  depth,
  groupKey,
  noun,
  collapsed,
  onToggleGroup,
  renderLeaf,
  renderGroupExtras,
}: {
  node: PathNode<T>;
  depth: number;
  groupKey: (path: string) => string;
  noun: string;
  collapsed: ReadonlySet<string>;
  onToggleGroup: (key: string) => void;
  renderLeaf: (item: T, segment: string, depth: number) => React.ReactNode;
  renderGroupExtras: (items: T[]) => React.ReactNode;
}) {
  return (
    <ul className="space-y-0.5" role={depth === 0 ? "tree" : "group"}>
      {node.children.map((child) => {
        if (child.item !== undefined) return renderLeaf(child.item, child.segment, depth);
        const key = groupKey(child.path);
        const open = !collapsed.has(key);
        const items = leavesOf(child);
        return (
          <li key={`group:${child.path}`} role="treeitem" aria-expanded={open} data-testid={`${noun}-group`}>
            <button
              type="button"
              data-sound="off"
              onClick={() => onToggleGroup(key)}
              style={{ paddingLeft: 4 + depth * INDENT }}
              className="w-full flex items-center gap-1 pr-2 py-1.5 rounded-sm text-xs text-fw-text hover:bg-fw-bg transition-colors text-left"
              title={`${child.path} (${items.length} ${noun}${items.length === 1 ? "" : "s"})`}
            >
              <ChevronRight
                size={11}
                className={`shrink-0 text-fw-muted transition-transform duration-200 ${open ? "rotate-90" : ""}`}
              />
              {open ? (
                <FolderOpen size={13} className="shrink-0 opacity-70" />
              ) : (
                <Folder size={13} className="shrink-0 opacity-70" />
              )}
              <span className="truncate">{child.segment}</span>
              {!open && (
                <>
                  <span className="text-[10px] text-fw-muted/80">{items.length}</span>
                  {renderGroupExtras(items)}
                </>
              )}
            </button>
            <div
              className={`grid transition-[grid-template-rows,opacity,visibility] duration-200 ease-out ${
                open ? "grid-rows-[1fr] opacity-100 visible" : "grid-rows-[0fr] opacity-0 invisible"
              }`}
              aria-hidden={!open}
            >
              <div className="overflow-hidden min-h-0 pt-0.5">
                <PathTree
                  node={child}
                  depth={depth + 1}
                  groupKey={groupKey}
                  noun={noun}
                  collapsed={collapsed}
                  onToggleGroup={onToggleGroup}
                  renderLeaf={renderLeaf}
                  renderGroupExtras={renderGroupExtras}
                />
              </div>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/** Dot in a collaborator's color while their work makes this item rumble. */
function RumbleDot({ rumble }: { rumble: Rumble | undefined }) {
  if (!rumble) return null;
  return (
    <span
      key={rumble.key}
      className="fw-rumble-dot"
      style={{ backgroundColor: safeColor(rumble.color) }}
      title={`${rumble.name} is working here`}
    />
  );
}

/**
 * Who else has this file open: a circle with their initial in their color, or,
 * with several people, how many, in a circle split between their colors.
 */
function FileBadge({ people }: { people: FileOccupant[] | undefined }) {
  if (!people || people.length === 0) return null;
  const names = people.map((p) => p.name).join(", ");
  if (people.length === 1) {
    const p = people[0];
    return (
      <span
        key={p.clientId}
        className="fw-file-badge"
        style={{ backgroundColor: safeColor(p.color) }}
        title={`${p.name} is working here`}
        aria-label={`${p.name} is working here`}
        data-testid="file-badge"
      >
        {p.name.trim().slice(0, 2).toUpperCase() || "?"}
      </span>
    );
  }
  const colors = people.slice(0, 6).map((p) => safeColor(p.color));
  const step = 100 / colors.length;
  const gradient = `conic-gradient(${colors
    .map((c, i) => `${c} ${i * step}% ${(i + 1) * step}%`)
    .join(", ")})`;
  return (
    <span
      key={people.length}
      className="fw-file-badge fw-file-badge-count"
      style={{ background: gradient }}
      title={`${people.length} people here: ${names}`}
      aria-label={`${people.length} people here: ${names}`}
      data-testid="file-badge"
    >
      {people.length > 9 ? "9+" : people.length}
    </span>
  );
}

/** Lock badge, lock toggle and delete button of one file row, by role. */
function FileActions({
  fileId,
  kind,
  onDelete,
}: {
  fileId: string;
  kind: string;
  onDelete: (e: React.MouseEvent) => void;
}) {
  const role = useMyRole();
  const locked = useLockedFiles().has(fileId);
  const canLock = roleCan(role, "lock") && collaborationManager.status !== "disconnected";
  const hover = "opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity";
  return (
    <div className="flex items-center shrink-0">
      {canLock ? (
        <button
          onClick={(e) => {
            e.stopPropagation();
            collaborationManager.setFileLocked(fileId, !locked);
            playUiSound(locked ? "foldOpen" : "foldClose");
          }}
          className={`p-0.5 hover:text-fw-text ${locked ? "text-amber-400" : `text-fw-muted ${hover}`}`}
          title={locked ? `Unlock ${kind}` : `Lock ${kind} (writers can't change it)`}
          aria-pressed={locked}
        >
          {locked ? <Lock size={12} /> : <Unlock size={12} />}
        </button>
      ) : (
        locked && (
          <span className="p-0.5 text-amber-400" title={`This ${kind} is locked`}>
            <Lock size={12} />
          </span>
        )
      )}
      {roleCan(role, "delete") && (
        <button
          onClick={onDelete}
          className={`p-0.5 hover:text-fw-error text-fw-muted ${hover}`}
          title={`Delete ${kind}`}
        >
          <Trash2 size={12} />
        </button>
      )}
    </div>
  );
}

interface SidebarSectionProps {
  title: string;
  open: boolean;
  onToggle: () => void;
  action?: React.ReactNode;
  first?: boolean;
  children: React.ReactNode;
}

function SidebarSection({
  title,
  open,
  onToggle,
  action,
  first,
  children,
}: SidebarSectionProps) {
  return (
    <div className={first ? "" : "mt-3 pt-2 border-t border-fw-border/60"}>
      <div className="flex items-center justify-between pb-1">
        <button
          onClick={onToggle}
          data-sound="off"
          aria-expanded={open}
          className="flex flex-1 items-center gap-1 px-1 py-0.5 text-[11px] font-semibold text-fw-muted uppercase tracking-wider hover:text-fw-text transition-colors text-left"
          title={open ? `Collapse ${title}` : `Expand ${title}`}
        >
          <ChevronRight
            size={12}
            className={`shrink-0 transition-transform duration-200 ${open ? "rotate-90" : ""}`}
          />
          {title}
        </button>
        {action}
      </div>
      <div
        className={`grid transition-[grid-template-rows,opacity,visibility] duration-200 ease-out ${
          open
            ? "grid-rows-[1fr] opacity-100 visible"
            : "grid-rows-[0fr] opacity-0 invisible"
        }`}
        aria-hidden={!open}
      >
        <div className="overflow-hidden min-h-0">
          {children}
        </div>
      </div>
    </div>
  );
}

interface Props {
  onNewProject: () => void;
  onNewConversation?: () => void;
  onNewDocument?: () => void;
  onNewLocation?: () => void;
}

export function Sidebar({
  onNewProject,
  onNewConversation,
  onNewDocument,
  onNewLocation,
}: Props) {
  // The sidebar lists names only, so it follows ids and titles, not every edit.
  const hasProject = useProjectStore((s) => !!s.project);
  const conversations = useProjectSelector((p) => p?.conversations, sameConversations);
  const documents = useProjectSelector((p) => p?.documents, sameDocuments);
  const moodboards = useProjectSelector((p) => p?.moodboards, sameBoards);
  const graphs = useProjectSelector((p) => p?.relationshipGraphs, sameGraphs);
  const locations = useProjectSelector((p) => p?.locations, sameLocations);
  // In a collaboration session only the host and managers can open or create projects (issue #78).
  const canUseFiles = useCanUseProjectFiles();
  const hostOnly = canUseFiles ? "" : " fw-host-only";
  const hostOnlyHint = canUseFiles ? "" : HOST_ONLY_HINT;
  const { activeConversationId, openConversation, deleteConversation } = useConversationStore(
    useShallow((s) => ({ activeConversationId: s.activeConversationId, openConversation: s.openConversation, deleteConversation: s.deleteConversation }))
  );
  const { activeDocumentId, viewMode, openDocument, deleteDocument } = useDocumentStore(
    useShallow((s) => ({ activeDocumentId: s.activeDocumentId, viewMode: s.viewMode, openDocument: s.openDocument, deleteDocument: s.deleteDocument }))
  );
  const { activeLocationId, openLocation, deleteLocation } = useLocationStore(
    useShallow((s) => ({ activeLocationId: s.activeLocationId, openLocation: s.openLocation, deleteLocation: s.deleteLocation }))
  );
  const { activeMoodboardId, openMoodboard, deleteMoodboard } = useMoodboardStore(
    useShallow((s) => ({ activeMoodboardId: s.activeMoodboardId, openMoodboard: s.openMoodboard, deleteMoodboard: s.deleteMoodboard }))
  );
  const { activeGraphId, openGraph, deleteGraph } = useRelationshipStore(
    useShallow((s) => ({ activeGraphId: s.activeGraphId, openGraph: s.openGraph, deleteGraph: s.deleteGraph }))
  );
  const rumbles = useSidebarRumbles();
  const occupants = useFileOccupants();
  const hoverFile = useHoverTypingSound();
  const hoverProps = (id: string) => ({
    onMouseEnter: () => hoverFile(id),
    onMouseLeave: () => hoverFile(null),
  });
  const showBadges = useSettingsStore((s) => s.fileBadges);
  const badge = (id: string) => (showBadges ? <FileBadge people={occupants[id]} /> : null);
  // Readers can't create files.
  if (!roleCan(useMyRole(), "edit")) {
    onNewConversation = onNewDocument = onNewLocation = undefined;
  }

  // Fold state is per session only; every section starts expanded.
  const [openSections, setOpenSections] = useState({
    conversations: true,
    documents: true,
    locations: true,
  });
  // Folders ("PHONE" for "PHONE/LoveLetter") start unfolded too. Keys are
  // prefixed per section ("conv:PHONE", "doc:PHONE", "loc:PHONE").
  const [collapsedGroups, setCollapsedGroups] = useState<ReadonlySet<string>>(() => new Set());
  const toggleGroup = (key: string) => {
    const folding = !collapsedGroups.has(key);
    playFoldSound(!folding);
    setCollapsedGroups((prev) => {
      const next = new Set(prev);
      if (folding) next.add(key);
      else next.delete(key);
      return next;
    });
  };
  const conversationTree = useMemo(
    () => buildPathTree(conversations ?? [], (c) => c.title, CONVERSATION_SEPARATOR),
    [conversations]
  );
  // Moodboards are their own type but live with documents, in the same folders.
  const documentTree = useMemo(
    () =>
      buildPathTree<NarrativeDocument | Moodboard | RelationshipGraph>(
        [...(documents ?? []), ...(moodboards ?? []), ...(graphs ?? [])],
        (d) => d.title,
        NAME_SEPARATOR
      ),
    [documents, moodboards, graphs]
  );
  const locationTree = useMemo(
    () => buildPathTree(locations ?? [], (l) => l.name, NAME_SEPARATOR),
    [locations]
  );
  // Opening a file from elsewhere (a jump link, the issues bar) unfolds the
  // folders around it so the highlighted row is visible.
  const activeTitle = conversations?.find((c) => c.id === activeConversationId)?.title;
  const activeDocTitle =
    viewMode === "moodboard"
      ? moodboards?.find((b) => b.id === activeMoodboardId)?.title
      : viewMode === "relationships"
      ? graphs?.find((g) => g.id === activeGraphId)?.title
      : documents?.find((d) => d.id === activeDocumentId)?.title;
  const activeLocName = locations?.find((l) => l.id === activeLocationId)?.name;
  useEffect(() => {
    const ancestors = [
      ...ancestorKeys("conv:", activeTitle, CONVERSATION_SEPARATOR),
      ...ancestorKeys("doc:", activeDocTitle, NAME_SEPARATOR),
      ...ancestorKeys("loc:", activeLocName, NAME_SEPARATOR),
    ];
    if (ancestors.length === 0) return;
    setCollapsedGroups((prev) => {
      if (!ancestors.some((a) => prev.has(a))) return prev;
      const next = new Set(prev);
      for (const a of ancestors) next.delete(a);
      return next;
    });
  }, [activeConversationId, activeTitle, activeDocumentId, activeMoodboardId, activeGraphId, activeDocTitle, activeLocationId, activeLocName]);
  const renderGraph = (graph: RelationshipGraph, segment: string, depth: number) => {
    const isActive = viewMode === "relationships" && graph.id === activeGraphId;
    return (
      <li
        key={graph.id}
        onClick={() => openGraph(graph.id)}
        {...hoverProps(graph.id)}
        style={{ paddingLeft: 8 + depth * INDENT }}
        className={`${rumbles[graph.id] ? "fw-rumble " : ""}group flex items-center justify-between pr-2 py-1.5 rounded-sm text-xs cursor-pointer transition-colors ${
          isActive ? "bg-fw-bg text-violet-400 font-medium border-l-2 border-violet-400" : "text-fw-text hover:bg-fw-bg"
        }`}
        title={`${graph.title} (relationship graph)`}
      >
        <div className="flex items-center gap-1.5 truncate">
          <Network size={13} className="shrink-0 opacity-70 text-violet-400" />
          <span className="truncate">{segment}</span>
          {badge(graph.id)}
          <RumbleDot rumble={rumbles[graph.id]} />
        </div>
        <FileActions
          fileId={graph.id}
          kind="relationship graph"
          onDelete={(e) => {
            e.stopPropagation();
            void confirmAction({
              title: "Delete relationship graph?",
              message: `"${graph.title}" will be removed from the project. The relationships themselves stay on the actors.`,
              confirmLabel: "Delete",
              danger: true,
            }).then((ok) => {
              if (!ok) return;
              deleteGraph(graph.id);
              playUiSound("delete");
            });
          }}
        />
      </li>
    );
  };
  const renderBoard = (board: Moodboard, segment: string, depth: number) => {
    const isActive = viewMode === "moodboard" && board.id === activeMoodboardId;
    return (
      <li
        key={board.id}
        onClick={() => openMoodboard(board.id)}
        {...hoverProps(board.id)}
        style={{ paddingLeft: 8 + depth * INDENT }}
        className={`${rumbles[board.id] ? "fw-rumble " : ""}group flex items-center justify-between pr-2 py-1.5 rounded-sm text-xs cursor-pointer transition-colors ${
          isActive ? "bg-fw-bg text-pink-400 font-medium border-l-2 border-pink-400" : "text-fw-text hover:bg-fw-bg"
        }`}
        title={`${board.title} (moodboard)`}
      >
        <div className="flex items-center gap-1.5 truncate">
          <Palette size={13} className="shrink-0 opacity-70 text-pink-400" />
          <span className="truncate">{segment}</span>
          {badge(board.id)}
          <RumbleDot rumble={rumbles[board.id]} />
        </div>
        <FileActions
          fileId={board.id}
          kind="moodboard"
          onDelete={(e) => {
            e.stopPropagation();
            const users = (useProjectStore.getState().project?.conversations ?? []).filter((c) => c.moodboardId === board.id).length;
            void confirmAction({
              title: "Delete moodboard?",
              message: `"${board.title}" will be removed from the project${
                users ? `, and from the background of ${users} conversation${users > 1 ? "s" : ""}` : ""
              }.`,
              confirmLabel: "Delete",
              danger: true,
            }).then((ok) => {
              if (!ok) return;
              deleteMoodboard(board.id);
              playUiSound("delete");
            });
          }}
        />
      </li>
    );
  };
  const groupExtras = (ids: string[]) => {
    // A folded folder still shows who works inside it.
    const seen = new Map<string, FileOccupant>();
    for (const id of ids) for (const p of occupants[id] ?? []) seen.set(String(p.clientId), p);
    const rumble = ids.map((id) => rumbles[id]).find(Boolean);
    return (
      <>
        {showBadges && <FileBadge people={[...seen.values()]} />}
        <RumbleDot rumble={rumble} />
      </>
    );
  };
  const toggleSection = (key: keyof typeof openSections) => {
    playFoldSound(!openSections[key]);
    setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleOpen = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (!guardProjectFiles("open", e.currentTarget)) return;
    void pickAndOpenFile();
  };

  const handleDeleteConv = (e: React.MouseEvent, id: string, title: string) => {
    e.stopPropagation();
    void confirmAction({
      title: "Delete conversation?",
      message: `"${title}" and all of its nodes will be removed.`,
      confirmLabel: "Delete",
      danger: true,
    }).then((ok) => {
      if (!ok) return;
      deleteConversation(id);
      playUiSound("delete");
    });
  };

  return (
    <div className="fw-chrome w-56 bg-fw-panel border-r border-fw-border flex flex-col shrink-0 select-none">
      {/* Project Header */}
      <div className="flex items-center justify-between px-3 py-2 border-b border-fw-border">
        <span className="text-xs font-semibold text-fw-muted uppercase tracking-wider">
          Project
        </span>
        <div className="flex items-center gap-1">
          <button
            onClick={(e) => {
              if (guardProjectFiles("new", e.currentTarget)) onNewProject();
            }}
            className={`p-1 text-fw-muted hover:text-fw-text transition-colors${hostOnly}`}
            title={`New Project${hostOnlyHint}`}
          >
            <FilePlus size={14} />
          </button>
          <button
            onClick={handleOpen}
            className={`p-1 text-fw-muted hover:text-fw-text transition-colors${hostOnly}`}
            title={`Open a project (.json) or a Dialogue System database (.asset)${hostOnlyHint}`}
          >
            <FolderOpen size={14} />
          </button>
          {hasProject && (
            <button
              type="button"
              onClick={() => void requestCloseProject()}
              className="fw-close-project p-1 text-fw-muted hover:text-fw-text transition-colors"
              title={`Close project and go back to the welcome screen (${CLOSE_PROJECT_KEYS})`}
              aria-label="Close project"
            >
              <X size={14} />
            </button>
          )}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-2 py-2">
        {!hasProject ? (
          <div className="text-xs text-fw-muted text-center mt-6 leading-relaxed px-2">
            Create or open a project to get started.
          </div>
        ) : (
          <SidebarSection
            title="Conversations"
            first
            open={openSections.conversations}
            onToggle={() => toggleSection("conversations")}
            action={
              onNewConversation && (
                <button
                  onClick={onNewConversation}
                  className="p-1 text-fw-muted hover:text-fw-accent transition-colors"
                  title="New Conversation"
                >
                  <Plus size={14} />
                </button>
              )
            }
          >
            {(conversations ?? []).length === 0 ? (
              <div className="text-[11px] text-fw-muted/70 text-center py-2 px-1">
                No conversations yet.
                {onNewConversation && (
                  <button
                    onClick={onNewConversation}
                    className="mt-1 block w-full py-0.5 text-fw-accent hover:underline"
                  >
                    + Create Conversation
                  </button>
                )}
              </div>
            ) : (
              <PathTree
                node={conversationTree}
                depth={0}
                groupKey={(path) => `conv:${path}`}
                noun="conversation"
                collapsed={collapsedGroups}
                onToggleGroup={toggleGroup}
                renderLeaf={(conv, segment, depth) => {
                  const isActive =
                    viewMode === "canvas" && conv.id === activeConversationId;
                  return (
                    <li
                      key={conv.id}
                      onClick={() => openConversation(conv.id)}
                      {...hoverProps(conv.id)}
                      style={{ paddingLeft: 8 + depth * INDENT }}
                      className={`${rumbles[conv.id] ? "fw-rumble " : ""}group flex items-center justify-between pr-2 py-1.5 rounded-sm text-xs cursor-pointer transition-colors ${isActive
                        ? "bg-fw-bg text-fw-accent font-medium border-l-2 border-fw-accent"
                        : "text-fw-text hover:bg-fw-bg"
                        }`}
                      title={conv.title}
                    >
                      <div className="flex items-center gap-1.5 truncate">
                        <MessageSquare size={13} className="shrink-0 opacity-70" />
                        <span className="truncate">{segment}</span>
                        {badge(conv.id)}
                        <RumbleDot rumble={rumbles[conv.id]} />
                      </div>
                      <FileActions
                        fileId={conv.id}
                        kind="conversation"
                        onDelete={(e) => handleDeleteConv(e, conv.id, conv.title)}
                      />
                    </li>
                  );
                }}
                renderGroupExtras={(convs) => groupExtras(convs.map((c) => c.id))}
              />
            )}
          </SidebarSection>
        )}

        {/* Documents Section */}
        {hasProject && (
          <SidebarSection
            title="Documents"
            open={openSections.documents}
            onToggle={() => toggleSection("documents")}
            action={
              onNewDocument && (
                <button
                  onClick={onNewDocument}
                  className="p-1 text-fw-muted hover:text-sky-400 transition-colors"
                  title="New document, moodboard or relationship graph"
                >
                  <Plus size={14} />
                </button>
              )
            }
          >
            {(documents || []).length === 0 && (moodboards || []).length === 0 && (graphs || []).length === 0 ? (
              <div className="text-[11px] text-fw-muted/70 text-center py-2 px-1">
                No documents yet.
                {onNewDocument && (
                  <button
                    onClick={onNewDocument}
                    className="mt-1 block w-full py-0.5 text-sky-400 hover:underline"
                  >
                    + Create Document
                  </button>
                )}
              </div>
            ) : (
              <PathTree
                node={documentTree}
                depth={0}
                groupKey={(path) => `doc:${path}`}
                noun="document"
                collapsed={collapsedGroups}
                onToggleGroup={toggleGroup}
                renderGroupExtras={(docs) => groupExtras(docs.map((d) => d.id))}
                renderLeaf={(doc, segment, depth) => {
                  if ("items" in doc) return renderBoard(doc, segment, depth);
                  if ("hiddenStyles" in doc) return renderGraph(doc, segment, depth);
                  const isActive =
                    viewMode === "document" && doc.id === activeDocumentId;
                  return (
                    <li
                      key={doc.id}
                      onClick={() => openDocument(doc.id)}
                      {...hoverProps(doc.id)}
                      style={{ paddingLeft: 8 + depth * INDENT }}
                      className={`${rumbles[doc.id] ? "fw-rumble " : ""}group flex items-center justify-between pr-2 py-1.5 rounded-sm text-xs cursor-pointer transition-colors ${
                        isActive
                          ? "bg-fw-bg text-sky-400 font-medium border-l-2 border-sky-400"
                          : "text-fw-text hover:bg-fw-bg"
                      }`}
                      title={doc.title}
                    >
                      <div className="flex items-center gap-1.5 truncate">
                        <FileText size={13} className="shrink-0 opacity-70" />
                        <span className="truncate">{segment}</span>
                        {badge(doc.id)}
                        <RumbleDot rumble={rumbles[doc.id]} />
                      </div>
                      <FileActions
                        fileId={doc.id}
                        kind="document"
                        onDelete={(e) => {
                          e.stopPropagation();
                          void confirmAction({
                            title: "Delete document?",
                            message: `"${doc.title}" will be removed from the project.`,
                            confirmLabel: "Delete",
                            danger: true,
                          }).then((ok) => {
                            if (!ok) return;
                            deleteDocument(doc.id);
                            playUiSound("delete");
                          });
                        }}
                      />
                    </li>
                  );
                }}
              />
            )}
          </SidebarSection>
        )}

        {/* Locations & World Entities Section */}
        {hasProject && (
          <SidebarSection
            title="Locations"
            open={openSections.locations}
            onToggle={() => toggleSection("locations")}
            action={
              onNewLocation && (
                <button
                  onClick={onNewLocation}
                  className="p-1 text-fw-muted hover:text-emerald-400 transition-colors"
                  title="New Location"
                >
                  <Plus size={14} />
                </button>
              )
            }
          >
            {(locations || []).length === 0 ? (
              <div className="text-[11px] text-fw-muted/70 text-center py-2 px-1">
                No locations yet.
                {onNewLocation && (
                  <button
                    onClick={onNewLocation}
                    className="mt-1 block w-full py-0.5 text-emerald-400 hover:underline"
                  >
                    + Create Location
                  </button>
                )}
              </div>
            ) : (
              <PathTree
                node={locationTree}
                depth={0}
                groupKey={(path) => `loc:${path}`}
                noun="location"
                collapsed={collapsedGroups}
                onToggleGroup={toggleGroup}
                renderGroupExtras={(locs) => groupExtras(locs.map((l) => l.id))}
                renderLeaf={(loc, segment, depth) => {
                  const isActive =
                    viewMode === "location" && loc.id === activeLocationId;
                  const isChild = Boolean(loc.parentId);
                  return (
                    <li
                      key={loc.id}
                      onClick={() => openLocation(loc.id)}
                      {...hoverProps(loc.id)}
                      style={{ paddingLeft: (isChild ? 20 : 8) + depth * INDENT }}
                      className={`${rumbles[loc.id] ? "fw-rumble " : ""}group flex items-center justify-between pr-2 py-1.5 rounded-sm text-xs cursor-pointer transition-colors ${
                        isActive
                          ? "bg-fw-bg text-emerald-400 font-medium border-l-2 border-emerald-400"
                          : "text-fw-text hover:bg-fw-bg"
                      }`}
                      title={loc.name}
                    >
                      <div className="flex items-center gap-1.5 truncate">
                        <MapPin
                          size={13}
                          className="shrink-0 opacity-80"
                          style={{ color: loc.color }}
                        />
                        <span className="truncate">{segment}</span>
                        {badge(loc.id)}
                        <RumbleDot rumble={rumbles[loc.id]} />
                      </div>
                      <FileActions
                        fileId={loc.id}
                        kind="location"
                        onDelete={(e) => {
                          e.stopPropagation();
                          void confirmAction({
                            title: "Delete location?",
                            message: `"${loc.name}" and its layout will be removed.`,
                            confirmLabel: "Delete",
                            danger: true,
                          }).then((ok) => {
                            if (!ok) return;
                            deleteLocation(loc.id);
                            playUiSound("delete");
                          });
                        }}
                      />
                    </li>
                  );
                }}
              />
            )}
          </SidebarSection>
        )}

      </div>

      {/* Project-wide relationship graph */}
      {hasProject && (
        <div className="border-t border-fw-border p-2">
          <button
            type="button"
            onClick={() => {
              openGraph(PROJECT_GRAPH_ID);
              playUiSound("open");
            }}
            className={`w-full flex items-center gap-2 rounded px-2 py-1.5 text-xs transition-colors ${
              viewMode === "relationships" && activeGraphId === PROJECT_GRAPH_ID
                ? "bg-violet-500/15 text-violet-300 ring-1 ring-violet-500/40"
                : "text-fw-muted hover:text-fw-text hover:bg-fw-bg"
            }`}
            title="Every relationship in the project, as a graph"
          >
            <Network size={14} className="text-violet-400" />
            <span className="flex-1 text-left">Relationship graph</span>
          </button>
        </div>
      )}
    </div>
  );
}
