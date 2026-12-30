// Tests the desktop UPnP client and port mapper against a fake router
// (SSDP on loopback + an HTTP/SOAP IGD). No real router is touched.
// Run: node scripts/test-upnp.cjs
"use strict";

const assert = require("assert");
const dgram = require("dgram");
const http = require("http");
const path = require("path");

const upnp = require(path.join(__dirname, "../apps/desktop/src/upnp.cjs"));
const { createPortMapper } = require(path.join(__dirname, "../apps/desktop/src/portMapper.cjs"));

const LOCAL = "127.0.0.1";

function fakeRouter() {
  const router = {
    table: new Map(), // "port/TCP" -> entry
    calls: [],
    failAdd: null, // { code, description } returned by AddPortMapping
    permanentOnly: false,
    externalIp: "203.0.113.7",
  };
  const fault = (res, code, description) => {
    res.writeHead(500, { "Content-Type": "text/xml" });
    res.end(
      `<?xml version="1.0"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><s:Fault><detail><UPnPError xmlns="urn:schemas-upnp-org:control-1-0"><errorCode>${code}</errorCode><errorDescription>${description}</errorDescription></UPnPError></detail></s:Fault></s:Body></s:Envelope>`
    );
  };
  const ok = (res, action, inner = "") => {
    res.writeHead(200, { "Content-Type": "text/xml" });
    res.end(
      `<?xml version="1.0"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><u:${action}Response xmlns:u="urn:schemas-upnp-org:service:WANIPConnection:1">${inner}</u:${action}Response></s:Body></s:Envelope>`
    );
  };
  const arg = (body, tag) => {
    const m = new RegExp(`<${tag}>([^<]*)</${tag}>`).exec(body);
    return m ? m[1] : "";
  };

  const httpServer = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      if (req.method === "GET" && req.url === "/desc.xml") {
        res.writeHead(200, { "Content-Type": "text/xml" });
        res.end(`<?xml version="1.0"?>
<root xmlns="urn:schemas-upnp-org:device-1-0"><device>
<deviceType>urn:schemas-upnp-org:device:InternetGatewayDevice:1</deviceType>
<deviceList><device><deviceType>urn:schemas-upnp-org:device:WANDevice:1</deviceType>
<deviceList><device><deviceType>urn:schemas-upnp-org:device:WANConnectionDevice:1</deviceType>
<serviceList><service>
<serviceType>urn:schemas-upnp-org:service:WANIPConnection:1</serviceType>
<serviceId>urn:upnp-org:serviceId:WANIPConn1</serviceId>
<controlURL>/ctl/IPConn</controlURL>
</service></serviceList></device></deviceList></device></deviceList></device></root>`);
        return;
      }
      if (req.method !== "POST" || req.url !== "/ctl/IPConn") {
        res.writeHead(404);
        res.end();
        return;
      }
      const action = /#(\w+)"/.exec(req.headers.soapaction || "")[1];
      router.calls.push(action);
      const key = `${arg(body, "NewExternalPort")}/${arg(body, "NewProtocol")}`;
      if (action === "GetExternalIPAddress") {
        ok(res, action, `<NewExternalIPAddress>${router.externalIp}</NewExternalIPAddress>`);
      } else if (action === "GetSpecificPortMappingEntry") {
        const e = router.table.get(key);
        if (!e) return fault(res, 714, "NoSuchEntryInArray");
        ok(
          res,
          action,
          `<NewInternalPort>${e.internalPort}</NewInternalPort><NewInternalClient>${e.internalClient}</NewInternalClient><NewEnabled>1</NewEnabled><NewPortMappingDescription>${e.description}</NewPortMappingDescription><NewLeaseDuration>${e.lease}</NewLeaseDuration>`
        );
      } else if (action === "AddPortMapping") {
        if (router.failAdd) return fault(res, router.failAdd.code, router.failAdd.description);
        const lease = Number(arg(body, "NewLeaseDuration"));
        if (router.permanentOnly && lease !== 0) return fault(res, 725, "OnlyPermanentLeasesSupported");
        router.table.set(key, {
          internalPort: Number(arg(body, "NewInternalPort")),
          internalClient: arg(body, "NewInternalClient"),
          description: arg(body, "NewPortMappingDescription"),
          lease,
        });
        ok(res, action);
      } else if (action === "DeletePortMapping") {
        if (!router.table.delete(key)) return fault(res, 714, "NoSuchEntryInArray");
        ok(res, action);
      } else {
        fault(res, 401, "Invalid Action");
      }
    });
  });

  const ssdp = dgram.createSocket("udp4");
  ssdp.on("message", (msg, rinfo) => {
    if (!/^M-SEARCH/.test(msg.toString())) return;
    const port = httpServer.address().port;
    const reply = Buffer.from(
      `HTTP/1.1 200 OK\r\nST: urn:schemas-upnp-org:device:InternetGatewayDevice:1\r\nLOCATION: http://${LOCAL}:${port}/desc.xml\r\nUSN: uuid:fake\r\n\r\n`
    );
    ssdp.send(reply, rinfo.port, rinfo.address);
  });

  router.start = async () => {
    await new Promise((r) => httpServer.listen(0, LOCAL, r));
    await new Promise((r) => ssdp.bind(0, LOCAL, r));
    router.discoverOptions = { timeout: 1500, ssdpAddress: LOCAL, ssdpPort: ssdp.address().port, interfaces: [LOCAL] };
  };
  router.close = () => {
    httpServer.close();
    ssdp.close();
  };
  return router;
}

function mapper(router, overrides = {}) {
  return createPortMapper({
    getPublicIp: async () => "203.0.113.7",
    probe: async () => false,
    localAddresses: () => [LOCAL],
    discoverOptions: router.discoverOptions,
    ...overrides,
  });
}

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

test("discovers the gateway and its WAN service", async (router) => {
  const gw = await upnp.discoverGateway(router.discoverOptions);
  assert.strictEqual(gw.serviceType, "urn:schemas-upnp-org:service:WANIPConnection:1");
  assert.ok(gw.controlUrl.endsWith("/ctl/IPConn"));
  assert.strictEqual(gw.localAddress, LOCAL);
  assert.strictEqual(await upnp.getExternalIp(gw), "203.0.113.7");
});

test("forwards a public port to another port on this computer", async (router) => {
  const m = mapper(router);
  await m.start(443, { enabled: true, internalPort: 8443 });
  assert.strictEqual(m.status().state, "mapped");
  assert.strictEqual(m.status().port, 443);
  assert.strictEqual(m.status().internalPort, 8443);
  assert.strictEqual(router.table.get("443/TCP").internalPort, 8443);
  await m.stop();
  assert.strictEqual(router.table.size, 0);
});

test("adds a forward, then removes it on stop", async (router) => {
  const m = mapper(router);
  await m.start(4321, { enabled: true });
  assert.strictEqual(m.status().state, "mapped");
  assert.strictEqual(m.status().externalIp, "203.0.113.7");
  const e = router.table.get("4321/TCP");
  assert.ok(e, "mapping added");
  assert.strictEqual(e.internalClient, LOCAL);
  assert.strictEqual(e.lease, 3600);
  await m.stop();
  assert.strictEqual(router.table.size, 0, "router back to how it was");
  assert.strictEqual(m.status().state, "off");
});

test("never replaces a forward to another computer", async (router) => {
  const before = { internalPort: 4321, internalClient: "192.168.1.50", description: "NAS", lease: 0 };
  router.table.set("4321/TCP", { ...before });
  const m = mapper(router);
  await m.start(4321, { enabled: true });
  assert.strictEqual(m.status().state, "conflict");
  assert.match(m.status().message, /192\.168\.1\.50/);
  assert.ok(!router.calls.includes("AddPortMapping"));
  await m.stop();
  assert.deepStrictEqual(router.table.get("4321/TCP"), before);
});

test("uses a hand-made forward to this computer without touching it", async (router) => {
  const before = { internalPort: 4321, internalClient: LOCAL, description: "my forward", lease: 0 };
  router.table.set("4321/TCP", { ...before });
  const m = mapper(router);
  await m.start(4321, { enabled: true });
  assert.strictEqual(m.status().state, "forwarded");
  await m.stop();
  assert.deepStrictEqual(router.table.get("4321/TCP"), before);
  assert.ok(!router.calls.includes("DeletePortMapping"));
});

test("takes over and cleans a leftover Freewrite forward", async (router) => {
  router.table.set("4321/TCP", { internalPort: 4321, internalClient: LOCAL, description: "Freewrite collaboration", lease: 3600 });
  const m = mapper(router);
  await m.start(4321, { enabled: true });
  assert.strictEqual(m.status().state, "mapped");
  await m.stop();
  assert.strictEqual(router.table.size, 0);
});

test("UPnP off: reports manual forwarding, router untouched", async (router) => {
  const m = mapper(router);
  await m.start(4321, { enabled: false });
  assert.strictEqual(m.status().state, "disabled");
  assert.deepStrictEqual(router.calls, []);
  await m.stop();
});

test("port already reachable: no router changes", async (router) => {
  const m = mapper(router, { probe: async () => true });
  await m.start(4321, { enabled: true });
  assert.strictEqual(m.status().state, "open");
  assert.deepStrictEqual(router.calls, []);
  await m.stop();
});

test("directly on the internet: no router changes", async (router) => {
  const m = mapper(router, { getPublicIp: async () => "203.0.113.9", localAddresses: () => ["203.0.113.9"] });
  await m.start(4321, { enabled: true });
  assert.strictEqual(m.status().state, "open");
  assert.deepStrictEqual(router.calls, []);
});

test("falls back to a permanent forward when leases are refused", async (router) => {
  router.permanentOnly = true;
  const m = mapper(router);
  await m.start(4321, { enabled: true });
  assert.strictEqual(m.status().state, "mapped");
  assert.strictEqual(router.table.get("4321/TCP").lease, 0);
  await m.stop();
  assert.strictEqual(router.table.size, 0);
});

test("reports a router refusal clearly", async (router) => {
  router.failAdd = { code: 606, description: "Action not authorized" };
  const m = mapper(router);
  await m.start(4321, { enabled: true });
  assert.strictEqual(m.status().state, "failed");
  assert.match(m.status().message, /does not allow/);
  await m.stop();
});

test("flags double NAT when the router's own address is private", async (router) => {
  router.externalIp = "100.64.3.4";
  const m = mapper(router, { getPublicIp: async () => null });
  await m.start(4321, { enabled: true });
  assert.strictEqual(m.status().state, "mapped");
  assert.strictEqual(m.status().doubleNat, true);
  assert.strictEqual(m.status().externalIp, null);
  await m.stop();
});

test("stopping mid-check leaves nothing behind", async (router) => {
  const m = mapper(router);
  const run = m.start(4321, { enabled: true });
  await m.stop();
  await run;
  assert.strictEqual(router.table.size, 0);
  assert.strictEqual(m.status().state, "off");
});

test("no router: fails with a clear message", async () => {
  const m = createPortMapper({
    getPublicIp: async () => null,
    probe: async () => false,
    localAddresses: () => [LOCAL],
    discoverOptions: { timeout: 400, ssdpAddress: LOCAL, ssdpPort: 9, interfaces: [LOCAL] },
  });
  await m.start(4321, { enabled: true });
  assert.strictEqual(m.status().state, "failed");
  assert.match(m.status().message, /No UPnP router/);
});

test("Hocuspocus answers the reachability probe without its default reply", async () => {
  const { Server } = require(require.resolve("@hocuspocus/server", { paths: [path.join(__dirname, "../apps/desktop")] }));
  const server = Server.configure({
    port: 18734,
    quiet: true,
    async onRequest({ request, response }) {
      if (request.url === "/.well-known/freewrite-probe") {
        response.writeHead(200, { "Content-Type": "text/plain" });
        response.end("tok123");
        throw null;
      }
    },
  });
  await server.listen();
  const port = 18734;
  const get = (p) =>
    new Promise((resolve, reject) =>
      http.get({ host: LOCAL, port, path: p }, (res) => {
        let b = "";
        res.on("data", (c) => (b += c));
        res.on("end", () => resolve(b));
      }).on("error", reject)
    );
  assert.strictEqual(await get("/.well-known/freewrite-probe"), "tok123");
  assert.strictEqual(await get("/"), "OK");
  await server.destroy();
});

(async () => {
  let failed = 0;
  for (const { name, fn } of tests) {
    const router = fakeRouter();
    await router.start();
    try {
      await fn(router);
      console.log(`ok   ${name}`);
    } catch (err) {
      failed += 1;
      console.log(`FAIL ${name}\n     ${err && err.stack}`);
    } finally {
      router.close();
    }
  }
  console.log(failed ? `\n${failed} of ${tests.length} failed` : `\nall ${tests.length} passed`);
  process.exit(failed ? 1 : 0);
})();
