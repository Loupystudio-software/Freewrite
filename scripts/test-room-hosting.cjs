// Room files on disk, a port already in use, and a password typed when starting a room.
//   pnpm --filter @freewrite/server build && node scripts/test-room-hosting.cjs
const { createRequire } = require("module");
const assert = require("assert");
const fs = require("fs");
const net = require("net");
const os = require("os");
const path = require("path");
const { pathToFileURL } = require("url");

const root = path.join(__dirname, "..");
const reqServer = createRequire(path.join(root, "apps/server/noop.js"));
const reqWeb = createRequire(path.join(root, "apps/web/noop.js"));
const { Hocuspocus } = reqServer("@hocuspocus/server");
const { HocuspocusProvider } = reqWeb("@hocuspocus/provider");
const Y = reqServer("yjs");
const YWeb = reqWeb("yjs");
globalThis.WebSocket = require("ws");
const dist = (file) => import(pathToFileURL(path.join(root, "apps/server/dist", file)).href);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const { roomFileName, loadRoom, storeRoom } = await dist("roomFiles.js");
  const { listenPlain } = await dist("secureHosting.js");
  const { createRoomPolicy } = await dist("roomPolicy.js");

  // Files: always inside the data folder, never shared by two rooms.
  assert.strictEqual(roomFileName("my-project"), "my-project");
  const names = ["../../escape", "team/room", "team room", "team_room", "..", "東京", "大阪", "Act", "act", "con", "C:\\x", "a".repeat(300), ""];
  const files = names.map(roomFileName);
  for (const f of files) assert.match(f, /^[a-zA-Z0-9_-]{1,90}$/);
  assert.strictEqual(new Set(files.map((f) => f.toLowerCase())).size, names.length);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fw-rooms-"));
  const docWith = (text) => {
    const d = new Y.Doc();
    d.getMap("m").set("t", text);
    return d;
  };
  const read = (room) => {
    const d = new Y.Doc();
    loadRoom(Y, dir, room, d);
    return d.getMap("m").get("t");
  };
  for (const n of names) storeRoom(Y, dir, n, docWith(n));
  for (const n of names) assert.strictEqual(read(n), n);
  assert.strictEqual(fs.readdirSync(dir).length, names.length);
  // A room saved by an earlier version is still found.
  fs.writeFileSync(path.join(dir, "Old room.ydoc"), Buffer.from(Y.encodeStateAsUpdate(docWith("server"))));
  fs.writeFileSync(path.join(dir, "Old_room_.ydoc"), Buffer.from(Y.encodeStateAsUpdate(docWith("desktop"))));
  assert.strictEqual(read("Old room"), "server");
  assert.strictEqual(read("Old room!"), "desktop");
  fs.rmSync(dir, { recursive: true });
  console.log("PASS  room files");

  // A port in use is reported, not thrown at the process.
  const other = net.createServer().listen(0);
  await new Promise((r) => other.once("listening", r));
  const busy = other.address().port;
  const make = (port) => new Hocuspocus().configure({ port, quiet: true, stopOnSignals: false, ...createRoomPolicy(Y) });
  await assert.rejects(listenPlain(make(busy), busy), new RegExp(`Port ${busy} is already in use`));
  console.log("PASS  port in use");
  other.close();

  // The first person's password is the room's.
  const port = busy;
  await wait(100);
  const server = make(port);
  await listenPlain(server, port);
  const join = async (name, token) => {
    const c = { room: null, failed: false };
    c.provider = new HocuspocusProvider({
      url: `ws://127.0.0.1:${port}`, name, document: new YWeb.Doc(), token: JSON.stringify(token),
      onStateless: ({ payload }) => {
        const m = JSON.parse(payload);
        if (m.t === "room") c.room = m;
      },
      onAuthenticationFailed: () => (c.failed = true),
    });
    await wait(500);
    return c;
  };
  const host = await join("locked", { userId: "h", hostKey: "k", password: "secret" });
  assert.strictEqual(host.room.you.role, "host");
  assert.strictEqual(host.room.hasPassword, true);
  assert.strictEqual((await join("locked", { userId: "a" })).failed, true);
  assert.strictEqual((await join("locked", { userId: "b", password: "wrong" })).failed, true);
  const guest = await join("locked", { userId: "c", password: "secret" });
  assert.strictEqual(guest.failed, false);
  assert.strictEqual(guest.room.you.role, "writer");
  const open = await join("open", { userId: "h", hostKey: "k" });
  assert.strictEqual(open.room.hasPassword, false);
  console.log("PASS  password typed when starting a room");
  process.exit(0);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
