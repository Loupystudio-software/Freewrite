const { app, BrowserWindow, shell, ipcMain, dialog, session, screen, net } = require("electron");
const path = require("path");
const fs = require("fs");
const os = require("os");
const https = require("https");
const http = require("http");
const crypto = require("crypto");
const { Server } = require("@hocuspocus/server");
const Y = require("yjs");
// Roles, room password, file locks and host-only session settings. Bundled from
// the standalone server's source by esbuild (see the "build" script).
const { createRoomPolicy } = require("../../server/src/roomPolicy.ts");
const { createPortMapper } = require("./portMapper.cjs");
// Encrypted hosting without certificate files: Caddy + Let's Encrypt.
const { createAutoCertificate } = require("./autoCertificate.cjs");
// One-click update of installed builds (setup.exe, AppImage).
const { registerUpdater } = require("./updater.cjs");
const { registerDiscordPresence } = require("./discordPresence.cjs");
// Desktop picture for the glass setting where real glass isn't available.
const { readDesktopWallpaper } = require("./desktopWallpaper.cjs");
// Pictures that stand in for idle embedded websites (issue #185).
const { captureEmbed } = require("./embedCapture.cjs");
// Website link cards in Markdown (issue #107).
const { fetchLinkPreview, createLinkPreviewCache } = require("./linkPreview.cjs");
// Secure (WSS) hosting: certificate checks and an https listener (issue #17).
const { loadRoom, storeRoom } = require("../../server/src/roomFiles.ts");
const { loadCertificate, listenPlain, listenSecure, CertificateError } = require("../../server/src/secureHosting.ts");

// Replaced at build time by build.cjs (scripts/version.cjs).
const FREEWRITE_VERSION = typeof __FREEWRITE_VERSION__ === "string" ? __FREEWRITE_VERSION__ : "unknown";

let collabServer = null;
let collabPort = 1234;
// Answered at PROBE_PATH so the port mapper can tell its own server apart from
// anything else that happens to answer on the public address.
let probeToken = null;
const PROBE_PATH = "/.well-known/freewrite-probe";
// While hosting securely: { info, fingerprint } of the certificate in use.
let collabTls = null;
// Hosting with an automatic certificate (autoCertificate.cjs).
let collabAuto = false;

function getLocalUrls(port) {
  if (collabTls) return secureUrls(port);
  return [`ws://localhost:${port}`, ...localIPv4Addresses().map((ip) => `ws://${ip}:${port}`)];
}

// Collaborators must use a name the certificate lists, so only those are
// shared, plus localhost for this computer (trusted below, see trustOwnCertificate).
function secureUrls(port) {
  const names = collabTls.info.hostnames.filter((h) => !h.startsWith("*") && h !== "localhost");
  return [`wss://localhost:${port}`, ...names.map((h) => `wss://${h.includes(":") ? `[${h}]` : h}:${port}`)];
}

/** Electron's certificate fingerprint format: "sha256/" + base64 of the DER's SHA-256. */
function electronFingerprint(pem) {
  const der = new crypto.X509Certificate(pem).raw;
  return "sha256/" + crypto.createHash("sha256").update(der).digest("base64");
}

// The host's own app connects to wss://localhost, which a real certificate
// doesn't name. Trust exactly the certificate being hosted, on loopback only;
// everything else goes through Chromium's normal checks. Failed checks are
// passed to the page so it can say why a secure connection was refused.
function setupCertificateVerification() {
  session.defaultSession.setCertificateVerifyProc((request, callback) => {
    const loopback = ["localhost", "127.0.0.1", "[::1]", "::1"].includes(request.hostname);
    if (loopback && collabTls && request.certificate && request.certificate.fingerprint === collabTls.fingerprint) {
      callback(0);
      return;
    }
    if (request.errorCode !== 0) {
      for (const win of BrowserWindow.getAllWindows()) {
        if (!win.isDestroyed()) {
          win.webContents.send("collab:certificate-error", {
            hostname: request.hostname,
            error: request.verificationResult,
          });
        }
      }
    }
    callback(-3);
  });
}

// Public IP lookup for the Host menu. Uses ipify (https://www.ipify.org): open
// source, no account or key, and states that it keeps no visitor logs. It only
// runs while this app is hosting, never at startup, and any failure (offline,
// blocked, timeout, odd answer) just means no public address is shown.
const PUBLIC_IP_ENDPOINT = "https://api.ipify.org";
const PUBLIC_IP_TIMEOUT_MS = 4000;
const PUBLIC_IP_CACHE_MS = 10 * 60 * 1000;
let publicIpCache = { ip: null, at: 0 };
let publicIpPending = null;

function isPublicIPv4(ip) {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  if (m.slice(1).some((n) => Number(n) > 255)) return false;
  if (a === 0 || a === 10 || a === 127 || a >= 224) return false;
  if (a === 169 && b === 254) return false;
  if (a === 172 && b >= 16 && b <= 31) return false;
  if (a === 192 && b === 168) return false;
  if (a === 100 && b >= 64 && b <= 127) return false; // carrier-grade NAT
  return true;
}

function fetchPublicIp() {
  return new Promise((resolve) => {
    const req = https.get(
      PUBLIC_IP_ENDPOINT,
      { family: 4, timeout: PUBLIC_IP_TIMEOUT_MS, headers: { "User-Agent": "Freewrite" } },
      (res) => {
        if (res.statusCode !== 200) {
          res.resume();
          resolve(null);
          return;
        }
        let body = "";
        res.setEncoding("utf8");
        res.on("data", (chunk) => {
          body += chunk;
          if (body.length > 64) req.destroy();
        });
        res.on("end", () => {
          const ip = body.trim();
          resolve(isPublicIPv4(ip) ? ip : null);
        });
        res.on("error", () => resolve(null));
      }
    );
    req.on("timeout", () => req.destroy());
    req.on("error", () => resolve(null));
  });
}

async function getPublicIp() {
  if (publicIpCache.ip && Date.now() - publicIpCache.at < PUBLIC_IP_CACHE_MS) {
    return publicIpCache.ip;
  }
  if (!publicIpPending) {
    publicIpPending = fetchPublicIp()
      .catch(() => null)
      .then((ip) => {
        publicIpCache = { ip, at: ip ? Date.now() : 0 };
        publicIpPending = null;
        return ip;
      });
  }
  return publicIpPending;
}

function localIPv4Addresses() {
  const out = [];
  for (const ifaceList of Object.values(os.networkInterfaces())) {
    for (const iface of ifaceList || []) {
      if (iface.family === "IPv4" && !iface.internal) out.push(iface.address);
    }
  }
  return out;
}

// True when http://ip:port reaches this app's server (through the router's
// public side, which needs the router to support hairpinning).
function probeServer(ip, port) {
  const token = probeToken;
  if (!token) return Promise.resolve(false);
  return new Promise((resolve) => {
    // The token, not the certificate, proves it's this server, and the public
    // IP is rarely a name the certificate lists.
    const client = collabTls ? https : http;
    const req = client.get(
      {
        host: ip,
        port,
        path: PROBE_PATH,
        timeout: 2500,
        headers: { "User-Agent": "Freewrite" },
        ...(collabTls ? { rejectUnauthorized: false } : {}),
      },
      (res) => {
        let body = "";
        res.setEncoding("utf8");
        res.on("data", (chunk) => {
          body += chunk;
          if (body.length > 256) req.destroy();
        });
        res.on("end", () => resolve(res.statusCode === 200 && body.trim() === token));
        res.on("error", () => resolve(false));
      }
    );
    req.on("timeout", () => req.destroy());
    req.on("error", () => resolve(false));
  });
}

const portMapper = createPortMapper({
  getPublicIp: () => getPublicIp(),
  probe: probeServer,
  localAddresses: localIPv4Addresses,
  onChange: (status) => {
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) win.webContents.send("collab:port-mapping", status);
    }
  },
});

function answerProbe(request, response) {
  const ok = request.url === PROBE_PATH && probeToken;
  response.writeHead(ok ? 200 : 404, { "Content-Type": "text/plain", "Cache-Control": "no-store" });
  response.end(ok ? probeToken : "");
}

const autoCertificate = createAutoCertificate({
  dataDir: path.join(app.getPath("userData"), "caddy"),
  fetchImpl: (input, init) => net.fetch(input, init),
  getPublicIp: () => getPublicIp(),
  localAddresses: localIPv4Addresses,
  portMapper,
  answerProbe,
  onChange: (status) => {
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) win.webContents.send("collab:auto-certificate", status);
    }
  },
});

/** Checks from outside: the host port, or port 443 for an automatic certificate. */
function openToInternet(upnp) {
  if (collabAuto) autoCertificate.start({ upstreamPort: collabPort, upnp });
  else portMapper.start(collabPort, { enabled: upnp });
}

async function getPublicUrl(port) {
  // Shown with the certificate's own status once it is ready.
  if (collabAuto) return null;
  const mapped = portMapper.status();
  const ip = (await getPublicIp()) || (mapped.port === port ? mapped.externalIp : null);
  if (!ip) return null;
  // Secure: a bare IP only works if the certificate names it, and then the
  // address list already shows it.
  if (collabTls) return null;
  // Already reachable directly (no NAT): the LAN list shows it.
  if (getLocalUrls(port).includes(`ws://${ip}:${port}`)) return null;
  return `ws://${ip}:${port}`;
}

async function startCollabServer(requestedPort, options = {}) {
  const port = Number(requestedPort) || 1234;
  if (port < 1 || port > 65535) {
    throw new Error("Port must be between 1 and 65535.");
  }

  if (collabServer) {
    await stopCollabServer();
  }

  // Check the certificate before anything else, so its problems come first.
  let tls = null;
  const auto = Boolean(options.secure && options.autoCertificate);
  if (options.secure && !auto) {
    try {
      tls = loadCertificate(String(options.certPath || ""), String(options.keyPath || ""));
    } catch (err) {
      throw new Error(err instanceof CertificateError ? `Certificate problem: ${err.message}` : err.message);
    }
  }

  const dataDir = path.join(app.getPath("userData"), "collab-data");
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }

  const policy = createRoomPolicy(Y, { version: FREEWRITE_VERSION });
  const server = Server.configure({
    port,
    ...policy,
    async onRequest(data) {
      const { request, response } = data;
      if (request.url === PROBE_PATH && probeToken) {
        response.writeHead(200, { "Content-Type": "text/plain", "Cache-Control": "no-store" });
        response.end(probeToken);
        // Rejecting with nothing stops Hocuspocus's default "OK" answer.
        throw null;
      }
      // The room list (issue #142).
      await policy.onRequest(data);
    },
    async onLoadDocument(data) {
      loadRoom(Y, dataDir, data.documentName, data.document);
      return data.document;
    },
    async onStoreDocument(data) {
      storeRoom(Y, dataDir, data.documentName, data.document);
    },
  });

  probeToken = crypto.randomBytes(16).toString("hex");
  // A port that can't be opened comes back as the error the dialog shows.
  if (tls) {
    await listenSecure(server, { port, cert: tls.cert, key: tls.key });
    collabTls = { info: tls.info, fingerprint: electronFingerprint(tls.cert) };
  } else {
    await listenPlain(server, port);
    collabTls = null;
  }
  collabServer = server;
  collabPort = port;
  collabAuto = auto;
  // Runs in the background; progress arrives as "collab:port-mapping" and
  // "collab:auto-certificate" events.
  openToInternet(Boolean(options.upnp));
  return serverStatus();
}

function serverStatus() {
  return {
    running: Boolean(collabServer),
    port: collabPort,
    urls: collabServer ? getLocalUrls(collabPort) : [],
    secure: Boolean(collabServer && collabTls),
    autoCertificate: Boolean(collabServer && collabAuto),
    certificate: collabServer && collabTls ? collabTls.info : null,
  };
}

async function stopCollabServer() {
  await autoCertificate.stop().catch((err) => console.warn("[caddy]", err));
  await portMapper.stop().catch(() => {});
  probeToken = null;
  if (collabServer) {
    try {
      await collabServer.destroy();
    } catch (err) {
      console.error("Error stopping collaboration server:", err);
    }
    collabServer = null;
  }
  collabTls = null;
  collabAuto = false;
  return serverStatus();
}

ipcMain.handle("collab:start-server", async (_event, port, options) => {
  try {
    return await startCollabServer(port, options && typeof options === "object" ? options : {});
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

ipcMain.handle("collab:public-url", async () => {
  if (!collabServer) return null;
  try {
    return await getPublicUrl(collabPort);
  } catch {
    return null;
  }
});

// Address people outside this network can join, for Discord's Join button:
// the public one, or this computer's own when it is reachable directly.
ipcMain.handle("collab:join-url", async () => {
  if (!collabServer || collabTls) return null;
  if (collabAuto) return autoCertificate.status().url;
  try {
    const mapped = portMapper.status();
    const ip = (await getPublicIp()) || (mapped.port === collabPort ? mapped.externalIp : null);
    return ip ? `ws://${ip}:${collabPort}` : null;
  } catch {
    return null;
  }
});

ipcMain.handle("collab:port-mapping-status", () => portMapper.status());

// Re-runs the check, e.g. after the host turns UPnP on or fixes the router.
ipcMain.handle("collab:retry-port-mapping", (_event, options) => {
  if (!collabServer) return portMapper.status();
  openToInternet(Boolean(options && options.upnp));
  return portMapper.status();
});

ipcMain.handle("collab:auto-certificate-status", () => autoCertificate.status());

ipcMain.handle("collab:server-status", () => serverStatus());

// Settings: check a certificate and key before hosting with them.
ipcMain.handle("collab:check-certificate", (_event, certPath, keyPath) => {
  try {
    return { ok: true, info: loadCertificate(String(certPath || ""), String(keyPath || "")).info };
  } catch (err) {
    return { ok: false, error: err && err.message ? err.message : String(err) };
  }
});

ipcMain.handle("collab:pick-file", async (event, kind) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  const result = await dialog.showOpenDialog(win, {
    title: kind === "key" ? "Choose the private key" : "Choose the certificate",
    properties: ["openFile"],
    filters: [
      { name: kind === "key" ? "Private key (PEM)" : "Certificate (PEM)", extensions: ["pem", "crt", "cer", "key"] },
      { name: "All files", extensions: ["*"] },
    ],
  });
  return result.canceled || result.filePaths.length === 0 ? null : result.filePaths[0];
});

// Window preferences the main process needs before the window exists: the
// system title bar and real glass can only be set up when the window is created.
const WINDOW_PREFS_FILE = () => path.join(app.getPath("userData"), "window-prefs.json");

function readWindowPrefs() {
  try {
    const prefs = JSON.parse(fs.readFileSync(WINDOW_PREFS_FILE(), "utf8"));
    return { hideTitleBar: prefs.hideTitleBar === true, glass: prefs.glass === true };
  } catch {
    return { hideTitleBar: false, glass: false };
  }
}

function writeWindowPrefs(prefs) {
  try {
    fs.mkdirSync(path.dirname(WINDOW_PREFS_FILE()), { recursive: true });
    fs.writeFileSync(WINDOW_PREFS_FILE(), JSON.stringify(prefs, null, 2));
    return true;
  } catch {
    return false;
  }
}

/** Title bar and glass of the windows created this run (changes need a restart). */
const windowChrome = { hideTitleBar: false, glass: false };

function createWindow() {
  const appRoot = app.getAppPath();
  const iconPng = path.join(appRoot, "assets", "freewrite.png");
  const iconIco = path.join(appRoot, "assets", "freewrite.ico");
  const windowIcon = fs.existsSync(iconPng)
    ? iconPng
    : fs.existsSync(iconIco)
    ? iconIco
    : undefined;

  const prefs = readWindowPrefs();
  windowChrome.hideTitleBar = prefs.hideTitleBar;
  // Hidden title bar: no system frame. Windows and Linux get minimize /
  // maximize / close buttons in the page's top bar; macOS keeps its traffic
  // lights, drawn over the top bar's left end.
  const chrome = !windowChrome.hideTitleBar
    ? {}
    : process.platform === "darwin"
    ? { titleBarStyle: "hidden", trafficLightPosition: { x: 12, y: 12 } }
    : { frame: false };

  // Real glass is set up here, never on a window that already exists: a window
  // turned see-through after creation keeps compositing onto its old surface,
  // so old frames pile up (Windows 11 ghosting, #117).
  const glassKind = prefs.glass ? nativeGlassKind() : null;
  windowChrome.glass = glassKind !== null;
  const glass =
    glassKind === "acrylic"
      ? { backgroundMaterial: "acrylic", backgroundColor: "#00000000" }
      : glassKind === "vibrancy"
      ? { vibrancy: "under-window", visualEffectState: "followWindow", backgroundColor: "#00000000" }
      : {};

  const win = new BrowserWindow({
    ...chrome,
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 680,
    title: "Freewrite",
    icon: windowIcon,
    backgroundColor: DEFAULT_WINDOW_COLOR,
    ...glass,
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

  guardUnsavedChanges(win);
  trackPlacement(win);
  // F5 and Ctrl/Cmd+R close the project and go back to the welcome screen
  // (issue #151) instead of reloading the page, which would drop it without
  // asking. The default menu's Ctrl/Cmd+Shift+R still reloads.
  win.webContents.on("before-input-event", (event, input) => {
    if (input.type !== "keyDown" || input.shift || input.alt) return;
    const mod = input.control || input.meta;
    const f5 = input.key === "F5" && !mod;
    const r = mod && input.key.toLowerCase() === "r";
    if (!f5 && !r) return;
    event.preventDefault();
    if (!input.isAutoRepeat) win.webContents.send("app:close-project");
  });
  const sendState = () => {
    if (win.isDestroyed()) return;
    win.webContents.send("window:state", { maximized: win.isMaximized(), fullScreen: win.isFullScreen() });
  };
  for (const name of ["maximize", "unmaximize", "enter-full-screen", "leave-full-screen"]) win.on(name, sendState);
  // Windows 11 can drop acrylic when the window leaves fullscreen (#117). The
  // window is already see-through, so setting the same material again is safe.
  if (glassKind === "acrylic") {
    win.on("leave-full-screen", () => {
      if (!win.isDestroyed()) win.setBackgroundMaterial("acrylic");
    });
  }

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("http://") || url.startsWith("https://")) {
      shell.openExternal(url);
      return { action: "deny" };
    }
    return { action: "allow" };
  });
}

// Unsaved changes: the page reports its dirty state; while it has unsaved work,
// closing the window asks the page instead (Save / Quit without saving / Cancel).
// The page answers with app:confirm-close once the window may really close.
const unsavedWindows = new WeakSet();
const closeAllowed = new WeakSet();
// Windows whose pending close came from quitting the app, not just closing it.
const quitPending = new WeakSet();

function needsCloseConfirmation(win) {
  return !win.isDestroyed() && unsavedWindows.has(win) && !closeAllowed.has(win);
}

function askToClose(win, forQuit) {
  if (forQuit) quitPending.add(win);
  else quitPending.delete(win);
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
  win.webContents.send("app:close-requested");
}

// Window backdrop (glass setting). Windows 11 22H2+ draws acrylic behind the
// page, macOS draws vibrancy; elsewhere the page fakes the look on its own.
// Glass is chosen when the window is created (see createWindow), so turning
// it on or off applies after a restart. While a glass window shows another
// backdrop, the page simply paints over the glass.
const DEFAULT_WINDOW_COLOR = "#181818";

function nativeGlassKind() {
  if (process.platform === "darwin") return "vibrancy";
  if (process.platform === "win32") {
    const build = Number(require("os").release().split(".")[2] || 0);
    if (build >= 22621) return "acrylic";
  }
  return null;
}

ipcMain.handle("window:backdrop-support", () => ({
  glass: nativeGlassKind(),
  active: windowChrome.glass,
  saved: readWindowPrefs().glass,
}));

// Saves whether the next window gets real glass. Returns true when saved.
ipcMain.handle("window:set-backdrop", (_event, mode) => {
  const prefs = readWindowPrefs();
  prefs.glass = mode === "glass" && nativeGlassKind() !== null;
  return writeWindowPrefs(prefs);
});

ipcMain.handle("window:chrome", (event) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  return {
    hideTitleBar: windowChrome.hideTitleBar,
    savedHideTitleBar: readWindowPrefs().hideTitleBar,
    maximized: !!win && !win.isDestroyed() && win.isMaximized(),
  };
});

ipcMain.handle("window:set-hide-title-bar", (_event, hide) => {
  const prefs = readWindowPrefs();
  prefs.hideTitleBar = hide === true;
  return writeWindowPrefs(prefs);
});

ipcMain.on("window:control", (event, action) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win || win.isDestroyed()) return;
  if (action === "minimize") win.minimize();
  else if (action === "toggle-maximize") {
    if (win.isFullScreen()) win.setFullScreen(false);
    else if (win.isMaximized()) win.unmaximize();
    else win.maximize();
  } else if (action === "close") win.close(); // asks about unsaved changes as usual
});

// Restart to apply the title bar setting. The page only asks once nothing is unsaved.
ipcMain.handle("app:relaunch", () => {
  app.relaunch();
  app.quit();
  return true;
});

// Glass without real blur shows the desktop picture, lined up with the screen
// so the window looks see-through. The page asks for the picture (again on
// focus, cheap when unchanged) and gets where its content sits on the display.
ipcMain.handle("window:desktop-wallpaper", (_event, knownPath, knownMtime) =>
  readDesktopWallpaper(knownPath, knownMtime)
);

// Link cards (#107): pages can't read other sites (CORS), so the main process
// reads the page's head and hands back its title, description and pictures.
// The browser's own user agent (without the Electron and app tokens) gets the
// same tags a visitor's browser would.
const linkPreview = createLinkPreviewCache((url) =>
  fetchLinkPreview(url, {
    fetchImpl: (input, init) => net.fetch(input, init),
    userAgent: session.defaultSession.getUserAgent().replace(/\s+(Electron|freewrite|@freewrite\/desktop)\/\S+/gi, ""),
    language: `${app.getLocale()},en;q=0.8`,
  })
);
ipcMain.handle("links:preview", (_event, url) => (typeof url === "string" && url.length <= 2048 ? linkPreview(url) : null));

function contentPlacement(win) {
  const content = win.getContentBounds();
  const display = screen.getDisplayMatching(content).bounds;
  return {
    x: content.x - display.x,
    y: content.y - display.y,
    displayWidth: display.width,
    displayHeight: display.height,
  };
}

ipcMain.handle("window:placement", (event) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  return win && !win.isDestroyed() ? contentPlacement(win) : null;
});

function trackPlacement(win) {
  const send = () => {
    if (!win.isDestroyed()) win.webContents.send("window:placement", contentPlacement(win));
  };
  for (const name of ["move", "resize", "maximize", "unmaximize", "enter-full-screen", "leave-full-screen"]) {
    win.on(name, send);
  }
}

ipcMain.on("app:unsaved-changes", (event, dirty) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win) return;
  if (dirty) unsavedWindows.add(win);
  else unsavedWindows.delete(win);
});

ipcMain.on("app:confirm-close", (event) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win || win.isDestroyed()) return;
  closeAllowed.add(win);
  if (quitPending.has(win)) app.quit();
  else win.close();
});

function guardUnsavedChanges(win) {
  win.on("close", (event) => {
    if (!needsCloseConfirmation(win)) return;
    event.preventDefault();
    askToClose(win, false);
  });
  // A crashed page can't answer, so don't hold the window for it.
  // (A reloaded page reports its own state again when it starts.)
  win.webContents.on("render-process-gone", () => unsavedWindows.delete(win));
  // The page's beforeunload guard would otherwise cancel the close silently.
  win.webContents.on("will-prevent-unload", (event) => {
    if (closeAllowed.has(win)) event.preventDefault();
  });
}

registerUpdater({ getWindow: (event) => BrowserWindow.fromWebContents(event.sender) });
registerDiscordPresence();

// YouTube refuses to play an embed whose request carries no Referer (player
// error 153). Pages loaded from file:// send none, so name the app the way
// YouTube asks native apps to: https://<application id>. Only fills a missing
// header; requests from YouTube's own pages keep theirs.
const EMBED_REFERER = "https://com.loupystudio.freewrite/";
function setupEmbedReferer() {
  const filter = {
    urls: [
      "*://*.youtube.com/*",
      "*://*.youtube-nocookie.com/*",
      "*://youtube.com/*",
      "*://youtube-nocookie.com/*",
      "*://*.ytimg.com/*",
      "*://*.googlevideo.com/*",
    ],
  };
  session.defaultSession.webRequest.onBeforeSendHeaders(filter, (details, callback) => {
    const headers = details.requestHeaders;
    if (!Object.keys(headers).some((k) => k.toLowerCase() === "referer")) headers.Referer = EMBED_REFERER;
    callback({ requestHeaders: headers });
  });
}

// Website sections (#109) frame other sites. A site that refuses frames
// (X-Frame-Options, or CSP frame-ancestors) only leaves a blank frame, and the
// page can't read those headers, so report them: the section then shows a link
// card. Redirects are followed back to the URL the frame asked for.
const frameRedirects = new Map();

function refusesFraming(headers) {
  const get = (name) => {
    const key = Object.keys(headers || {}).find((k) => k.toLowerCase() === name);
    return key ? [].concat(headers[key]).join(",") : "";
  };
  const xfo = get("x-frame-options").toLowerCase();
  if (/\b(deny|sameorigin)\b/.test(xfo)) return true;
  const csp = get("content-security-policy");
  const ancestors = /(?:^|[;,])\s*frame-ancestors\s+([^;,]*)/i.exec(csp);
  if (!ancestors) return false;
  const sources = ancestors[1].trim().split(/\s+/);
  // Our page is file:// (or the dev server): only a bare * lets it in.
  return !sources.includes("*");
}

// Idle websites are paused behind a picture of themselves (#185).
ipcMain.handle("embed:capture", (event, rect, frameName) => captureEmbed(event.sender, rect, frameName));

function setupEmbedWatch() {
  const filter = { urls: ["http://*/*", "https://*/*"] };
  session.defaultSession.webRequest.onBeforeRedirect(filter, (details) => {
    if (details.resourceType !== "subFrame") return;
    const origin = frameRedirects.get(details.url) || details.url;
    frameRedirects.set(details.redirectURL, origin);
    if (frameRedirects.size > 200) frameRedirects.delete(frameRedirects.keys().next().value);
  });
  session.defaultSession.webRequest.onHeadersReceived(filter, (details, callback) => {
    callback({});
    if (details.resourceType !== "subFrame" || !refusesFraming(details.responseHeaders)) return;
    const url = frameRedirects.get(details.url) || details.url;
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) win.webContents.send("embed:blocked", { url });
    }
  });
}

app.whenReady().then(() => {
  setupCertificateVerification();
  setupEmbedReferer();
  setupEmbedWatch();
  createWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

// Remove the router forward before quitting, so the router is left as it was.
// Capped, so an unresponsive router can't hold the app open.
let quitting = false;
app.on("before-quit", (event) => {
  // Ask about unsaved changes first, so cancelling leaves a hosted session running.
  const unsaved = BrowserWindow.getAllWindows().find(needsCloseConfirmation);
  if (unsaved) {
    event.preventDefault();
    askToClose(unsaved, true);
    return;
  }
  if (quitting || (!collabServer && !portMapper.hasMapping())) return;
  event.preventDefault();
  quitting = true;
  Promise.race([stopCollabServer(), new Promise((r) => setTimeout(r, 4000))])
    .catch(() => {})
    .finally(() => app.quit());
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});
