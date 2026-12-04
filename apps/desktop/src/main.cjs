const { app, BrowserWindow, shell, ipcMain } = require("electron");
const path = require("path");
const fs = require("fs");
const os = require("os");
const { Server } = require("@hocuspocus/server");
const Y = require("yjs");
// Roles, room password, file locks and host-only session settings. Bundled from
// the standalone server's source by esbuild (see the "build" script).
const { createRoomPolicy } = require("../../server/src/roomPolicy.ts");

// Replaced at build time by build.cjs (scripts/version.cjs).
const FREEWRITE_VERSION = typeof __FREEWRITE_VERSION__ === "string" ? __FREEWRITE_VERSION__ : "unknown";

let collabServer = null;
let collabPort = 1234;

function getLocalUrls(port) {
  const urls = [`ws://localhost:${port}`];
  const interfaces = os.networkInterfaces();
  for (const ifaceList of Object.values(interfaces)) {
    if (!ifaceList) continue;
    for (const iface of ifaceList) {
      if (iface.family === "IPv4" && !iface.internal) {
        urls.push(`ws://${iface.address}:${port}`);
      }
    }
  }
  return urls;
}

async function startCollabServer(requestedPort) {
  const port = Number(requestedPort) || 1234;
  if (port < 1 || port > 65535) {
    throw new Error("Port must be between 1 and 65535.");
  }

  if (collabServer) {
    await stopCollabServer();
  }

  const dataDir = path.join(app.getPath("userData"), "collab-data");
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }

  const server = Server.configure({
    port,
    ...createRoomPolicy(Y, { version: FREEWRITE_VERSION }),
    async onLoadDocument(data) {
      const safeName = data.documentName.replace(/[^a-zA-Z0-9_-]/g, "_");
      const filePath = path.join(dataDir, `${safeName}.ydoc`);
      if (fs.existsSync(filePath)) {
        try {
          const buffer = fs.readFileSync(filePath);
          Y.applyUpdate(data.document, new Uint8Array(buffer));
        } catch (err) {
          console.error(`Failed to load ${safeName}:`, err);
        }
      }
      return data.document;
    },
    async onStoreDocument(data) {
      const safeName = data.documentName.replace(/[^a-zA-Z0-9_-]/g, "_");
      const filePath = path.join(dataDir, `${safeName}.ydoc`);
      try {
        const update = Y.encodeStateAsUpdate(data.document);
        fs.writeFileSync(filePath, Buffer.from(update));
      } catch (err) {
        console.error(`Failed to store ${safeName}:`, err);
      }
    },
  });

  await server.listen();
  collabServer = server;
  collabPort = port;
  return {
    running: true,
    port: collabPort,
    urls: getLocalUrls(collabPort),
  };
}

async function stopCollabServer() {
  if (collabServer) {
    try {
      await collabServer.destroy();
    } catch (err) {
      console.error("Error stopping collaboration server:", err);
    }
    collabServer = null;
  }
  return { running: false, port: collabPort, urls: [] };
}

ipcMain.handle("collab:start-server", async (_event, port) => {
  try {
    return await startCollabServer(port);
  } catch (err) {
    return {
      running: false,
      port: Number(port) || 1234,
      urls: [],
      error: err && err.message ? err.message : String(err),
    };
  }
});

ipcMain.handle("collab:stop-server", async () => {
  return await stopCollabServer();
});

ipcMain.handle("collab:server-status", () => {
  return {
    running: Boolean(collabServer),
    port: collabPort,
    urls: collabServer ? getLocalUrls(collabPort) : [],
  };
});

function createWindow() {
  const appRoot = app.getAppPath();
  const iconPng = path.join(appRoot, "assets", "freewrite.png");
  const iconIco = path.join(appRoot, "assets", "freewrite.ico");
  const windowIcon = fs.existsSync(iconPng)
    ? iconPng
    : fs.existsSync(iconIco)
    ? iconIco
    : undefined;

  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 680,
    title: "Freewrite",
    icon: windowIcon,
    backgroundColor: "#181818",
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(appRoot, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  const packagedIndex = path.join(appRoot, "web", "index.html");
  const devDistIndex = path.join(appRoot, "..", "web", "dist", "index.html");
  const targetHtml = fs.existsSync(packagedIndex) ? packagedIndex : devDistIndex;

  if (fs.existsSync(targetHtml)) {
    win.loadFile(targetHtml);
  } else {
    win.loadURL(
      "data:text/html;charset=utf-8," +
        encodeURIComponent(
          "<body style='background:#181818;color:#eee;font-family:sans-serif;padding:40px'><h2>Freewrite Web Build Not Found</h2><p>Run <code>pnpm build</code> first.</p></body>"
        )
    );
  }

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("http://") || url.startsWith("https://")) {
      shell.openExternal(url);
      return { action: "deny" };
    }
    return { action: "allow" };
  });
}

app.whenReady().then(() => {
  createWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on("will-quit", () => {
  stopCollabServer().catch(() => {});
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});
