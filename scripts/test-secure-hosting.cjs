// Checks secure (WSS) hosting (issue #17): certificate checks, and a real
// Hocuspocus server with the room policy served over wss://.
// Certificates are made on the fly with the openssl command line tool.
//
//   pnpm --filter @freewrite/server build && node scripts/test-secure-hosting.cjs

const { createRequire } = require("module");
const { execFileSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { pathToFileURL } = require("url");

const root = path.join(__dirname, "..");
const reqServer = createRequire(path.join(root, "apps/server/noop.js"));
const reqWeb = createRequire(path.join(root, "apps/web/noop.js"));
const { Server } = reqServer("@hocuspocus/server");
const YServer = reqServer("yjs");
const { HocuspocusProvider } = reqWeb("@hocuspocus/provider");
const Y = reqWeb("yjs");
const WS = reqServer("ws");

const PORT = 12347;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

let failures = 0;
function check(label, ok, detail) {
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${!ok && detail ? `\n      ${detail}` : ""}`);
  if (!ok) failures++;
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fw-tls-"));
const f = (name) => path.join(dir, name);
const openssl = (...args) => execFileSync("openssl", args, { stdio: "pipe" });

function makeCertificates() {
  // A private CA, and a certificate for localhost signed by it.
  openssl("req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", f("ca.key"), "-out", f("ca.pem"),
    "-days", "2", "-subj", "/CN=Freewrite Test CA");
  fs.writeFileSync(f("ext.cnf"), "subjectAltName=DNS:localhost,IP:127.0.0.1\n");
  openssl("req", "-newkey", "rsa:2048", "-nodes", "-keyout", f("leaf.key"), "-out", f("leaf.csr"),
    "-subj", "/CN=localhost");
  openssl("x509", "-req", "-in", f("leaf.csr"), "-CA", f("ca.pem"), "-CAkey", f("ca.key"),
    "-CAcreateserial", "-out", f("leaf.pem"), "-days", "30", "-extfile", f("ext.cnf"));
  // Chain file as a CA would deliver it.
  fs.writeFileSync(f("fullchain.pem"), fs.readFileSync(f("leaf.pem"), "utf8") + fs.readFileSync(f("ca.pem"), "utf8"));
  // Self-signed one, an unrelated key and a passphrase-protected key.
  openssl("req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", f("self.key"), "-out", f("self.pem"),
    "-days", "30", "-subj", "/CN=localhost", "-addext", "subjectAltName=DNS:localhost");
  openssl("genpkey", "-algorithm", "RSA", "-out", f("other.key"), "-pkeyopt", "rsa_keygen_bits:2048");
  openssl("genpkey", "-algorithm", "RSA", "-out", f("locked.key"), "-aes-128-cbc", "-pass", "pass:secret",
    "-pkeyopt", "rsa_keygen_bits:2048");
  fs.writeFileSync(f("not-pem.txt"), "hello");
}

function connect(url, ca) {
  // HocuspocusProvider takes a WebSocket class; this one trusts our test CA.
  class TrustingWebSocket extends WS {
    constructor(address, protocols) {
      super(address, protocols, ca ? { ca } : {});
    }
  }
  const doc = new Y.Doc();
  const c = { doc, synced: false, closed: 0, room: null };
  c.provider = new HocuspocusProvider({
    url,
    name: "tls-room",
    document: doc,
    WebSocketPolyfill: TrustingWebSocket,
    token: JSON.stringify({ userId: `u-${Math.random()}`, name: "T", version: "test" }),
    onSynced: () => (c.synced = true),
    onClose: () => c.closed++,
    onStateless: ({ payload }) => {
      const msg = JSON.parse(payload);
      if (msg.t === "room") c.room = msg;
    },
  });
  return c;
}

(async () => {
  makeCertificates();
  const { loadCertificate, listenSecure, CertificateError } = await import(
    pathToFileURL(path.join(root, "apps/server/dist/secureHosting.js")).href
  );
  const { createRoomPolicy } = await import(pathToFileURL(path.join(root, "apps/server/dist/roomPolicy.js")).href);

  const errorOf = (cert, key, now) => {
    try {
      loadCertificate(cert, key, now);
      return null;
    } catch (err) {
      return err instanceof CertificateError ? err.message : `unexpected: ${err.message}`;
    }
  };

  // --- certificate checks ---
  const good = loadCertificate(f("fullchain.pem"), f("leaf.key"));
  check("CA-signed chain loads", good.info.hostnames.includes("localhost") && good.info.hostnames.includes("127.0.0.1"));
  check("CA-signed chain is not self-signed", good.info.selfSigned === false);
  check("a month left is not warned", !good.info.warnings.some((w) => /expires in/.test(w)));
  const soon = loadCertificate(f("fullchain.pem"), f("leaf.key"), new Date(Date.now() + 20 * 24 * 3600 * 1000));
  check("expiring within 14 days is warned", soon.info.warnings.some((w) => /expires in/.test(w)));

  const self = loadCertificate(f("self.pem"), f("self.key"));
  check("self-signed is flagged", self.info.selfSigned && self.info.warnings.some((w) => /self-signed/.test(w)));

  check("missing file", /not found/.test(errorOf(f("nope.pem"), f("leaf.key")) || ""));
  check("empty path", /Choose a certificate/.test(errorOf("", f("leaf.key")) || ""));
  check("not PEM", /not in PEM/.test(errorOf(f("not-pem.txt"), f("leaf.key")) || ""));
  check("key that doesn't match", /does not belong/.test(errorOf(f("leaf.pem"), f("other.key")) || ""));
  check("files swapped", /holds a private key/.test(errorOf(f("leaf.key"), f("leaf.pem")) || ""));
  check("passphrase-protected key", /passphrase/.test(errorOf(f("leaf.pem"), f("locked.key")) || ""));
  const later = new Date(Date.now() + 60 * 24 * 3600 * 1000);
  check("expired certificate", /expired/.test(errorOf(f("leaf.pem"), f("leaf.key"), later) || ""));
  const earlier = new Date(Date.now() - 24 * 3600 * 1000);
  check("not yet valid certificate", /not valid yet/.test(errorOf(f("leaf.pem"), f("leaf.key"), earlier) || ""));

  // --- a real server over wss:// ---
  const server = Server.configure({
    port: PORT,
    quiet: true,
    ...createRoomPolicy(YServer, { version: "test" }),
    async onRequest({ request, response }) {
      if (request.url === "/probe") {
        response.writeHead(200);
        response.end("token");
        throw null;
      }
    },
  });
  await listenSecure(server, { port: PORT, cert: good.cert, key: good.key });
  const ca = fs.readFileSync(f("ca.pem"));

  const a = connect(`wss://localhost:${PORT}`, ca);
  const b = connect(`wss://localhost:${PORT}`, ca);
  for (let i = 0; i < 50 && !(a.synced && b.synced); i++) await wait(100);
  check("clients sync over wss with a trusted certificate", a.synced && b.synced);
  check("room policy runs over wss (room info received)", Boolean(a.room && b.room));
  a.doc.getMap("conversations").set("c1", "hello");
  for (let i = 0; i < 30 && b.doc.getMap("conversations").get("c1") !== "hello"; i++) await wait(100);
  check("edits travel over wss", b.doc.getMap("conversations").get("c1") === "hello");

  const untrusted = connect(`wss://localhost:${PORT}`, null);
  await wait(1500);
  check("a client that doesn't trust the certificate is refused", !untrusted.synced && untrusted.closed > 0);
  untrusted.provider.destroy();

  const plain = connect(`ws://localhost:${PORT}`, null);
  await wait(1500);
  check("plain ws:// is not served in secure mode", !plain.synced);
  plain.provider.destroy();

  const https = require("https");
  const body = await new Promise((resolve) =>
    https
      .get({ host: "localhost", port: PORT, path: "/probe", ca }, (res) => {
        let d = "";
        res.on("data", (c) => (d += c));
        res.on("end", () => resolve(d));
      })
      .on("error", (e) => resolve(`error: ${e.message}`))
  );
  check("onRequest hooks run over https", body === "token", body);

  let inUse = null;
  try {
    await listenSecure(Server.configure({ quiet: true }), { port: PORT, cert: good.cert, key: good.key });
  } catch (err) {
    inUse = err.message;
  }
  check("port in use is reported clearly", /already in use/.test(inUse || ""), inUse);

  a.provider.destroy();
  b.provider.destroy();
  await server.destroy();
  fs.rmSync(dir, { recursive: true, force: true });
  console.log(failures ? `\n${failures} failed` : "\nall passed");
  process.exit(failures ? 1 : 0);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
