// What the desktop app (apps/desktop/preload.cjs) exposes as window.freewriteDesktop.
// Absent in the browser build.
import type { PortMappingStatus } from "../../components/dialogs/PortForwardStatus";

/** Certificate details reported by apps/server/src/secureHosting.ts. */
export interface CertificateInfo {
  subject: string;
  issuer: string;
  validFrom: string;
  validTo: string;
  hostnames: string[];
  selfSigned: boolean;
  warnings: string[];
}

export interface DesktopServerStatus {
  running: boolean;
  port: number;
  urls: string[];
  /** Hosting over WSS. */
  secure?: boolean;
  certificate?: CertificateInfo | null;
  /** Hosting with an automatic certificate: the local server is plain, see AutoCertificateStatus. */
  autoCertificate?: boolean;
  error?: string;
}

export interface HostOptions {
  upnp?: boolean;
  secure?: boolean;
  /** With secure: get a certificate from Let's Encrypt instead of using the files. */
  autoCertificate?: boolean;
  certPath?: string;
  keyPath?: string;
}

/** Progress of an automatic certificate (apps/desktop/src/autoCertificate.cjs). */
export interface AutoCertificateStatus {
  state: "off" | "downloading" | "checking" | "requesting" | "ready" | "failed";
  /** Percent, while downloading Caddy. */
  progress: number | null;
  /** wss:// address to share, once ready. */
  url: string | null;
  /** Port on this computer that public port 443 must lead to. */
  localPort: number | null;
  /** Why it failed. */
  message: string | null;
}

export type CertificateCheck = { ok: true; info: CertificateInfo } | { ok: false; error: string };

export interface CertificateErrorEvent {
  hostname: string;
  /** Chromium's reason, e.g. "net::ERR_CERT_AUTHORITY_INVALID". */
  error: string;
}

export interface FreewriteDesktop {
  isDesktop: boolean;
  platform: string;
  startServer?: (port: number, options?: HostOptions) => Promise<DesktopServerStatus>;
  stopServer?: () => Promise<DesktopServerStatus>;
  getServerStatus?: () => Promise<DesktopServerStatus>;
  /** Public ws:// address while hosting, or null when it can't be found. */
  getPublicUrl?: () => Promise<string | null>;
  /** Port forwarding (UPnP) state while hosting; pushed through onPortMapping. */
  getPortMapping?: () => Promise<PortMappingStatus>;
  retryPortMapping?: (options: { upnp: boolean }) => Promise<PortMappingStatus>;
  onPortMapping?: (callback: (status: PortMappingStatus) => void) => () => void;
  getAutoCertificate?: () => Promise<AutoCertificateStatus>;
  onAutoCertificate?: (callback: (status: AutoCertificateStatus) => void) => () => void;
  checkCertificate?: (certPath: string, keyPath: string) => Promise<CertificateCheck>;
  /** Native file picker; null when cancelled. */
  pickFile?: (kind: "cert" | "key") => Promise<string | null>;
  onCertificateError?: (callback: (event: CertificateErrorEvent) => void) => () => void;
  /** Tells the window whether closing it would lose work. */
  setUnsavedChanges?: (dirty: boolean) => void;
  /** Fired when the user closes the window while it has unsaved changes. */
  onCloseRequested?: (callback: () => void) => () => void;
  /** F5 or Ctrl/Cmd+R pressed in the window: close the project (issue #151). */
  onCloseProjectRequested?: (callback: () => void) => () => void;
  /** Lets the window close (or the app quit) after onCloseRequested. */
  confirmClose?: () => void;
  /** Whether this install can update itself (setup.exe, AppImage), or why not. */
  getUpdateSupport?: () => Promise<DesktopUpdateSupport>;
  /** Downloads the installer of a release (by tag); it installs when the app quits. */
  downloadUpdate?: (tag: string) => Promise<{ version: string }>;
  onUpdateProgress?: (callback: (progress: { percent: number; transferred: number; total: number }) => void) => () => void;
  /** Quits (asking about unsaved changes as usual), installs and starts the new version. */
  restartToUpdate?: () => Promise<boolean>;
  /**
   * Which real glass the window can draw behind the page, or null (Linux,
   * Windows 10); whether this run's window has it, and the saved choice.
   */
  getBackdropSupport?: () => Promise<{ glass: "acrylic" | "vibrancy" | null; active?: boolean; saved?: boolean }>;
  /** Saves real glass on ("glass") or off for the next start; true when saved. */
  setBackdrop?: (mode: string) => Promise<boolean>;
  /** Title bar state: applied this run, saved for the next start, maximized now. */
  getWindowChrome?: () => Promise<{ hideTitleBar: boolean; savedHideTitleBar: boolean; maximized: boolean }>;
  /** Saves the title bar setting; it applies on the next start. */
  setHideTitleBar?: (hide: boolean) => Promise<boolean>;
  windowControl?: (action: "minimize" | "toggle-maximize" | "close") => void;
  onWindowState?: (callback: (state: { maximized: boolean; fullScreen: boolean }) => void) => () => void;
  /** Quits and starts Freewrite again. */
  relaunch?: () => Promise<boolean>;
  /**
   * The desktop picture (Windows, Linux), for glass without real blur. `data`
   * is null when the caller already has this path and version.
   */
  getDesktopWallpaper?: (knownPath?: string, knownMtime?: number) => Promise<DesktopWallpaper | null>;
  /** Where the page sits on its display, for lining the desktop picture up. */
  getWindowPlacement?: () => Promise<WindowPlacement | null>;
  onWindowPlacement?: (callback: (placement: WindowPlacement) => void) => () => void;
  /** While hosting: ws:// address on the public IP, for others to join from Discord. */
  getJoinUrl?: () => Promise<string | null>;
  /** Discord Rich Presence (features/discord). */
  getDiscordStatus?: () => Promise<DiscordStatus>;
  /** Shows the activity on Discord (null clears it); enabled false disconnects. */
  setDiscordActivity?: (activity: unknown, enabled: boolean) => Promise<DiscordStatus>;
  /** Answers a friend's "Ask to join": true sends them an invite. */
  respondToDiscordJoin?: (userId: string, accept: boolean) => Promise<boolean>;
  /** A Join secret that arrived before the page listened (Discord started the app). */
  takePendingDiscordJoin?: () => Promise<string | null>;
  onDiscordJoin?: (callback: (secret: string) => void) => () => void;
  onDiscordJoinRequest?: (callback: (user: DiscordUser) => void) => () => void;
  onDiscordStatus?: (callback: (status: DiscordStatus) => void) => () => void;
  /** A page framed by a website section refused to be framed (X-Frame-Options / frame-ancestors). */
  /**
   * A picture (JPEG) of part of the window, to stand in for a paused website
   * (#185). Null while the named frame plays something. `rect` is the part
   * really taken, rounded to whole pixels.
   */
  captureEmbed?: (
    rect: { x: number; y: number; width: number; height: number },
    frameName: string
  ) => Promise<{ data: Uint8Array; rect: { x: number; y: number; width: number; height: number } } | null>;
  onEmbedBlocked?: (callback: (event: { url: string }) => void) => () => void;
  /** Card data for a web page, read by the main process (#107); null when it has none. */
  getLinkPreview?: (url: string) => Promise<LinkPreview | null>;
}

/** What a website's Open Graph / HTML tags say about it (apps/desktop/src/linkPreview.cjs). */
export interface LinkPreview {
  url: string;
  siteName: string;
  title: string;
  description: string;
  /** og:image, or "" */
  image: string;
  /** Show the picture big under the text, not as a thumbnail. */
  largeImage: boolean;
  /** Favicon, or "" */
  icon: string;
  /** theme-color, or "" */
  color: string;
}

export interface DiscordStatus {
  /** The app was built with a Discord application id. */
  configured: boolean;
  enabled: boolean;
  /** Talking to the Discord app right now. */
  connected: boolean;
  user: { id: string; username: string } | null;
}

export interface DiscordUser {
  id: string;
  username: string;
  globalName: string | null;
}

export interface DesktopWallpaper {
  path: string;
  mtimeMs: number;
  data: Uint8Array<ArrayBuffer> | null;
}

export interface WindowPlacement {
  /** Top left corner of the page, relative to its display. */
  x: number;
  y: number;
  displayWidth: number;
  displayHeight: number;
}

export interface DesktopUpdateSupport {
  canInstall: boolean;
  /** "windows" or "appimage" when canInstall. */
  kind?: string;
  /** Why it can't, for the user. */
  reason?: string;
  /** Installer version already downloaded this session, if any. */
  downloaded?: string | null;
}

declare global {
  interface Window {
    freewriteDesktop?: FreewriteDesktop;
  }
}

/** Where the secure hosting guide lives (docs/secure-hosting.md on main). */
export const SECURE_HOSTING_GUIDE_URL =
  "https://github.com/Loupystudio-software/Freewrite/blob/main/docs/secure-hosting.md";
