import * as Y from "yjs";
import { HocuspocusProvider } from "@hocuspocus/provider";
import {
  initYDocFromProject,
  extractProjectFromYDoc,
  syncEntryToYDoc,
  removeEntryFromYDoc,
  syncLinkToYDoc,
  removeLinkFromYDoc,
  syncNoteToYDoc,
  removeNoteFromYDoc,
  syncFrameToYDoc,
  removeFrameFromYDoc,
  upgradeYDocToEntryModel,
  syncDocumentToYDoc,
  removeDocumentFromYDoc,
  syncLocationToYDoc,
  removeLocationFromYDoc,
  syncMoodboardToYDoc,
  syncRelationshipGraphToYDoc,
  removeRelationshipGraphFromYDoc,
  removeMoodboardFromYDoc,
  syncMoodboardPartsToYDoc,
  syncProjectGlobalsToYDoc,
  syncPictureFilesToYDoc,
  syncConversationToYDoc,
  removeConversationFromYDoc,
  type Project,
  type Entry,
  type Link,
  type Note,
  type Frame,
  type NarrativeDocument,
  type Location,
  type Moodboard,
  type RelationshipGraph,
  type MoodboardItem,
  type MoodboardLink,
  type MoodboardStroke,
  type MoodboardFrame,
  type Conversation,
} from "@freewrite/core";
import { useProjectStore } from "../../stores/projectStore";
import { toast } from "../../stores/feedbackStore";
import { APP_VERSION, versionMismatchWarning } from "../version/version";
import { roleCan, roleCanEditFile, type Permission, type Role } from "./roles";
import {
  describeCertificateError,
  insecureFromSecurePage,
  secureConnectFailed,
} from "./connectionHints";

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
  /**
   * click / dblclick / context (right click) / spam (many fast clicks) happen at
   * x, y. type and scroll are about the person, not a point: x, y are their
   * last pointer position there, if any. draw is a pen stroke moving, at the
   * pen's position.
   */
  kind: "click" | "dblclick" | "context" | "spam" | "type" | "scroll" | "draw";
  workspace: string;
  x: number;
  y: number;
}

export interface Collaborator {
  clientId: number;
  /** Stable id of the person (kept across reconnects), used for roles. */
  userId?: string;
  name: string;
  color: string;
  activeConversationId?: string | null;
  selectedNodeId?: string | null;
  /** The form field the collaborator is typing in, as its data-fw-field key (scoped to workspace). */
  field?: string | null;
  /** Which file the collaborator has open: "conv:<id>", "doc:<id>", "loc:<id>" or null. */
  workspace?: string | null;
  cursor?: PresenceCursor | null;
  action?: PresenceAction | null;
  /** Cursor style id (features/cursors/cursorSkins.ts). */
  skin?: string;
  /** Cursor trail choice, resolved with resolveTrail() (features/cursors/cursorTrails.ts). */
  trail?: string;
  /** Typing voice pitch in semitones (#157), when they type with the voice. */
  voice?: number;
  /** Their typing voice sound: "nova", "onyx" (sample banks) or "synth". */
  voiceBank?: string;
  /** Holding the mouse button down while moving. */
  dragging?: boolean;
  /** Has been writing steadily for a while. */
  streak?: boolean;
  /** Temporary pen strokes (read-only collaborators), on one moodboard. */
  ink?: TempInk | null;
}

/** A stroke of the temporary pen: shared over awareness only, never saved. */
export interface TempInkStroke {
  id: string;
  points: [number, number, number][];
  color: string;
  size: number;
}

export interface TempInk {
  boardId: string;
  strokes: TempInkStroke[];
}

/** How long temporary pen strokes last (seconds), set by the host per room. */
export const TEMP_INK_LIFETIMES = [10, 30, 60, 120, 300] as const;
export const DEFAULT_TEMP_INK_SECONDS = 30;

/** Cursor update rates (per second) the session can be set to. */
export const CURSOR_RATES = [5, 10, 20, 30] as const;
export const DEFAULT_CURSOR_RATE = 10;

export type ConnectionState = "disconnected" | "connecting" | "connected";

/** What the server tells each client about the room (see apps/server/src/roomPolicy.ts). */
export interface RoomInfo {
  you: { userId: string; role: Role };
  hostUserId: string;
  defaultRole: Role;
  hasPassword: boolean;
  /** Whether the room shows in the server's room list (issue #142). */
  listed: boolean;
  /** Roles the host set explicitly, by userId. */
  roles: Record<string, Role>;
  /** The server's Freewrite version; "unknown" for servers older than versioning. */
  serverVersion: string;
}

/** A value kept in localStorage, created on first use. */
function storedId(key: string): string {
  try {
    let id = localStorage.getItem(key);
    if (!id) {
      id = crypto.randomUUID();
      localStorage.setItem(key, id);
    }
    return id;
  } catch {
    return crypto.randomUUID();
  }
}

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
        state.project.items !== prevState.project.items ||
        state.project.lua !== prevState.project.lua ||
        state.project.sequencer !== prevState.project.sequencer ||
        state.project.relationshipStyles !== prevState.project.relationshipStyles ||
        state.project.localization !== prevState.project.localization ||
        state.project.fieldPresets !== prevState.project.fieldPresets
      ) {
        if (this.guard("edit", null)) syncProjectGlobalsToYDoc(this.doc, state.project);
      }
      if (state.project.pictureFiles !== prevState.project.pictureFiles && this.guard("edit", null)) {
        syncPictureFilesToYDoc(this.doc, state.project.pictureFiles ?? {});
      }
      this.syncChangedConversationDetails(state.project, prevState.project);
    });
  }

  /**
   * Safety net for issue #68: a conversation's details (title, description,
   * actors, location, fields) changed in the store by a path that didn't call
   * syncConversation. Sends them; syncConversationToYDoc writes only the keys
   * that differ, so a change already sent costs nothing.
   */
  private syncChangedConversationDetails(next: Project, prev: Project): void {
    if (next.conversations === prev.conversations) return;
    // Another project opened while connected: not an edit of this room.
    if (next.project.id !== prev.project.id) return;
    const before = new Map(prev.conversations.map((c) => [c.id, c]));
    for (const conv of next.conversations) {
      const old = before.get(conv.id);
      if (old === conv) continue;
      if (
        old &&
        old.title === conv.title &&
        old.description === conv.description &&
        old.actorId === conv.actorId &&
        old.conversantId === conv.conversantId &&
        old.locationId === conv.locationId &&
        old.moodboardId === conv.moodboardId &&
        old.externalId === conv.externalId &&
        old.fields === conv.fields &&
        old.metadata === conv.metadata
      ) {
        continue;
      }
      this.syncConversation(conv);
    }
  }

  public registerAutoSelectHandler(handler: (project: Project) => void): () => void {
    this.autoSelectHandler = handler;
    return () => {
      if (this.autoSelectHandler === handler) {
        this.autoSelectHandler = null;
      }
    };
  }

  /** Who this person is to the server; the host key proves they are the host. */
  private readonly userId = storedId("fw_user_id");
  private readonly hostKey = storedId("fw_host_key");
  private password: string | null = null;
  private serverUrl = "ws://localhost:1234";
  /** One encryption hint per connection attempt; the provider keeps retrying. */
  private connectHintShown = false;
  private everConnected = false;
  private pendingHint: ReturnType<typeof setTimeout> | null = null;
  private certificateErrorUnsub: (() => void) | null = null;
  /** Server URL the version-mismatch warning was last shown for, so rejoins don't repeat it. */
  private warnedVersionFor: string | null = null;

  private localUser = {
    id: this.userId,
    name:
      localStorage.getItem("fw_collab_name") ||
      `Writer-${Math.floor(Math.random() * 900 + 100)}`,
    color:
      localStorage.getItem("fw_collab_color") ||
      COLOR_PALETTE[Math.floor(Math.random() * COLOR_PALETTE.length)],
    skin: localStorage.getItem("fw_cursor_skin") || "modern",
    /** Trail choice (features/cursors/cursorTrails.ts): "auto", "none" or a kind. */
    trail: localStorage.getItem("fw_cursor_trail") || "auto",
    /** Typing voice pitch (semitones) when typing with the voice (#157), else null. */
    voice:
      localStorage.getItem("fw_typing_style") === "voice"
        ? Math.max(-12, Math.min(12, Number(localStorage.getItem("fw_voice_pitch")) || 0))
        : (null as number | null),
    voiceBank: localStorage.getItem("fw_voice_bank") || "nova",
  };

  /** Changes the typing voice collaborators hear for you (null: key ticks). */
  public setLocalUserVoice(pitch: number | null, bank: string) {
    this.localUser.voice = pitch;
    this.localUser.voiceBank = bank;
    if (this.provider) {
      this.provider.awareness?.setLocalStateField("user", this.localUser);
    }
  }

  /** Changes the cursor trail collaborators see behind your pointer. */
  public setLocalUserTrail(trail: string) {
    this.localUser.trail = trail;
    if (this.provider) {
      this.provider.awareness?.setLocalStateField("user", this.localUser);
    }
  }

  /** Changes the cursor style collaborators see for you. */
  public setLocalUserSkin(skin: string) {
    this.localUser.skin = skin;
    if (this.provider) {
      this.provider.awareness?.setLocalStateField("user", this.localUser);
    }
  }

  public status: ConnectionState = "disconnected";
  public collaborators: Collaborator[] = [];
  public roomId: string | null = null;

  /** Room info from the server; null while disconnected or before it arrives. */
  public room: RoomInfo | null = null;

  private statusListeners = new Set<(status: ConnectionState) => void>();
  private roomListeners = new Set<() => void>();
  private lockListeners = new Set<() => void>();

  public onRoomChange(listener: () => void): () => void {
    this.roomListeners.add(listener);
    return () => this.roomListeners.delete(listener);
  }

  public onLocksChange(listener: () => void): () => void {
    this.lockListeners.add(listener);
    return () => this.lockListeners.delete(listener);
  }

  private notifyRoom(): void {
    this.roomListeners.forEach((l) => l());
  }

  private notifyLocks(): void {
    this.lockListeners.forEach((l) => l());
  }

  public getUserId(): string {
    return this.userId;
  }

  /**
   * The local user's role. Offline you own your project ("host"). Connected,
   * it is what the server said, or "writer" until the server has said.
   */
  public getRole(): Role {
    if (!this.provider) return "host";
    return this.room?.you.role ?? "writer";
  }

  public can(permission: Permission): boolean {
    return roleCan(this.getRole(), permission);
  }

  public getLockedFiles(): ReadonlySet<string> {
    if (!this.doc) return new Set();
    return new Set(Array.from(this.doc.getMap("locks").keys()));
  }

  public isLocked(fileId: string): boolean {
    return !!this.doc?.getMap("locks").has(fileId);
  }

  public canEditFile(fileId: string | null): boolean {
    return roleCanEditFile(this.getRole(), !!fileId && this.isLocked(fileId));
  }

  /** Locks or unlocks a file for everyone below manager. Managers and the host only. */
  public setFileLocked(fileId: string, locked: boolean): void {
    if (!this.doc || !this.can("lock")) return;
    const locks = this.doc.getMap("locks");
    this.doc.transact(() => {
      if (locked) locks.set(fileId, { by: this.localUser.name, at: Date.now() });
      else locks.delete(fileId);
    }, "local_client");
  }

  // --- Host controls (sent to the server, which checks the role) ---

  public setUserRole(userId: string, role: Role): void {
    this.provider?.sendStateless(JSON.stringify({ t: "setRole", userId, role }));
  }

  public setDefaultRole(role: Role): void {
    this.provider?.sendStateless(JSON.stringify({ t: "setDefaultRole", role }));
  }

  public setRoomPassword(password: string | null): void {
    this.provider?.sendStateless(JSON.stringify({ t: "setPassword", password }));
  }

  /** Shows or hides the room in the server's room list. */
  public setRoomListed(listed: boolean): void {
    this.provider?.sendStateless(JSON.stringify({ t: "setListed", listed }));
  }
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
    if (!this.doc || !this.can("session")) return;
    this.doc.getMap("session").set("cursorRate", rate);
  }

  /** Lifetime of temporary pen strokes in this room, in seconds. */
  public getTempInkSeconds(): number {
    const s = this.doc?.getMap("session").get("tempInkSeconds");
    return typeof s === "number" && s > 0 ? s : DEFAULT_TEMP_INK_SECONDS;
  }

  public setTempInkSeconds(seconds: number): void {
    if (!this.doc || !this.can("session")) return;
    this.doc.getMap("session").set("tempInkSeconds", seconds);
  }

  /**
   * Whether drawing on dialogues is allowed in this room (host setting, #15).
   * On by default and always on offline. Moodboards themselves are not affected.
   */
  public getDrawInDialogues(): boolean {
    return this.doc?.getMap("session").get("drawInDialogues") !== false;
  }

  public setDrawInDialogues(on: boolean): void {
    if (!this.doc || !this.can("session")) return;
    if (on) this.doc.getMap("session").delete("drawInDialogues");
    else this.doc.getMap("session").set("drawInDialogues", false);
  }

  /**
   * The graph flow the host set for everyone in the room (issue #75), or null
   * when each person uses their own. Stored in the shared doc like the cursor rate.
   */
  public getRoomGraphFlow(): "down" | "right" | "left" | null {
    const flow = this.doc?.getMap("session").get("graphFlow");
    return flow === "down" || flow === "right" || flow === "left" ? flow : null;
  }

  public setRoomGraphFlow(flow: "down" | "right" | "left" | null): void {
    if (!this.doc || !this.can("session")) return;
    if (flow) this.doc.getMap("session").set("graphFlow", flow);
    else this.doc.getMap("session").delete("graphFlow");
  }

  /** The server this client joined (or last tried to). */
  public getServerUrl(): string {
    return this.serverUrl;
  }

  /**
   * Discord settings the host shares with the room: the address others can
   * join with, and whether Discord shows a Join button (rooms without a password).
   */
  public getRoomDiscord(): { joinUrl: string | null; public: boolean } {
    const session = this.doc?.getMap("session");
    const url = session?.get("discordJoinUrl");
    return {
      joinUrl: typeof url === "string" && /^wss?:\/\//i.test(url) ? url : null,
      public: session?.get("discordPublic") === true,
    };
  }

  public setRoomDiscord(value: { joinUrl: string | null; public: boolean }): void {
    if (!this.doc || !this.can("session")) return;
    const current = this.getRoomDiscord();
    if (current.joinUrl === value.joinUrl && current.public === value.public) return;
    const session = this.doc.getMap("session");
    this.doc.transact(() => {
      if (value.joinUrl) session.set("discordJoinUrl", value.joinUrl);
      else session.delete("discordJoinUrl");
      session.set("discordPublic", value.public);
    });
  }

  /** Rooms this person has joined on their own server since starting it (issue #67). */
  private hostedRooms = new Set<string>();

  /** Call when this app starts hosting a server: its rooms get the open project again. */
  public hostStarted(): void {
    this.hostedRooms.clear();
  }

  /**
   * Joins a room. The first person to open a room becomes its host. Pass the
   * room password if the host set one.
   *
   * `hosting`: joining the server this app just started. The first time a room
   * is joined after starting, the open project replaces whatever the room held
   * from an earlier session; a host always brings their own project.
   */
  public async connect(
    roomName: string,
    serverUrl = "ws://localhost:1234",
    password: string | null = null,
    options: { hosting?: boolean } = {}
  ): Promise<void> {
    if (this.provider) {
      this.disconnect();
    }

    this.roomId = roomName;
    this.serverUrl = serverUrl;
    this.password = password;
    this.room = null;
    this.hasSynced = false;
    this.colorChecked = false;
    this.connectHintShown = false;
    this.everConnected = false;
    this.updateStatus("connecting");
    // Once only: a later automatic reconnect must not wipe what others did meanwhile.
    let replaceRoom = !!options.hosting && !this.hostedRooms.has(roomName);
    if (options.hosting) this.hostedRooms.add(roomName);

    const blocked = insecureFromSecurePage(serverUrl);
    if (blocked) {
      toast(blocked, "error");
      this.connectHintShown = true;
    }
    // Desktop app: Chromium tells us exactly why a certificate was refused.
    if (!this.certificateErrorUnsub && window.freewriteDesktop?.onCertificateError) {
      this.certificateErrorUnsub = window.freewriteDesktop.onCertificateError((event) => {
        if (this.status === "connected" || this.connectHintShown) return;
        let host = "";
        try {
          host = new URL(this.serverUrl).hostname;
        } catch {
          return;
        }
        if (host !== event.hostname) return;
        if (this.pendingHint) clearTimeout(this.pendingHint);
        this.pendingHint = null;
        this.connectHintShown = true;
        toast(describeCertificateError(event), "error");
      });
    }

    const doc = new Y.Doc();
    this.doc = doc;

    const provider = new HocuspocusProvider({
      url: serverUrl,
      name: roomName,
      document: doc,
      token: JSON.stringify({
        userId: this.userId,
        name: this.localUser.name,
        hostKey: this.hostKey,
        password: password ?? undefined,
        version: APP_VERSION,
      }),
      onStatus: ({ status }) => {
        if (status === "connected") this.everConnected = true;
        this.updateStatus(status);
      },
      onClose: () => {
        if (this.everConnected || this.connectHintShown || this.pendingHint) return;
        if (this.provider !== provider) return;
        const hint = secureConnectFailed(serverUrl);
        if (!hint) return;
        // A moment later, so the desktop app's exact reason wins when it has one.
        this.pendingHint = setTimeout(() => {
          this.pendingHint = null;
          if (this.provider !== provider || this.everConnected || this.connectHintShown) return;
          this.connectHintShown = true;
          toast(hint, "error");
        }, 400);
      },
      onAuthenticationFailed: () => {
        toast(
          password ? "Wrong room password." : "This room needs a password.",
          "error"
        );
        this.disconnect();
      },
      onStateless: ({ payload }) => this.handleServerMessage(payload),
      onSynced: () => {
        this.hasSynced = true;
        const project = useProjectStore.getState().project;
        const projectMap = doc.getMap("project");
        const convsMap = doc.getMap("conversations");
        const docsMap = doc.getMap("documents");
        const locsMap = doc.getMap("locations");
        const boardsMap = doc.getMap("moodboards");
        const graphsMap = doc.getMap("relationshipGraphs");
        const actorsMap = doc.getMap("actors");

        const hasRemoteData =
          projectMap.has("id") ||
          convsMap.size > 0 ||
          docsMap.size > 0 ||
          locsMap.size > 0 ||
          boardsMap.size > 0 ||
          graphsMap.size > 0 ||
          actorsMap.size > 0;

        const replacing = replaceRoom && !!project;
        replaceRoom = false;
        if (replacing && project) {
          // Starting a server: the host's open project becomes the room,
          // replacing what an earlier session left under the same name.
          this.replaceRoomWith(project, doc);
          if (hasRemoteData) toast(`Room "${roomName}" now holds your open project.`, "info");
        } else if (hasRemoteData) {
          // A room still on schema 1.0.0 is rewritten as DS4U entries. Every
          // client writes the same result, so it doesn't matter who goes first.
          if (this.can("edit")) upgradeYDocToEntryModel(doc);
          // Remote room already has data -> replicate into local store
          this.applyRemoteDocToStore(true);
        } else if (project) {
          // Fresh empty room -> seed with local project
          initYDocFromProject(project, doc);
        }
        this.notifyLocks();
        // Room info normally arrives on connect; ask again in case it was missed.
        if (!this.room) provider.sendStateless(JSON.stringify({ t: "hello" }));
      },
    });

    this.provider = provider;

    // Set local awareness state
    provider.awareness?.setLocalStateField("user", this.localUser);

    // Listen to remote awareness changes
    provider.awareness?.on("change", () => {
      this.updateCollaborators();
    });

    doc.getMap("locks").observe(() => this.notifyLocks());
    doc.getMap("session").observe(() => this.notifyRoom());

    // Listen to Y.Doc changes
    doc.on("update", (_update: Uint8Array, origin: unknown) => {
      // Ignore local transactions or pre-sync partial frames
      if (origin === "local_client" || !this.hasSynced) return;
      const hadNoProject = !useProjectStore.getState().project;
      this.applyRemoteDocToStore(hadNoProject);
    });
  }

  /** Overwrites the whole room with a project: files, globals, and locks on files it lacks. */
  private replaceRoomWith(project: Project, doc: Y.Doc): void {
    doc.transact(() => {
      doc.getMap("project").clear();
      doc.getMap("metadata").clear();
      initYDocFromProject(project, doc);
      const keep = new Set<string>([
        ...project.conversations.map((c) => c.id),
        ...(project.documents ?? []).map((d) => d.id),
        ...(project.locations ?? []).map((l) => l.id),
        ...(project.moodboards ?? []).map((b) => b.id),
        ...(project.relationshipGraphs ?? []).map((g) => g.id),
      ]);
      const locks = doc.getMap("locks");
      for (const id of Array.from(locks.keys())) if (!keep.has(id)) locks.delete(id);
    }, "local_client");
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
    this.room = null;
    this.hasSynced = false;
    this.collaborators = [];
    this.updateStatus("disconnected");
    this.notifyCollaborators();
    this.notifyRoom();
    this.notifyLocks();
  }

  private handleServerMessage(payload: string): void {
    let msg: { t?: string; reason?: string } & Partial<RoomInfo>;
    try {
      msg = JSON.parse(payload);
    } catch {
      return;
    }
    if (msg.t === "room" && msg.you) {
      const previous = this.room?.you.role;
      const firstInfo = !this.room;
      this.room = {
        you: msg.you,
        hostUserId: msg.hostUserId ?? "",
        defaultRole: msg.defaultRole ?? "writer",
        hasPassword: !!msg.hasPassword,
        listed: msg.listed !== false,
        roles: msg.roles ?? {},
        serverVersion: msg.serverVersion ?? "unknown",
      };
      if (firstInfo) {
        const warning = versionMismatchWarning(msg.serverVersion);
        if (warning && this.warnedVersionFor !== this.serverUrl) {
          this.warnedVersionFor = this.serverUrl;
          toast(warning, "warning", { duration: 9000 });
        }
      }
      if (previous && previous !== msg.you.role) {
        toast(`Your role is now ${msg.you.role === "reader" ? "read-only" : msg.you.role}.`, "info");
      }
      this.notifyRoom();
    } else if (msg.t === "rejected") {
      toast(msg.reason || "The server refused that change.", "error");
      this.resync();
    }
  }

  private resyncing = false;

  /**
   * After the server refused a change, the local doc holds it but the room does
   * not. Rejoining with a fresh doc brings the local project back in line.
   */
  private resync(): void {
    if (this.resyncing || !this.roomId) return;
    this.resyncing = true;
    const { roomId, serverUrl, password } = this;
    setTimeout(() => {
      this.resyncing = false;
      if (this.roomId === roomId) void this.connect(roomId, serverUrl, password);
    }, 50);
  }

  private revertScheduled = false;

  /**
   * Checks a local change against the local role. A change that isn't allowed
   * is not sent, and the local project is put back to the room's version.
   */
  private guard(permission: Permission, fileId: string | null): boolean {
    const ok =
      permission === "edit" ? this.canEditFile(fileId) : this.can(permission);
    if (ok) return true;
    if (!this.revertScheduled) {
      this.revertScheduled = true;
      queueMicrotask(() => {
        this.revertScheduled = false;
        this.applyRemoteDocToStore();
        toast(
          fileId && this.isLocked(fileId) && this.can("edit")
            ? "That file is locked."
            : "Your role doesn't allow that change.",
          "error"
        );
      });
    }
    return false;
  }

  public updatePresence(info: {
    activeConversationId?: string | null;
    selectedNodeId?: string | null;
    field?: string | null;
    workspace?: string | null;
    cursor?: PresenceCursor | null;
    action?: PresenceAction | null;
    dragging?: boolean;
    streak?: boolean;
    ink?: TempInk | null;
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

  public syncEntry(conversationId: string, entry: Entry): void {
    if (!this.doc || this.isApplyingRemoteUpdate || !this.guard("edit", conversationId)) return;
    syncEntryToYDoc(this.doc, conversationId, entry);
  }

  public removeEntry(conversationId: string, entryId: string): void {
    if (!this.doc || this.isApplyingRemoteUpdate || !this.guard("edit", conversationId)) return;
    removeEntryFromYDoc(this.doc, conversationId, entryId);
  }

  /** Links belong to the conversation of their source entry. */
  public syncLink(conversationId: string, link: Link): void {
    if (!this.doc || this.isApplyingRemoteUpdate || !this.guard("edit", conversationId)) return;
    syncLinkToYDoc(this.doc, conversationId, link);
  }

  public removeLink(conversationId: string, linkId: string): void {
    if (!this.doc || this.isApplyingRemoteUpdate || !this.guard("edit", conversationId)) return;
    removeLinkFromYDoc(this.doc, conversationId, linkId);
  }

  public syncNote(conversationId: string, note: Note): void {
    if (!this.doc || this.isApplyingRemoteUpdate || !this.guard("edit", conversationId)) return;
    syncNoteToYDoc(this.doc, conversationId, note);
  }

  public removeNote(conversationId: string, noteId: string): void {
    if (!this.doc || this.isApplyingRemoteUpdate || !this.guard("edit", conversationId)) return;
    removeNoteFromYDoc(this.doc, conversationId, noteId);
  }

  public syncFrame(conversationId: string, frame: Frame): void {
    if (!this.doc || this.isApplyingRemoteUpdate || !this.guard("edit", conversationId)) return;
    syncFrameToYDoc(this.doc, conversationId, frame);
  }

  public removeFrame(conversationId: string, frameId: string): void {
    if (!this.doc || this.isApplyingRemoteUpdate || !this.guard("edit", conversationId)) return;
    removeFrameFromYDoc(this.doc, conversationId, frameId);
  }

  /** Creates a conversation, or updates its title, start node and other metadata. */
  public syncConversation(conv: Conversation): void {
    if (!this.doc || this.isApplyingRemoteUpdate || !this.guard("edit", conv.id)) return;
    syncConversationToYDoc(this.doc, conv);
  }

  public removeConversation(conversationId: string): void {
    if (!this.doc || this.isApplyingRemoteUpdate || !this.guard("delete", conversationId)) return;
    removeConversationFromYDoc(this.doc, conversationId);
    this.unlockRemoved(conversationId);
  }

  public syncDocument(narrativeDoc: NarrativeDocument): void {
    if (!this.doc || this.isApplyingRemoteUpdate || !this.guard("edit", narrativeDoc.id)) return;
    syncDocumentToYDoc(this.doc, narrativeDoc);
  }

  public removeDocument(documentId: string): void {
    if (!this.doc || this.isApplyingRemoteUpdate || !this.guard("delete", documentId)) return;
    removeDocumentFromYDoc(this.doc, documentId);
    this.unlockRemoved(documentId);
  }

  public syncLocation(location: Location): void {
    if (!this.doc || this.isApplyingRemoteUpdate || !this.guard("edit", location.id)) return;
    syncLocationToYDoc(this.doc, location);
  }

  public removeLocation(locationId: string): void {
    if (!this.doc || this.isApplyingRemoteUpdate || !this.guard("delete", locationId)) return;
    removeLocationFromYDoc(this.doc, locationId);
    this.unlockRemoved(locationId);
  }

  public syncMoodboard(board: Moodboard): void {
    if (!this.doc || this.isApplyingRemoteUpdate || !this.guard("edit", board.id)) return;
    syncMoodboardToYDoc(this.doc, board);
  }

  public removeMoodboard(boardId: string): void {
    if (!this.doc || this.isApplyingRemoteUpdate || !this.guard("delete", boardId)) return;
    removeMoodboardFromYDoc(this.doc, boardId);
    this.unlockRemoved(boardId);
  }

  public syncRelationshipGraph(graph: RelationshipGraph): void {
    if (!this.doc || this.isApplyingRemoteUpdate || !this.guard("edit", graph.id)) return;
    syncRelationshipGraphToYDoc(this.doc, graph);
  }

  public removeRelationshipGraph(graphId: string): void {
    if (!this.doc || this.isApplyingRemoteUpdate || !this.guard("delete", graphId)) return;
    removeRelationshipGraphFromYDoc(this.doc, graphId);
    this.unlockRemoved(graphId);
  }

  /** Writes or deletes (value null) items, links or strokes of a moodboard. */
  public syncMoodboardParts(
    boardId: string,
    part: "items" | "links" | "strokes" | "frames",
    changes: ReadonlyArray<{ id: string; value: MoodboardItem | MoodboardLink | MoodboardStroke | MoodboardFrame | null }>
  ): void {
    if (!this.doc || this.isApplyingRemoteUpdate || !changes.length || !this.guard("edit", boardId)) return;
    syncMoodboardPartsToYDoc(this.doc, boardId, part, changes);
  }

  /** A deleted file's lock would otherwise linger. */
  private unlockRemoved(fileId: string): void {
    if (this.isLocked(fileId)) this.setFileLocked(fileId, false);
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
        remoteProject.locations.length > 0 ||
        remoteProject.moodboards.length > 0 ||
        remoteProject.relationshipGraphs.length > 0;

      if (hasData) {
        useProjectStore.setState({
          project: remoteProject,
          isDirty: false,
          saveStatus: "saved",
        });
        useProjectStore.getState().scheduleRevalidate();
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

      const user = state.user as
        | { id?: string; name?: string; color?: string; skin?: string; trail?: string; voice?: number | null; voiceBank?: string }
        | undefined;
      if (user) {
        collabs.push({
          clientId: clientID,
          userId: typeof user.id === "string" ? user.id : undefined,
          name: user.name || `User-${clientID}`,
          color: user.color || "#4f8ef7",
          activeConversationId: state.activeConversationId,
          selectedNodeId: state.selectedNodeId,
          field: typeof state.field === "string" ? state.field : null,
          workspace: state.workspace ?? null,
          cursor: state.cursor ?? null,
          action: state.action ?? null,
          skin: typeof user.skin === "string" ? user.skin : undefined,
          trail: typeof user.trail === "string" ? user.trail : undefined,
          voice:
            typeof user.voice === "number" && Number.isFinite(user.voice)
              ? Math.max(-12, Math.min(12, user.voice))
              : undefined,
          voiceBank: typeof user.voiceBank === "string" ? user.voiceBank : undefined,
          dragging: state.dragging === true,
          streak: state.streak === true,
          ink: state.ink && typeof state.ink.boardId === "string" && Array.isArray(state.ink.strokes) ? state.ink : null,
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
