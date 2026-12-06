// Minimal UPnP Internet Gateway Device (IGD) client, used by the desktop host
// to forward its port on the router automatically (issue #16).
//
// No third-party code: SSDP discovery over UDP multicast, then SOAP calls to
// the router's WANIPConnection / WANPPPConnection service with Node's http.
// Only the four actions Freewrite needs are implemented.
"use strict";

const dgram = require("dgram");
const http = require("http");
const os = require("os");

const SSDP_ADDRESS = "239.255.255.250";
const SSDP_PORT = 1900;
const SEARCH_TARGETS = [
  "urn:schemas-upnp-org:device:InternetGatewayDevice:1",
  "urn:schemas-upnp-org:device:InternetGatewayDevice:2",
  "urn:schemas-upnp-org:service:WANIPConnection:1",
  "urn:schemas-upnp-org:service:WANPPPConnection:1",
];
const WAN_SERVICES = [
  "urn:schemas-upnp-org:service:WANIPConnection:2",
  "urn:schemas-upnp-org:service:WANIPConnection:1",
  "urn:schemas-upnp-org:service:WANPPPConnection:1",
];
const MAX_BODY = 256 * 1024;

/** A UPnP error answered by the router (SOAP fault), or a transport failure. */
class UpnpError extends Error {
  constructor(message, code) {
    super(message);
    this.name = "UpnpError";
    this.code = code ?? null;
  }
}

function localIPv4Addresses() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const iface of list || []) {
      if (iface.family === "IPv4" && !iface.internal) out.push(iface.address);
    }
  }
  return out;
}

function httpRequest(url, { method = "GET", headers = {}, body, timeout = 4000 } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(url, { method, headers, timeout }, (res) => {
      let data = "";
      res.setEncoding("utf8");
      res.on("data", (chunk) => {
        data += chunk;
        if (data.length > MAX_BODY) req.destroy(new UpnpError("Router answer too large"));
      });
      res.on("end", () => resolve({ status: res.statusCode || 0, body: data }));
      res.on("error", reject);
    });
    req.on("timeout", () => req.destroy(new UpnpError("Router did not answer in time")));
    req.on("error", (err) => reject(err instanceof UpnpError ? err : new UpnpError(err.message)));
    if (body) req.write(body);
    req.end();
  });
}

function xmlText(xml, tag) {
  const m = new RegExp(`<(?:[\\w-]+:)?${tag}\\b[^>]*>([\\s\\S]*?)</(?:[\\w-]+:)?${tag}>`, "i").exec(xml);
  return m ? decodeXml(m[1].trim()) : null;
}

function decodeXml(s) {
  return s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

function encodeXml(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Finds the WAN connection service in a device description. */
function parseDescription(xml, location) {
  const base = xmlText(xml, "URLBase") || location;
  const services = xml.match(/<(?:[\w-]+:)?service\b[^>]*>[\s\S]*?<\/(?:[\w-]+:)?service>/gi) || [];
  for (const wanted of WAN_SERVICES) {
    for (const block of services) {
      if (xmlText(block, "serviceType") !== wanted) continue;
      const control = xmlText(block, "controlURL");
      if (!control) continue;
      let controlUrl;
      try {
        controlUrl = new URL(control, base);
      } catch {
        continue;
      }
      return { serviceType: wanted, controlUrl: controlUrl.toString() };
    }
  }
  return null;
}

/**
 * Sends SSDP searches from every LAN interface and returns the first gateway
 * with a usable WAN service: { controlUrl, serviceType, localAddress }.
 * localAddress is this computer's address on the router's network, used as the
 * mapping's internal client. Throws UpnpError when nothing answers.
 */
function discoverGateway({
  timeout = 3000,
  ssdpAddress = SSDP_ADDRESS,
  ssdpPort = SSDP_PORT,
  interfaces = localIPv4Addresses(),
} = {}) {
  return new Promise((resolve, reject) => {
    if (interfaces.length === 0) {
      reject(new UpnpError("No network connection found"));
      return;
    }
    const sockets = [];
    const seen = new Set();
    let pending = 0;
    let done = false;

    const finish = (err, result) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      for (const s of sockets) {
        try {
          s.close();
        } catch {
          // already closed
        }
      }
      if (err) reject(err);
      else resolve(result);
    };

    const deadline = Date.now() + timeout;
    const timer = setTimeout(() => {
      if (pending === 0) finish(new UpnpError("No UPnP router answered on your network"));
    }, timeout);

    const tryLocation = async (location, localAddress) => {
      pending += 1;
      try {
        const res = await httpRequest(location, { timeout: Math.min(timeout, 3000) });
        if (res.status !== 200) return;
        const service = parseDescription(res.body, location);
        if (service) finish(null, { ...service, localAddress });
      } catch {
        // try the next answer
      } finally {
        pending -= 1;
        if (!done && pending === 0 && Date.now() >= deadline) {
          finish(new UpnpError("No UPnP router answered on your network"));
        }
      }
    };

    for (const address of interfaces) {
      const socket = dgram.createSocket({ type: "udp4", reuseAddr: true });
      sockets.push(socket);
      socket.on("error", () => {
        try {
          socket.close();
        } catch {
          // ignore
        }
      });
      socket.on("message", (msg, rinfo) => {
        const text = msg.toString("utf8");
        const m = /^location:\s*(\S+)/im.exec(text);
        if (!m) return;
        let url;
        try {
          url = new URL(m[1]);
        } catch {
          return;
        }
        // Only follow descriptions served by the device that answered, over http.
        if (url.protocol !== "http:" || url.hostname !== rinfo.address) return;
        if (seen.has(url.toString())) return;
        seen.add(url.toString());
        tryLocation(url.toString(), address);
      });
      socket.bind(0, address, () => {
        for (const st of SEARCH_TARGETS) {
          const msg = Buffer.from(
            "M-SEARCH * HTTP/1.1\r\n" +
              `HOST: ${SSDP_ADDRESS}:${SSDP_PORT}\r\n` +
              'MAN: "ssdp:discover"\r\n' +
              "MX: 2\r\n" +
              `ST: ${st}\r\n\r\n`
          );
          socket.send(msg, ssdpPort, ssdpAddress, () => {});
        }
      });
    }
  });
}

async function soap(gateway, action, args = {}, timeout = 4000) {
  const params = Object.entries(args)
    .map(([k, v]) => `<${k}>${encodeXml(v)}</${k}>`)
    .join("");
  const body =
    '<?xml version="1.0"?>' +
    '<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/">' +
    `<s:Body><u:${action} xmlns:u="${gateway.serviceType}">${params}</u:${action}></s:Body></s:Envelope>`;
  const res = await httpRequest(gateway.controlUrl, {
    method: "POST",
    timeout,
    headers: {
      "Content-Type": 'text/xml; charset="utf-8"',
      "Content-Length": Buffer.byteLength(body),
      SOAPAction: `"${gateway.serviceType}#${action}"`,
    },
    body,
  });
  if (res.status === 200) return res.body;
  const code = Number(xmlText(res.body, "errorCode")) || null;
  const description = xmlText(res.body, "errorDescription");
  throw new UpnpError(describeError(code, description, res.status), code);
}

function describeError(code, description, status) {
  switch (code) {
    case 606:
      return "The router does not allow apps to change port forwarding (UPnP may be read-only in its settings)";
    case 714:
      return "No such port mapping";
    case 718:
      return "The router already forwards this port to another computer";
    case 724:
      return "The router only accepts the same external and internal port";
    case 725:
      return "The router only accepts permanent mappings";
    case 728:
      return "The router's port forwarding table is full";
    default:
      return description
        ? `Router refused: ${description}${code ? ` (${code})` : ""}`
        : `Router refused the request (HTTP ${status})`;
  }
}

async function getExternalIp(gateway) {
  const body = await soap(gateway, "GetExternalIPAddress");
  return xmlText(body, "NewExternalIPAddress") || null;
}

/** The router's current mapping for an external TCP port, or null when there is none. */
async function getMapping(gateway, externalPort, protocol = "TCP") {
  try {
    const body = await soap(gateway, "GetSpecificPortMappingEntry", {
      NewRemoteHost: "",
      NewExternalPort: externalPort,
      NewProtocol: protocol,
    });
    return {
      internalPort: Number(xmlText(body, "NewInternalPort")),
      internalClient: xmlText(body, "NewInternalClient") || "",
      enabled: xmlText(body, "NewEnabled") !== "0",
      description: xmlText(body, "NewPortMappingDescription") || "",
      leaseDuration: Number(xmlText(body, "NewLeaseDuration")) || 0,
    };
  } catch (err) {
    // 714 NoSuchEntryInArray; some routers answer 402 or a plain 500 instead.
    if (err instanceof UpnpError && (err.code === 714 || err.code === 402 || err.code === null)) {
      return null;
    }
    throw err;
  }
}

async function addMapping(gateway, { externalPort, internalPort, internalClient, description, leaseDuration, protocol = "TCP" }) {
  await soap(gateway, "AddPortMapping", {
    NewRemoteHost: "",
    NewExternalPort: externalPort,
    NewProtocol: protocol,
    NewInternalPort: internalPort,
    NewInternalClient: internalClient,
    NewEnabled: 1,
    NewPortMappingDescription: description,
    NewLeaseDuration: leaseDuration,
  });
}

async function deleteMapping(gateway, externalPort, protocol = "TCP") {
  await soap(gateway, "DeletePortMapping", {
    NewRemoteHost: "",
    NewExternalPort: externalPort,
    NewProtocol: protocol,
  });
}

module.exports = {
  UpnpError,
  discoverGateway,
  parseDescription,
  getExternalIp,
  getMapping,
  addMapping,
  deleteMapping,
};
