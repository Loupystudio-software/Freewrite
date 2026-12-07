// Checks the server keepalive (issue #69): an idle client must stay connected
// even when nothing else arrives before the provider's "no message" timeout.
// The provider timeout is shortened here so the check takes seconds, not minutes.
//
//   pnpm --filter @freewrite/server build && node scripts/test-keepalive.cjs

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

/** Counts how often a client drops while it sits idle for `ms`. */
async function idleDrops(port, ms) {
  const drops = [];
  const provider = new HocuspocusProvider({
    url: `ws://127.0.0.1:${port}`,
    name: "keepalive-room",
    document: new Y.Doc(),
    token: JSON.stringify({ userId: "idle", name: "Idle" }),
    // Real value is 30 s; awareness renewals come every 15 s. Shortened so
    // only the keepalive can arrive in time.
    messageReconnectTimeout: 2000,
    onStatus: ({ status }) => status === "disconnected" && drops.push(Date.now()),
  });
  await wait(ms);
  provider.destroy();
  return drops.length;
}

async function main() {
  const policyUrl = pathToFileURL(path.join(process.cwd(), "apps/server/dist/roomPolicy.js")).href;
  const { createRoomPolicy } = await import(policyUrl);

  // Server is a single shared instance in Hocuspocus 2, so one setup at a time.
  async function run(port, keepaliveMs) {
    const server = Server.configure({ port, quiet: true, ...createRoomPolicy(YServer, { keepaliveMs }) });
    await server.listen();
    const drops = await idleDrops(port, 7000);
    await server.destroy();
    return drops;
  }
  const bare = await run(12361, 0);
  const kept = await run(12360, 500);
  check(`idle client stays connected with keepalive (drops: ${kept})`, kept === 0);
  check(`without keepalive the same client drops (drops: ${bare}), so the test means something`, bare > 0);
  console.log(failures ? `\n${failures} check(s) failed` : "\nAll keepalive checks passed");
  process.exit(failures ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
