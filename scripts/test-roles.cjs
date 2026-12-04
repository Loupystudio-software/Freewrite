// Checks collaborator roles (issue #18) end to end: a real Hocuspocus server
// with the room policy, and several clients.
//
//   pnpm --filter @freewrite/server build && node scripts/test-roles.cjs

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

const PORT = 12346;
const URL = `ws://127.0.0.1:${PORT}`;
const ROOM = "roles-room";
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

let failures = 0;
function check(label, ok) {
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}`);
  if (!ok) failures++;
}

/** A client with its own doc that records what the server tells it. */
function client(token) {
  const doc = new Y.Doc();
  const c = { doc, room: null, rejected: [], authFailed: false, synced: false };
  c.provider = new HocuspocusProvider({
    url: URL,
    name: ROOM,
    document: doc,
    token: JSON.stringify(token),
    onStateless: ({ payload }) => {
      const msg = JSON.parse(payload);
      if (msg.t === "room") c.room = msg;
      if (msg.t === "rejected") c.rejected.push(msg.reason);
    },
    onAuthenticationFailed: () => (c.authFailed = true),
    onSynced: () => (c.synced = true),
  });
  return c;
}

function addConversation(doc, id, title) {
  doc.transact(() => {
    const conv = new Y.Map();
    conv.set("id", id);
    conv.set("title", title);
    conv.set("nodes", new Y.Map());
    conv.set("connections", new Y.Map());
    doc.getMap("conversations").set(id, conv);
  });
}
const titleOf = (doc, id) => doc.getMap("conversations").get(id)?.get("title");
const send = (c, msg) => c.provider.sendStateless(JSON.stringify(msg));

async function main() {
  const { createRoomPolicy } = await import(
    pathToFileURL(path.join(process.cwd(), "apps/server/dist/roomPolicy.js")).href
  );
  const server = Server.configure({ port: PORT, quiet: true, ...createRoomPolicy(YServer) });
  await server.listen();

  // 1. The first person in the room is its host.
  const host = client({ userId: "u-host", name: "Host", hostKey: "secret-key" });
  await wait(600);
  check("first client is host", host.room?.you.role === "host");
  addConversation(host.doc, "c1", "One");
  addConversation(host.doc, "c2", "Two");
  await wait(300);

  // 2. Later people get the default role (writer).
  const bob = client({ userId: "u-bob", name: "Bob" });
  await wait(600);
  check("second client is writer", bob.room?.you.role === "writer");
  check("writer received the room", titleOf(bob.doc, "c1") === "One");

  bob.doc.getMap("conversations").get("c1").set("title", "One (Bob)");
  await wait(300);
  check("writer edit reaches host", titleOf(host.doc, "c1") === "One (Bob)");

  bob.doc.getMap("conversations").delete("c2");
  await wait(300);
  check("writer delete is refused", titleOf(host.doc, "c2") === "Two");
  check("writer is told why", bob.rejected.some((r) => /delete/.test(r)));

  // Bob rejoins with a fresh doc, as the app does after a refusal.
  bob.provider.destroy();
  const bob2 = client({ userId: "u-bob", name: "Bob" });
  await wait(600);
  check("rejoined writer is back in sync", titleOf(bob2.doc, "c2") === "Two");

  // 3. Locks: only managers and the host may lock, and writers can't edit locked files.
  bob2.doc.getMap("locks").set("c2", { by: "Bob" });
  await wait(300);
  check("writer can't lock", !host.doc.getMap("locks").has("c2"));

  host.doc.getMap("locks").set("c1", { by: "Host" });
  await wait(300);
  bob2.rejected = [];
  bob2.doc.getMap("conversations").get("c1").set("title", "Locked edit");
  await wait(300);
  check("writer can't edit a locked file", titleOf(host.doc, "c1") === "One (Bob)");
  check("writer is told it is locked", bob2.rejected.some((r) => /locked/.test(r)));

  // 4. Session settings are host-only.
  const bob3 = await rejoin(bob2, { userId: "u-bob", name: "Bob" });
  bob3.doc.getMap("session").set("cursorRate", 30);
  await wait(300);
  check("writer can't change the cursor rate", host.doc.getMap("session").get("cursorRate") !== 30);
  host.doc.getMap("session").set("cursorRate", 20);
  await wait(300);
  check("host can change the cursor rate", (await rejoin(bob3, { userId: "u-bob" })).doc.getMap("session").get("cursorRate") === 20);

  // 5. Host makes Bob read-only, then manager.
  const bob4 = client({ userId: "u-bob", name: "Bob" });
  await wait(600);
  send(host, { t: "setRole", userId: "u-bob", role: "reader" });
  await wait(300);
  check("bob is told he is read-only", bob4.room?.you.role === "reader");
  bob4.doc.getMap("conversations").get("c2").set("title", "Reader edit");
  await wait(300);
  check("reader edit is dropped", titleOf(host.doc, "c2") === "Two");

  send(bob4, { t: "setRole", userId: "u-bob", role: "host" });
  await wait(300);
  check("non-host can't change roles", host.room?.roles["u-bob"] === "reader");

  const bob5 = await rejoin(bob4, { userId: "u-bob", name: "Bob" });
  send(host, { t: "setRole", userId: "u-bob", role: "manager" });
  await wait(300);
  check("bob is now manager", bob5.room?.you.role === "manager");
  bob5.doc.getMap("conversations").get("c1").set("title", "Manager edit");
  await wait(300);
  check("manager can edit a locked file", titleOf(host.doc, "c1") === "Manager edit");
  bob5.doc.getMap("conversations").delete("c2");
  bob5.doc.getMap("locks").delete("c1");
  await wait(300);
  check("manager can delete", !host.doc.getMap("conversations").has("c2"));
  check("manager can unlock", !host.doc.getMap("locks").has("c1"));

  // 6. Default role and password.
  send(host, { t: "setDefaultRole", role: "reader" });
  send(host, { t: "setPassword", password: "hunter2" });
  await wait(300);
  check("room reports a password", host.room?.hasPassword === true && host.room?.defaultRole === "reader");

  const noPass = client({ userId: "u-carol", name: "Carol" });
  await wait(600);
  check("joining without the password fails", noPass.authFailed && !noPass.synced);
  noPass.provider.destroy();

  const carol = client({ userId: "u-carol", name: "Carol", password: "hunter2" });
  await wait(600);
  check("joining with the password works", carol.synced && carol.room?.you.role === "reader");

  // 7. Knowing the host's id isn't enough to be host.
  const spoof = client({ userId: "u-host", name: "Fake", password: "hunter2", hostKey: "guess" });
  await wait(600);
  check("host id without host key is not host", spoof.room?.you.role === "reader");

  for (const c of [host, bob5, carol, spoof]) c.provider.destroy();
  await server.destroy();
  console.log(failures ? `\n${failures} check(s) failed` : "\nAll role checks passed");
  process.exit(failures ? 1 : 0);
}

async function rejoin(c, token) {
  c.provider.destroy();
  const next = client(token);
  await wait(600);
  return next;
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
