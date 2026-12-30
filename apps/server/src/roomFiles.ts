// Where a room is kept on disk. Shared by the standalone server and the desktop app.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type * as YType from "yjs";

/** Names Windows keeps for devices, whatever the extension. */
const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)$/;

/**
 * The file name (without extension) for a room. A room name is typed by
 * whoever joins, so it never reaches the disk as is: "../../x" would leave the
 * data folder. Plain names stay readable; any other gets a hash of the full
 * name, so two rooms never share a file ("東京" and "大阪", "Act 1" and "act-1").
 */
export function roomFileName(room: string): string {
  if (/^[a-z0-9_-]{1,80}$/.test(room) && !RESERVED.test(room)) return room;
  const readable = room.replace(/[^a-zA-Z0-9_-]+/g, "_").slice(0, 40);
  return `${readable}-${crypto.createHash("sha256").update(room).digest("hex").slice(0, 16)}`;
}

/** Names earlier versions used for this room: the server's (the name itself), then the desktop app's. */
function earlierNames(room: string): string[] {
  const names = [room.replace(/[^a-zA-Z0-9_-]/g, "_")];
  if (!/[\\/:\0]/.test(room) && !/^\.+$/.test(room)) names.unshift(room);
  return names;
}

/** Fills a room's document with what was saved for it, if anything. */
export function loadRoom(Y: typeof YType, dataDir: string, room: string, document: YType.Doc): void {
  const file = [roomFileName(room), ...earlierNames(room)]
    .map((name) => path.join(dataDir, `${name}.ydoc`))
    .find((candidate) => fs.existsSync(candidate));
  if (!file) return;
  try {
    Y.applyUpdate(document, new Uint8Array(fs.readFileSync(file)));
  } catch (err) {
    console.error(`Failed to load room ${JSON.stringify(room)}:`, err);
  }
}

export function storeRoom(Y: typeof YType, dataDir: string, room: string, document: YType.Doc): void {
  try {
    fs.writeFileSync(path.join(dataDir, `${roomFileName(room)}.ydoc`), Buffer.from(Y.encodeStateAsUpdate(document)));
  } catch (err) {
    console.error(`Failed to store room ${JSON.stringify(room)}:`, err);
  }
}
