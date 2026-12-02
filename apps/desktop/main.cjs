const { app, BrowserWindow, shell } = require("electron");
const path = require("path");
const fs = require("fs");

function createWindow() {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 680,
    title: "Freewrite",
    backgroundColor: "#181818",
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  // In packaged app, web assets are copied to ./web/index.html.
  // In local repo dev, fall back to ../web/dist/index.html.
  const packagedIndex = path.join(__dirname, "web", "index.html");
  const devDistIndex = path.join(__dirname, "..", "web", "dist", "index.html");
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

  // Open external links in default system browser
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

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});
