// Tests automatic certificates for hosting (apps/desktop/src/caddy.cjs and
// autoCertificate.cjs). Run: pnpm test:auto-certificate
//
// The download and failure checks always run. The full run (real Caddy, a test
// certificate authority, a WebSocket through it) needs Pebble, Let's Encrypt's
// test server, and downloads Caddy (18 MB):
//   go install github.com/letsencrypt/pebble/v2/cmd/pebble@latest
//   FREEWRITE_PEBBLE=~/go/bin/pebble pnpm test:auto-certificate
"use strict";

const assert = require("assert");
const { execFileSync, spawn } = require("child_process");
const fs = require("fs");
const http = require("http");
const https = require("https");
const os = require("os");
const path = require("path");
const { WebSocket, WebSocketServer } = require("ws");

const src = path.join(__dirname, "../apps/desktop/src");
const { ensureCaddy, freePort, caddyConfig } = require(path.join(src, "caddy.cjs"));
const { createAutoCertificate, explainFailure } = require(path.join(src, "autoCertificate.cjs"));

const PEBBLE = process.env.FREEWRITE_PEBBLE;
const IP = "127.0.0.1";
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fw-auto-cert-"));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (what, fn, ms = 30000) => {
  for (const end = Date.now() + ms; Date.now() < end; await wait(100)) if (await fn()) return;
  throw new Error(`timed out: ${what}`);
};

/** A port mapper that only records what it was asked. */
function fakeMapper(state = "mapped") {
  const calls = [];
  return { calls, start: async (port, options) => void calls.push({ port, ...options }), status: () => ({ state }) };
}

function auto(overrides = {}) {
  const seen = [];
  const portMapper = overrides.portMapper || fakeMapper();
  const cert = createAutoCertificate({
    dataDir: path.join(dir, "caddy"),
    fetchImpl: fetch,
    getPublicIp: async () => IP,
    localAddresses: () => [],
    answerProbe: (_req, res) => res.end("token"),
    onChange: (s) => seen.push(s.state),
    ...overrides,
    portMapper,
  });
  return { cert, seen, portMapper };
}

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

test("a download with the wrong checksum is refused and not kept", async () => {
  const target = path.join(dir, "bad");
  await assert.rejects(
    ensureCaddy(target, { fetchImpl: async () => new Response("not caddy"), platform: "linux", arch: "x64" }),
    /checksum/
  );
  assert.ok(!fs.existsSync(target));
});

test("a failed download and an unknown system are explained", async () => {
  const fetchImpl = async () => new Response("", { status: 404 });
  await assert.rejects(ensureCaddy(dir, { fetchImpl, platform: "linux", arch: "x64" }), /Couldn't download.*404/);
  await assert.rejects(ensureCaddy(dir, { fetchImpl, platform: "sunos", arch: "x64" }), /aren't available/);
});

test("no public address: fails without touching the router", async () => {
  const { cert, portMapper } = auto({ getPublicIp: async () => null, testing: { program: "unused" } });
  await cert.start({ upstreamPort: 1, upnp: true });
  assert.strictEqual(cert.status().state, "failed");
  assert.match(cert.status().message, /public address/);
  assert.strictEqual(portMapper.calls.length, 0);
  await cert.stop();
  assert.strictEqual(cert.status().state, "off");
});

test("port 443 taken by another device: fails without asking for a certificate", async () => {
  const { cert, seen } = auto({ portMapper: fakeMapper("conflict"), testing: { program: "unused", localPorts: [] } });
  await cert.start({ upstreamPort: 1, upnp: true });
  assert.strictEqual(cert.status().state, "failed");
  assert.ok(!seen.includes("requesting"));
  await cert.stop();
});

test("the port mapper's check is answered while the port is forwarded", async () => {
  let answer = null;
  const portMapper = {
    async start(_port, { internalPort }) {
      answer = await fetch(`http://127.0.0.1:${internalPort}/`).then((r) => r.text());
    },
    status: () => ({ state: "conflict" }),
  };
  const { cert } = auto({ portMapper, testing: { program: "unused", localPorts: [] } });
  await cert.start({ upstreamPort: 1, upnp: true });
  assert.strictEqual(answer, "token");
  await cert.stop();
});

test("a Caddy that can't start is reported", async () => {
  const { cert } = auto({ testing: { program: path.join(dir, "missing"), localPorts: [] } });
  await cert.start({ upstreamPort: 1, upnp: false });
  await until("failed", () => cert.status().state === "failed");
  assert.match(cert.status().message, /Caddy stopped/);
  await cert.stop();
});

test("Let's Encrypt's errors are put in plain words", async () => {
  const connection = "HTTP 400 urn:ietf:params:acme:error:connection - 203.0.113.7: Timeout during connect";
  assert.match(explainFailure(connection, 8443), /port 8443 of this computer/);
  assert.match(explainFailure("HTTP 403 urn:ietf:params:acme:error:unauthorized - no", 443), /Something else/);
  assert.match(explainFailure("HTTP 429 urn:ietf:params:acme:error:rateLimited - too many", 443), /too many/);
  assert.match(explainFailure("dial tcp: lookup acme-v02.api.letsencrypt.org: no such host", 443), /internet/);
});

test("only Let's Encrypt's short-lived certificates over port 443 are asked for", async () => {
  const config = caddyConfig({ ip: IP, port: 8443, upstreamPort: 1234, adminPort: 1, dataDir: dir });
  const [issuer] = config.apps.tls.automation.policies[0].issuers;
  assert.strictEqual(config.apps.tls.automation.policies[0].issuers.length, 1);
  assert.strictEqual(issuer.profile, "shortlived");
  assert.strictEqual(issuer.challenges.http.disabled, true);
  assert.strictEqual(issuer.ca, undefined); // Caddy's default is Let's Encrypt
});

if (PEBBLE) {
  let program;
  test("Windows, macOS and Linux builds download and unpack", async () => {
    const magic = { win32: "4d5a", darwin: "cffaedfe", linux: "7f454c46" };
    await Promise.all(
      Object.keys(magic).flatMap((platform) =>
        ["x64", "arm64"].map(async (arch) => {
          const file = await ensureCaddy(path.join(dir, `dl-${platform}-${arch}`), { fetchImpl: fetch, platform, arch });
          assert.ok(fs.readFileSync(file).toString("hex", 0, 4).startsWith(magic[platform]), `${platform}-${arch}`);
        })
      )
    );
    program = await ensureCaddy(path.join(dir, "caddy"), { fetchImpl: fetch });
  });

  test("certificate from a test authority, WebSocket through it, reuse, and stop", async () => {
    const [port, directoryPort, managementPort, wrongPort] = await Promise.all([1, 2, 3, 4].map(() => freePort([], IP)));
    const file = (name) => path.join(dir, name);
    execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2", "-subj", "/CN=localhost",
      "-addext", "subjectAltName=DNS:localhost,IP:127.0.0.1", "-keyout", file("api.key"), "-out", file("api.pem")], { stdio: "pipe" });
    const startPebble = (tlsPort) => {
      fs.writeFileSync(file("pebble.json"), JSON.stringify({
        pebble: {
          listenAddress: `${IP}:${directoryPort}`, managementListenAddress: `${IP}:${managementPort}`,
          certificate: file("api.pem"), privateKey: file("api.key"), httpPort: 1, tlsPort,
          profiles: { shortlived: { description: "", validityPeriod: 518400 } },
        },
      }));
      return spawn(PEBBLE, ["-config", file("pebble.json")], {
        stdio: "ignore",
        env: { ...process.env, PEBBLE_VA_NOSLEEP: "1", PEBBLE_WFE_NONCEREJECT: "0" },
      });
    };
    const management = (url) =>
      new Promise((resolve) =>
        https.get(`https://${IP}:${managementPort}${url}`, { rejectUnauthorized: false, agent: false }, (res) => {
          let body = "";
          res.on("data", (c) => (body += c)).on("end", () => resolve(body));
        }).on("error", () => resolve(null))
      );

    // Stands in for the collaboration server.
    const upstream = http.createServer((_req, res) => res.end("rooms"));
    new WebSocketServer({ server: upstream }).on("connection", (ws) => ws.on("message", (m) => ws.send(`echo ${m}`)));
    await new Promise((r) => upstream.listen(0, IP, r));

    const testing = { program, directory: `https://${IP}:${directoryPort}/dir`, caFile: file("api.pem"), localPorts: [port] };
    const { cert, seen, portMapper } = auto({ testing });
    const start = () => cert.start({ upstreamPort: upstream.address().port, upnp: true });

    // Port 443 doesn't lead here: the authority checks another port.
    let pebble = startPebble(wrongPort);
    try {
      await until("pebble", () => management("/roots/0"));
      // Its own folder: this Pebble forgets the account when it stops.
      const blocked = auto({ testing, dataDir: path.join(dir, "blocked") }).cert;
      blocked.start({ upstreamPort: upstream.address().port, upnp: true });
      await until("failed", () => blocked.status().state === "failed");
      assert.match(blocked.status().message, /couldn't connect to this computer/);
      await blocked.stop();
      pebble.kill();
      await new Promise((r) => pebble.once("exit", r));

      pebble = startPebble(port);
      await until("pebble", () => management("/roots/0"));
      const root = await management("/roots/0");
      start();
      await until("ready", () => cert.status().state === "ready");
      assert.strictEqual(cert.status().url, `wss://${IP}`);
      assert.deepStrictEqual(portMapper.calls.at(-1), { port: 443, enabled: true, internalPort: port });

      // Checked like a collaborator's app does: trusted authority, right address.
      const echo = await new Promise((resolve, reject) => {
        const ws = new WebSocket(`wss://${IP}:${port}`, { ca: root });
        ws.on("open", () => ws.send("hi")).on("error", reject);
        ws.on("message", (m) => (resolve(String(m)), ws.close()));
      });
      assert.strictEqual(echo, "echo hi");

      // Hosting again uses the kept certificate: the authority isn't needed.
      await cert.stop();
      assert.strictEqual(await freePort([port]), port, "Caddy left its port");
      pebble.kill();
      seen.length = 0;
      start();
      await until("ready again", () => cert.status().state === "ready");
      assert.ok(!seen.includes("failed"));

      // A Caddy left over from a crash is stopped by the next run.
      const other = auto({ testing });
      await other.cert.start({ upstreamPort: upstream.address().port, upnp: false });
      await until("first Caddy stopped", () => cert.status().state === "failed");
      await until("second ready", () => other.cert.status().state === "ready");
      await other.cert.stop();
      await cert.stop();
      assert.strictEqual(await freePort([port]), port);
    } finally {
      pebble.kill();
      await cert.stop();
      upstream.closeAllConnections();
      upstream.close();
    }
  });
}

(async () => {
  let failed = 0;
  for (const { name, fn } of tests) {
    try {
      await fn();
      console.log(`PASS  ${name}`);
    } catch (err) {
      failed++;
      console.log(`FAIL  ${name}\n      ${err.stack}`);
    }
  }
  if (!PEBBLE) console.log("SKIP  full run with a test authority (set FREEWRITE_PEBBLE)");
  fs.rmSync(dir, { recursive: true, force: true });
  process.exit(failed ? 1 : 0);
})();
