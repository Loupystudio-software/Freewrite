// Automatic certificates for hosting: no domain name, no certificate files.
//
// The built-in server keeps listening as usual on the host port. Next to it,
// Caddy listens for encrypted connections on the host's public IP address, with
// a certificate Let's Encrypt gives for that address, and passes them on.
//
// Let's Encrypt checks the address by connecting to its port 443, so that port
// must reach this computer: directly, through a forward made by hand, or through
// the UPnP port mapper. Collaborators then use the same port (wss://<public ip>).
//
// Hosting never depends on this: when it can't work, the reason is reported and
// the plain ws:// server stays up for the local network.
"use strict";

const http = require("http");
const tls = require("tls");
const caddy = require("./caddy.cjs");

const PUBLIC_PORT = 443;
// Windows and macOS let any program use 443. Linux doesn't by default.
const LOCAL_PORTS = [443, 8443];

/**
 * @typedef {"off"|"downloading"|"checking"|"requesting"|"ready"|"failed"} AutoState
 * @typedef {{ state: AutoState, progress: number|null, url: string|null, localPort: number|null, message: string|null }} AutoStatus
 */

/** An ACME error from Caddy's log, for the person hosting. */
function explainFailure(error, localPort) {
  const forward = `Port 443 of your public address has to reach port ${localPort} of this computer`;
  if (/acme:error:(connection|tls)\b|timeout during connect|failed to connect|connection refused/i.test(error)) {
    return `Let's Encrypt couldn't connect to this computer. ${forward}: check the forward on your router, and that your firewall lets Caddy through.`;
  }
  if (/acme:error:(unauthorized|incorrectResponse)\b/i.test(error)) {
    return `Something else answered on port 443 of your public address. ${forward}.`;
  }
  if (/acme:error:rateLimited|HTTP 429/i.test(error)) {
    return "Let's Encrypt is refusing new requests for this address for now, because there were too many. Try again in a few hours.";
  }
  if (/no such host|dial tcp|network is unreachable|i\/o timeout/i.test(error)) {
    return "Couldn't reach Let's Encrypt. Check your internet connection.";
  }
  return `Let's Encrypt didn't give a certificate: ${error}`;
}

/** Whether the local TLS port presents a valid certificate for this address. */
function hasCertificate(port, ip) {
  return new Promise((resolve) => {
    // Only looks at the certificate. Whether it is trusted is for each
    // collaborator's app to check, and nothing is sent over this connection.
    const socket = tls.connect({ host: "127.0.0.1", port, rejectUnauthorized: false, timeout: 3000 }, () => {
      const cert = socket.getPeerCertificate();
      socket.destroy();
      resolve(
        String(cert.subjectaltname || "").split(", ").includes(`IP Address:${ip}`) &&
          Date.parse(cert.valid_to) > Date.now()
      );
    });
    socket.on("timeout", () => socket.destroy());
    socket.on("error", () => resolve(false));
    socket.on("close", () => resolve(false));
  });
}

/**
 * @param {object} deps
 * @param {string} deps.dataDir  where Caddy, its account and certificates are kept
 * @param {typeof fetch} deps.fetchImpl
 * @param {() => Promise<string|null>} deps.getPublicIp
 * @param {() => string[]} deps.localAddresses
 * @param {{ start: Function, status: Function }} deps.portMapper
 * @param {(request: http.IncomingMessage, response: http.ServerResponse) => void} deps.answerProbe
 * @param {(status: AutoStatus) => void} [deps.onChange]
 * @param {{ program?: string, directory?: string, caFile?: string, localPorts?: number[] }} [deps.testing]
 */
function createAutoCertificate(deps) {
  const testing = deps.testing || {};
  /** @type {AutoStatus} */
  const OFF = { state: "off", progress: null, url: null, localPort: null, message: null };
  let status = OFF;
  let current = null;
  // Runs and stops follow each other, so two never share the port.
  let queue = Promise.resolve();

  const set = (patch) => {
    status = { ...status, ...patch };
    deps.onChange?.(status);
  };

  async function run(job, { upstreamPort, upnp }) {
    const stale = () => job.abort.signal.aborted;
    const fail = (message) => {
      if (!stale()) set({ state: "failed", progress: null, url: null, message });
    };

    const program =
      testing.program ||
      (await caddy.ensureCaddy(deps.dataDir, {
        fetchImpl: deps.fetchImpl,
        signal: job.abort.signal,
        onProgress: (progress) => !stale() && progress !== status.progress && set({ state: "downloading", progress }),
      }));
    if (stale()) return;
    set({ state: "checking", progress: null });
    await caddy.stopLeftover(deps.dataDir);

    const ip = await deps.getPublicIp();
    if (stale()) return;
    if (!ip) return fail("Couldn't find this network's public address. Check your internet connection.");

    const localPort = await caddy.freePort(testing.localPorts || LOCAL_PORTS);
    if (stale()) return;
    set({ localPort });
    if (localPort !== PUBLIC_PORT && !testing.localPorts && deps.localAddresses().includes(ip)) {
      return fail(
        "This computer is directly on the internet, so it has to use port 443 itself, but that port is taken or not allowed here."
      );
    }

    // Caddy can't answer the port mapper's check before it has a certificate,
    // so a small stand-in does while the port gets forwarded.
    const standIn = http.createServer(deps.answerProbe);
    await new Promise((resolve, reject) => standIn.once("error", reject).listen(localPort, resolve));
    try {
      await deps.portMapper.start(PUBLIC_PORT, { enabled: upnp, internalPort: localPort });
    } finally {
      standIn.closeAllConnections();
      await new Promise((resolve) => standIn.close(resolve));
    }
    if (stale()) return;
    // Another device owns port 443: the check would reach that one.
    // The port status says so and how to fix it.
    if (deps.portMapper.status().state === "conflict") return fail("Port 443 is needed for the certificate, but another device uses it.");

    set({ state: "requesting" });
    job.caddy = await caddy.runCaddy(
      program,
      {
        ip,
        port: localPort,
        upstreamPort,
        dataDir: deps.dataDir,
        directory: testing.directory,
        caFile: testing.caFile,
      },
      {
        // Caddy keeps trying after a failure, so "failed" can still become "ready".
        onLog: (entry) => {
          if (entry.level === "error" && entry.logger === "tls.obtain" && entry.error && status.state !== "ready") {
            fail(explainFailure(String(entry.error), localPort));
          }
        },
        onExit: (error) => {
          clearInterval(job.timer);
          fail(`Caddy stopped${error ? `: ${error}` : "."}`);
        },
      }
    );
    const look = async () => {
      if (stale() || !(await hasCertificate(localPort, ip)) || stale()) return;
      clearInterval(job.timer);
      set({ state: "ready", url: `wss://${ip}`, message: null });
    };
    job.timer = setInterval(look, 1000);
  }

  async function end(job) {
    if (!job) return;
    job.abort.abort();
    clearInterval(job.timer);
    await job.caddy?.stop();
  }

  return {
    /** Starts (or starts over). Progress arrives through onChange. */
    start(options) {
      const previous = current;
      const job = { abort: new AbortController(), timer: null, caddy: null };
      current = job;
      previous?.abort.abort();
      status = OFF;
      set({ state: "checking" });
      queue = queue.then(async () => {
        await end(previous);
        if (job.abort.signal.aborted) return;
        try {
          await run(job, options);
        } catch (err) {
          if (!job.abort.signal.aborted) {
            set({ state: "failed", progress: null, url: null, message: (err && err.message) || String(err) });
          }
        }
      });
      return queue;
    },
    async stop() {
      const job = current;
      current = null;
      job?.abort.abort();
      queue = queue.then(() => end(job));
      await queue;
      if (!current && status.state !== "off") set(OFF);
    },
    status: () => status,
  };
}

module.exports = { createAutoCertificate, explainFailure, PUBLIC_PORT };
