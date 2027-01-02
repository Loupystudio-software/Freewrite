const { contextBridge, ipcRenderer } = require("electron");

const subscribe = (channel) => (callback) => {
  const listener = (_event, payload) => callback(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
};

contextBridge.exposeInMainWorld("freewriteDesktop", {
  isDesktop: true,
  platform: process.platform,
  startServer: (port, options) => ipcRenderer.invoke("collab:start-server", port, options),
  stopServer: () => ipcRenderer.invoke("collab:stop-server"),
  getServerStatus: () => ipcRenderer.invoke("collab:server-status"),
  getPublicUrl: () => ipcRenderer.invoke("collab:public-url"),
  getPortMapping: () => ipcRenderer.invoke("collab:port-mapping-status"),
  retryPortMapping: (options) => ipcRenderer.invoke("collab:retry-port-mapping", options),
  onPortMapping: subscribe("collab:port-mapping"),
  getAutoCertificate: () => ipcRenderer.invoke("collab:auto-certificate-status"),
  onAutoCertificate: subscribe("collab:auto-certificate"),
  checkCertificate: (certPath, keyPath) => ipcRenderer.invoke("collab:check-certificate", certPath, keyPath),
  pickFile: (kind) => ipcRenderer.invoke("collab:pick-file", kind),
  onCertificateError: subscribe("collab:certificate-error"),
  setUnsavedChanges: (dirty) => ipcRenderer.send("app:unsaved-changes", Boolean(dirty)),
  onCloseRequested: subscribe("app:close-requested"),
  onCloseProjectRequested: subscribe("app:close-project"),
  confirmClose: () => ipcRenderer.send("app:confirm-close"),
  getUpdateSupport: () => ipcRenderer.invoke("update:support"),
  downloadUpdate: (tag) => ipcRenderer.invoke("update:download", tag),
  onUpdateProgress: subscribe("update:progress"),
  getBackdropSupport: () => ipcRenderer.invoke("window:backdrop-support"),
  setBackdrop: (mode) => ipcRenderer.invoke("window:set-backdrop", mode),
  getWindowChrome: () => ipcRenderer.invoke("window:chrome"),
  setHideTitleBar: (hide) => ipcRenderer.invoke("window:set-hide-title-bar", Boolean(hide)),
  windowControl: (action) => ipcRenderer.send("window:control", action),
  onWindowState: subscribe("window:state"),
  relaunch: () => ipcRenderer.invoke("app:relaunch"),
  getDesktopWallpaper: (knownPath, knownMtime) => ipcRenderer.invoke("window:desktop-wallpaper", knownPath, knownMtime),
  getWindowPlacement: () => ipcRenderer.invoke("window:placement"),
  onWindowPlacement: subscribe("window:placement"),
  getJoinUrl: () => ipcRenderer.invoke("collab:join-url"),
  getDiscordStatus: () => ipcRenderer.invoke("discord:status"),
  setDiscordActivity: (activity, enabled) => ipcRenderer.invoke("discord:set-activity", activity, enabled),
  respondToDiscordJoin: (userId, accept) => ipcRenderer.invoke("discord:respond-join", userId, accept),
  takePendingDiscordJoin: () => ipcRenderer.invoke("discord:take-pending-join"),
  onDiscordJoin: subscribe("discord:join"),
  onDiscordJoinRequest: subscribe("discord:join-request"),
  onDiscordStatus: subscribe("discord:status"),
  captureEmbed: (rect, frameName) => ipcRenderer.invoke("embed:capture", rect, frameName),
  onEmbedBlocked: subscribe("embed:blocked"),
  getLinkPreview: (url) => ipcRenderer.invoke("links:preview", url),
  restartToUpdate: () => ipcRenderer.invoke("update:restart"),
});
