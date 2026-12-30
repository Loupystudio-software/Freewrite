// Collaborator roles and permissions for a Freewrite room (issue #18).
//
// Shared by the standalone server (apps/server) and the desktop app's built-in
// server (apps/desktop bundles this file with esbuild). Yjs is passed in rather
// than imported, so each host uses its own single copy of it.
//
// Roles, lowest to highest. Keep in sync with apps/web/src/features/collaboration/roles.ts.
//   reader:  view only.
//   writer:  edit unlocked content and create files; cannot delete files or touch locks.
//   manager: writer + delete files, lock/unlock files, edit locked files.
//   host:    everything, plus roles, the default role, the room password and session settings.
//
// What the server enforces:
// - readers get a read-only connection (Hocuspocus drops their document updates);
// - every other update is replayed on a copy of the room and rejected if it
//   deletes a file (writer), touches a locked file (writer), changes locks
//   (below manager) or changes session settings (below host).
// The room state (host, password, roles) lives in memory: it lasts as long as the
// server process, which the issue allows ("role persistence isn't required").

import type * as YType from "yjs";
import type { Extension } from "@hocuspocus/server";

export type Role = "reader" | "writer" | "manager" | "host";
const ROLES: Role[] = ["reader", "writer", "manager", "host"];
const RANK: Record<Role, number> = { reader: 0, writer: 1, manager: 2, host: 3 };

/** Top-level shared maps whose keys are files. */
const FILE_ROOTS = ["conversations", "documents", "locations", "moodboards", "relationshipGraphs"] as const;

interface RoomState {
  hostUserId: string;
  hostKey: string;
  password: string | null;
  defaultRole: Role;
  roles: Map<string, Role>;
  names: Map<string, string>;
  /** Shown in the server's room list (issue #142). The host can hide it. */
  listed: boolean;
}

interface ConnectionContext {
  userId: string;
  name: string;
  role: Role;
}

/** What a client sends as its Hocuspocus token (JSON). */
interface ClientToken {
  userId?: string;
  name?: string;
  hostKey?: string;
  password?: string;
  /** The client's Freewrite version (scripts/version.cjs). */
  version?: string;
}

export interface RoomPolicyOptions {
  /** This server's Freewrite version, sent to every client in its room info. */
  version?: string;
  /** Milliseconds between keepalive messages; 0 turns them off. Default 10 s. */
  keepaliveMs?: number;
}

/**
 * Keepalive (issue #69). The browser provider closes and reopens its socket when
 * it has received no message for 30 s. Hocuspocus 2 only pings at the WebSocket
 * level, which the page never sees, so an idle client relied on its own awareness
 * renewal (every 15 s) echoing back. A hidden tab or minimized window has its
 * timers throttled to once a minute, the renewal comes too late and the client
 * drops for a few seconds. A small message from the server arrives as a network
 * event, which is never throttled, and keeps the connection marked alive.
 */
export const KEEPALIVE_MESSAGE = JSON.stringify({ t: "ping" });
const DEFAULT_KEEPALIVE_MS = 10_000;

/**
 * Room list (issue #142): a plain HTTP GET on this path answers with the rooms
 * open on the server, so the Join dialog can list them. Same port as the
 * WebSocket server. Hidden rooms are left out; passwords are never sent, only
 * whether a room has one.
 */
export const ROOM_LIST_PATH = "/freewrite/rooms";

/** One entry of the room list. Keep in sync with apps/web/src/features/collaboration/roomList.ts. */
export interface ListedRoom {
  name: string;
  /** The host's display name. */
  host: string;
  /** People connected right now. */
  people: number;
  hasPassword: boolean;
}

type YModule = typeof YType;

// --- Minimal lib0 decoding, to avoid depending on lib0 directly ---------------

class Reader {
  pos = 0;
  constructor(private buf: Uint8Array) {}
  varUint(): number {
    let num = 0;
    let mult = 1;
    for (;;) {
      const byte = this.buf[this.pos++];
      if (byte === undefined) throw new Error("unexpected end of message");
      num += (byte & 0x7f) * mult;
      if (byte < 0x80) return num;
      mult *= 128;
    }
  }
  bytes(): Uint8Array {
    const len = this.varUint();
    const out = this.buf.subarray(this.pos, this.pos + len);
    this.pos += len;
    return out;
  }
  string(): string {
    return new TextDecoder().decode(this.bytes());
  }
}

const MESSAGE_SYNC = 0;
const SYNC_STEP_2 = 1;
const SYNC_UPDATE = 2;

/** The Yjs update inside a Hocuspocus message, or null for other message types. */
function extractUpdate(message: Uint8Array): Uint8Array | null {
  const r = new Reader(message);
  r.string(); // document name
  if (r.varUint() !== MESSAGE_SYNC) return null;
  const syncType = r.varUint();
  if (syncType !== SYNC_STEP_2 && syncType !== SYNC_UPDATE) return null;
  return r.bytes();
}

interface UpdateEffects {
  /** "root:key" of every file the update adds, changes or deletes. */
  touchedFiles: Set<string>;
  deletedFiles: Set<string>;
  touchesLocks: boolean;
  touchesSession: boolean;
}

/**
 * Tells what updates would change, by replaying them on a copy of the room.
 * The copy is kept up to date rather than made again for every update, which
 * takes longer than a keystroke on a big project. It holds a refused update
 * the room doesn't, so it is dropped then (refused()).
 */
class UpdateAnalyzer {
  private copy: YType.Doc | null = null;
  private effects = UpdateAnalyzer.none();

  constructor(private Y: YModule, private room: YType.Doc) {
    room.on("update", (update: Uint8Array) => {
      if (this.copy) Y.applyUpdate(this.copy, update);
    });
    room.on("destroy", () => this.refused());
  }

  private static none(): UpdateEffects {
    return { touchedFiles: new Set(), deletedFiles: new Set(), touchesLocks: false, touchesSession: false };
  }

  private makeCopy(): YType.Doc {
    const copy = new this.Y.Doc();
    this.Y.applyUpdate(copy, this.Y.encodeStateAsUpdate(this.room));
    for (const root of FILE_ROOTS) {
      const map = copy.getMap(root);
      map.observeDeep((events) => {
        for (const event of events) {
          if (event.target === map) {
            event.changes.keys.forEach((change, key) => {
              this.effects.touchedFiles.add(`${root}:${key}`);
              if (change.action === "delete") this.effects.deletedFiles.add(`${root}:${key}`);
            });
          } else if (typeof event.path[0] === "string") {
            this.effects.touchedFiles.add(`${root}:${event.path[0]}`);
          }
        }
      });
    }
    copy.getMap("locks").observeDeep(() => (this.effects.touchesLocks = true));
    copy.getMap("session").observeDeep(() => (this.effects.touchesSession = true));
    return copy;
  }

  analyze(update: Uint8Array): UpdateEffects {
    this.copy ??= this.makeCopy();
    this.effects = UpdateAnalyzer.none();
    this.Y.applyUpdate(this.copy, update);
    return this.effects;
  }

  /** The room did not take the last analyzed update. */
  refused(): void {
    this.copy?.destroy();
    this.copy = null;
  }
}

/** Why an update from this role is not allowed, or null if it is. */
function violation(effects: UpdateEffects, role: Role, locked: Set<string>): string | null {
  if (effects.touchesSession && RANK[role] < RANK.host) {
    return "Only the host can change session settings.";
  }
  if (effects.touchesLocks && RANK[role] < RANK.manager) {
    return "Only managers and the host can lock or unlock files.";
  }
  if (RANK[role] < RANK.manager) {
    if (effects.deletedFiles.size > 0) return "Your role can't delete files.";
    for (const file of effects.touchedFiles) {
      if (locked.has(file.slice(file.indexOf(":") + 1))) return "That file is locked.";
    }
  }
  return null;
}

function parseToken(raw: string | undefined): ClientToken {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");

/**
 * Hocuspocus hooks that add roles, a room password, file locks and
 * owner-only session settings. Spread them into Server.configure().
 */
export function createRoomPolicy(Y: YModule, options: RoomPolicyOptions = {}): Partial<Extension> {
  const rooms = new Map<string, RoomState>();
  const serverVersion = options.version || "unknown";

  const analyzers = new WeakMap<YType.Doc, UpdateAnalyzer>();
  const analyzerOf = (doc: YType.Doc) => {
    let analyzer = analyzers.get(doc);
    if (!analyzer) analyzers.set(doc, (analyzer = new UpdateAnalyzer(Y, doc)));
    return analyzer;
  };

  const roomInfo = (room: RoomState, ctx: ConnectionContext) =>
    JSON.stringify({
      t: "room",
      you: { userId: ctx.userId, role: ctx.role },
      hostUserId: room.hostUserId,
      defaultRole: room.defaultRole,
      hasPassword: room.password !== null,
      listed: room.listed,
      roles: Object.fromEntries(room.roles),
      // Clients compare this with their own version and warn on a mismatch.
      serverVersion,
    });

  /** Re-sends room info to everyone, after a role or setting change. */
  const broadcastRoom = (document: { getConnections(): any[] }, room: RoomState) => {
    for (const conn of document.getConnections()) {
      const ctx = conn.context as ConnectionContext | undefined;
      if (ctx?.userId) conn.sendStateless(roomInfo(room, ctx));
    }
  };

  const lockedFiles = (doc: YType.Doc) => new Set(Array.from(doc.getMap("locks").keys()));

  // Live connections, for the keepalive. One timer for the whole server.
  const live = new Set<{ sendStateless(payload: string): void }>();
  const keepaliveMs = options.keepaliveMs ?? DEFAULT_KEEPALIVE_MS;
  let keepalive: ReturnType<typeof setInterval> | null = null;
  const track = (conn: { sendStateless(payload: string): void; onClose(cb: () => void): unknown }) => {
    if (keepaliveMs <= 0) return;
    live.add(conn);
    conn.onClose(() => {
      live.delete(conn);
      if (live.size === 0 && keepalive) {
        clearInterval(keepalive);
        keepalive = null;
      }
    });
    if (!keepalive) {
      keepalive = setInterval(() => {
        for (const c of live) {
          try {
            c.sendStateless(KEEPALIVE_MESSAGE);
          } catch {
            // A closing socket; its onClose removes it.
          }
        }
      }, keepaliveMs);
      // Never keep a server process alive just for this.
      (keepalive as { unref?: () => void }).unref?.();
    }
  };

  /** The listed rooms, people first, then by name. */
  const listRooms = (documents: Map<string, { getConnections(): any[] }> | undefined): ListedRoom[] => {
    const out: ListedRoom[] = [];
    for (const [name, room] of rooms) {
      if (!room.listed) continue;
      // Count people, not tabs: one person can have several connections.
      const ids = new Set<string>();
      for (const conn of documents?.get(name)?.getConnections() ?? []) {
        const id = (conn.context as ConnectionContext | undefined)?.userId;
        if (id) ids.add(id);
      }
      out.push({
        name,
        host: room.names.get(room.hostUserId) ?? "",
        people: ids.size,
        hasPassword: room.password !== null,
      });
    }
    return out.sort((a, b) => b.people - a.people || a.name.localeCompare(b.name));
  };

  return {
    async onRequest({ request, response, instance }) {
      const url = (request.url ?? "").split("?")[0];
      if (url !== ROOM_LIST_PATH) return;
      // The web app can run on another origin (GitHub Pages, a dev server).
      const headers = {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET, OPTIONS",
        "Cache-Control": "no-store",
      };
      if (request.method === "OPTIONS") {
        response.writeHead(204, headers);
        response.end();
      } else {
        const documents = (instance as { documents?: Map<string, { getConnections(): any[] }> }).documents;
        response.writeHead(200, { ...headers, "Content-Type": "application/json" });
        response.end(JSON.stringify({ serverVersion, rooms: listRooms(documents) }));
      }
      // Rejecting with nothing stops Hocuspocus's default "OK" answer.
      throw null;
    },

    async onAuthenticate(data) {
      const token = parseToken(data.token);
      const userId = str(token.userId, 64) || `anon-${data.socketId}`;
      const name = str(token.name, 64) || "Guest";
      const hostKey = str(token.hostKey, 128);
      const clientVersion = str(token.version, 32) || "unknown";
      if (clientVersion !== serverVersion) {
        console.warn(
          `[Freewrite Server] ${name} joined ${data.documentName} with Freewrite ${clientVersion}; this server runs ${serverVersion}.`
        );
      }

      let room = rooms.get(data.documentName);
      if (!room) {
        // The first person to open a room becomes its host, and the
        // password they came with (if any) is the room's.
        room = {
          hostUserId: userId,
          hostKey,
          password: str(token.password, 128) || null,
          defaultRole: "writer",
          roles: new Map(),
          names: new Map(),
          listed: true,
        };
        rooms.set(data.documentName, room);
      }

      // Host identity needs the secret key the host's app generated, not just the id.
      const isHost = userId === room.hostUserId && !!hostKey && hostKey === room.hostKey;
      if (!isHost && room.password !== null && str(token.password, 128) !== room.password) {
        throw new Error("Wrong room password");
      }

      const role: Role = isHost ? "host" : room.roles.get(userId) ?? room.defaultRole;
      room.names.set(userId, name);
      data.connection.readOnly = role === "reader";
      const context: ConnectionContext = { userId, name, role };
      return context;
    },

    async connected(data) {
      const room = rooms.get(data.documentName);
      const ctx = data.context as ConnectionContext;
      if (room && ctx?.userId) data.connectionInstance.sendStateless(roomInfo(room, ctx));
      track(data.connectionInstance);
    },

    async beforeHandleMessage(data) {
      const ctx = data.context as ConnectionContext | undefined;
      if (!ctx || ctx.role === "host" || ctx.role === "reader") return;
      let update: Uint8Array | null;
      try {
        update = extractUpdate(data.update);
      } catch {
        return;
      }
      if (!update) return;

      const analyzer = analyzerOf(data.document);
      let reason: string | null;
      try {
        reason = violation(analyzer.analyze(update), ctx.role, lockedFiles(data.document));
      } catch (err) {
        analyzer.refused();
        throw err;
      }
      if (!reason) return;
      analyzer.refused();

      // Drop just this message: Hocuspocus skips updates from read-only
      // connections, and applies the message right after this hook resolves,
      // before any other message can be handled. Then restore the flag.
      const conn = data.connection;
      const wasReadOnly = conn.readOnly;
      conn.readOnly = true;
      setTimeout(() => {
        conn.readOnly = wasReadOnly;
      }, 0);
      conn.sendStateless(JSON.stringify({ t: "rejected", reason }));
    },

    async onStateless({ connection, document, documentName, payload }) {
      const ctx = connection.context as ConnectionContext | undefined;
      const room = rooms.get(documentName);
      if (!ctx || !room) return;
      let msg: { t?: string; userId?: string; role?: string; password?: string | null; listed?: boolean };
      try {
        msg = JSON.parse(payload);
      } catch {
        return;
      }

      if (msg.t === "hello") {
        connection.sendStateless(roomInfo(room, ctx));
        return;
      }
      if (ctx.role !== "host") {
        connection.sendStateless(
          JSON.stringify({ t: "rejected", reason: "Only the host can change roles and room settings." })
        );
        return;
      }

      if (msg.t === "setRole" && typeof msg.userId === "string" && ROLES.includes(msg.role as Role)) {
        if (msg.userId === room.hostUserId) return; // the host stays host
        const role = msg.role as Role;
        room.roles.set(msg.userId, role === "host" ? "manager" : role);
        for (const conn of document.getConnections()) {
          const c = conn.context as ConnectionContext | undefined;
          if (c?.userId === msg.userId) {
            c.role = room.roles.get(msg.userId)!;
            conn.readOnly = c.role === "reader";
          }
        }
      } else if (msg.t === "setDefaultRole" && ROLES.includes(msg.role as Role) && msg.role !== "host") {
        room.defaultRole = msg.role as Role;
      } else if (msg.t === "setPassword") {
        room.password = typeof msg.password === "string" && msg.password !== "" ? msg.password.slice(0, 128) : null;
      } else if (msg.t === "setListed" && typeof msg.listed === "boolean") {
        room.listed = msg.listed;
      } else {
        return;
      }
      broadcastRoom(document, room);
    },
  };
}
