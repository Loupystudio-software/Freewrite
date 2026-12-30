// Port forwarding for the built-in collaboration server (issue #16).
//
// When hosting starts, the mapper first checks whether the port is already
// usable from the internet (no router in the way, an answer through the public
// address, or a forward on the router that already points here). Only if not,
// and only when the host turned UPnP on, it asks the router to forward the port.
// It never replaces a forward that points to another computer, and it removes
// only the forward it added, so the router ends up as it was before hosting.
// Mappings carry a lease that is renewed while hosting, so a crash cannot leave
// the port open for long.
"use strict";

const upnpClient = require("./upnp.cjs");

const DESCRIPTION = "Freewrite collaboration";
const DEFAULT_LEASE_SECONDS = 3600;
// Automatic certificates only work on 443, so another port is no way out there.
const FIXED_PORT = 443;

/**
 * @typedef {"off"|"checking"|"open"|"forwarded"|"mapped"|"disabled"|"conflict"|"failed"} MappingState
 * @typedef {{ state: MappingState, port: number, internalPort: number, enabled: boolean, message: string|null, externalIp: string|null, doubleNat: boolean }} MappingStatus
 */

function isPrivateIPv4(ip) {
  const m = /^(\d+)\.(\d+)\.\d+\.\d+$/.exec(ip || "");
  if (!m) return false;
  const a = Number(m[1]);
  const b = Number(m[2]);
  return (
    a === 10 ||
    a === 127 ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254)
  );
}

/**
 * @param {object} deps
 * @param {(port: number) => Promise<string|null>} deps.getPublicIp  public IPv4 or null
 * @param {(ip: string, port: number) => Promise<boolean>} deps.probe  true when ip:port reaches this server
 * @param {() => string[]} deps.localAddresses  this computer's LAN IPv4 addresses
 * @param {(status: MappingStatus) => void} [deps.onChange]
 * @param {typeof upnpClient} [deps.upnp]
 * @param {object} [deps.discoverOptions]
 * @param {number} [deps.leaseSeconds]
 */
function createPortMapper(deps) {
  const upnp = deps.upnp || upnpClient;
  const leaseSeconds = deps.leaseSeconds ?? DEFAULT_LEASE_SECONDS;

  /** @type {MappingStatus} */
  let status = { state: "off", port: 0, internalPort: 0, enabled: false, message: null, externalIp: null, doubleNat: false };
  let generation = 0;
  /** The forward this app added, to renew and remove. */
  let owned = null;
  let renewTimer = null;
  let running = Promise.resolve();

  const set = (patch) => {
    status = { ...status, ...patch };
    if (deps.onChange) deps.onChange(status);
  };

  async function removeOwned() {
    if (renewTimer) {
      clearInterval(renewTimer);
      renewTimer = null;
    }
    const mine = owned;
    owned = null;
    if (!mine) return;
    try {
      await upnp.deleteMapping(mine.gateway, mine.port);
    } catch (err) {
      console.warn("[upnp] could not remove port forward:", err && err.message);
    }
  }

  async function addOwned(gateway, port, internalPort, internalClient) {
    const mapping = { externalPort: port, internalPort, internalClient, description: DESCRIPTION };
    let lease = leaseSeconds;
    try {
      await upnp.addMapping(gateway, { ...mapping, leaseDuration: lease });
    } catch (err) {
      if (!(err instanceof upnp.UpnpError) || err.code !== 725 || lease === 0) throw err;
      lease = 0; // the router only takes permanent forwards; removed on stop
      await upnp.addMapping(gateway, { ...mapping, leaseDuration: 0 });
    }
    owned = { gateway, port };
    if (lease > 0) {
      renewTimer = setInterval(() => {
        upnp.addMapping(gateway, { ...mapping, leaseDuration: lease }).catch((err) => {
          console.warn("[upnp] renewing port forward failed:", err && err.message);
        });
      }, (lease * 1000) / 2);
      if (renewTimer.unref) renewTimer.unref();
    }
  }

  async function run(port, internalPort, enabled, gen) {
    const stale = () => gen !== generation;
    set({ state: "checking", port, internalPort, enabled, message: null, externalIp: null, doubleNat: false });

    // 1. Is the port already usable?
    const publicIp = await deps.getPublicIp(port).catch(() => null);
    if (stale()) return;
    if (publicIp && deps.localAddresses().includes(publicIp)) {
      set({ state: "open", externalIp: publicIp, message: "This computer is directly on the internet." });
      return;
    }
    if (publicIp && (await deps.probe(publicIp, port).catch(() => false))) {
      if (stale()) return;
      set({ state: "open", externalIp: publicIp, message: "The port is already reachable from the internet." });
      return;
    }
    if (stale()) return;

    if (!enabled) {
      set({ state: "disabled", externalIp: publicIp });
      return;
    }

    // 2. Ask the router.
    let gateway;
    try {
      gateway = await upnp.discoverGateway(deps.discoverOptions);
    } catch (err) {
      if (!stale()) set({ state: "failed", externalIp: publicIp, message: (err && err.message) || "No UPnP router found" });
      return;
    }
    if (stale()) return;

    let routerIp = null;
    try {
      routerIp = await upnp.getExternalIp(gateway);
    } catch {
      // optional
    }
    if (stale()) return;
    const externalIp = publicIp || (routerIp && !isPrivateIPv4(routerIp) ? routerIp : null);
    // The router's own WAN address is private: there is another router (or the
    // provider's carrier-grade NAT) in front of it, which UPnP can't reach.
    const doubleNat = Boolean(routerIp && isPrivateIPv4(routerIp));

    try {
      const existing = await upnp.getMapping(gateway, port);
      if (stale()) return;
      const ours = existing && existing.internalClient === gateway.localAddress && existing.internalPort === internalPort;
      if (existing && !ours) {
        set({
          state: "conflict",
          externalIp,
          doubleNat,
          message: `Your router already forwards port ${port} to ${existing.internalClient || "another device"}${
            existing.internalPort && existing.internalPort !== port ? `:${existing.internalPort}` : ""
          }. Freewrite left it unchanged: ${port === FIXED_PORT ? "" : "pick another port or "}change it on the router.`,
        });
        return;
      }
      if (existing && ours && !existing.description.startsWith("Freewrite")) {
        // Someone set this forward up by hand: use it, never touch it.
        set({ state: "forwarded", externalIp, doubleNat, message: "Your router already forwards this port to this computer." });
        return;
      }
      // Nothing there, or a leftover from an earlier Freewrite run: (re)add it as ours.
      await addOwned(gateway, port, internalPort, gateway.localAddress);
      if (stale()) {
        await removeOwned();
        return;
      }
      set({
        state: "mapped",
        externalIp,
        doubleNat,
        message: doubleNat
          ? "Forwarded on your router, but your router is itself behind another network (double NAT or your provider's NAT), so people outside may still not reach you."
          : null,
      });
    } catch (err) {
      if (!stale()) set({ state: "failed", externalIp, doubleNat, message: (err && err.message) || String(err) });
    }
  }

  return {
    /**
     * Starts (or restarts) the check for a port. Resolves when it settles.
     * internalPort: the port on this computer, when it isn't the public one.
     */
    start(port, { enabled, internalPort = port }) {
      const gen = ++generation;
      const previous = running;
      // One check at a time, so an older run can't remove a newer forward.
      running = (async () => {
        await previous;
        await removeOwned();
        if (gen !== generation) return;
        await run(port, internalPort, enabled, gen);
      })().catch((err) => {
        console.warn("[upnp]", err);
      });
      return running;
    },
    /** Removes any forward this app added. */
    async stop() {
      generation += 1;
      await running;
      await removeOwned();
      set({ state: "off", port: 0, internalPort: 0, message: null, externalIp: null, doubleNat: false });
    },
    status: () => status,
    /** True while a forward added by this app is on the router. */
    hasMapping: () => Boolean(owned),
  };
}

module.exports = { createPortMapper, isPrivateIPv4, DESCRIPTION };
