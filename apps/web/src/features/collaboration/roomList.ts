// Room list of a collaboration server (issue #142).
//
// The server answers a plain HTTP GET on ROOM_LIST_PATH, on the same port as
// its WebSocket (see apps/server/src/roomPolicy.ts). Passwords never leave the
// server: a room only says whether it has one. Hosts can hide their room.

export const ROOM_LIST_PATH = "/freewrite/rooms";

/** Keep in sync with ListedRoom in apps/server/src/roomPolicy.ts. */
export interface ListedRoom {
  name: string;
  host: string;
  people: number;
  hasPassword: boolean;
}

export type RoomListResult =
  | { ok: true; rooms: ListedRoom[]; serverVersion: string }
  | { ok: false; reason: "invalid-url" | "unreachable" | "unsupported" };

/** The http(s) address of a server's room list, from its ws(s) address. */
export function roomListUrl(serverUrl: string): string | null {
  let u: URL;
  try {
    u = new URL(serverUrl.trim());
  } catch {
    return null;
  }
  if (u.protocol === "ws:") u.protocol = "http:";
  else if (u.protocol === "wss:") u.protocol = "https:";
  else if (u.protocol !== "http:" && u.protocol !== "https:") return null;
  u.pathname = ROOM_LIST_PATH;
  u.search = "";
  u.hash = "";
  return u.toString();
}

/** Checks and cleans the server's answer; null when it is not a room list. */
export function parseRoomList(body: unknown): { rooms: ListedRoom[]; serverVersion: string } | null {
  if (!body || typeof body !== "object" || !Array.isArray((body as any).rooms)) return null;
  const rooms: ListedRoom[] = [];
  for (const r of (body as any).rooms) {
    if (!r || typeof r.name !== "string" || !r.name) continue;
    rooms.push({
      name: r.name.slice(0, 200),
      host: typeof r.host === "string" ? r.host.slice(0, 64) : "",
      people: Number.isFinite(r.people) && r.people > 0 ? Math.floor(r.people) : 0,
      hasPassword: r.hasPassword === true,
    });
  }
  const v = (body as any).serverVersion;
  return { rooms, serverVersion: typeof v === "string" ? v : "unknown" };
}

/** Fetches a server's rooms. Older servers answer "OK" and come back "unsupported". */
export async function fetchRoomList(serverUrl: string, timeoutMs = 4000): Promise<RoomListResult> {
  const url = roomListUrl(serverUrl);
  if (!url) return { ok: false, reason: "invalid-url" };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctrl.signal, cache: "no-store" });
    const text = await res.text();
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      return { ok: false, reason: "unsupported" };
    }
    const list = parseRoomList(body);
    return list ? { ok: true, ...list } : { ok: false, reason: "unsupported" };
  } catch {
    return { ok: false, reason: "unreachable" };
  } finally {
    clearTimeout(timer);
  }
}
