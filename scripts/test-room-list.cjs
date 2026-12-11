// Checks the server room list (issue #142): open, password and hidden rooms,
// people counts, CORS, and the web client's parsing.
//
//   pnpm --filter @freewrite/server build && node scripts/test-room-list.cjs

const { createRequire } = require("module");
const path = require("path");
const { pathToFileURL } = require("url");

const reqServer = createRequire(path.join(process.cwd(), "apps/server/noop.js"));
const reqWeb = createRequire(path.join(process.cwd(), "apps/web/noop.js"));

const { Server } = reqServer("@hocuspocus/server");
const YServer = reqServer("yjs");
const { HocuspocusProvider } = reqWeb("@hocuspocus/provider");
const Y = reqWeb("yjs");
globalThis.WebSocket = require("ws");

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
function check(label, ok) {
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}`);
  if (!ok) failures++;
}

const PORT = 12371;
const URL_WS = `ws://127.0.0.1:${PORT}`;

function join(room, user, extra = {}) {
  return new Promise((resolve) => {
    const provider = new HocuspocusProvider({
      url: URL_WS,
      name: room,
      document: new Y.Doc(),
      token: JSON.stringify({ userId: user, name: user.toUpperCase(), hostKey: `${user}-key`, version: "test", ...extra }),
      onSynced: () => resolve(provider),
      onAuthenticationFailed: () => resolve(provider),
    });
  });
}

async function main() {
  const policyUrl = pathToFileURL(path.join(process.cwd(), "apps/server/dist/roomPolicy.js")).href;
  const { createRoomPolicy } = await import(policyUrl);
  const { roomListUrl, parseRoomList, fetchRoomList } = await import(
    pathToFileURL(path.join(process.cwd(), "apps/web/src/features/collaboration/roomList.ts")).href
  ).catch(() => ({}));

  const server = Server.configure({ port: PORT, quiet: true, ...createRoomPolicy(YServer, { version: "test", keepaliveMs: 0 }) });
  await server.listen();

  const list = async () => (await (await fetch(`http://127.0.0.1:${PORT}/freewrite/rooms`)).json());

  let body = await list();
  check("empty server lists no rooms", Array.isArray(body.rooms) && body.rooms.length === 0 && body.serverVersion === "test");

  const a1 = await join("open-room", "alice");
  const a2 = await join("open-room", "bob");
  const a3 = await join("open-room", "bob"); // same person, second tab
  const s1 = await join("secret-room", "carol");
  s1.sendStateless(JSON.stringify({ t: "setPassword", password: "hunter2" }));
  const h1 = await join("hidden-room", "dave");
  h1.sendStateless(JSON.stringify({ t: "setListed", listed: false }));
  await wait(300);

  body = await list();
  const byName = Object.fromEntries(body.rooms.map((r) => [r.name, r]));
  check("open room listed with its host", byName["open-room"]?.host === "ALICE");
  check(`people counted once per person (got ${byName["open-room"]?.people})`, byName["open-room"]?.people === 2);
  check("password room shows a lock", byName["secret-room"]?.hasPassword === true);
  check("password itself never sent", !JSON.stringify(body).includes("hunter2"));
  check("hidden room left out", !byName["hidden-room"]);
  check("busiest room first", body.rooms[0].name === "open-room");

  // A non-host can't hide a room.
  a2.sendStateless(JSON.stringify({ t: "setListed", listed: false }));
  await wait(200);
  body = await list();
  check("only the host can hide a room", body.rooms.some((r) => r.name === "open-room"));

  // Password prompt path: wrong password refused, right one accepted.
  let failed = false;
  const bad = new HocuspocusProvider({
    url: URL_WS, name: "secret-room", document: new Y.Doc(),
    token: JSON.stringify({ userId: "eve", name: "Eve", password: "nope", version: "test" }),
    onAuthenticationFailed: () => (failed = true),
  });
  await wait(500);
  check("wrong password refused", failed);
  bad.destroy();
  const good = await join("secret-room", "erin", { password: "hunter2" });
  await wait(200);
  body = await list();
  check("right password joins", body.rooms.find((r) => r.name === "secret-room")?.people === 2);

  // CORS for the web app on another origin.
  const res = await fetch(`http://127.0.0.1:${PORT}/freewrite/rooms`, { method: "OPTIONS" });
  check("CORS preflight answered", res.status === 204 && res.headers.get("access-control-allow-origin") === "*");
  const plain = await (await fetch(`http://127.0.0.1:${PORT}/`)).text();
  check("other paths keep Hocuspocus's default answer", !plain.trim().startsWith("{"));

  // Hiding the room again shows it.
  h1.sendStateless(JSON.stringify({ t: "setListed", listed: true }));
  await wait(200);
  body = await list();
  check("host can show a hidden room again", body.rooms.some((r) => r.name === "hidden-room"));

  for (const p of [a1, a2, a3, s1, h1, good]) p.destroy();
  await server.destroy();

  // Client-side parsing (the same helpers the Join dialog uses).
  if (roomListUrl) {
    check("ws address maps to http list", roomListUrl("ws://example.com:1234") === "http://example.com:1234/freewrite/rooms");
    check("wss address maps to https list", roomListUrl("wss://example.com/sub?x=1") === "https://example.com/freewrite/rooms");
    check("bad address refused", roomListUrl("not a url") === null);
    const parsed = parseRoomList({ rooms: [{ name: "a", people: -3 }, { nope: 1 }, { name: "b", hasPassword: "yes" }] });
    check("bad entries dropped and cleaned", parsed.rooms.length === 2 && parsed.rooms[0].people === 0 && parsed.rooms[1].hasPassword === false);
    check("an old server's 'OK' is not a room list", parseRoomList("OK") === null);
    const off = await fetchRoomList(`ws://127.0.0.1:${PORT}`, 1000);
    check("stopped server reported unreachable", !off.ok && off.reason === "unreachable");
  } else {
    console.log("SKIP  client helpers (run with Node 22.6+ for TypeScript imports)");
  }

  console.log(failures ? `\n${failures} check(s) failed.` : "\nAll room list checks passed.");
  process.exit(failures ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
