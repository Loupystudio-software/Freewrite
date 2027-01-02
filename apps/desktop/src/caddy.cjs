// Caddy (https://caddyserver.com, Apache-2.0) as a helper program: it gets a
// free certificate from Let's Encrypt, renews it, and passes encrypted
// connections on to the built-in collaboration server.
//
// It isn't bundled, since most people never host this way and it would add
// about 18 MB to every download. The official build for this system is fetched
// from Caddy's GitHub releases the first time it is needed, and only used when
// it matches the checksum below. To update Caddy, change the version and copy
// the new sums from the release's caddy_<version>_checksums.txt.
"use strict";

const crypto = require("crypto");
const fs = require("fs");
const http = require("http");
const net = require("net");
const path = require("path");
const zlib = require("zlib");
const { spawn } = require("child_process");

const CADDY_VERSION = "2.11.9";
const BUILDS = {
  "linux-x64": ["linux_amd64.tar.gz", "0e85544340290a16ce4bfb76fe7d65e9de1bf3a6e67f5ccfff30b30d27ea4c73e078077b7bf3e58ae60b6b12e44327705287059c775bca5782e8ee85ea7edd75"],
  "linux-arm64": ["linux_arm64.tar.gz", "9e5e76d7888542924de2c25353ae87c5f77e2a22c5b1198633cae13688922282e05383d142599205c88d8d80eee5e967d291214d7abce4835329a191b20dd6e0"],
  "darwin-x64": ["mac_amd64.tar.gz", "c36155058098d916a2f3049be3ade6ccb0a1cb0cf3cb50ee8806ea67d5249e567cf053024a5a4d2d50df5ec338c84c52aae1dfb147dfc62cabe1574a36d39282"],
  "darwin-arm64": ["mac_arm64.tar.gz", "166a8fdd183dc597ebe3a12d71e2e8eb313ab673ae8d3e286cb92bb0078d04233c23347543f7d7e8285b44136416e6718b0d106afe973de8ede4d81b6809c6bb"],
  "win32-x64": ["windows_amd64.zip", "98753d5d42650383d00619ac70917a217141f9e92314185bf6c1b8b439cfcfdf8393da0ebb4675c8cb3b23d29a19aabe99dc5aca64fa1bfc3a1ba22509b06871"],
  "win32-arm64": ["windows_arm64.zip", "db5993910787c83ddb4b42b39c01d987b929f25bbf3b9a497090f2722ec96d140203c17ae8bbaceef2528195c31ebe8a52e043d25448e453b8e98153670eb9c8"],
};

/** The bytes of one file in a .tar.gz. */
function fromTarGz(archive, name) {
  const tar = zlib.gunzipSync(archive);
  for (let at = 0; at + 512 <= tar.length; ) {
    const entry = tar.toString("utf8", at, at + 100).replace(/\0.*$/s, "");
    const size = parseInt(tar.toString("latin1", at + 124, at + 136), 8) || 0;
    if (entry === name) return tar.subarray(at + 512, at + 512 + size);
    at += 512 + Math.ceil(size / 512) * 512;
  }
  throw new Error(`${name} is missing from the download.`);
}

/** The bytes of one file in a .zip, found through its central directory. */
function fromZip(archive, name) {
  const end = archive.lastIndexOf(Buffer.from("PK\x05\x06", "latin1"));
  if (end >= 0) {
    let at = archive.readUInt32LE(end + 16);
    for (let left = archive.readUInt16LE(end + 10); left > 0; left--) {
      const nameLength = archive.readUInt16LE(at + 28);
      if (archive.toString("utf8", at + 46, at + 46 + nameLength) === name) {
        const size = archive.readUInt32LE(at + 20);
        const local = archive.readUInt32LE(at + 42);
        const start = local + 30 + archive.readUInt16LE(local + 26) + archive.readUInt16LE(local + 28);
        const data = archive.subarray(start, start + size);
        return archive.readUInt16LE(at + 10) === 0 ? data : zlib.inflateRawSync(data);
      }
      at += 46 + nameLength + archive.readUInt16LE(at + 30) + archive.readUInt16LE(at + 32);
    }
  }
  throw new Error(`${name} is missing from the download.`);
}

async function download(url, { fetchImpl, signal, onProgress }) {
  const res = await fetchImpl(url, { signal });
  if (!res.ok) throw new Error(`the download answered ${res.status}`);
  const total = Number(res.headers.get("content-length")) || 0;
  const chunks = [];
  let received = 0;
  for (const reader = res.body.getReader(); ; ) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(Buffer.from(value));
    received += value.length;
    if (total) onProgress?.(Math.min(100, Math.round((received / total) * 100)));
  }
  return Buffer.concat(chunks);
}

/**
 * Path of the Caddy program in `dir`, downloading it first if needed.
 * @param {string} dir
 * @param {{ fetchImpl: typeof fetch, signal?: AbortSignal, onProgress?: (percent: number) => void, platform?: string, arch?: string }} options
 */
async function ensureCaddy(dir, { fetchImpl, signal, onProgress, platform = process.platform, arch = process.arch }) {
  const build = BUILDS[`${platform}-${arch}`];
  if (!build) throw new Error("Automatic certificates aren't available for this kind of computer.");
  const [file, sha512] = build;
  const program = platform === "win32" ? "caddy.exe" : "caddy";
  const target = path.join(dir, `caddy-${CADDY_VERSION}-${arch}${platform === "win32" ? ".exe" : ""}`);
  if (fs.existsSync(target)) return target;

  onProgress?.(0);
  const url = `https://github.com/caddyserver/caddy/releases/download/v${CADDY_VERSION}/caddy_${CADDY_VERSION}_${file}`;
  let archive;
  try {
    archive = await download(url, { fetchImpl, signal, onProgress });
  } catch (err) {
    throw new Error(`Couldn't download Caddy from GitHub: ${(err && err.message) || err}`);
  }
  if (crypto.createHash("sha512").update(archive).digest("hex") !== sha512) {
    throw new Error("The Caddy download doesn't match its checksum, so it wasn't used. Try again later.");
  }
  const bytes = file.endsWith(".zip") ? fromZip(archive, program) : fromTarGz(archive, program);
  fs.mkdirSync(dir, { recursive: true });
  // Written aside first, so an interrupted write never looks like a usable program.
  fs.writeFileSync(`${target}.part`, bytes, { mode: 0o755 });
  fs.renameSync(`${target}.part`, target);
  for (const old of fs.readdirSync(dir)) {
    if (/^caddy-\d/.test(old) && path.join(dir, old) !== target) fs.rmSync(path.join(dir, old), { force: true });
  }
  return target;
}

/** Caddy's JSON config: one public address, passed on to the local server. */
function caddyConfig({ ip, port, upstreamPort, adminPort, dataDir, directory, caFile }) {
  return {
    // Loopback only: used to stop Caddy, also one left over from a crash.
    admin: { listen: `127.0.0.1:${adminPort}`, config: { persist: false } },
    logging: { logs: { default: { level: "INFO", encoder: { format: "json" } } } },
    storage: { module: "file_system", root: path.join(dataDir, "data") },
    apps: {
      http: {
        https_port: port,
        servers: {
          freewrite: {
            listen: [`:${port}`],
            protocols: ["h1", "h2"], // HTTP/3 would need a UDP port open too
            automatic_https: { disable_redirects: true },
            // Clients send no server name when they connect to an IP address.
            tls_connection_policies: [{ default_sni: ip }],
            routes: [
              {
                match: [{ host: [ip] }],
                handle: [{ handler: "reverse_proxy", upstreams: [{ dial: `127.0.0.1:${upstreamPort}` }] }],
              },
            ],
          },
        },
      },
      tls: {
        automation: {
          policies: [
            {
              subjects: [ip],
              issuers: [
                {
                  module: "acme",
                  ...(directory ? { ca: directory } : {}),
                  ...(caFile ? { trusted_roots_pem_files: [caFile] } : {}),
                  // The only kind Let's Encrypt gives to IP addresses (about 6 days).
                  profile: "shortlived",
                  // Port 443 does both the check and the session, so only one port has to be open.
                  challenges: { http: { disabled: true }, "tls-alpn": { alternate_port: port } },
                },
              ],
            },
          ],
        },
      },
    },
  };
}

/** Asks the Caddy at an admin port to stop. False when nothing answers. */
function requestStop(adminPort) {
  return new Promise((resolve) => {
    const req = http.request(
      { host: "127.0.0.1", port: adminPort, path: "/stop", method: "POST", timeout: 1500 },
      (res) => {
        res.resume();
        res.on("end", () => resolve(res.statusCode === 200));
      }
    );
    req.on("timeout", () => req.destroy());
    req.on("error", () => resolve(false));
    req.end();
  });
}

const adminFile = (dataDir) => path.join(dataDir, "admin-port");

/** Stops a Caddy that outlived a crashed Freewrite, so its port is free again. */
async function stopLeftover(dataDir) {
  let port = 0;
  try {
    port = Number(fs.readFileSync(adminFile(dataDir), "utf8"));
  } catch {
    return;
  }
  if (port > 0) await requestStop(port);
  fs.rmSync(adminFile(dataDir), { force: true });
}

/** A port nothing uses right now: the first free one listed, else any. */
async function freePort(candidates, host) {
  for (const port of [...candidates, 0]) {
    const got = await new Promise((resolve) => {
      const server = net.createServer();
      server.once("error", () => resolve(0));
      server.listen({ port, host }, () => {
        const { port: bound } = server.address();
        server.close(() => resolve(bound));
      });
    });
    if (got) return got;
  }
  throw new Error("No free port was found.");
}

/**
 * Runs Caddy until stop() is called.
 * @param {string} program
 * @param {object} options  see caddyConfig, without adminPort
 * @param {{ onLog?: (entry: any) => void, onExit?: (lastError: string) => void }} events
 */
async function runCaddy(program, options, { onLog, onExit }) {
  fs.mkdirSync(options.dataDir, { recursive: true });
  const adminPort = await freePort([], "127.0.0.1");
  const child = spawn(program, ["run", "--config", "-"], { stdio: ["pipe", "ignore", "pipe"], windowsHide: true });
  let stopping = false;
  let lastError = "";
  let pending = "";
  const exited = new Promise((resolve) => {
    const finish = () => {
      process.off("exit", kill);
      resolve();
      if (!stopping) onExit?.(lastError);
      stopping = true;
    };
    child.once("exit", finish);
    child.once("error", (err) => {
      lastError = err.message;
      finish();
    });
  });
  const kill = () => child.kill("SIGKILL");
  process.on("exit", kill);

  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (text) => {
    const lines = (pending + text).split("\n");
    pending = lines.pop();
    for (const line of lines) {
      try {
        const entry = JSON.parse(line);
        if (entry.level === "error" && entry.error) lastError = String(entry.error);
        onLog?.(entry);
      } catch {
        // Fatal errors come as plain text.
        if (/^Error: /.test(line)) lastError = line.slice(7);
      }
    }
  });
  child.stdin.on("error", () => {});
  child.stdin.end(JSON.stringify(caddyConfig({ ...options, adminPort })));
  fs.writeFileSync(adminFile(options.dataDir), String(adminPort));

  return {
    async stop() {
      if (!stopping) {
        stopping = true;
        // Killed if it hasn't left in 2 s: hosting is over either way.
        const timer = setTimeout(kill, 2000);
        if (!(await requestStop(adminPort))) kill();
        await exited;
        clearTimeout(timer);
      }
      fs.rmSync(adminFile(options.dataDir), { force: true });
    },
  };
}

module.exports = { CADDY_VERSION, ensureCaddy, runCaddy, stopLeftover, freePort, caddyConfig };
