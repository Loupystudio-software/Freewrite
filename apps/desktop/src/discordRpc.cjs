// Discord Rich Presence over Discord's local IPC socket, with no dependencies.
//
// The Discord desktop client listens on a named pipe (Windows) or a Unix
// socket (macOS, Linux) called discord-ipc-0 .. discord-ipc-9. Each message is
// a frame: opcode (int32 LE), length (int32 LE), then that many bytes of JSON.
//   0 HANDSHAKE  { v: 1, client_id }      first frame, answered by READY
//   1 FRAME      { cmd, args, evt, nonce } commands and events
//   2 CLOSE      { code, message }         Discord refused us (bad client id...)
//   3 PING / 4 PONG
//
// Commands used here:
//   SET_ACTIVITY                 the status shown on the profile (null clears it)
//   SUBSCRIBE ACTIVITY_JOIN      someone clicked Join / accepted an invite: { secret }
//   SUBSCRIBE ACTIVITY_JOIN_REQUEST  a friend clicked "Ask to join": { user }
//   SEND_ACTIVITY_JOIN_INVITE / CLOSE_ACTIVITY_REQUEST  answer to a join request
//
// When Discord isn't running the client retries quietly every so often.
"use strict";

const net = require("net");
const path = require("path");
const crypto = require("crypto");
const { EventEmitter } = require("events");

const OP = { HANDSHAKE: 0, FRAME: 1, CLOSE: 2, PING: 3, PONG: 4 };

/** Where the Discord client may be listening, in the order to try. */
function ipcPaths(env = process.env, platform = process.platform) {
  const ids = [...Array(10).keys()];
  if (platform === "win32") return ids.map((i) => `\\\\?\\pipe\\discord-ipc-${i}`);
  const base = env.XDG_RUNTIME_DIR || env.TMPDIR || env.TMP || env.TEMP || "/tmp";
  // Plain install, then Flatpak and Snap builds of Discord, which nest theirs.
  const dirs = [base, path.join(base, "app", "com.discordapp.Discord"), path.join(base, "snap.discord")];
  if (base !== "/tmp" && platform !== "darwin") dirs.push("/tmp");
  return dirs.flatMap((dir) => ids.map((i) => path.join(dir, `discord-ipc-${i}`)));
}

function encodeFrame(op, data) {
  const json = Buffer.from(JSON.stringify(data), "utf8");
  const header = Buffer.alloc(8);
  header.writeInt32LE(op, 0);
  header.writeInt32LE(json.length, 4);
  return Buffer.concat([header, json]);
}

/** Splits a byte stream into frames; returns the frames and the leftover bytes. */
function decodeFrames(buffer) {
  const frames = [];
  let offset = 0;
  while (buffer.length - offset >= 8) {
    const op = buffer.readInt32LE(offset);
    const length = buffer.readInt32LE(offset + 4);
    if (buffer.length - offset - 8 < length) break;
    const body = buffer.subarray(offset + 8, offset + 8 + length).toString("utf8");
    offset += 8 + length;
    let data = null;
    try {
      data = JSON.parse(body);
    } catch {
      data = null;
    }
    frames.push({ op, data });
  }
  return { frames, rest: buffer.subarray(offset) };
}

function connectFirst(paths, timeoutMs) {
  return new Promise((resolve, reject) => {
    let i = 0;
    const next = () => {
      if (i >= paths.length) return reject(new Error("Discord is not running"));
      const socket = net.createConnection(paths[i++]);
      const timer = setTimeout(() => socket.destroy(new Error("timeout")), timeoutMs);
      socket.once("connect", () => {
        clearTimeout(timer);
        socket.removeAllListeners("error");
        resolve(socket);
      });
      socket.once("error", () => {
        clearTimeout(timer);
        next();
      });
    };
    next();
  });
}

/**
 * Events: "ready" (user), "disconnected", "join" (secret),
 * "join-request" ({ id, username, global_name, avatar }), "error" (message).
 */
class DiscordRpc extends EventEmitter {
  constructor({ clientId, pid = process.pid, paths = ipcPaths(), retryMs = 20000, minIntervalMs = 4000 } = {}) {
    super();
    this.clientId = String(clientId || "");
    this.pid = pid;
    this.paths = paths;
    this.retryMs = retryMs;
    // Discord allows 5 SET_ACTIVITY per 20 s; changes in between are merged.
    this.minIntervalMs = minIntervalMs;
    this.socket = null;
    this.ready = false;
    this.user = null;
    this.running = false;
    this.retryTimer = null;
    this.activity = null; // last activity asked for
    this.sentActivity = undefined; // last activity sent (JSON), undefined = none yet
    this.lastSentAt = 0;
    this.sendTimer = null;
    this.buffer = Buffer.alloc(0);
  }

  start() {
    if (this.running || !this.clientId) return;
    this.running = true;
    void this.connect();
  }

  /** Clears the status and closes the socket; start() again to come back. */
  async stop() {
    this.running = false;
    clearTimeout(this.retryTimer);
    clearTimeout(this.sendTimer);
    this.retryTimer = null;
    this.sendTimer = null;
    const socket = this.socket;
    if (socket && this.ready) {
      this.command("SET_ACTIVITY", { pid: this.pid });
      await new Promise((r) => socket.write(encodeFrame(OP.CLOSE, {}), () => r()));
    }
    this.close();
    this.sentActivity = undefined;
  }

  /** The activity to show (see https://discord.com/developers/docs/rich-presence), or null to clear. */
  setActivity(activity) {
    this.activity = activity || null;
    this.flush();
  }

  /** Answers a friend's "Ask to join". */
  respondToJoinRequest(userId, accept) {
    if (!this.ready || !/^\d+$/.test(String(userId))) return false;
    this.command(accept ? "SEND_ACTIVITY_JOIN_INVITE" : "CLOSE_ACTIVITY_REQUEST", { user_id: String(userId) });
    return true;
  }

  status() {
    return { connected: this.ready, user: this.user ? { id: this.user.id, username: this.user.username } : null };
  }

  // --- internals -----------------------------------------------------------

  async connect() {
    if (!this.running || this.socket) return;
    let socket;
    try {
      socket = await connectFirst(this.paths, 1500);
    } catch {
      this.scheduleRetry();
      return;
    }
    if (!this.running) {
      socket.destroy();
      return;
    }
    this.socket = socket;
    this.buffer = Buffer.alloc(0);
    socket.on("data", (chunk) => this.onData(chunk));
    socket.on("error", () => {});
    socket.on("close", () => {
      if (this.socket !== socket) return;
      const wasReady = this.ready;
      this.close();
      if (wasReady) this.emit("disconnected");
      this.scheduleRetry();
    });
    socket.write(encodeFrame(OP.HANDSHAKE, { v: 1, client_id: this.clientId }));
  }

  close() {
    clearTimeout(this.sendTimer);
    this.sendTimer = null;
    const socket = this.socket;
    this.socket = null;
    this.ready = false;
    this.user = null;
    if (socket) socket.destroy();
  }

  scheduleRetry(delay = this.retryMs) {
    if (!this.running || this.retryTimer) return;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      void this.connect();
    }, delay);
    if (this.retryTimer.unref) this.retryTimer.unref();
  }

  onData(chunk) {
    const { frames, rest } = decodeFrames(Buffer.concat([this.buffer, chunk]));
    this.buffer = rest;
    for (const frame of frames) this.onFrame(frame);
  }

  onFrame({ op, data }) {
    if (op === OP.PING) {
      this.socket?.write(encodeFrame(OP.PONG, data));
      return;
    }
    if (op === OP.CLOSE) {
      // Usually an unknown client id: no point retrying soon.
      this.emit("error", (data && data.message) || "Discord closed the connection");
      const socket = this.socket;
      this.close();
      if (socket) this.scheduleRetry(Math.max(this.retryMs, 120000));
      return;
    }
    if (op !== OP.FRAME || !data) return;
    if (data.cmd === "DISPATCH" && data.evt === "READY") {
      this.ready = true;
      this.user = (data.data && data.data.user) || null;
      this.sentActivity = undefined;
      this.command("SUBSCRIBE", {}, "ACTIVITY_JOIN");
      this.command("SUBSCRIBE", {}, "ACTIVITY_JOIN_REQUEST");
      this.emit("ready", this.user);
      this.flush();
      return;
    }
    if (data.evt === "ERROR") {
      this.emit("error", (data.data && data.data.message) || "Discord error");
      return;
    }
    if (data.cmd === "DISPATCH" && data.evt === "ACTIVITY_JOIN" && data.data && data.data.secret) {
      this.emit("join", String(data.data.secret));
    } else if (data.cmd === "DISPATCH" && data.evt === "ACTIVITY_JOIN_REQUEST" && data.data && data.data.user) {
      const u = data.data.user;
      this.emit("join-request", {
        id: String(u.id),
        username: String(u.username || ""),
        globalName: u.global_name ? String(u.global_name) : null,
      });
    }
  }

  command(cmd, args, evt) {
    if (!this.socket) return;
    const payload = { cmd, args, nonce: crypto.randomUUID() };
    if (evt) payload.evt = evt;
    this.socket.write(encodeFrame(OP.FRAME, payload));
  }

  /** Sends the latest activity, at most once per minIntervalMs. */
  flush() {
    if (!this.ready || this.sendTimer) return;
    const json = JSON.stringify(this.activity);
    if (json === this.sentActivity) return;
    const wait = this.lastSentAt + this.minIntervalMs - Date.now();
    if (wait > 0) {
      this.sendTimer = setTimeout(() => {
        this.sendTimer = null;
        this.flush();
      }, wait);
      return;
    }
    this.sentActivity = json;
    this.lastSentAt = Date.now();
    const args = { pid: this.pid };
    if (this.activity) args.activity = this.activity;
    this.command("SET_ACTIVITY", args);
  }
}

module.exports = { DiscordRpc, ipcPaths, encodeFrame, decodeFrames, OP };
