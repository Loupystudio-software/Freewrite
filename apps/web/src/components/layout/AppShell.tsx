import React, { useState, useEffect } from "react";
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
import { ActorsModal } from "../dialogs/ActorsModal";
import { QuestsModal } from "../dialogs/QuestsModal";
import { DialogueSimulatorModal } from "../simulation/DialogueSimulatorModal";
import { CollaborationModal } from "../dialogs/CollaborationModal";
import { useDiscordStore } from "../../features/discord/discordPresence";
import { ImportExportModal } from "../dialogs/ImportExportModal";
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

/** Set once the user chose to close the desktop window, so beforeunload lets it go. */
let closeConfirmed = false;
import { useAppFeedback } from "../../features/feedback/useAppFeedback";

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
  const [importExportTab, setImportExportTab] = useState<"import" | "export">("export");

  const { project, saveToHandle, isDirty } = useProjectStore();
  const canUseFiles = useCanUseProjectFiles();
  useAppFeedback();
  const activeConversationId = useConversationStore((s) => s.activeConversationId);
  const activeConv = project?.conversations.find((c) => c.id === activeConversationId);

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
        {project ? (
          <>
            <Sidebar
              onNewProject={() => setShowNewProject(true)}
              onNewConversation={() => setShowNewConversation(true)}
              onNewDocument={() => setShowNewDocument(true)}
              onNewLocation={() => setShowNewLocation(true)}
            />
            <CanvasArea
              onNewConversation={() => setShowNewConversation(true)}
              onNewDocument={() => setShowNewDocument(true)}
              onNewLocation={() => setShowNewLocation(true)}
            />
            <Inspector />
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
      {showScriptingModal && <ScriptingSettingsModal onClose={() => setShowScriptingModal(false)} />}
      {showVariablesModal && (
        <VariablesModal onClose={() => setShowVariablesModal(false)} />
      )}
      {showActorsModal && (
        <ActorsModal onClose={() => setShowActorsModal(false)} />
      )}
      {showQuestsModal && (
        <QuestsModal onClose={() => setShowQuestsModal(false)} />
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
      {showSimulatorModal && activeConv && project && (
        <DialogueSimulatorModal
          conversation={activeConv}
          project={project}
          onClose={() => setShowSimulatorModal(false)}
        />
      )}
      {showImportExportModal && (
        <ImportExportModal
          defaultTab={importExportTab}
          onClose={() => setShowImportExportModal(false)}
        />
      )}

      <IdleOverlay />
      <ConfirmDialog />
      <ToastStack />
    </div>
  );
}
