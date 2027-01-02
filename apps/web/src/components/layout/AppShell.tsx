import { toggleFocusMode } from "../../features/focus/toggleFocus";
import React, { useState, useEffect, useRef } from "react";
import { TopBar } from "./TopBar";
import { Sidebar } from "./Sidebar";
import { CanvasArea } from "./CanvasArea";
import { Inspector } from "./Inspector";
import { BottomBar } from "./BottomBar";
import { NewProjectDialog } from "../dialogs/NewProjectDialog";
import { NewConversationDialog } from "../dialogs/NewConversationDialog";
import { NewDocumentDialog } from "../dialogs/NewDocumentDialog";
import { NewLocationDialog } from "../dialogs/NewLocationDialog";
import { VariablesModal } from "../dialogs/VariablesModal";
import { ScriptingSettingsModal } from "../dialogs/ScriptingSettingsModal";
import { TranslationWindow } from "../translation/TranslationWindow";
import { LanguagesModal } from "../translation/LanguagesModal";
import { useTranslationStore } from "../../stores/translationStore";
import { ActorsModal } from "../dialogs/ActorsModal";
import { QuestsModal } from "../dialogs/QuestsModal";
import { DialogueSimulatorModal } from "../simulation/DialogueSimulatorModal";
import { CollaborationModal } from "../dialogs/CollaborationModal";
import { useDiscordStore } from "../../features/discord/discordPresence";
import { ImportExportModal, type ImportExportTab } from "../dialogs/ImportExportModal";
import { useProjectStore } from "../../stores/projectStore";
import { useConversationStore } from "../../stores/conversationStore";
import { useDocumentStore } from "../../stores/documentStore";
import { useLocationStore } from "../../stores/locationStore";
import { collaborationManager } from "../../features/collaboration/collaborationManager";
import { canUseProjectFiles, guardProjectFiles, useCanUseProjectFiles } from "../../features/collaboration/fileAccess";
import { WelcomeScreen } from "../welcome/WelcomeScreen";
import { ToastStack } from "../feedback/ToastStack";
import { IdleOverlay } from "../feedback/IdleOverlay";
import { BackdropLayer } from "../backdrop/BackdropLayer";
import { ConfirmDialog } from "../feedback/ConfirmDialog";
import { chooseAction } from "../../stores/feedbackStore";
import { useSettingsStore } from "../../stores/settingsStore";
import { playUiSound } from "../../features/audio/uiSounds";
import { isCloseProjectKey, requestCloseProject } from "../../features/project/closeProject";

/** Set once the user chose to close the desktop window, so beforeunload lets it go. */
let closeConfirmed = false;
import { useAppFeedback } from "../../features/feedback/useAppFeedback";
import { useShallow } from "zustand/react/shallow";
import { useSearchStore } from "../../stores/searchStore";
import { SearchWindow } from "../search/SearchWindow";
import { SearchBar } from "../search/SearchBar";
import { useDuplicateShortcut } from "../../features/duplicate/duplicate";

export function AppShell() {
  const [showNewProject, setShowNewProject] = useState(false);
  const [showNewConversation, setShowNewConversation] = useState(false);
  const [showNewDocument, setShowNewDocument] = useState(false);
  const [showNewLocation, setShowNewLocation] = useState(false);
  const [showVariablesModal, setShowVariablesModal] = useState(false);
  const [showScriptingModal, setShowScriptingModal] = useState(false);
  const [showActorsModal, setShowActorsModal] = useState(false);
  const [showQuestsModal, setShowQuestsModal] = useState(false);
  const [showSimulatorModal, setShowSimulatorModal] = useState(false);
  const [showCollaborationModal, setShowCollaborationModal] = useState(false);
  // A Discord invite to a room with a password: the Collaborate dialog asks for it.
  const discordJoin = useDiscordStore((s) => s.pending);
  useEffect(() => {
    if (discordJoin) setShowCollaborationModal(true);
  }, [discordJoin]);
  const [showImportExportModal, setShowImportExportModal] = useState(false);
  const [importExportTab, setImportExportTab] = useState<ImportExportTab>("export");

  // Only whether a project is open: the shell must not re-render on every edit.
  const hasProject = useProjectStore((s) => !!s.project);
  const { saveToHandle, isDirty } = useProjectStore(
    useShallow((s) => ({ saveToHandle: s.saveToHandle, isDirty: s.isDirty }))
  );
  const focusMode = useSettingsStore((s) => s.focusMode);
  const canUseFiles = useCanUseProjectFiles();
  useAppFeedback();
  useDuplicateShortcut();

  // Auto-open room content when joining a collaboration session
  useEffect(() => {
    return collaborationManager.registerAutoSelectHandler((remoteProject) => {
      const convState = useConversationStore.getState();
      const docState = useDocumentStore.getState();
      const locState = useLocationStore.getState();

      const hasValidConv = remoteProject.conversations.some(
        (c) => c.id === convState.activeConversationId
      );
      const hasValidDoc = (remoteProject.documents || []).some(
        (d) => d.id === docState.activeDocumentId
      );
      const hasValidLoc = (remoteProject.locations || []).some(
        (l) => l.id === locState.activeLocationId
      );

      if (hasValidConv || hasValidDoc || hasValidLoc) return;

      if (remoteProject.conversations.length > 0) {
        convState.openConversation(remoteProject.conversations[0].id);
      } else if ((remoteProject.documents || []).length > 0) {
        docState.openDocument(remoteProject.documents[0].id);
      } else if ((remoteProject.locations || []).length > 0) {
        locState.openLocation(remoteProject.locations[0].id);
      }
    });
  }, []);

  // Keyboard shortcut: Ctrl+S
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "s") {
        e.preventDefault();
        // Non-hosts in a collaboration session get the "ask the host" error (issue #78).
        if (!guardProjectFiles("save")) return;
        // Failures are reported by useAppFeedback.
        saveToHandle().catch(() => {});
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [saveToHandle]);

  // Focus (issue #123): Ctrl+Shift+F hides or shows the side panels.
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || !e.shiftKey || e.altKey || e.key.toLowerCase() !== "f") return;
      // Works on the welcome page too (issue #159).
      e.preventDefault();
      toggleFocusMode();
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);

  // Search (issue #200): a match opens in place of whatever dialog was up.
  const searchOpen = useSearchStore((s) => s.windowOpen);
  const searchActive = useSearchStore((s) => !!s.active);
  const dialogFocus = useSearchStore((s) => s.dialogFocus);
  useEffect(() => {
    if (!dialogFocus) return;
    const { type } = dialogFocus.target;
    setShowActorsModal(type === "actor");
    setShowQuestsModal(type === "item");
    setShowVariablesModal(type === "variable");
    setShowScriptingModal(type === "luaFunction" || type === "sequencerCommand" || type === "sequenceShortcut");
  }, [dialogFocus]);
  const languagesOpen = useTranslationStore((s) => s.languagesOpen);
  const translationOpen = useTranslationStore((s) => s.tableOpen);
  // Another project: forget the search.
  const projectId = useProjectStore((s) => s.project?.project.id);
  useEffect(() => useSearchStore.getState().reset(), [projectId]);

  // Ctrl+F opens it. Over other dialogs it stays out of the way, except for
  // the ones it can open itself.
  const searchableDialog = showActorsModal || showQuestsModal || showVariablesModal || showScriptingModal;
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== "f") return;
      if (!useProjectStore.getState().project) return;
      e.preventDefault();
      if (e.repeat || (!searchableDialog && document.querySelector(".fw-modal-backdrop"))) return;
      useSearchStore.getState().openWindow();
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [searchableDialog]);

  // Close project (issue #151): F5 or Ctrl+R go back to the welcome screen
  // instead of reloading the page, while a project is open. On the welcome
  // screen the browser keeps its reload; Ctrl+Shift+R always reloads. The
  // desktop window catches these keys itself and sends app:close-project.
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (!isCloseProjectKey(e) || !useProjectStore.getState().project) return;
      e.preventDefault();
      if (!e.repeat) void requestCloseProject();
    };
    window.addEventListener("keydown", handler);
    const unsubscribe = window.freewriteDesktop?.onCloseProjectRequested?.(() => void requestCloseProject());
    return () => {
      window.removeEventListener("keydown", handler);
      unsubscribe?.();
    };
  }, []);

  // Warn before leaving with unsaved changes
  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      if (isDirty && !closeConfirmed && canUseProjectFiles()) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [isDirty]);

  // Desktop app: report unsaved changes to the window, and when the user closes it
  // with unsaved work, offer Save / Quit without saving / Cancel.
  useEffect(() => {
    window.freewriteDesktop?.setUnsavedChanges?.(isDirty && canUseFiles);
  }, [isDirty, canUseFiles]);

  useEffect(() => {
    const desktop = window.freewriteDesktop;
    if (!desktop?.onCloseRequested || !desktop.confirmClose) return;
    let asking = false;
    const close = () => {
      closeConfirmed = true;
      desktop.confirmClose?.();
    };
    return desktop.onCloseRequested(async () => {
      if (asking) return;
      const store = useProjectStore.getState();
      // A collaborator who can't save has nothing to save: their edits live in
      // the shared room, and the host keeps the project file (issue #78).
      if (!store.isDirty || !canUseProjectFiles()) {
        close();
        return;
      }
      asking = true;
      try {
        const name = store.project?.project.name;
        const choice = await chooseAction({
          title: "Save changes before closing?",
          message: name
            ? `"${name}" has changes that haven't been saved. They will be lost if you quit without saving.`
            : "This project has changes that haven't been saved. They will be lost if you quit without saving.",
          confirmLabel: "Save",
          alternateLabel: "Quit without saving",
          alternateDanger: true,
        });
        if (choice === "alternate") {
          close();
        } else if (choice === "confirm") {
          try {
            await useProjectStore.getState().saveToHandle();
          } catch {
            return; // useAppFeedback reports the failure; keep the window open.
          }
          // Still dirty when the save picker was cancelled: stay open.
          if (!useProjectStore.getState().isDirty) close();
        }
      } finally {
        asking = false;
      }
    });
  }, []);

  return (
    <div className="fw-app h-screen flex flex-col bg-fw-bg text-fw-text overflow-hidden select-none">
      <BackdropLayer />
      <TopBar
        onNewProject={() => setShowNewProject(true)}
        onOpenActors={() => setShowActorsModal(true)}
        onOpenQuests={() => setShowQuestsModal(true)}
        onOpenTranslation={() => useTranslationStore.getState().setTableOpen(true)}
        onOpenVariables={() => setShowVariablesModal(true)}
        onOpenScripting={() => setShowScriptingModal(true)}
        onOpenSimulator={() => setShowSimulatorModal(true)}
        onOpenCollaboration={() => setShowCollaborationModal(true)}
        onOpenImportExport={(tab = "export") => {
          setImportExportTab(tab);
          setShowImportExportModal(true);
        }}
      />

      {/* Main area */}
      <div className="flex-1 flex overflow-hidden">
        {hasProject ? (
          <>
            <FocusPanel width="14rem" hidden={focusMode} label="Project panel">
              <Sidebar
                onNewProject={() => setShowNewProject(true)}
                onNewConversation={() => setShowNewConversation(true)}
                onNewDocument={() => setShowNewDocument(true)}
                onNewLocation={() => setShowNewLocation(true)}
              />
            </FocusPanel>
            <CanvasArea
              onNewConversation={() => setShowNewConversation(true)}
              onNewDocument={() => setShowNewDocument(true)}
              onNewLocation={() => setShowNewLocation(true)}
            />
            <FocusPanel width="18rem" hidden={focusMode} label="Inspector" alignEnd>
              <Inspector />
            </FocusPanel>
          </>
        ) : (
          <WelcomeScreen
            onNewProject={() => setShowNewProject(true)}
            onOpenCollaboration={() => setShowCollaborationModal(true)}
          />
        )}
      </div>

      <BottomBar />

      {showNewProject && (
        <NewProjectDialog onClose={() => setShowNewProject(false)} />
      )}
      {showNewConversation && (
        <NewConversationDialog onClose={() => setShowNewConversation(false)} />
      )}
      {showNewDocument && (
        <NewDocumentDialog onClose={() => setShowNewDocument(false)} />
      )}
      {showNewLocation && (
        <NewLocationDialog onClose={() => setShowNewLocation(false)} />
      )}
      {showScriptingModal && <ScriptingSettingsModal focus={dialogFocus} onClose={() => setShowScriptingModal(false)} />}
      {showVariablesModal && (
        <VariablesModal onClose={() => setShowVariablesModal(false)} />
      )}
      {showActorsModal && (
        <ActorsModal focus={dialogFocus} onClose={() => setShowActorsModal(false)} />
      )}
      {showQuestsModal && (
        <QuestsModal focus={dialogFocus} onClose={() => setShowQuestsModal(false)} />
      )}
      {showCollaborationModal && (
        <CollaborationModal
          key={discordJoin ? `${discordJoin.url}|${discordJoin.room}` : "collaborate"}
          prefill={discordJoin}
          onClose={() => {
            setShowCollaborationModal(false);
            useDiscordStore.getState().clear();
          }}
        />
      )}
      {showSimulatorModal && <ActiveConversationSimulator onClose={() => setShowSimulatorModal(false)} />}
      {showImportExportModal && (
        <ImportExportModal
          defaultTab={importExportTab}
          onClose={() => setShowImportExportModal(false)}
        />
      )}

      {hasProject && translationOpen && (
        <TranslationWindow
          onOpenFiles={() => {
            useTranslationStore.getState().setTableOpen(false);
            setImportExportTab("languages");
            setShowImportExportModal(true);
          }}
        />
      )}
      {/* Last, so it opens over the windows that lead to it. */}
      {hasProject && languagesOpen && <LanguagesModal onClose={() => useTranslationStore.getState().setLanguagesOpen(false)} />}

      {hasProject && searchActive && !searchOpen && <SearchBar />}
      {hasProject && searchOpen && <SearchWindow />}

      <IdleOverlay />
      <ConfirmDialog />
      <ToastStack />
    </div>
  );
}

/**
 * A side panel that folds away in Focus (issue #123). Hidden panels stay
 * mounted, so their scroll position and open groups come back unchanged, but
 * leave the tab order.
 */
function FocusPanel({
  width,
  hidden,
  label,
  alignEnd,
  children,
}: {
  width: string;
  /** Right-hand panels slide out to the right. */
  alignEnd?: boolean;
  hidden: boolean;
  label: string;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.inert = hidden;
  }, [hidden]);
  return (
    <div
      ref={ref}
      className="fw-focus-panel"
      style={{ width, justifyContent: alignEnd ? "flex-end" : undefined }}
      data-hidden={hidden ? "" : undefined}
      aria-hidden={hidden || undefined}
      aria-label={label}
    >
      {children}
    </div>
  );
}

/** The simulator for the open conversation; follows the project only while it is shown. */
function ActiveConversationSimulator({ onClose }: { onClose: () => void }) {
  const project = useProjectStore((s) => s.project);
  const activeConversationId = useConversationStore((s) => s.activeConversationId);
  const conversation = project?.conversations.find((c) => c.id === activeConversationId);
  if (!project || !conversation) return null;
  return <DialogueSimulatorModal conversation={conversation} project={project} onClose={onClose} />;
}
