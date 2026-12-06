import { Server } from "@hocuspocus/server";
import * as Y from "yjs";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { createRoomPolicy } from "./roomPolicy.js";
import { CertificateError, listenSecure, loadCertificate } from "./secureHosting.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_DIR = path.join(__dirname, "../data");

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const PORT = process.env.PORT ? Number(process.env.PORT) : 1234;

/** Written next to the compiled server by the build (scripts/version.cjs). */
function readVersion(): string {
  try {
    const file = path.join(__dirname, "version.json");
    return JSON.parse(fs.readFileSync(file, "utf8")).version || "unknown";
  } catch {
    return "unknown";
  }
}
export const VERSION = readVersion();

export const server = Server.configure({
  port: PORT,
  // Roles, room password, file locks and host-only session settings.
  ...createRoomPolicy(Y, { version: VERSION }),
  async onLoadDocument(data: { documentName: string; document: Y.Doc }) {
    const filePath = path.join(DATA_DIR, `${data.documentName}.ydoc`);
    if (fs.existsSync(filePath)) {
      try {
        const buffer = fs.readFileSync(filePath);
        Y.applyUpdate(data.document, new Uint8Array(buffer));
      } catch (err) {
        console.error(`Failed to load persisted document ${data.documentName}:`, err);
      }
    }
    return data.document;
  },
  async onStoreDocument(data: { documentName: string; document: Y.Doc }) {
    const filePath = path.join(DATA_DIR, `${data.documentName}.ydoc`);
    try {
      const update = Y.encodeStateAsUpdate(data.document);
      fs.writeFileSync(filePath, Buffer.from(update));
    } catch (err) {
      console.error(`Failed to store persisted document ${data.documentName}:`, err);
    }
  },
});

// Secure hosting (WSS): set both paths to PEM files, e.g. from Let's Encrypt.
const TLS_CERT = process.env.FREEWRITE_TLS_CERT;
const TLS_KEY = process.env.FREEWRITE_TLS_KEY;

if (TLS_CERT || TLS_KEY) {
  try {
    const { cert, key, info } = loadCertificate(TLS_CERT ?? "", TLS_KEY ?? "");
    for (const warning of info.warnings) console.warn(`[Freewrite Server] Warning: ${warning}`);
    await listenSecure(server, { port: PORT, cert, key });
    const host = info.hostnames.find((h) => !h.startsWith("*")) ?? "localhost";
    console.log(
      `[Freewrite Server ${VERSION}] Secure collaboration server listening on wss://${host}:${PORT}`
    );
  } catch (err) {
    console.error(
      `[Freewrite Server] Could not start secure hosting: ${
        err instanceof CertificateError ? err.message : (err as Error).message
      }`
    );
    process.exit(1);
  }
} else {
  server.listen().then(() => {
    console.log(`[Freewrite Server ${VERSION}] Hocuspocus collaboration server listening on ws://localhost:${PORT}`);
  });
}
