import React, { useState, useEffect, useRef } from "react";
import { Save, Download, Settings, Users, Sliders, Play, Wifi, ArrowDownUp, User, Compass, Braces } from "lucide-react";
import { ROLE_LABELS, useMyRole } from "../../features/collaboration/roles";
import { guardProjectFiles, useCanUseProjectFiles, HOST_ONLY_HINT } from "../../features/collaboration/fileAccess";
import { useProjectStore } from "../../stores/projectStore";
import { useConversationStore } from "../../stores/conversationStore";
import { SettingsModal } from "../dialogs/SettingsModal";
import { useSettingsStore } from "../../stores/settingsStore";
import { useWindowChrome } from "../../features/window/windowChrome";
import { WindowControls } from "./WindowControls";
import {
  collaborationManager,
  type ConnectionState,
  type Collaborator,
} from "../../features/collaboration/collaborationManager";

interface Props {
  onNewProject: () => void;
  onOpenActors: () => void;
  onOpenQuests: () => void;
  onOpenVariables: () => void;
  onOpenScripting: () => void;
  onOpenSimulator: () => void;
  onOpenCollaboration: () => void;
  onOpenImportExport: (tab?: "import" | "export") => void;
}

export function TopBar({
  onNewProject,
  onOpenActors,
  onOpenQuests,
  onOpenVariables,
  onOpenScripting,
  onOpenSimulator,
  onOpenCollaboration,
  onOpenImportExport,
}: Props) {
  const { project, saveStatus, isDirty, saveToHandle, saveAs } = useProjectStore();
  const activeConversationId = useConversationStore((s) => s.activeConversationId);
  const updateProjectMeta = useProjectStore((s) => s.updateProjectMeta);
  const scriptingCount =
    (project?.lua?.customFunctions.length ?? 0) +
    (project?.lua?.enabledPacks.length ?? 0) +
    (project?.sequencer?.enabledPacks.length ?? 0) +
    (project?.sequencer?.customCommands.length ?? 0) +
    (project?.sequencer?.shortcuts.length ?? 0);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const titleCentered = useSettingsStore((s) => s.titleCentered);
  // Desktop app with the system title bar hidden: the top bar drags the window.
  const frameless = useWindowChrome((s) => s.hidden) ? " fw-titlebar" : "";
  // In a collaboration session only the host and managers can save (issue #78).
  const canUseFiles = useCanUseProjectFiles();
  const hostOnly = canUseFiles ? "" : " fw-host-only";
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
    const unsubCollab = collaborationManager.onCollaboratorsChange(setCollaborators);
    return () => {
      unsubStatus();
      unsubCollab();
    };
  }, []);

  const handleNameClick = () => {
    if (!project) return;
    setNameInput(project.project.name);
    setEditingName(true);
  };

  const commitName = () => {
    if (nameInput.trim()) updateProjectMeta({ name: nameInput.trim() });
    setEditingName(false);
  };

  const saveLabel = () => {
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
          {project?.project.name ?? "No project"}
        </span>
      )}

      {saveStatus !== "none" && (
        <span className={`text-xs ml-1 ${saveColor()}`}>{saveLabel()}</span>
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
            <span>Actors</span>
            <span className="px-1.5 py-0.2 rounded-full bg-fw-panel border border-fw-border text-[10px] text-fw-muted">
              {project.actors.length}
            </span>
          </button>

          {/* Quests & Items Manager button */}
          <button
            onClick={onOpenQuests}
            className="flex items-center gap-1.5 px-2.5 py-1 text-xs text-fw-muted hover:text-fw-text bg-fw-bg border border-fw-border rounded hover:border-fw-text transition-colors"
            title="Manage Quests & Items (DS4U)"
          >
            <Compass size={13} className="text-amber-400" />
            <span>Quests</span>
            <span className="px-1.5 py-0.2 rounded-full bg-fw-panel border border-fw-border text-[10px] text-fw-muted">
              {project.items?.length || 0}
            </span>
          </button>

          {/* Variables Manager button */}
          <button
            onClick={onOpenVariables}
            className="flex items-center gap-1.5 px-2.5 py-1 text-xs text-fw-muted hover:text-fw-text bg-fw-bg border border-fw-border rounded hover:border-fw-text transition-colors"
            title="Manage Project Variables"
          >
            <Sliders size={13} className="text-fw-accent" />
            <span>Variables</span>
            <span className="px-1.5 py-0.2 rounded-full bg-fw-panel border border-fw-border text-[10px] text-fw-muted">
              {project.variables.length}
            </span>
          </button>

          {/* Scripting: project-wide Lua and sequencer settings (packs, custom functions/commands, shortcuts) */}
          <button
            onClick={onOpenScripting}
            className="flex items-center gap-1.5 px-2.5 py-1 text-xs text-fw-muted hover:text-fw-text bg-fw-bg border border-fw-border rounded hover:border-fw-text transition-colors"
            title="Scripting: Lua and sequencer packs, custom functions and commands, sequence shortcuts"
          >
            <Braces size={13} className="text-amber-400" />
            <span>Scripting</span>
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
              <span>Simulate</span>
            </button>
          )}

          {/* Dialogue System Unity Import/Export */}
          <button
            onClick={() => onOpenImportExport("export")}
            className={`flex items-center gap-1.5 px-2.5 py-1 text-xs text-fw-muted hover:text-fw-text bg-fw-bg border border-fw-border rounded hover:border-fw-text transition-colors${hostOnly}`}
            title={`Export / Import Dialogue System for Unity (database .asset, CSV, Chat Mapper XML)${hostOnlyHint}`}
          >
            <ArrowDownUp size={13} className="text-amber-400" />
            <span>Unity DS4U</span>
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
            <span>Save</span>
          </button>

          <button
            onClick={(e) => {
              if (guardProjectFiles("saveAs", e.currentTarget)) saveAs().catch(() => {});
            }}
            className={`flex items-center gap-1.5 px-2.5 py-1 text-xs text-fw-muted hover:text-fw-text bg-fw-bg border border-fw-border rounded hover:border-fw-text transition-colors${hostOnly}`}
            title={`Save Project As...${hostOnlyHint}`}
          >
            <Download size={13} />
            <span>Save As</span>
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
          <span>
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

  // Setting "Center the project name": logo, name and save state in the middle
  // of the bar. The grid keeps them centered on the window while the buttons
  // fit, and lets them slide left when the window is too narrow.
  if (titleCentered) {
    return (
      <div className={`fw-chrome h-10 bg-fw-panel border-b border-fw-border grid grid-cols-[1fr_auto_1fr] items-center px-3 gap-3 select-none shrink-0${frameless}`}>
        <div aria-hidden />
        <div className="flex items-center gap-3 whitespace-nowrap">{title}</div>
        <div className="flex items-center justify-end gap-3 min-[1180px]:whitespace-nowrap">{actions}</div>
        {settingsModal}
      </div>
    );
  }

  return (
    <div className={`fw-chrome h-10 bg-fw-panel border-b border-fw-border flex items-center px-3 gap-3 select-none shrink-0${frameless}`}>
      {title}
      <div className="flex-1" />
      {actions}
      {settingsModal}
    </div>
  );
}
