const { contextBridge } = require("electron");

contextBridge.exposeInMainWorld("freewriteDesktop", {
  isDesktop: true,
  platform: process.platform,
});
