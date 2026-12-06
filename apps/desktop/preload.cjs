const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("freewriteDesktop", {
  isDesktop: true,
  platform: process.platform,
  startServer: (port) => ipcRenderer.invoke("collab:start-server", port),
  stopServer: () => ipcRenderer.invoke("collab:stop-server"),
  getServerStatus: () => ipcRenderer.invoke("collab:server-status"),
  getPublicUrl: () => ipcRenderer.invoke("collab:public-url"),
});
