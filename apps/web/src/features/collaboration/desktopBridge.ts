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
  error?: string;
}

export interface HostOptions {
  upnp?: boolean;
  secure?: boolean;
  certPath?: string;
  keyPath?: string;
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
  checkCertificate?: (certPath: string, keyPath: string) => Promise<CertificateCheck>;
  /** Native file picker; null when cancelled. */
  pickFile?: (kind: "cert" | "key") => Promise<string | null>;
  onCertificateError?: (callback: (event: CertificateErrorEvent) => void) => () => void;
  /** Tells the window whether closing it would lose work. */
  setUnsavedChanges?: (dirty: boolean) => void;
  /** Fired when the user closes the window while it has unsaved changes. */
  onCloseRequested?: (callback: () => void) => () => void;
  /** Lets the window close (or the app quit) after onCloseRequested. */
  confirmClose?: () => void;
}

declare global {
  interface Window {
    freewriteDesktop?: FreewriteDesktop;
  }
}

/** Where the secure hosting guide lives (docs/secure-hosting.md on main). */
export const SECURE_HOSTING_GUIDE_URL =
  "https://github.com/Loupystudio-software/Freewrite/blob/main/docs/secure-hosting.md";
