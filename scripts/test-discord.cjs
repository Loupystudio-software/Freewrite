// Tests Discord Rich Presence: what is shown (apps/web/src/features/discord/
// discordActivity.ts) and the IPC client (apps/desktop/src/discordRpc.cjs)
// against a fake Discord listening on a Unix socket.
// Run: node scripts/test-discord.cjs
"use strict";

const assert = require("assert");
const fs = require("fs");
const net = require("net");
const os = require("os");
const path = require("path");
const ts = require("typescript");

const source = fs.readFileSync(path.join(__dirname, "../apps/web/src/features/discord/discordActivity.ts"), "utf8");
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
});
const mod = { exports: {} };
new Function("module", "exports", outputText)(mod, mod.exports);
const { buildActivity, themeAsset, describeWorkspace, encodeJoinSecret, decodeJoinSecret, partyId } = mod.exports;
const { DiscordRpc, ipcPaths, encodeFrame, decodeFrames, OP } = require("../apps/desktop/src/discordRpc.cjs");
const { desktopEntry } = require("../apps/desktop/src/discordLaunch.cjs");

let passed = 0;
const tests = [];
const test = (name, fn) => tests.push({ name, fn });

const base = {
  projectName: "Ashfall Harbor",
  showProjectName: true,
  workspace: "conv:1",
  documentCategory: null,
  role: null,
  themeId: "default",
  themeLabel: "Freewrite",
  showTheme: false,
  startedAt: 1700000000000,
  room: null,
};

test("project name in details, file kind in state, writing on hover", () => {
  const a = buildActivity(base);
  assert.strictEqual(a.details, "Ashfall Harbor");
  assert.strictEqual(a.state, "Writing a dialogue");
  assert.strictEqual(a.assets.large_image, "freewrite");
  assert.strictEqual(a.assets.large_text, "Writing");
  assert.deepStrictEqual(a.timestamps, { start: 1700000000000 });
  assert.strictEqual(a.assets.small_image, undefined);
  assert.strictEqual(a.party, undefined);
});

test("readers are reading", () => {
  const a = buildActivity({ ...base, role: "reader", workspace: "doc:2", documentCategory: "screenplay" });
  assert.strictEqual(a.assets.large_text, "Reading");
  assert.strictEqual(a.state, "Reading a screenplay");
  assert.strictEqual(describeWorkspace("mood:1", null, "reader"), "Viewing a moodboard");
  assert.strictEqual(describeWorkspace("loc:1", null, "writer"), "Editing a location map");
  assert.strictEqual(describeWorkspace("doc:1", "gdd", "host"), "Writing a game design document");
  assert.strictEqual(describeWorkspace("rel:1", null, null), "Editing a relationship graph");
  assert.strictEqual(describeWorkspace(null, null, null), "Planning");
});

test("hidden project name and welcome page", () => {
  assert.strictEqual(buildActivity({ ...base, showProjectName: false }).details, "Working on a project");
  const w = buildActivity({ ...base, projectName: null });
  assert.strictEqual(w.details, "Choosing a project");
  assert.strictEqual(w.state, undefined);
  assert.strictEqual(w.timestamps, undefined);
});

test("long and one-letter names fit Discord's 2..128 limit", () => {
  assert.strictEqual(buildActivity({ ...base, projectName: "x".repeat(300) }).details.length, 128);
  assert.strictEqual(buildActivity({ ...base, projectName: "A" }).details.length, 2);
});

test("theme icon: own art or the white variant", () => {
  assert.strictEqual(themeAsset("pc98"), "freewrite_98");
  assert.strictEqual(themeAsset("frutiger"), "freewrite_aero");
  assert.strictEqual(themeAsset("default"), "freewrite");
  assert.strictEqual(themeAsset("daylight"), "freewrite_simple_b");
  for (const t of ["gradients", "minimalist", "focused", "someday"])
    assert.strictEqual(themeAsset(t), "freewrite_simple_w");
  const a = buildActivity({ ...base, showTheme: true, themeId: "pc98", themeLabel: "PC-98" });
  assert.strictEqual(a.assets.small_image, "freewrite_98");
  assert.strictEqual(a.assets.small_text, "PC-98");
});

test("join secrets round-trip and refuse junk", () => {
  const t = { url: "ws://203.0.113.5:1234", room: "ashfall-harbor", hasPassword: true };
  const s = encodeJoinSecret(t);
  assert.deepStrictEqual(decodeJoinSecret(s), t);
  assert.strictEqual(encodeJoinSecret({ ...t, url: "http://x" }), null);
  assert.strictEqual(encodeJoinSecret({ ...t, room: "a|b" }), null);
  assert.strictEqual(encodeJoinSecret({ ...t, room: "r".repeat(130) }), null);
  assert.strictEqual(decodeJoinSecret("hello"), null);
  assert.strictEqual(decodeJoinSecret("fw1|0|room|javascript:alert(1)"), null);
});

test("public room without password: public party with Join", () => {
  const room = { name: "harbor", joinUrl: "ws://203.0.113.5:1234", hasPassword: false, publicOnDiscord: true, size: 3 };
  const a = buildActivity({ ...base, room });
  assert.strictEqual(a.party.privacy, 1);
  assert.deepStrictEqual(a.party.size, [3, 16]);
  assert.strictEqual(a.party.id, partyId(room.joinUrl, "harbor"));
  assert.ok(!a.party.id.includes("203"));
  assert.deepStrictEqual(decodeJoinSecret(a.secrets.join), { url: room.joinUrl, room: "harbor", hasPassword: false });
  assert.deepStrictEqual(a.supported_platforms, ["desktop"], "Join is for the desktop app, not the Activity (#108)");
});

test("password or non-public rooms: private party, invites still carry the room", () => {
  const room = { name: "harbor", joinUrl: "ws://203.0.113.5:1234", hasPassword: true, publicOnDiscord: true, size: 20 };
  const a = buildActivity({ ...base, room });
  assert.strictEqual(a.party.privacy, 0);
  assert.deepStrictEqual(a.party.size, [20, 20]);
  assert.strictEqual(decodeJoinSecret(a.secrets.join).hasPassword, true);
  const b = buildActivity({ ...base, room: { ...room, hasPassword: false, publicOnDiscord: false } });
  assert.strictEqual(b.party.privacy, 0);
  const c = buildActivity({ ...base, room: { ...room, joinUrl: null } });
  assert.strictEqual(c.secrets, undefined);
  assert.deepStrictEqual(a.supported_platforms, ["desktop"], "invites too");
  assert.strictEqual(c.supported_platforms, undefined);
  assert.ok(c.party);
});

test("IPC paths per platform", () => {
  assert.strictEqual(ipcPaths({}, "win32")[0], "\\\\?\\pipe\\discord-ipc-0");
  const linux = ipcPaths({ XDG_RUNTIME_DIR: "/run/user/1000" }, "linux");
  assert.strictEqual(linux[0], "/run/user/1000/discord-ipc-0");
  assert.ok(linux.includes("/run/user/1000/app/com.discordapp.Discord/discord-ipc-0"));
  assert.ok(linux.includes("/run/user/1000/snap.discord/discord-ipc-3"));
  assert.ok(linux.includes("/tmp/discord-ipc-9"));
});

test("frames split across chunks", () => {
  const buf = Buffer.concat([encodeFrame(1, { a: 1 }), encodeFrame(3, { b: 2 })]);
  const first = decodeFrames(buf.subarray(0, 18));
  assert.strictEqual(first.frames.length, 1);
  const second = decodeFrames(Buffer.concat([first.rest, buf.subarray(18)]));
  assert.deepStrictEqual(second.frames, [{ op: 3, data: { b: 2 } }]);
});

test("Linux launcher entry", () => {
  const e = desktopEntry("123", '/opt/My "App"/freewrite');
  assert.ok(e.includes('Exec="/opt/My \\"App\\"/freewrite" %u'));
  assert.ok(e.includes("MimeType=x-scheme-handler/discord-123;"));
});

/** A fake Discord client: records frames, lets the test push events. */
function fakeDiscord(socketPath) {
  const received = [];
  const clients = [];
  let onFrame = () => {};
  const server = net.createServer((socket) => {
    clients.push(socket);
    let buf = Buffer.alloc(0);
    socket.on("data", (chunk) => {
      const { frames, rest } = decodeFrames(Buffer.concat([buf, chunk]));
      buf = rest;
      for (const f of frames) {
        received.push(f);
        if (f.op === OP.HANDSHAKE) {
          socket.write(
            encodeFrame(OP.FRAME, { cmd: "DISPATCH", evt: "READY", data: { v: 1, user: { id: "42", username: "okami" } } })
          );
        }
        onFrame(f, socket);
      }
    });
    socket.on("error", () => {});
  });
  return new Promise((resolve) =>
    server.listen(socketPath, () =>
      resolve({
        received,
        clients,
        server,
        waitFor(pred, ms = 3000) {
          return new Promise((res, rej) => {
            const found = received.find(pred);
            if (found) return res(found);
            const timer = setTimeout(() => rej(new Error("timed out")), ms);
            onFrame = (f) => {
              if (pred(f)) {
                clearTimeout(timer);
                onFrame = () => {};
                res(f);
              }
            };
          });
        },
        close: () => new Promise((r) => {
          clients.forEach((c) => c.destroy());
          server.close(() => r());
        }),
      })
    )
  );
}

test("client: handshake, subscribes, sets and clears the activity", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fw-discord-"));
  const sock = path.join(dir, "discord-ipc-0");
  const discord = await fakeDiscord(sock);
  const rpc = new DiscordRpc({ clientId: "123456789", pid: 77, paths: [path.join(dir, "discord-ipc-9"), sock], minIntervalMs: 200 });
  const ready = new Promise((r) => rpc.once("ready", r));
  rpc.setActivity({ details: "first" });
  rpc.start();
  const user = await ready;
  assert.strictEqual(user.username, "okami");
  const hello = await discord.waitFor((f) => f.op === OP.HANDSHAKE);
  assert.deepStrictEqual(hello.data, { v: 1, client_id: "123456789" });
  await discord.waitFor((f) => f.data && f.data.cmd === "SUBSCRIBE" && f.data.evt === "ACTIVITY_JOIN");
  await discord.waitFor((f) => f.data && f.data.cmd === "SUBSCRIBE" && f.data.evt === "ACTIVITY_JOIN_REQUEST");
  const set1 = await discord.waitFor((f) => f.data && f.data.cmd === "SET_ACTIVITY");
  assert.deepStrictEqual(set1.data.args, { pid: 77, activity: { details: "first" } });

  // Quick changes are merged into one update.
  rpc.setActivity({ details: "second" });
  rpc.setActivity({ details: "third" });
  await new Promise((r) => setTimeout(r, 400));
  const sets = discord.received.filter((f) => f.data && f.data.cmd === "SET_ACTIVITY");
  assert.strictEqual(sets.length, 2);
  assert.strictEqual(sets[1].data.args.activity.details, "third");

  // Join and join requests come back as events.
  const join = new Promise((r) => rpc.once("join", r));
  const request = new Promise((r) => rpc.once("join-request", r));
  const socket = discord.clients[0];
  socket.write(encodeFrame(OP.FRAME, { cmd: "DISPATCH", evt: "ACTIVITY_JOIN", data: { secret: "fw1|0|r|ws://h:1" } }));
  socket.write(
    encodeFrame(OP.FRAME, { cmd: "DISPATCH", evt: "ACTIVITY_JOIN_REQUEST", data: { user: { id: "9", username: "kit", global_name: "Kit" } } })
  );
  assert.strictEqual(await join, "fw1|0|r|ws://h:1");
  assert.deepStrictEqual(await request, { id: "9", username: "kit", globalName: "Kit" });
  assert.ok(rpc.respondToJoinRequest("9", true));
  const invite = await discord.waitFor((f) => f.data && f.data.cmd === "SEND_ACTIVITY_JOIN_INVITE");
  assert.deepStrictEqual(invite.data.args, { user_id: "9" });

  // Pings are answered.
  socket.write(encodeFrame(OP.PING, { n: 1 }));
  await discord.waitFor((f) => f.op === OP.PONG);

  await new Promise((r) => setTimeout(r, 250));
  await rpc.stop();
  const cleared = await discord.waitFor((f) => f.data && f.data.cmd === "SET_ACTIVITY" && !f.data.args.activity);
  assert.deepStrictEqual(cleared.data.args, { pid: 77 });
  await discord.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test("client: waits for Discord to start, and resends after a restart", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fw-discord-"));
  const sock = path.join(dir, "discord-ipc-0");
  const rpc = new DiscordRpc({ clientId: "123", paths: [sock], retryMs: 100, minIntervalMs: 0 });
  rpc.setActivity({ details: "hello" });
  rpc.start();
  await new Promise((r) => setTimeout(r, 250));
  assert.strictEqual(rpc.status().connected, false);
  let discord = await fakeDiscord(sock);
  await discord.waitFor((f) => f.data && f.data.cmd === "SET_ACTIVITY");
  const gone = new Promise((r) => rpc.once("disconnected", r));
  await discord.close();
  await gone;
  discord = await fakeDiscord(sock);
  const again = await discord.waitFor((f) => f.data && f.data.cmd === "SET_ACTIVITY");
  assert.strictEqual(again.data.args.activity.details, "hello");
  await rpc.stop();
  await discord.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test("client: a refused client id stops retrying soon", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fw-discord-"));
  const sock = path.join(dir, "discord-ipc-0");
  const server = net.createServer((s) => {
    s.on("data", () => s.write(encodeFrame(OP.CLOSE, { code: 4000, message: "Invalid Client ID" })));
    s.on("error", () => {});
  });
  await new Promise((r) => server.listen(sock, r));
  const rpc = new DiscordRpc({ clientId: "1", paths: [sock], retryMs: 50 });
  const error = new Promise((r) => rpc.once("error", r));
  rpc.start();
  assert.strictEqual(await error, "Invalid Client ID");
  assert.strictEqual(rpc.status().connected, false);
  assert.ok(rpc.retryTimer, "retries later");
  await rpc.stop();
  await new Promise((r) => server.close(r));
  fs.rmSync(dir, { recursive: true, force: true });
});

(async () => {
  for (const { name, fn } of tests) {
    await fn();
    passed++;
    console.log(`ok - ${name}`);
  }
  console.log(`\n${passed} passed`);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
