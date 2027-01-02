// Keeps the Discord status of the desktop app up to date, and handles Join
// clicks, invites and "Ask to join" coming from Discord. What is shown is
// decided in discordActivity.ts. Does nothing in the browser build.
import { create } from "zustand";
import { collaborationManager } from "../collaboration/collaborationManager";
import type { DiscordStatus } from "../collaboration/desktopBridge";
import { currentWorkspace } from "../presence/presence";
import { getUiTheme } from "../theme/themes";
import { useProjectStore } from "../../stores/projectStore";
import { useDocumentStore } from "../../stores/documentStore";
import { useLocationStore } from "../../stores/locationStore";
import { useMoodboardStore } from "../../stores/moodboardStore";
import { useRelationshipStore } from "../../stores/relationshipStore";
import { useConversationStore } from "../../stores/conversationStore";
import { useSettingsStore } from "../../stores/settingsStore";
import { chooseAction, confirmAction, toast } from "../../stores/feedbackStore";
import { buildActivity, decodeJoinSecret, type JoinTarget, type PresenceRoom } from "./discordActivity";

/** A room to join that needs a password: the Collaborate dialog opens pre-filled. */
interface DiscordJoinState {
  pending: JoinTarget | null;
  status: DiscordStatus | null;
  clear: () => void;
}

export const useDiscordStore = create<DiscordJoinState>((set) => ({
  pending: null,
  status: null,
  clear: () => set({ pending: null }),
}));

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

/** Whether others could reach this server URL as it is (not this computer's loopback). */
function shareable(url: string): boolean {
  try {
    return !LOOPBACK.has(new URL(url).hostname);
  } catch {
    return false;
  }
}

let hostJoinUrl: string | null = null;
let hostJoinUrlFor: string | null = null;
/** The wss:// address of an automatic certificate, which comes some time after hosting starts. */
let autoCertificateUrl: string | null = null;

/** Host only: shares the join address and the public setting with the room. */
async function publishRoomDiscord(): Promise<void> {
  const cm = collaborationManager;
  if (cm.status !== "connected" || cm.getRole() !== "host" || !cm.can("session")) return;
  const serverUrl = cm.getServerUrl();
  let joinUrl: string | null = null;
  if (shareable(serverUrl)) joinUrl = serverUrl;
  else {
    const key = `${serverUrl}|${cm.roomId}|${autoCertificateUrl}`;
    if (hostJoinUrlFor !== key) {
      hostJoinUrlFor = key;
      hostJoinUrl = (await window.freewriteDesktop?.getJoinUrl?.().catch(() => null)) ?? null;
    }
    joinUrl = hostJoinUrl;
  }
  if (cm.status !== "connected" || cm.getRole() !== "host") return;
  cm.setRoomDiscord({ joinUrl, public: useSettingsStore.getState().hostDiscordPublic });
}

function currentRoom(): PresenceRoom | null {
  const cm = collaborationManager;
  if (cm.status !== "connected" || !cm.roomId || !cm.room) return null;
  const shared = cm.getRoomDiscord();
  const serverUrl = cm.getServerUrl();
  return {
    name: cm.roomId,
    joinUrl: shared.joinUrl ?? (shareable(serverUrl) ? serverUrl : null),
    hasPassword: cm.room.hasPassword,
    publicOnDiscord: shared.public,
    size: cm.collaborators.length + 1,
  };
}

let openedAt: { projectId: string; at: number } | null = null;

function collectActivity() {
  const settings = useSettingsStore.getState();
  const project = useProjectStore.getState().project;
  const workspace = currentWorkspace();
  let documentCategory: string | null = null;
  if (workspace?.startsWith("doc:")) {
    const id = workspace.slice(4);
    documentCategory = project?.documents?.find((d) => d.id === id)?.category ?? null;
  }
  const projectId = project?.project.id ?? null;
  if (!projectId) openedAt = null;
  else if (openedAt?.projectId !== projectId) openedAt = { projectId, at: Date.now() };
  const theme = getUiTheme(settings.uiTheme);
  const cm = collaborationManager;
  return buildActivity({
    projectName: project ? project.project.name ?? "" : null,
    showProjectName: settings.discordShowProject,
    workspace,
    documentCategory,
    role: cm.status === "connected" && cm.room ? cm.getRole() : null,
    themeId: theme.id,
    themeLabel: theme.label,
    showTheme: settings.discordShowTheme,
    startedAt: openedAt?.at ?? null,
    room: currentRoom(),
  });
}

async function joinFromDiscord(secret: string): Promise<void> {
  const target = decodeJoinSecret(secret);
  if (!target) {
    toast("This Discord invite isn't for a Freewrite room.", "error");
    return;
  }
  const cm = collaborationManager;
  if (cm.status === "connected" && cm.roomId === target.room && cm.getServerUrl() === target.url) {
    toast("You're already in this room.", "info");
    return;
  }
  if (target.hasPassword) {
    // The Collaborate dialog opens with the room filled in; the password is asked there.
    useDiscordStore.setState({ pending: target });
    return;
  }
  const inRoom = cm.status !== "disconnected";
  const ok = await confirmAction({
    title: `Join "${target.room}"?`,
    message: [
      "You were invited from Discord.",
      inRoom ? "You will leave the room you're in." : "",
    ]
      .filter(Boolean)
      .join(" "),
    confirmLabel: "Join",
  });
  if (!ok) return;
  await cm.connect(target.room, target.url, null);
}

let started = false;

/** Starts the Discord status; call once at startup. */
export function initDiscordPresence(): void {
  const desktop = window.freewriteDesktop;
  if (started || !desktop?.setDiscordActivity) return;
  started = true;

  let timer: ReturnType<typeof setTimeout> | null = null;
  let lastSent = "";
  const send = () => {
    timer = null;
    const enabled = useSettingsStore.getState().discordPresence;
    const activity = enabled ? collectActivity() : null;
    const key = JSON.stringify([enabled, activity]);
    if (key === lastSent) return;
    lastSent = key;
    void desktop.setDiscordActivity!(activity, enabled)
      .then((status) => useDiscordStore.setState({ status }))
      .catch(() => {});
  };
  const schedule = () => {
    if (!timer) timer = setTimeout(send, 500);
  };

  for (const store of [
    useProjectStore,
    useDocumentStore,
    useLocationStore,
    useMoodboardStore,
    useRelationshipStore,
    useConversationStore,
  ] as const) {
    (store as { subscribe: (fn: () => void) => () => void }).subscribe(schedule);
  }
  useSettingsStore.subscribe((s, prev) => {
    if (s.hostDiscordPublic !== prev.hostDiscordPublic) void publishRoomDiscord();
    schedule();
  });
  collaborationManager.onStatusChange((status) => {
    if (status !== "connected") hostJoinUrlFor = null;
    schedule();
  });
  collaborationManager.onRoomChange(() => {
    void publishRoomDiscord();
    schedule();
  });
  collaborationManager.onCollaboratorsChange(schedule);
  desktop.onAutoCertificate?.(({ url }) => {
    if (url === autoCertificateUrl) return;
    autoCertificateUrl = url;
    void publishRoomDiscord();
  });

  desktop.onDiscordStatus?.((status) => {
    useDiscordStore.setState({ status });
    // Discord came back: send the status again.
    if (status.connected) {
      lastSent = "";
      schedule();
    }
  });
  desktop.getDiscordStatus?.().then((status) => useDiscordStore.setState({ status })).catch(() => {});

  desktop.onDiscordJoin?.((secret) => void joinFromDiscord(secret));
  desktop.takePendingDiscordJoin?.().then((secret) => {
    if (secret) void joinFromDiscord(secret);
  });

  desktop.onDiscordJoinRequest?.(async (user) => {
    const name = user.globalName || user.username || "Someone";
    const room = collaborationManager.roomId;
    const choice = await chooseAction({
      title: `${name} asks to join`,
      message: room
        ? `${name} asked on Discord to join "${room}". Inviting them sends a Discord invite${
            collaborationManager.room?.hasPassword ? "; they still need the room password" : ""
          }.`
        : `${name} asked on Discord to join you.`,
      confirmLabel: "Invite",
      alternateLabel: "Decline",
    });
    if (choice === "cancel") return;
    void desktop.respondToDiscordJoin?.(user.id, choice === "confirm");
  });

  schedule();
}
