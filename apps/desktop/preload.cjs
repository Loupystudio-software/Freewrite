const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("freewriteDesktop", {
  isDesktop: true,
  platform: process.platform,
  startServer: (port, options) => ipcRenderer.invoke("collab:start-server", port, options),
  stopServer: () => ipcRenderer.invoke("collab:stop-server"),
  getServerStatus: () => ipcRenderer.invoke("collab:server-status"),
  getPublicUrl: () => ipcRenderer.invoke("collab:public-url"),
  getPortMapping: () => ipcRenderer.invoke("collab:port-mapping-status"),
  retryPortMapping: (options) => ipcRenderer.invoke("collab:retry-port-mapping", options),
  onPortMapping: (callback) => {
    const listener = (_event, status) => callback(status);
    ipcRenderer.on("collab:port-mapping", listener);
    return () => ipcRenderer.removeListener("collab:port-mapping", listener);
  },
});
