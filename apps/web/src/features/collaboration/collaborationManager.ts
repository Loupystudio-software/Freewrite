import * as Y from "yjs";
import { HocuspocusProvider } from "@hocuspocus/provider";
import {
  initYDocFromProject,
  extractProjectFromYDoc,
  syncNodeToYDoc,
  removeNodeFromYDoc,
  syncConnectionToYDoc,
  removeConnectionFromYDoc,
  syncDocumentToYDoc,
  removeDocumentFromYDoc,
  syncLocationToYDoc,
  removeLocationFromYDoc,
  syncProjectGlobalsToYDoc,
  type Project,
  type AnyDialogueNode,
  type Connection,
  type NarrativeDocument,
  type Location,
} from "@freewrite/core";
import { useProjectStore } from "../../stores/projectStore";

/** A pointer position in the coordinates of one workspace (e.g. "conv:<id>"). */
export interface PresenceCursor {
  workspace: string;
  x: number;
  y: number;
}

/** A short-lived action a collaborator performed, for remote effects. */
export interface PresenceAction {
  /** Increments with every action, so receivers can tell new ones apart. */
  seq: number;
  kind: "click";
  workspace: string;
  x: number;
  y: number;
}

export interface Collaborator {
  clientId: number;
  name: string;
  color: string;
  activeConversationId?: string | null;
  selectedNodeId?: string | null;
  /** Which file the collaborator has open: "conv:<id>", "doc:<id>", "loc:<id>" or null. */
  workspace?: string | null;
  cursor?: PresenceCursor | null;
  action?: PresenceAction | null;
}

/** Cursor update rates (per second) the session can be set to. */
export const CURSOR_RATES = [5, 10, 20, 30] as const;
export const DEFAULT_CURSOR_RATE = 10;

export type ConnectionState = "disconnected" | "connecting" | "connected";

export const COLOR_PALETTE = [
  "#4f8ef7", // blue
  "#34d399", // emerald
  "#f472b6", // pink
  "#fbbf24", // amber
  "#a78bfa", // purple
  "#38bdf8", // sky
  "#fb7185", // rose
  "#2dd4bf", // teal
];

class CollaborationManager {
  private doc: Y.Doc | null = null;
  private provider: HocuspocusProvider | null = null;
  private isApplyingRemoteUpdate = false;
  /** performance.now() of the last change applied from another collaborator. */
  public lastRemoteChangeAt = 0;
  private hasSynced = false;
  private autoSelectHandler: ((project: Project) => void) | null = null;

  constructor() {
    useProjectStore.subscribe((state, prevState) => {
      if (
        !this.doc ||
        !this.hasSynced ||
        this.isApplyingRemoteUpdate ||
        !state.project ||
        !prevState.project
      ) {
        return;
      }
      if (
        state.project.project !== prevState.project.project ||
        state.project.actors !== prevState.project.actors ||
        state.project.variables !== prevState.project.variables ||
        state.project.items !== prevState.project.items
      ) {
        syncProjectGlobalsToYDoc(this.doc, state.project);
      }
    });
  }

  public registerAutoSelectHandler(handler: (project: Project) => void): () => void {
    this.autoSelectHandler = handler;
    return () => {
      if (this.autoSelectHandler === handler) {
        this.autoSelectHandler = null;
      }
    };
  }

  private localUser = {
    name:
      localStorage.getItem("fw_collab_name") ||
      `Writer-${Math.floor(Math.random() * 900 + 100)}`,
    color:
      localStorage.getItem("fw_collab_color") ||
      COLOR_PALETTE[Math.floor(Math.random() * COLOR_PALETTE.length)],
  };

  public status: ConnectionState = "disconnected";
  public collaborators: Collaborator[] = [];
  public roomId: string | null = null;

  private statusListeners = new Set<(status: ConnectionState) => void>();
  private collaboratorListeners = new Set<(collaborators: Collaborator[]) => void>();

  public onStatusChange(listener: (status: ConnectionState) => void): () => void {
    this.statusListeners.add(listener);
    listener(this.status);
    return () => this.statusListeners.delete(listener);
  }

  public onCollaboratorsChange(listener: (collabs: Collaborator[]) => void): () => void {
    this.collaboratorListeners.add(listener);
    listener(this.collaborators);
    return () => this.collaboratorListeners.delete(listener);
  }

  public getLocalUser() {
    return this.localUser;
  }

  public setLocalUserName(name: string) {
    this.localUser.name = name.trim() || this.localUser.name;
    localStorage.setItem("fw_collab_name", this.localUser.name);
    if (this.provider) {
      this.provider.awareness?.setLocalStateField("user", this.localUser);
    }
  }

  /**
   * Changes the local user's color. A color picked by the user is remembered;
   * one picked automatically (to avoid a clash) is not.
   */
  public setLocalUserColor(color: string, remember = true) {
    if (!/^#[0-9a-f]{6}$/i.test(color)) return;
    this.localUser.color = color;
    if (remember) localStorage.setItem("fw_collab_color", color);
    if (this.provider) {
      this.provider.awareness?.setLocalStateField("user", this.localUser);
    }
  }

  /** Cursor updates per second for everyone in the room, stored in the shared doc. */
  public getCursorRate(): number {
    const rate = this.doc?.getMap("session").get("cursorRate");
    return typeof rate === "number" && rate > 0 ? rate : DEFAULT_CURSOR_RATE;
  }

  public setCursorRate(rate: number): void {
    if (!this.doc) return;
    this.doc.getMap("session").set("cursorRate", rate);
  }

  public async connect(
    roomName: string,
    serverUrl = "ws://localhost:1234"
  ): Promise<void> {
    if (this.provider) {
      this.disconnect();
    }

    this.roomId = roomName;
    this.hasSynced = false;
    this.colorChecked = false;
    this.updateStatus("connecting");

    const doc = new Y.Doc();
    this.doc = doc;

    const provider = new HocuspocusProvider({
      url: serverUrl,
      name: roomName,
      document: doc,
      onStatus: ({ status }) => {
        this.updateStatus(status);
      },
      onSynced: () => {
        this.hasSynced = true;
        const project = useProjectStore.getState().project;
        const projectMap = doc.getMap("project");
        const convsMap = doc.getMap("conversations");
        const docsMap = doc.getMap("documents");
        const locsMap = doc.getMap("locations");
        const actorsMap = doc.getMap("actors");

        const hasRemoteData =
          projectMap.has("id") ||
          convsMap.size > 0 ||
          docsMap.size > 0 ||
          locsMap.size > 0 ||
          actorsMap.size > 0;

        if (hasRemoteData) {
          // Remote room already has data -> replicate into local store
          this.applyRemoteDocToStore(true);
        } else if (project) {
          // Fresh empty room -> seed with local project
          initYDocFromProject(project, doc);
        }
      },
    });

    this.provider = provider;

    // Set local awareness state
    provider.awareness?.setLocalStateField("user", this.localUser);

    // Listen to remote awareness changes
    provider.awareness?.on("change", () => {
      this.updateCollaborators();
    });

    // Listen to Y.Doc changes
    doc.on("update", (_update: Uint8Array, origin: unknown) => {
      // Ignore local transactions or pre-sync partial frames
      if (origin === "local_client" || !this.hasSynced) return;
      const hadNoProject = !useProjectStore.getState().project;
      this.applyRemoteDocToStore(hadNoProject);
    });
  }

  public disconnect(): void {
    if (this.provider) {
      this.provider.destroy();
      this.provider = null;
    }
    if (this.doc) {
      this.doc.destroy();
      this.doc = null;
    }
    this.roomId = null;
    this.hasSynced = false;
    this.collaborators = [];
    this.updateStatus("disconnected");
    this.notifyCollaborators();
  }

  public updatePresence(info: {
    activeConversationId?: string | null;
    selectedNodeId?: string | null;
    workspace?: string | null;
    cursor?: PresenceCursor | null;
    action?: PresenceAction | null;
  }): void {
    if (this.provider?.awareness) {
      const currentState = this.provider.awareness.getLocalState() || {};
      this.provider.awareness.setLocalState({
        ...currentState,
        user: this.localUser,
        ...info,
      });
    }
  }

  // --- Document Outgoing Mutation Hooks ---

  public syncNode(conversationId: string, node: AnyDialogueNode): void {
    if (!this.doc || this.isApplyingRemoteUpdate) return;
    syncNodeToYDoc(this.doc, conversationId, node);
  }

  public removeNode(conversationId: string, nodeId: string): void {
    if (!this.doc || this.isApplyingRemoteUpdate) return;
    removeNodeFromYDoc(this.doc, conversationId, nodeId);
  }

  public syncConnection(conversationId: string, connection: Connection): void {
    if (!this.doc || this.isApplyingRemoteUpdate) return;
    syncConnectionToYDoc(this.doc, conversationId, connection);
  }

  public removeConnection(conversationId: string, connectionId: string): void {
    if (!this.doc || this.isApplyingRemoteUpdate) return;
    removeConnectionFromYDoc(this.doc, conversationId, connectionId);
  }

  public syncFullProject(project: Project): void {
    if (!this.doc || this.isApplyingRemoteUpdate) return;
    initYDocFromProject(project, this.doc);
  }

  public syncDocument(narrativeDoc: NarrativeDocument): void {
    if (!this.doc || this.isApplyingRemoteUpdate) return;
    syncDocumentToYDoc(this.doc, narrativeDoc);
  }

  public removeDocument(documentId: string): void {
    if (!this.doc || this.isApplyingRemoteUpdate) return;
    removeDocumentFromYDoc(this.doc, documentId);
  }

  public syncLocation(location: Location): void {
    if (!this.doc || this.isApplyingRemoteUpdate) return;
    syncLocationToYDoc(this.doc, location);
  }

  public removeLocation(locationId: string): void {
    if (!this.doc || this.isApplyingRemoteUpdate) return;
    removeLocationFromYDoc(this.doc, locationId);
  }

  // --- Internal Updates ---

  private applyRemoteDocToStore(autoSelectIfNeeded = false): void {
    if (!this.doc) return;
    try {
      this.isApplyingRemoteUpdate = true;
      this.lastRemoteChangeAt = performance.now();
      const projectMap = this.doc.getMap("project");
      const remoteProject = extractProjectFromYDoc(this.doc);
      const hasData =
        projectMap.has("id") ||
        remoteProject.conversations.length > 0 ||
        remoteProject.documents.length > 0 ||
        remoteProject.locations.length > 0;

      if (hasData) {
        useProjectStore.setState({
          project: remoteProject,
          isDirty: false,
          saveStatus: "saved",
        });
        useProjectStore.getState().revalidate();
        if (autoSelectIfNeeded && this.autoSelectHandler) {
          this.autoSelectHandler(remoteProject);
        }
      }
    } finally {
      this.isApplyingRemoteUpdate = false;
    }
  }

  private updateStatus(status: ConnectionState): void {
    this.status = status;
    this.statusListeners.forEach((l) => l(status));
  }

  private colorChecked = false;

  /**
   * On joining, if the user never chose a color and someone in the room already
   * has theirs, switch to an unused one. A chosen color is kept even if shared.
   */
  private avoidColorClash(collabs: Collaborator[]): void {
    if (this.colorChecked || collabs.length === 0) return;
    this.colorChecked = true;
    let chosen: string | null = null;
    try {
      chosen = localStorage.getItem("fw_collab_color");
    } catch {
      // No storage: treat the color as automatic.
    }
    if (chosen) return;
    const taken = new Set(collabs.map((c) => c.color.toLowerCase()));
    if (!taken.has(this.localUser.color.toLowerCase())) return;
    const free = COLOR_PALETTE.find((c) => !taken.has(c.toLowerCase()));
    if (free) this.setLocalUserColor(free, false);
  }

  private updateCollaborators(): void {
    if (!this.provider?.awareness) return;

    const states = this.provider.awareness.getStates();
    const collabs: Collaborator[] = [];
    const localClientId = this.provider.awareness.clientID;

    states.forEach((state, clientID) => {
      // Don't include local user in remote collaborators list
      if (clientID === localClientId) return;

      const user = state.user as { name?: string; color?: string } | undefined;
      if (user) {
        collabs.push({
          clientId: clientID,
          name: user.name || `User-${clientID}`,
          color: user.color || "#4f8ef7",
          activeConversationId: state.activeConversationId,
          selectedNodeId: state.selectedNodeId,
          workspace: state.workspace ?? null,
          cursor: state.cursor ?? null,
          action: state.action ?? null,
        });
      }
    });

    this.collaborators = collabs;
    this.avoidColorClash(collabs);
    this.notifyCollaborators();
  }

  private notifyCollaborators(): void {
    this.collaboratorListeners.forEach((l) => l(this.collaborators));
  }
}

export const collaborationManager = new CollaborationManager();
