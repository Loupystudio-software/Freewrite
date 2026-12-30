import React, { useState, useEffect, useLayoutEffect, useRef } from "react";
import { flushSync } from "react-dom";
import { Save, Download, Settings, Users, Sliders, Play, Wifi, ArrowDownUp, User, Compass, Braces, Palette, Languages } from "lucide-react";
import { ROLE_LABELS, useMyRole } from "../../features/collaboration/roles";
import { guardProjectFiles, useCanUseProjectFiles, HOST_ONLY_HINT } from "../../features/collaboration/fileAccess";
import { useProjectStore } from "../../stores/projectStore";
import { useConversationStore } from "../../stores/conversationStore";
import { useDocumentStore } from "../../stores/documentStore";
import { SettingsModal } from "../dialogs/SettingsModal";
import { useSettingsStore } from "../../stores/settingsStore";
import { useWindowChrome } from "../../features/window/windowChrome";
import { WindowControls } from "./WindowControls";
import {
  collaborationManager,
  type ConnectionState,
  type Collaborator,
} from "../../features/collaboration/collaborationManager";
import { useShallow } from "zustand/react/shallow";

interface Props {
  onNewProject: () => void;
  onOpenActors: () => void;
  onOpenQuests: () => void;
  onOpenTranslation: () => void;
  onOpenVariables: () => void;
  onOpenScripting: () => void;
  onOpenSimulator: () => void;
  onOpenCollaboration: () => void;
  onOpenImportExport: (tab?: "import" | "export" | "moodboards") => void;
}

export function TopBar({
  onNewProject,
  onOpenActors,
  onOpenQuests,
  onOpenTranslation,
  onOpenVariables,
  onOpenScripting,
  onOpenSimulator,
  onOpenCollaboration,
  onOpenImportExport,
}: Props) {
  const { saveStatus, isDirty, saveToHandle, saveAs } = useProjectStore(
    useShallow((s) => ({ saveStatus: s.saveStatus, isDirty: s.isDirty, saveToHandle: s.saveToHandle, saveAs: s.saveAs }))
  );
  // Only what the bar shows (name and counts), so editing doesn't re-render it.
  const project = useProjectStore(
    useShallow((s) => {
      const p = s.project;
      if (!p) return null;
      return {
        name: p.project.name,
        actors: p.actors.length,
        items: p.items?.length || 0,
        variables: p.variables.length,
        languages: p.localization?.languages.length ?? 0,
        scripting:
          (p.lua?.customFunctions.length ?? 0) +
          (p.lua?.enabledPacks.length ?? 0) +
          (p.sequencer?.enabledPacks.length ?? 0) +
          (p.sequencer?.customCommands.length ?? 0) +
          (p.sequencer?.shortcuts.length ?? 0),
      };
    })
  );
  const activeConversationId = useConversationStore((s) => s.activeConversationId);
  const updateProjectMeta = useProjectStore((s) => s.updateProjectMeta);
  const scriptingCount = project?.scripting ?? 0;

  const [settingsOpen, setSettingsOpen] = useState(false);
  const titleCentered = useSettingsStore((s) => s.titleCentered);
  const labelsSetting = useSettingsStore((s) => s.topBarLabels);
  // Desktop app with the system title bar hidden: the top bar drags the window.
  const frameless = useWindowChrome((s) => s.hidden) ? " fw-titlebar" : "";
  // In a collaboration session only the host and managers can save (issue #78).
  const canUseFiles = useCanUseProjectFiles();
  const hostOnly = canUseFiles ? "" : " fw-host-only";
  // On a moodboard, the import/export button opens the Moodboards tab (#22).
  const onMoodboard = useDocumentStore((s) => s.viewMode === "moodboard");
  const hostOnlyHint = canUseFiles ? "" : HOST_ONLY_HINT;

  // Bumped on each completed save so the tick animation replays.
  const [saveCount, setSaveCount] = useState(0);
  const prevSaveStatus = useRef(saveStatus);
  useEffect(() => {
    if (prevSaveStatus.current === "saving" && saveStatus === "saved") setSaveCount((n) => n + 1);
    prevSaveStatus.current = saveStatus;
  }, [saveStatus]);

  const [editingName, setEditingName] = useState(false);
  const [nameInput, setNameInput] = useState("");

  const myRole = useMyRole();
  const [collabStatus, setCollabStatus] = useState<ConnectionState>(
    collaborationManager.status
  );
  const [collaborators, setCollaborators] = useState<Collaborator[]>(
    collaborationManager.collaborators
  );

  useEffect(() => {
    const unsubStatus = collaborationManager.onStatusChange(setCollabStatus);
    // Awareness changes on every cursor move: only redraw when the avatars change.
    const avatarKey = (list: Collaborator[]) => list.map((c) => `${c.clientId}|${c.name}|${c.color}`).join("\n");
    const unsubCollab = collaborationManager.onCollaboratorsChange((next) =>
      setCollaborators((prev) => (avatarKey(prev) === avatarKey(next) ? prev : next))
    );
    return () => {
      unsubStatus();
      unsubCollab();
    };
  }, []);

  // Button names (issue #122): "small" always shows icons only, "auto" drops the
  // names while the window is too narrow for them. A hidden name slides out on hover.
  const barRef = useRef<HTMLDivElement>(null);
  const [tooNarrow, setTooNarrow] = useState(false);
  const autoLabels = labelsSetting === "auto";
  const compact = labelsSetting === "small" || (autoLabels && tooNarrow);
  // Everything that changes which buttons the bar holds, so auto mode measures again.
  const contentKey = [
    project ? 1 : 0,
    project?.name,
    activeConversationId ? 1 : 0,
    scriptingCount > 0 ? 1 : 0,
    collaborators.length,
    collabStatus,
    myRole,
    saveStatus,
    titleCentered ? 1 : 0,
  ].join("|");

  useLayoutEffect(() => {
    if (!autoLabels) return;
    const bar = barRef.current;
    if (!bar) return;
    const check = (sync: boolean) => {
      const next = topBarOverflows(bar);
      if (sync) flushSync(() => setTooNarrow(next));
      else setTooNarrow(next);
    };
    check(false);
    // Resizes land between frames: apply them before the next paint.
    const observer = new ResizeObserver(() => check(true));
    observer.observe(bar);
    return () => observer.disconnect();
  }, [autoLabels, contentKey]);

  const handleNameClick = () => {
    if (!project) return;
    setNameInput(project.name);
    setEditingName(true);
  };

  const commitName = () => {
    if (nameInput.trim()) updateProjectMeta({ name: nameInput.trim() });
    setEditingName(false);
  };

  const saveLabel = () => {
    // Someone who can't save has nothing to save: the host keeps the file (#78).
    if (!canUseFiles) return "In session";
    switch (saveStatus) {
      case "saved":
        return (
          <>
            Saved{" "}
            <span key={saveCount} className={saveCount > 0 ? "fw-tick-pop" : undefined}>
              ✓
            </span>
          </>
        );
      case "saving":
        return "Saving…";
      case "unsaved":
        return "Unsaved ●";
      case "failed":
        return "Save failed ✗";
      default:
        return "";
    }
  };

  const saveColor = () => {
    if (!canUseFiles) return "text-fw-muted";
    switch (saveStatus) {
      case "saved":
        return "text-fw-success";
      case "saving":
        return "text-fw-muted";
      case "unsaved":
        return "text-fw-warning";
      case "failed":
        return "text-fw-error";
      default:
        return "text-fw-muted";
    }
  };

  const title = (
    <>
      <img
        src="./freewrite.png"
        alt="Freewrite"
        className="w-7 h-7 rounded-sm object-contain shrink-0 shadow-sm"
      />

      {editingName ? (
        <input
          className="bg-fw-bg border border-fw-accent rounded-sm px-2 py-0.5 text-sm text-fw-text focus:outline-none"
          value={nameInput}
          onChange={(e) => setNameInput(e.target.value)}
          onBlur={commitName}
          onKeyDown={(e) => {
            if (e.key === "Enter") commitName();
            if (e.key === "Escape") setEditingName(false);
          }}
          autoFocus
        />
      ) : (
        <span
          className={`text-sm font-medium cursor-pointer hover:text-fw-accent transition-colors ${project ? "text-fw-text" : "text-fw-muted"
            }`}
          onClick={handleNameClick}
          title={project ? "Click to rename" : ""}
        >
          {project?.name ?? "No project"}
        </span>
      )}

      {saveStatus !== "none" && (
        <span
          className={`text-xs ml-1 ${saveColor()}`}
          title={canUseFiles ? undefined : "The host keeps the project file and saves it"}
        >{saveLabel()}</span>
      )}

    </>
  );

  const actions = (
    <>
      {/* Main Action Shortcuts */}
      {project && (
        <div className="flex items-center gap-1.5 mr-2">
          {/* Actors Manager button */}
          <button
            onClick={onOpenActors}
            className="flex items-center gap-1.5 px-2.5 py-1 text-xs text-fw-muted hover:text-fw-text bg-fw-bg border border-fw-border rounded hover:border-fw-text transition-colors"
            title="Manage Actors & Characters (DS4U)"
          >
            <User size={13} className="text-blue-400" />
            <span className="fw-tb-label">Actors</span>
            <span className="px-1.5 py-0.2 rounded-full bg-fw-panel border border-fw-border text-[10px] text-fw-muted">
              {project.actors}
            </span>
          </button>

          {/* Quests & Items Manager button */}
          <button
            onClick={onOpenQuests}
            className="flex items-center gap-1.5 px-2.5 py-1 text-xs text-fw-muted hover:text-fw-text bg-fw-bg border border-fw-border rounded hover:border-fw-text transition-colors"
            title="Manage Quests & Items (DS4U)"
          >
            <Compass size={13} className="text-amber-400" />
            <span className="fw-tb-label">Quests</span>
            <span className="px-1.5 py-0.2 rounded-full bg-fw-panel border border-fw-border text-[10px] text-fw-muted">
              {project.items}
            </span>
          </button>

          {/* Variables Manager button */}
          <button
            onClick={onOpenVariables}
            className="flex items-center gap-1.5 px-2.5 py-1 text-xs text-fw-muted hover:text-fw-text bg-fw-bg border border-fw-border rounded hover:border-fw-text transition-colors"
            title="Manage Project Variables"
          >
            <Sliders size={13} className="text-fw-accent" />
            <span className="fw-tb-label">Variables</span>
            <span className="px-1.5 py-0.2 rounded-full bg-fw-panel border border-fw-border text-[10px] text-fw-muted">
              {project.variables}
            </span>
          </button>

          {/* Translation window; the number is how many languages it is translated into (issue #194) */}
          <button
            onClick={onOpenTranslation}
            className="flex items-center gap-1.5 px-2.5 py-1 text-xs text-fw-muted hover:text-fw-text bg-fw-bg border border-fw-border rounded hover:border-fw-text transition-colors"
            title="Translate the project"
          >
            <Languages size={13} className="text-sky-400" />
            <span className="fw-tb-label">Translation</span>
            {project.languages > 0 && (
              <span className="px-1.5 py-0.2 rounded-full bg-fw-panel border border-fw-border text-[10px] text-fw-muted">
                {project.languages}
              </span>
            )}
          </button>

          {/* Scripting: project-wide Lua and sequencer settings (packs, custom functions/commands, shortcuts) */}
          <button
            onClick={onOpenScripting}
            className="flex items-center gap-1.5 px-2.5 py-1 text-xs text-fw-muted hover:text-fw-text bg-fw-bg border border-fw-border rounded hover:border-fw-text transition-colors"
            title="Scripting: Lua and sequencer packs, custom functions and commands, sequence shortcuts, preset fields"
          >
            <Braces size={13} className="text-amber-400" />
            <span className="fw-tb-label">Scripting</span>
            {scriptingCount > 0 && (
              <span className="px-1.5 py-0.2 rounded-full bg-fw-panel border border-fw-border text-[10px] text-fw-muted">
                {scriptingCount}
              </span>
            )}
          </button>

          {/* Test Dialogue Simulator button */}
          {activeConversationId && (
            <button
              onClick={onOpenSimulator}
              className="flex items-center gap-1.5 px-2.5 py-1 text-xs text-green-300 bg-green-950/40 border border-green-600/50 hover:bg-green-900/40 rounded transition-colors font-medium shadow-sm"
              title="Test & Simulate Conversation"
            >
              <Play size={12} fill="currentColor" className="text-green-400" />
              <span className="fw-tb-label">Simulate</span>
            </button>
          )}

          {/* Export/Import window */}
          <button
            onClick={() => onOpenImportExport(onMoodboard ? "moodboards" : "export")}
            className={`flex items-center gap-1.5 px-2.5 py-1 text-xs text-fw-muted hover:text-fw-text bg-fw-bg border border-fw-border rounded hover:border-fw-text transition-colors${hostOnly}`}
            title={
              onMoodboard
                ? `Export / Import moodboards (PNG, JPG, PDF, PureRef, tldraw)${hostOnlyHint}`
                : `Export / Import dialogues (DS4U database .asset, CSV, Chat Mapper XML) and moodboards${hostOnlyHint}`
            }
          >
            {onMoodboard ? <Palette size={13} className="text-pink-400" /> : <ArrowDownUp size={13} className="text-amber-400" />}
            <span className="fw-tb-label">{onMoodboard ? "Export board" : "Export/Import"}</span>
          </button>

          {/* Save & Save As */}
          <button
            onClick={(e) => {
              if (guardProjectFiles("save", e.currentTarget)) saveToHandle().catch(() => {});
            }}
            className={`flex items-center gap-1.5 px-2.5 py-1 text-xs rounded border transition-colors ${
              isDirty && canUseFiles
                ? "text-fw-text bg-fw-bg border-fw-accent/70 hover:border-fw-accent"
                : "text-fw-muted hover:text-fw-text bg-fw-bg border-fw-border hover:border-fw-text"
            }${hostOnly}`}
            title={`Save Project (Ctrl+S)${hostOnlyHint}`}
          >
            <Save size={13} />
            <span className="fw-tb-label">Save</span>
          </button>

          <button
            onClick={(e) => {
              if (guardProjectFiles("saveAs", e.currentTarget)) saveAs().catch(() => {});
            }}
            className={`flex items-center gap-1.5 px-2.5 py-1 text-xs text-fw-muted hover:text-fw-text bg-fw-bg border border-fw-border rounded hover:border-fw-text transition-colors${hostOnly}`}
            title={`Save Project As...${hostOnlyHint}`}
          >
            <Download size={13} />
            <span className="fw-tb-label">Save As</span>
          </button>
        </div>
      )}

      {/* Collaborators & Presence */}
      <div className="flex items-center gap-1">
        {/* Avatars of active collaborators */}
        {collaborators.map((c) => (
          <div
            key={c.clientId}
            className="w-6 h-6 rounded-full flex items-center justify-center font-bold text-white text-[10px] shadow cursor-pointer border border-black/40 hover:scale-105 transition-transform"
            style={{ backgroundColor: c.color }}
            title={`${c.name} (Online)`}
            onClick={onOpenCollaboration}
          >
            {c.name.slice(0, 2).toUpperCase()}
          </div>
        ))}

        <button
          onClick={onOpenCollaboration}
          className={`flex items-center gap-1.5 px-2 py-1 text-xs rounded border transition-colors ${collabStatus === "connected"
              ? "bg-green-950/30 text-green-300 border-green-600/50 hover:bg-green-900/40"
              : "text-fw-muted hover:text-fw-text border-fw-border hover:border-fw-text bg-fw-bg"
            }`}
          title="Collaborators & Multiuser Sync"
        >
          {collabStatus === "connected" ? (
            <Wifi size={13} className="text-green-400" />
          ) : (
            <Users size={13} />
          )}
          <span className="fw-tb-label">
            {collabStatus === "connected"
              ? `Live (${collaborators.length + 1})`
              : "Collaborate"}
          </span>
          {collabStatus === "connected" && myRole !== "writer" && (
            <span
              className="px-1 rounded bg-black/25 text-[10px] font-semibold uppercase tracking-wide"
              title={`Your role: ${ROLE_LABELS[myRole]}`}
            >
              {ROLE_LABELS[myRole]}
            </span>
          )}
        </button>
      </div>

      <div className="flex items-center gap-2 ml-1">
        <button
          onClick={() => setSettingsOpen(true)}
          className={`p-1 transition-colors ${
            settingsOpen ? "text-fw-text" : "text-fw-muted hover:text-fw-text"
          }`}
          title="Settings"
        >
          <Settings size={15} className="transition-transform duration-300 hover:rotate-45" />
        </button>
      </div>
      <WindowControls />
    </>
  );

  const settingsModal = settingsOpen && (
    <SettingsModal
      onClose={() => setSettingsOpen(false)}
      onOpenCollaboration={() => {
        setSettingsOpen(false);
        onOpenCollaboration();
      }}
    />
  );

  // Outside "full", names never wrap: in auto mode a bar that doesn't fit
  // switches to icons instead.
  const labelClasses =
    (labelsSetting === "full" ? "" : " whitespace-nowrap") + (compact ? " fw-tb-compact" : "");

  // Setting "Center the project name": logo, name and save state in the middle
  // of the bar. The grid keeps them centered on the window while the buttons
  // fit, and lets them slide left when the window is too narrow.
  if (titleCentered) {
    return (
      <div ref={barRef} className={`fw-chrome h-10 bg-fw-panel border-b border-fw-border grid grid-cols-[1fr_auto_1fr] items-center px-3 gap-3 select-none shrink-0${frameless}${labelClasses}`}>
        <div aria-hidden />
        <div className="flex items-center gap-3 whitespace-nowrap">{title}</div>
        <div className="flex items-center justify-end gap-3 min-[1180px]:whitespace-nowrap">{actions}</div>
        {settingsModal}
      </div>
    );
  }

  return (
    <div ref={barRef} className={`fw-chrome h-10 bg-fw-panel border-b border-fw-border flex items-center px-3 gap-3 select-none shrink-0${frameless}${labelClasses}`}>
      {title}
      <div className="flex-1" />
      {actions}
      {settingsModal}
    </div>
  );
}

/**
 * Whether the top bar would overflow with every button name shown. Shows the
 * names for one synchronous layout, then puts the bar back as it was, so
 * nothing is painted in between.
 */
export function topBarOverflows(bar: HTMLElement): boolean {
  bar.classList.add("fw-tb-measure", "fw-tb-notrans");
  const overflows = bar.scrollWidth > bar.clientWidth + 1;
  bar.classList.remove("fw-tb-measure");
  void bar.offsetWidth; // apply the restored widths without a transition
  bar.classList.remove("fw-tb-notrans");
  return overflows;
}
