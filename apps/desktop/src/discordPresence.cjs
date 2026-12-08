// Discord Rich Presence for the desktop app. The page decides what to show
// (apps/web/src/features/discord/), this process talks to Discord
// (discordRpc.cjs) and passes Join clicks and join requests back to the page.
"use strict";

const { app, ipcMain, BrowserWindow } = require("electron");
const { DiscordRpc } = require("./discordRpc.cjs");
const { registerDiscordLaunch } = require("./discordLaunch.cjs");

// The Discord application of Freewrite (Discord Developer Portal > your
// application > General Information > Application ID). Its Rich Presence art
// assets must be named freewrite, freewrite_98, freewrite_aero,
// freewrite_simple_b and freewrite_simple_w.
// FREEWRITE_DISCORD_CLIENT_ID overrides it, e.g. to test another application.
const DISCORD_CLIENT_ID = "1579880007470424207";

function clientId() {
  const id = String(process.env.FREEWRITE_DISCORD_CLIENT_ID || DISCORD_CLIENT_ID).trim();
  return /^\d{5,25}$/.test(id) ? id : "";
}

let rpc = null;
let enabled = false;
let launchRegistered = false;
// A Join that arrived before the page was listening (e.g. Discord just started the app).
let pendingJoin = null;
let pageListening = false;

function broadcast(channel, payload) {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(channel, payload);
  }
}

function status() {
  const id = clientId();
  return { configured: Boolean(id), enabled, ...(rpc ? rpc.status() : { connected: false, user: null }) };
}

function ensureClient() {
  if (rpc) return rpc;
  const id = clientId();
  if (!id) return null;
  rpc = new DiscordRpc({ clientId: id, retryMs: Number(process.env.FREEWRITE_DISCORD_RETRY_MS) || 20000 });
  rpc.on("ready", () => broadcast("discord:status", status()));
  rpc.on("disconnected", () => broadcast("discord:status", status()));
  rpc.on("error", (message) => console.warn("[discord]", message));
  rpc.on("join", (secret) => {
    if (pageListening) broadcast("discord:join", secret);
    else pendingJoin = secret;
  });
  rpc.on("join-request", (user) => broadcast("discord:join-request", user));
  return rpc;
}

function setEnabled(on) {
  enabled = Boolean(on);
  const client = ensureClient();
  if (!client) return;
  if (enabled) {
    client.start();
    if (!launchRegistered && app.isPackaged) {
      launchRegistered = true;
      void registerDiscordLaunch(clientId());
    }
  } else {
    void client.stop();
  }
}

function registerDiscordPresence() {
  ipcMain.handle("discord:status", () => status());

  // activity: the Rich Presence object, or null to clear it. on: the setting.
  ipcMain.handle("discord:set-activity", (_event, activity, on) => {
    if (Boolean(on) !== enabled || (on && rpc && !rpc.running)) setEnabled(on);
    if (rpc && enabled) rpc.setActivity(activity && typeof activity === "object" ? activity : null);
    return status();
  });

  ipcMain.handle("discord:respond-join", (_event, userId, accept) =>
    rpc ? rpc.respondToJoinRequest(userId, Boolean(accept)) : false
  );

  // The page is ready for Join events; hands over one that arrived earlier.
  ipcMain.handle("discord:take-pending-join", () => {
    pageListening = true;
    const secret = pendingJoin;
    pendingJoin = null;
    return secret;
  });

  // The app may start from Discord's Join before the page asked for anything:
  // connect early so Discord can deliver the join.
  if (clientId() && process.env.FREEWRITE_DISCORD !== "off") setEnabled(true);

  app.on("before-quit", () => {
    if (rpc) void rpc.stop();
  });
}

module.exports = { registerDiscordPresence };
