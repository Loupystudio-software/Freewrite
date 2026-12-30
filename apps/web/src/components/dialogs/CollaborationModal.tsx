import React, { useState, useEffect } from "react";
import {
  collaborationManager,
  type ConnectionState,
  type Collaborator,
} from "../../features/collaboration/collaborationManager";
import { useProjectStore } from "../../stores/projectStore";
import { useSettingsStore } from "../../stores/settingsStore";
import {
  Users,
  Wifi,
  WifiOff,
  X,
  Radio,
  Server,
  Copy,
  Check,
  Play,
  Square,
  Lock,
  AlertTriangle,
} from "lucide-react";
import { useModalSound } from "../../features/audio/useModalSound";
import {
  ROLES,
  ROLE_DESCRIPTIONS,
  ROLE_LABELS,
  roleOfCollaborator,
  useMyRole,
  useRoomInfo,
  type Role,
} from "../../features/collaboration/roles";
import { RoomAccess } from "./RoomAccess";
import { RoomList } from "./RoomList";
import { AutoCertificateLine } from "./AutoCertificateLine";
import { PortForwardStatus, type PortMappingStatus } from "./PortForwardStatus";
import {
  SECURE_HOSTING_GUIDE_URL,
  type AutoCertificateStatus,
  type DesktopServerStatus,
} from "../../features/collaboration/desktopBridge";

interface Props {
  onClose: () => void;
  /** A Discord invite to a room with a password: room and server filled in. */
  prefill?: { room: string; url: string } | null;
}

/** Whether a URL points at the server this app is hosting (on this computer). */
function isOwnServer(url: string, host: DesktopServerStatus): boolean {
  if (!host.running) return false;
  try {
    const u = new URL(url);
    const local = ["localhost", "127.0.0.1", "[::1]", "::1"].includes(u.hostname);
    return local && Number(u.port || (u.protocol === "wss:" ? 443 : 80)) === host.port;
  } catch {
    return false;
  }
}

export function CollaborationModal({ onClose, prefill = null }: Props) {
  useModalSound();
  const project = useProjectStore((s) => s.project);
  const isDesktop = Boolean(window.freewriteDesktop?.isDesktop);

  const [status, setStatus] = useState<ConnectionState>(collaborationManager.status);
  const [collaborators, setCollaborators] = useState<Collaborator[]>(
    collaborationManager.collaborators
  );
  const [userName, setUserName] = useState(collaborationManager.getLocalUser().name);
  const [roomName, setRoomName] = useState(
    prefill?.room ||
    collaborationManager.roomId ||
      project?.project.name?.replace(/\s+/g, "-").toLowerCase() ||
      "my-project"
  );
  const setHostPort = useSettingsStore((s) => s.setHostPort);
  const hostUpnp = useSettingsStore((s) => s.hostUpnp);
  const setHostUpnp = useSettingsStore((s) => s.setHostUpnp);
  const hostSecure = useSettingsStore((s) => s.hostSecure);
  const setHostSecure = useSettingsStore((s) => s.setHostSecure);
  const hostAutoCert = useSettingsStore((s) => s.hostAutoCert);
  const setHostAutoCert = useSettingsStore((s) => s.setHostAutoCert);
  const [autoCert, setAutoCert] = useState<AutoCertificateStatus | null>(null);
  const hostCertPath = useSettingsStore((s) => s.hostCertPath);
  const hostKeyPath = useSettingsStore((s) => s.hostKeyPath);
  const [portMapping, setPortMapping] = useState<PortMappingStatus | null>(null);
  const [port, setPort] = useState<number>(() => useSettingsStore.getState().hostPort);
  const [serverUrl, setServerUrl] = useState(() => {
    if (prefill) return prefill.url;
    const { defaultServerUrl, hostPort } = useSettingsStore.getState();
    return defaultServerUrl || `ws://localhost:${hostPort}`;
  });
  const [hostStatus, setHostStatus] = useState<DesktopServerStatus>({
    running: false,
    port,
    urls: [],
  });
  const [hostError, setHostError] = useState<string | null>(null);
  const [publicUrl, setPublicUrl] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [roomPassword, setRoomPassword] = useState("");
  const room = useRoomInfo();
  const myRole = useMyRole();
  const isHost = status === "connected" && myRole === "host";
  /** A collaborator's role as the server would give it. */
  const roleOf = (c: Collaborator): Role | null => roleOfCollaborator(room, c);
  const [copiedUrl, setCopiedUrl] = useState<string | null>(null);

  useEffect(() => {
    const unsubStatus = collaborationManager.onStatusChange(setStatus);
    const unsubCollab = collaborationManager.onCollaboratorsChange(setCollaborators);

    if (isDesktop && window.freewriteDesktop?.getServerStatus) {
      window.freewriteDesktop.getServerStatus().then((st) => {
        setHostStatus(st);
        if (st.running) {
          setPort(st.port);
          if (!prefill) setServerUrl(`${st.secure ? "wss" : "ws"}://localhost:${st.port}`);
        }
      });
    }

    const desktop = window.freewriteDesktop;
    const unsubMapping = desktop?.onPortMapping?.(setPortMapping);
    desktop?.getPortMapping?.().then(setPortMapping).catch(() => {});

    const unsubAutoCert = desktop?.onAutoCertificate?.(setAutoCert);
    desktop?.getAutoCertificate?.().then(setAutoCert).catch(() => {});

    return () => {
      unsubAutoCert?.();
      unsubStatus();
      unsubCollab();
      unsubMapping?.();
    };
  }, [isDesktop]);

  // Public address is looked up only while hosting, and stays hidden on failure.
  useEffect(() => {
    setPublicUrl(null);
    if (!hostStatus.running || !window.freewriteDesktop?.getPublicUrl) return;
    let cancelled = false;
    window.freewriteDesktop
      .getPublicUrl()
      .then((url) => {
        if (!cancelled) setPublicUrl(url ?? null);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [hostStatus.running, hostStatus.port, portMapping?.externalIp]);

  const handleNameChange = (val: string) => {
    setUserName(val);
    collaborationManager.setLocalUserName(val);
  };

  const handlePortChange = (raw: string) => {
    const parsed = Number(raw);
    if (Number.isNaN(parsed)) return;
    const clamped = Math.max(1, Math.min(65535, parsed));
    setPort(clamped);
    setHostPort(clamped);
    setServerUrl((prev) => {
      try {
        const u = new URL(prev);
        u.port = String(clamped);
        return u.toString().replace(/\/$/, "");
      } catch {
        return `ws://localhost:${clamped}`;
      }
    });
  };

  const handleStartHost = async (andConnect = false) => {
    if (!window.freewriteDesktop?.startServer) return;
    setIsBusy(true);
    setHostError(null);
    try {
      const res = await window.freewriteDesktop.startServer(port, {
        upnp: hostUpnp,
        secure: hostSecure,
        autoCertificate: hostAutoCert,
        certPath: hostCertPath,
        keyPath: hostKeyPath,
      });
      setHostStatus(res);
      if (res.error) {
        setHostError(res.error);
        return;
      }
      collaborationManager.hostStarted();
      // Secure: the desktop app trusts its own certificate on localhost.
      const localWs = `${res.secure ? "wss" : "ws"}://localhost:${res.port}`;
      setServerUrl(localWs);
      if (andConnect && status !== "connected") {
        await collaborationManager.connect(roomName.trim() || "my-project", localWs, roomPassword || null, {
          hosting: true,
        });
      }
    } finally {
      setIsBusy(false);
    }
  };

  const handleRetryMapping = async (enableUpnp: boolean) => {
    const desktop = window.freewriteDesktop;
    if (!desktop?.retryPortMapping) return;
    if (enableUpnp) setHostUpnp(true);
    const res = await desktop.retryPortMapping({ upnp: enableUpnp || hostUpnp }).catch(() => null);
    if (res) setPortMapping(res);
  };

  const handleStopHost = async () => {
    if (!window.freewriteDesktop?.stopServer) return;
    setIsBusy(true);
    setHostError(null);
    try {
      if (status === "connected" || status === "connecting") {
        collaborationManager.disconnect();
      }
      const res = await window.freewriteDesktop.stopServer();
      setHostStatus(res);
    } finally {
      setIsBusy(false);
    }
  };

  const join = async (name: string, password: string | null) => {
    await collaborationManager.connect(name, serverUrl.trim(), password, {
      hosting: isOwnServer(serverUrl.trim(), hostStatus),
    });
  };

  const handleToggleConnect = async () => {
    setIsBusy(true);
    try {
      if (status === "connected" || status === "connecting") {
        collaborationManager.disconnect();
      } else {
        await join(roomName.trim() || "my-project", roomPassword || null);
      }
    } finally {
      setIsBusy(false);
    }
  };

  /** Joining from the server's room list (issue #142). */
  const handleJoinListed = async (name: string, password: string | null) => {
    if (status !== "disconnected") collaborationManager.disconnect();
    setRoomName(name);
    if (password !== null) setRoomPassword(password);
    setIsBusy(true);
    try {
      await join(name, password);
    } finally {
      setIsBusy(false);
    }
  };

  const handleCopy = (text: string) => {
    navigator.clipboard?.writeText(text);
    setCopiedUrl(text);
    setTimeout(() => setCopiedUrl(null), 1500);
  };

  const localUser = collaborationManager.getLocalUser();
  // An automatic certificate is checked, and joined, on port 443.
  const publicPort = hostStatus.autoCertificate ? 443 : hostStatus.port;

  return (
    <div className="fw-modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4 select-none">
      <div className="fw-modal-panel bg-fw-panel border border-fw-border rounded w-full max-w-lg max-h-[90vh] shadow-2xl flex flex-col text-xs text-fw-text overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-fw-border shrink-0">
          <div className="flex items-center gap-2">
            <Users size={16} className="text-fw-accent" />
            <h2 className="text-sm font-semibold tracking-wide uppercase">
              Real-Time Collaboration
            </h2>
          </div>
          <button
            onClick={onClose}
            className="p-1 text-fw-muted hover:text-fw-text rounded transition-colors"
          >
            <X size={16} />
          </button>
        </div>

        {/* Content */}
        <div className="p-4 space-y-4 overflow-y-auto">
          {/* Status banner */}
          <div
            className={`p-3 rounded border flex items-center justify-between ${
              status === "connected"
                ? "bg-green-950/20 border-green-500/40 text-green-300"
                : status === "connecting"
                ? "bg-amber-950/20 border-amber-500/40 text-amber-300"
                : "bg-fw-bg border-fw-border text-fw-muted"
            }`}
          >
            <div className="flex items-center gap-2">
              {status === "connected" ? (
                <Wifi size={16} className="text-green-400" />
              ) : status === "connecting" ? (
                <Radio size={16} className="text-amber-400 animate-pulse" />
              ) : (
                <WifiOff size={16} className="text-fw-muted" />
              )}
              <div>
                <div className="font-semibold capitalize">
                  {status === "connected"
                    ? "Connected to Collaboration Room"
                    : status === "connecting"
                    ? "Connecting to Server..."
                    : "Local Mode (Offline)"}
                </div>
                {status === "connected" && (
                  <div className="text-[10px] text-fw-muted mt-0.5">
                    Room:{" "}
                    <span className="font-mono text-fw-text">
                      {collaborationManager.roomId}
                    </span>
                    {room && (
                      <>
                        {" "}· You are{" "}
                        <span className="text-fw-text font-medium" title={ROLE_DESCRIPTIONS[myRole]}>
                          {myRole === "host" ? "the host" : ROLE_LABELS[myRole].toLowerCase()}
                        </span>
                      </>
                    )}
                  </div>
                )}
              </div>
            </div>

            <button
              onClick={handleToggleConnect}
              disabled={isBusy}
              className={`px-3 py-1.5 rounded font-medium text-xs transition-colors shadow-sm ${
                status === "connected"
                  ? "bg-red-900/40 hover:bg-red-800/60 text-red-200 border border-red-700/50"
                  : "bg-fw-accent hover:bg-fw-accent-hover text-white"
              }`}
            >
              {status === "connected" ? "Disconnect" : "Connect"}
            </button>
          </div>

          {/* Host Local Server Section */}
          <div className="bg-fw-bg p-3 rounded border border-fw-border/80 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-fw-muted uppercase tracking-wider flex items-center gap-1.5">
                <Server size={12} className="text-emerald-400" />
                Host Collaboration Server
              </span>
              {hostStatus.running && (
                <span className="flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded bg-emerald-950/60 text-emerald-300 border border-emerald-700/50">
                  {hostStatus.secure && <Lock size={9} aria-label="Secure (WSS)" />}
                  Listening on :{hostStatus.port}
                </span>
              )}
            </div>

            <div className="flex items-end gap-2">
              <div className="w-28">
                <label className="text-fw-muted block mb-1">Server Port</label>
                <input
                  type="number"
                  min={1}
                  max={65535}
                  disabled={hostStatus.running}
                  value={port}
                  onChange={(e) => handlePortChange(e.target.value)}
                  className="w-full bg-fw-panel border border-fw-border rounded px-2 py-1 text-fw-text font-mono focus:outline-none focus:border-fw-accent disabled:opacity-60"
                />
              </div>

              {isDesktop ? (
                hostStatus.running ? (
                  <button
                    onClick={handleStopHost}
                    disabled={isBusy}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-red-900/40 hover:bg-red-800/60 text-red-200 border border-red-700/50 transition-colors"
                  >
                    <Square size={11} /> Stop Server
                  </button>
                ) : (
                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={() => handleStartHost(true)}
                      disabled={isBusy}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-medium transition-colors"
                    >
                      <Play size={11} /> Host & Connect
                    </button>
                    <button
                      onClick={() => handleStartHost(false)}
                      disabled={isBusy}
                      className="px-2.5 py-1.5 rounded bg-fw-panel border border-fw-border hover:border-fw-text text-fw-text transition-colors"
                    >
                      Host Only
                    </button>
                  </div>
                )
              ) : (
                <div className="flex-1 text-[11px] text-fw-muted leading-snug">
                  Run <code className="text-amber-300">PORT={port} pnpm server</code>{" "}
                  or use the Freewrite Desktop <code>.exe</code> to host directly from
                  this menu.
                </div>
              )}
            </div>

            {isDesktop && !hostStatus.running && (
              <label
                className="flex items-center gap-1.5 text-[11px] text-fw-muted cursor-pointer select-none w-fit"
                title="While you host, asks your router to open this port to the internet, and closes it when you stop. Never changes a forward that points to another device."
              >
                <input
                  type="checkbox"
                  checked={hostUpnp}
                  onChange={(e) => setHostUpnp(e.target.checked)}
                  className="accent-emerald-500"
                />
                Forward the port on my router automatically (UPnP)
              </label>
            )}

            {isDesktop && !hostStatus.running && (
              <div className="space-y-0.5">
                <label
                  className="flex items-center gap-1.5 text-[11px] text-fw-muted cursor-pointer select-none w-fit"
                  title="Encrypts the connection (wss://), with an automatic certificate or the one chosen in Settings > Server."
                >
                  <input
                    type="checkbox"
                    checked={hostSecure}
                    onChange={(e) => setHostSecure(e.target.checked)}
                    className="accent-emerald-500"
                  />
                  Secure connection (WSS)
                </label>
                {hostSecure && (
                  <label
                    className="flex items-center gap-1.5 text-[11px] text-fw-muted cursor-pointer select-none w-fit pl-5"
                    title="Free certificate for your public IP address from Let's Encrypt, through Caddy (downloaded once). Port 443 must reach this computer. Certificates are listed publicly, so your IP address will be too. Turning this on accepts the Let's Encrypt terms of service."
                  >
                    <input
                      type="checkbox"
                      checked={hostAutoCert}
                      onChange={(e) => setHostAutoCert(e.target.checked)}
                      className="accent-emerald-500"
                    />
                    Get a certificate automatically
                  </label>
                )}
                {hostSecure && !hostAutoCert && (!hostCertPath || !hostKeyPath) && (
                  <div className="text-[10px] text-amber-300 pl-5">
                    Or choose a certificate and key in Settings &gt; Server. To compare,{" "}
                    <a href={SECURE_HOSTING_GUIDE_URL} target="_blank" rel="noreferrer" className="underline">
                      read the guide
                    </a>
                    .
                  </div>
                )}
              </div>
            )}

            {hostError && (
              <div className="text-[11px] text-red-400 bg-red-950/30 border border-red-800/50 rounded px-2 py-1">
                Failed to start server: {hostError}
                {hostError.startsWith("Certificate") && (
                  <>
                    {" "}
                    <a href={SECURE_HOSTING_GUIDE_URL} target="_blank" rel="noreferrer" className="underline">
                      Secure hosting guide
                    </a>
                  </>
                )}
              </div>
            )}

            {hostStatus.running && hostStatus.urls.length > 0 && (
              <div className="space-y-1 pt-1">
                {hostStatus.autoCertificate && (
                  <AutoCertificateLine
                    status={autoCert}
                    copied={copiedUrl !== null && copiedUrl === autoCert?.url}
                    onCopy={handleCopy}
                    onRetry={() => handleRetryMapping(false)}
                  />
                )}
                <div className="text-[10px] text-fw-muted">
                  {hostStatus.secure
                    ? "Share a secure address with teammates. It must use a name on your certificate:"
                    : hostStatus.autoCertificate
                    ? "For this computer and teammates on your network (not encrypted):"
                    : "Share one of these WebSocket URLs with teammates:"}
                </div>
                {hostStatus.urls.map((u) => (
                  <div
                    key={u}
                    className="flex items-center justify-between bg-fw-panel border border-fw-border/60 rounded px-2 py-1 font-mono text-[11px]"
                  >
                    <span className="text-emerald-300 truncate">{u}</span>
                    <button
                      onClick={() => handleCopy(u)}
                      className="text-fw-muted hover:text-fw-strong ml-2 shrink-0"
                      title="Copy URL"
                    >
                      {copiedUrl === u ? <Check size={12} /> : <Copy size={12} />}
                    </button>
                  </div>
                ))}
                {publicUrl && (
                  <div title="Public address, for teammates outside your network.">
                    <div className="flex items-center justify-between bg-fw-panel border border-fw-border/60 rounded px-2 py-1 font-mono text-[11px]">
                      <span className="text-emerald-300 truncate">{publicUrl}</span>
                      <button
                        onClick={() => handleCopy(publicUrl)}
                        className="text-fw-muted hover:text-fw-strong ml-2 shrink-0"
                        title="Copy URL"
                      >
                        {copiedUrl === publicUrl ? <Check size={12} /> : <Copy size={12} />}
                      </button>
                    </div>
                  </div>
                )}
                {hostStatus.secure &&
                  hostStatus.certificate?.warnings.map((w) => (
                    <div key={w} className="flex items-start gap-1.5 text-[10px] text-amber-300 leading-snug">
                      <AlertTriangle size={11} className="shrink-0 mt-px" />
                      <span>{w}</span>
                    </div>
                  ))}
                {/* An automatic certificate can fail before the port is checked. */}
                {!(autoCert?.state === "failed" && portMapping?.port !== publicPort) && (
                  <PortForwardStatus
                    status={portMapping && portMapping.port === publicPort ? portMapping : null}
                    port={publicPort}
                    upnpEnabled={hostUpnp}
                    busy={isBusy}
                    onRetry={handleRetryMapping}
                  />
                )}
              </div>
            )}
          </div>

          {/* User Profile */}
          <div className="bg-fw-bg p-3 rounded border border-fw-border/80 space-y-2">
            <span className="text-[11px] font-semibold text-fw-muted uppercase tracking-wider block">
              Your Collaborator Profile
            </span>
            <div className="flex items-center gap-2">
              <div
                className="w-7 h-7 rounded-full flex items-center justify-center font-bold text-white text-xs shrink-0 shadow"
                style={{ backgroundColor: localUser.color }}
              >
                {userName.slice(0, 2).toUpperCase()}
              </div>
              <input
                type="text"
                value={userName}
                onChange={(e) => handleNameChange(e.target.value)}
                placeholder="Your Display Name"
                className="flex-1 bg-fw-panel border border-fw-border rounded px-2.5 py-1 text-fw-text focus:outline-none focus:border-fw-accent"
              />
            </div>
          </div>

          {prefill && (
            <div className="p-3 rounded border border-fw-accent/50 bg-fw-accent/10 text-fw-text leading-snug">
              Invited from Discord to <span className="font-mono">{prefill.room}</span>. This room has a
              password: ask the person who invited you for it, then press Join.
              {status !== "disconnected" && " Leave the room you're in first."}
            </div>
          )}

          {/* Connection Settings */}
          {status !== "connected" && (
            <div className="bg-fw-bg p-3 rounded border border-fw-border/80 space-y-3">
              <span className="text-[11px] font-semibold text-fw-muted uppercase tracking-wider block">
                Session Settings
              </span>
              <div className="space-y-2">
                <div>
                  <label className="text-fw-muted block mb-1">
                    Hocuspocus WebSocket Server
                  </label>
                  <input
                    type="text"
                    value={serverUrl}
                    onChange={(e) => setServerUrl(e.target.value)}
                    placeholder={`ws://localhost:${port}`}
                    className="w-full bg-fw-panel border border-fw-border rounded px-2.5 py-1 text-fw-text focus:outline-none focus:border-fw-accent font-mono text-[11px]"
                  />
                </div>
                <RoomList
                  serverUrl={serverUrl}
                  selected={roomName.trim()}
                  busy={isBusy}
                  onPick={(r) => {
                    setRoomName(r.name);
                    setRoomPassword("");
                  }}
                  onJoin={(r, pw) => void handleJoinListed(r.name, pw)}
                />
                <div>
                  <label className="text-fw-muted block mb-1">
                    Collaboration Room <span className="text-fw-muted/70">(pick one above or type a name)</span>
                  </label>
                  <input
                    type="text"
                    value={roomName}
                    onChange={(e) => setRoomName(e.target.value)}
                    placeholder="e.g. game-script-alpha"
                    className="w-full bg-fw-panel border border-fw-border rounded px-2.5 py-1 text-fw-text focus:outline-none focus:border-fw-accent"
                  />
                </div>
                <div>
                  <label className="text-fw-muted block mb-1">
                    Room Password <span className="text-fw-muted/70">(needed to join; opening a new room sets it)</span>
                  </label>
                  <input
                    type="password"
                    value={roomPassword}
                    onChange={(e) => setRoomPassword(e.target.value)}
                    autoFocus={!!prefill}
                    placeholder="Leave empty for an open room"
                    autoComplete="off"
                    className="w-full bg-fw-panel border border-fw-border rounded px-2.5 py-1 text-fw-text focus:outline-none focus:border-fw-accent"
                  />
                </div>
                <p className="text-[10px] text-fw-muted/80 leading-snug">
                  The first person to open a room becomes its host, and decides
                  what everyone else can do.
                </p>
              </div>
            </div>
          )}

          {isHost && room && <RoomAccess room={room} />}

          {/* Online Peers List */}
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px] font-semibold text-fw-muted uppercase tracking-wider mb-1">
              <span>Online Collaborators ({collaborators.length})</span>
            </div>

            {status !== "connected" ? (
              <div className="text-center py-4 text-fw-muted/60 text-[11px]">
                Connect to see other active collaborators on this project.
              </div>
            ) : collaborators.length === 0 ? (
              <div className="text-center py-4 text-fw-muted/60 text-[11px]">
                You are currently the only editor in this room. Share the room name
                and server URL to collaborate!
              </div>
            ) : (
              <div className="divide-y divide-fw-border/60 border border-fw-border rounded overflow-hidden">
                {collaborators.map((c) => (
                  <div
                    key={c.clientId}
                    className="p-2.5 bg-fw-bg flex items-center justify-between"
                  >
                    <div className="flex items-center gap-2.5">
                      <div
                        className="w-6 h-6 rounded-full flex items-center justify-center font-bold text-white text-[10px] shrink-0"
                        style={{ backgroundColor: c.color }}
                      >
                        {c.name.slice(0, 2).toUpperCase()}
                      </div>
                      <div>
                        <div className="font-medium text-fw-text">{c.name}</div>
                        {c.activeConversationId && (
                          <div className="text-[10px] text-fw-muted">
                            Editing active graph
                          </div>
                        )}
                      </div>
                    </div>

                    {(() => {
                      const role = roleOf(c);
                      if (isHost && role && role !== "host" && c.userId) {
                        return (
                          <select
                            value={role}
                            onChange={(e) =>
                              collaborationManager.setUserRole(c.userId!, e.target.value as Role)
                            }
                            className="bg-fw-panel border border-fw-border rounded px-1.5 py-0.5 text-[11px] text-fw-text focus:outline-none focus:border-fw-accent"
                            title="Change what this person can do"
                            aria-label={`Role of ${c.name}`}
                          >
                            {ROLES.filter((r) => r !== "host").map((r) => (
                              <option key={r} value={r} title={ROLE_DESCRIPTIONS[r]}>
                                {ROLE_LABELS[r]}
                              </option>
                            ))}
                          </select>
                        );
                      }
                      return (
                        <span
                          className="text-[10px] bg-green-500/20 text-green-400 border border-green-500/30 rounded px-1.5 py-0.5"
                          title={role ? ROLE_DESCRIPTIONS[role] : undefined}
                        >
                          {role ? ROLE_LABELS[role] : "Active"}
                        </span>
                      );
                    })()}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex justify-end px-4 py-2.5 border-t border-fw-border bg-fw-panel shrink-0">
          <button
            onClick={onClose}
            className="px-3.5 py-1.5 bg-fw-accent text-white rounded text-xs hover:bg-fw-accent-hover transition-colors"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
