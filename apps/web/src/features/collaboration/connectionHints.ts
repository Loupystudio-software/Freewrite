// Plain-words explanations for connections that fail because of encryption
// (issue #17): an https page blocking ws://, or a wss:// server whose
// certificate the app refuses. Browsers don't say why a WebSocket closed, so
// the hint is a best guess; the desktop app passes on Chromium's exact reason.
import type { CertificateErrorEvent } from "./desktopBridge";

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** Warning to show before connecting, or null. */
export function insecureFromSecurePage(serverUrl: string, pageProtocol = window.location.protocol): string | null {
  let url: URL;
  try {
    url = new URL(serverUrl);
  } catch {
    return null;
  }
  if (pageProtocol !== "https:" || url.protocol !== "ws:" || LOOPBACK.has(url.hostname)) return null;
  return "This page is loaded over https, so your browser blocks unencrypted ws:// servers. Ask the host for a wss:// address, or use the desktop app.";
}

/** Hint when a wss:// connection closed before ever opening, or null. */
export function secureConnectFailed(serverUrl: string): string | null {
  let url: URL;
  try {
    url = new URL(serverUrl);
  } catch {
    return null;
  }
  if (url.protocol !== "wss:") return null;
  return `Couldn't open a secure connection to ${url.host}. Check that the server is running in secure mode, that you used the name on its certificate, and that the certificate is trusted.`;
}

/** Desktop app: Chromium's certificate error, in plain words. */
export function describeCertificateError({ hostname, error }: CertificateErrorEvent): string {
  const reason = (() => {
    if (/COMMON_NAME_INVALID/.test(error)) return "its certificate is for a different name. Use the address on the certificate";
    if (/AUTHORITY_INVALID/.test(error)) return "its certificate isn't from a trusted authority (it may be self-signed)";
    if (/DATE_INVALID/.test(error)) return "its certificate has expired or isn't valid yet";
    if (/REVOKED/.test(error)) return "its certificate was revoked";
    return `its certificate was refused (${error})`;
  })();
  return `Secure connection to ${hostname} refused: ${reason}.`;
}
