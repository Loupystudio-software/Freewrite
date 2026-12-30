// Secure (WSS) hosting for a Freewrite server (issue #17).
//
// Shared by the standalone server (apps/server) and the desktop app's built-in
// server (apps/desktop bundles this file with esbuild, like roomPolicy.ts).
//
// - loadCertificate() reads a PEM certificate and key and checks them before the
//   server starts, so problems are reported in plain words instead of as a TLS
//   handshake that silently fails on the collaborator's side.
// - listenSecure() serves a configured Hocuspocus instance over HTTPS/WSS.
//   Hocuspocus 2 only listens over plain HTTP itself, so this does what its own
//   listen() does (request + upgrade handling, hooks) on an https server.

import crypto from "crypto";
import fs from "fs";
import https from "https";
import tls from "tls";
import type { IncomingMessage, Server as HttpServer, ServerResponse } from "http";
import type { Duplex } from "stream";
import { WebSocketServer, type WebSocket } from "ws";

export interface CertificateInfo {
  subject: string;
  issuer: string;
  validFrom: string;
  validTo: string;
  /** DNS names and IP addresses the certificate is valid for. */
  hostnames: string[];
  selfSigned: boolean;
  /** Problems that don't stop hosting but will likely stop collaborators. */
  warnings: string[];
}

export interface LoadedCertificate {
  cert: string;
  key: string;
  info: CertificateInfo;
}

/** A certificate problem, worded for the person hosting. */
export class CertificateError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CertificateError";
  }
}

const DAY_MS = 24 * 60 * 60 * 1000;

function readPem(file: string, what: string): string {
  if (!file || !file.trim()) throw new CertificateError(`Choose a ${what} file.`);
  let text: string;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === "ENOENT") throw new CertificateError(`The ${what} file was not found: ${file}`);
    if (code === "EACCES" || code === "EPERM") {
      throw new CertificateError(`Freewrite is not allowed to read the ${what} file: ${file}`);
    }
    throw new CertificateError(`Could not read the ${what} file: ${(err as Error).message}`);
  }
  if (!text.includes("-----BEGIN")) {
    throw new CertificateError(`The ${what} file is not in PEM format (it should start with "-----BEGIN").`);
  }
  return text;
}

function parseHostnames(altNames: string | undefined): string[] {
  if (!altNames) return [];
  return altNames
    .split(/,\s*/)
    .map((entry) => {
      const m = /^(DNS|IP Address):(.+)$/.exec(entry.trim());
      return m ? m[2].trim() : null;
    })
    .filter((v): v is string => Boolean(v));
}

/**
 * Reads and checks a certificate (PEM, may include the chain) and its private
 * key. Throws CertificateError when hosting can't work with them.
 */
export function loadCertificate(certPath: string, keyPath: string, now = new Date()): LoadedCertificate {
  const cert = readPem(certPath, "certificate");
  const key = readPem(keyPath, "private key");

  let x509: crypto.X509Certificate;
  try {
    x509 = new crypto.X509Certificate(cert);
  } catch {
    throw new CertificateError(
      /PRIVATE KEY/.test(cert)
        ? "The certificate file holds a private key. Pick the certificate (often fullchain.pem or cert.pem) instead."
        : "The certificate file could not be read as a certificate."
    );
  }

  let privateKey: crypto.KeyObject;
  try {
    privateKey = crypto.createPrivateKey(key);
  } catch (err) {
    const msg = (err as Error).message || "";
    if (/passphrase|encrypted/i.test(msg) || /ENCRYPTED/.test(key)) {
      throw new CertificateError("The private key is protected by a passphrase. Export it without one.");
    }
    throw new CertificateError(
      /CERTIFICATE/.test(key) && !/PRIVATE KEY/.test(key)
        ? "The key file holds a certificate. Pick the private key (often privkey.pem or key.pem) instead."
        : "The private key file could not be read as a private key."
    );
  }

  if (!x509.checkPrivateKey(privateKey)) {
    throw new CertificateError("The private key does not belong to this certificate.");
  }

  const validFrom = new Date(x509.validFrom);
  const validTo = new Date(x509.validTo);
  if (now < validFrom) {
    throw new CertificateError(`The certificate is not valid yet (from ${validFrom.toUTCString()}).`);
  }
  if (now > validTo) {
    throw new CertificateError(`The certificate expired on ${validTo.toUTCString()}. Renew it and try again.`);
  }

  // Catches anything else Node's TLS stack would refuse.
  try {
    tls.createSecureContext({ cert, key });
  } catch (err) {
    throw new CertificateError(`The certificate can't be used: ${(err as Error).message}`);
  }

  const hostnames = parseHostnames(x509.subjectAltName);
  const selfSigned = x509.checkIssued(x509) && x509.verify(x509.publicKey);
  const warnings: string[] = [];
  if (selfSigned) {
    warnings.push(
      "This certificate is self-signed: browsers and the desktop app will refuse it unless each collaborator trusts it by hand."
    );
  }
  const daysLeft = Math.floor((validTo.getTime() - now.getTime()) / DAY_MS);
  if (daysLeft < 14) {
    warnings.push(`The certificate expires in ${daysLeft} day${daysLeft === 1 ? "" : "s"}.`);
  }
  if (hostnames.length === 0) {
    warnings.push("The certificate lists no host names, so collaborators' apps will refuse it.");
  }

  return {
    cert,
    key,
    info: {
      subject: x509.subject.replace(/\n/g, ", "),
      issuer: x509.issuer.replace(/\n/g, ", "),
      validFrom: validFrom.toISOString(),
      validTo: validTo.toISOString(),
      hostnames,
      selfSigned,
      warnings,
    },
  };
}

/** What to tell the user when a port can't be used, instead of a raw error. */
function listenError(err: NodeJS.ErrnoException, port: number): Error {
  if (err.code === "EADDRINUSE") return new Error(`Port ${port} is already in use.`);
  if (err.code === "EACCES") return new Error(`This computer doesn't allow using port ${port}. Try one above 1024.`);
  return err;
}

/**
 * Starts a configured Hocuspocus instance over plain WS. Its own listen()
 * doesn't handle a port that can't be opened: the error crashes the process.
 */
export function listenPlain(
  instance: { listen(): Promise<unknown>; server?: { httpServer: Pick<HttpServer, "once" | "off"> } },
  port: number
): Promise<void> {
  return new Promise((resolve, reject) => {
    const listening = instance.listen();
    const httpServer = instance.server?.httpServer;
    const onError = (err: NodeJS.ErrnoException) => {
      instance.server = undefined;
      reject(listenError(err, port));
    };
    httpServer?.once("error", onError);
    listening.then(() => {
      httpServer?.off("error", onError);
      resolve();
    }, reject);
  });
}

/** The part of a Hocuspocus instance that listenSecure needs. */
interface HocuspocusLike {
  hooks(name: string, payload: unknown): Promise<unknown>;
  handleConnection(socket: WebSocket, request: IncomingMessage): unknown;
  // Hocuspocus's destroy() closes whatever is set here.
  server?: unknown;
  debugger?: { log(...args: unknown[]): void };
}

/**
 * Serves a configured Hocuspocus instance over HTTPS/WSS on the given port.
 * Stop it with the instance's own destroy(), as with listen().
 */
export function listenSecure(
  instance: HocuspocusLike,
  options: { port: number; cert: string; key: string; host?: string }
): Promise<https.Server> {
  const webSocketServer = new WebSocketServer({ noServer: true });
  webSocketServer.on("connection", (socket: WebSocket, request: IncomingMessage) => {
    // Without a listener, a socket error would crash the process.
    socket.on("error", (error) => instance.debugger?.log(error));
    instance.handleConnection(socket, request);
  });

  const httpsServer = https.createServer(
    { cert: options.cert, key: options.key, minVersion: "TLSv1.2" },
    async (request: IncomingMessage, response: ServerResponse) => {
      try {
        await instance.hooks("onRequest", { request, response, instance });
        response.writeHead(200, { "Content-Type": "text/plain" });
        response.end("OK");
      } catch (error) {
        // A hook rejecting with nothing has answered the request itself.
        if (error) {
          console.error(error);
          if (!response.headersSent) response.writeHead(500);
          response.end();
        }
      }
    }
  );

  httpsServer.on("upgrade", async (request: IncomingMessage, socket: Duplex, head: Buffer) => {
    try {
      await instance.hooks("onUpgrade", { request, socket, head, instance });
      webSocketServer.handleUpgrade(request, socket, head, (ws) => {
        webSocketServer.emit("connection", ws, request);
      });
    } catch (error) {
      if (error) console.error(error);
      socket.destroy();
    }
  });
  // Failed handshakes (wrong name, untrusted certificate) are the client's to report.
  httpsServer.on("tlsClientError", () => {});

  instance.server = { httpServer: httpsServer, webSocketServer };

  return new Promise((resolve, reject) => {
    const onError = (err: NodeJS.ErrnoException) => {
      instance.server = undefined;
      reject(listenError(err, options.port));
    };
    httpsServer.once("error", onError);
    httpsServer.listen({ port: options.port, host: options.host }, async () => {
      httpsServer.off("error", onError);
      try {
        await instance.hooks("onListen", { instance, configuration: {}, port: options.port });
        resolve(httpsServer);
      } catch (err) {
        reject(err);
      }
    });
  });
}
