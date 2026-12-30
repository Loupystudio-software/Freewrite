// What Freewrite shows on Discord (Rich Presence), as plain functions so they
// can be tested without the app (scripts/test-discord.cjs). The desktop app
// sends the result to Discord (apps/desktop/src/discordRpc.cjs).
//
//   details      the open project's name
//   state        the kind of file being written or viewed
//   large image  Freewrite; hover: "Writing" or "Reading" (by role)
//   small image  optional: the current theme's logo; hover: the theme's name
//   party        the collaboration room; Join for public rooms without a password,
//                invites only for the others

export type PresenceRole = "reader" | "writer" | "manager" | "host";

export interface DiscordActivity {
  details?: string;
  state?: string;
  timestamps?: { start: number };
  assets: { large_image: string; large_text: string; small_image?: string; small_text?: string };
  party?: { id: string; size: [number, number]; privacy: 0 | 1 };
  secrets?: { join: string };
  supported_platforms?: string[];
  instance: boolean;
}

export interface PresenceRoom {
  name: string;
  /** Address others can join with (ws:// or wss://), or null when there is none to share. */
  joinUrl: string | null;
  hasPassword: boolean;
  /** The host made the room public on Discord. */
  publicOnDiscord: boolean;
  /** People in the room, you included. */
  size: number;
}

export interface PresenceInput {
  /** Null on the welcome page. */
  projectName: string | null;
  showProjectName: boolean;
  /** "conv:<id>", "doc:<id>", "loc:<id>", "mood:<id>", "rel:<id>" or null (presence.ts). */
  workspace: string | null;
  /** Category of the open document, for "doc:" workspaces. */
  documentCategory?: string | null;
  /** Null when not in a room (your own project: writing). */
  role: PresenceRole | null;
  themeId: string;
  /** Shown when hovering the small icon, e.g. "PC-98". */
  themeLabel?: string;
  showTheme: boolean;
  /** When the project was opened, in ms. */
  startedAt: number | null;
  room: PresenceRoom | null;
}

/** Art asset keys uploaded to the Discord application. */
export const DISCORD_ASSETS = {
  main: "freewrite",
  pc98: "freewrite_98",
  aero: "freewrite_aero",
  simpleBlack: "freewrite_simple_b",
  simpleWhite: "freewrite_simple_w",
} as const;

const THEME_ASSETS: Record<string, string> = {
  default: DISCORD_ASSETS.main,
  pc98: DISCORD_ASSETS.pc98,
  frutiger: DISCORD_ASSETS.aero,
  daylight: DISCORD_ASSETS.simpleBlack,
};

/** The small icon for a theme; Daylight uses the black variant, themes without their own art the white one. */
export function themeAsset(themeId: string): string {
  return THEME_ASSETS[themeId] ?? DISCORD_ASSETS.simpleWhite;
}

/** Discord rooms can't be unlimited; the size shown when a room has no limit. */
export const ROOM_SIZE_SHOWN = 16;

/** Discord's limits: texts 2 to 128 characters, secrets and party id up to 128. */
function text(value: string | null | undefined): string | undefined {
  const t = (value ?? "").replace(/\s+/g, " ").trim();
  if (!t) return undefined;
  const padded = t.length < 2 ? `${t} ` : t;
  return padded.length > 128 ? `${padded.slice(0, 127)}…` : padded;
}

const FILE_KINDS: Record<string, { noun: string; text: boolean }> = {
  conv: { noun: "a dialogue", text: true },
  loc: { noun: "a location map", text: false },
  mood: { noun: "a moodboard", text: false },
  rel: { noun: "a relationship graph", text: false },
};

const DOCUMENT_KINDS: Record<string, string> = {
  gdd: "a game design document",
  screenplay: "a screenplay",
};

/** "Writing a screenplay", "Viewing a moodboard"... */
export function describeWorkspace(
  workspace: string | null,
  documentCategory: string | null | undefined,
  role: PresenceRole | null
): string {
  const reading = role === "reader";
  if (!workspace) return reading ? "Looking around" : "Planning";
  const kind = workspace.slice(0, workspace.indexOf(":"));
  if (kind === "doc") {
    const noun = DOCUMENT_KINDS[documentCategory ?? ""] ?? "a document";
    return `${reading ? "Reading" : "Writing"} ${noun}`;
  }
  const file = FILE_KINDS[kind];
  if (!file) return reading ? "Looking around" : "Planning";
  if (reading) return `${file.text ? "Reading" : "Viewing"} ${file.noun}`;
  return `${file.text ? "Writing" : "Editing"} ${file.noun}`;
}

// --- Join secrets ---------------------------------------------------------
// "fw1|<1 if the room has a password>|<room>|<server url>"; Discord passes it
// back unchanged to whoever clicks Join or accepts an invite.

export interface JoinTarget {
  url: string;
  room: string;
  hasPassword: boolean;
}

export function encodeJoinSecret(target: JoinTarget): string | null {
  if (!/^wss?:\/\/[^\s|]+$/i.test(target.url) || !target.room || target.room.includes("|")) return null;
  const secret = `fw1|${target.hasPassword ? 1 : 0}|${target.room}|${target.url}`;
  return secret.length <= 128 ? secret : null;
}

export function decodeJoinSecret(secret: string): JoinTarget | null {
  const parts = secret.split("|");
  if (parts.length !== 4 || parts[0] !== "fw1") return null;
  const [, pw, room, url] = parts;
  if (!room || !/^wss?:\/\/[^\s|]+$/i.test(url)) return null;
  return { url, room, hasPassword: pw === "1" };
}

/** Same id for everyone in the same room, without giving the address away. */
export function partyId(url: string, room: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  const s = `${url}\n${room}`;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 16777619) >>> 0;
    h2 = Math.imul(h2 ^ c, 2246822519) >>> 0;
  }
  return `fw-${h1.toString(16).padStart(8, "0")}${h2.toString(16).padStart(8, "0")}`;
}

export function buildActivity(input: PresenceInput): DiscordActivity {
  const reading = input.role === "reader";
  const activity: DiscordActivity = {
    assets: {
      large_image: DISCORD_ASSETS.main,
      large_text: reading ? "Reading" : "Writing",
    },
    instance: false,
  };

  if (input.projectName === null) {
    activity.details = "Choosing a project";
  } else {
    activity.details = input.showProjectName ? text(input.projectName) ?? "Untitled project" : "Working on a project";
    activity.state = describeWorkspace(input.workspace, input.documentCategory, input.role);
    if (input.startedAt) activity.timestamps = { start: Math.floor(input.startedAt) };
  }

  if (input.showTheme) {
    activity.assets.small_image = themeAsset(input.themeId);
    activity.assets.small_text = text(input.themeLabel ?? input.themeId);
  }

  const room = input.room;
  if (room) {
    const size = Math.max(1, Math.floor(room.size));
    const id = partyId(room.joinUrl ?? "", room.name);
    const open = room.publicOnDiscord && !room.hasPassword;
    activity.party = { id, size: [size, Math.max(size, ROOM_SIZE_SHOWN)], privacy: open ? 1 : 0 };
    const secret = room.joinUrl
      ? encodeJoinSecret({ url: room.joinUrl, room: room.name, hasPassword: room.hasPassword })
      : null;
    if (secret) {
      activity.secrets = { join: secret };
      // Freewrite is also an Activity inside Discord ("embedded"), under the
      // same application. Only the desktop app can join a room, so Join and
      // invites are for the desktop app (#108).
      activity.supported_platforms = ["desktop"];
    }
  }
  return activity;
}
