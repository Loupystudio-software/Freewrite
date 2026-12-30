import type React from "react";
import { AlertTriangle, CheckCircle2, Loader2, RefreshCw, Router } from "lucide-react";

/** Port forwarding state reported by the desktop host (apps/desktop/src/portMapper.cjs). */
export type PortMappingState =
  | "off"
  | "checking"
  | "open"
  | "forwarded"
  | "mapped"
  | "disabled"
  | "conflict"
  | "failed";

export interface PortMappingStatus {
  state: PortMappingState;
  port: number;
  /** Port on this computer, when it differs from the public one. */
  internalPort?: number;
  enabled: boolean;
  message: string | null;
  externalIp: string | null;
  doubleNat: boolean;
}

const sentence = (text: string | null | undefined) =>
  text ? (/[.!?]$/.test(text) ? text : `${text}.`) : "";

interface Props {
  status: PortMappingStatus | null;
  port: number;
  upnpEnabled: boolean;
  busy?: boolean;
  /** Re-runs the check; turns UPnP on first when asked from the "disabled" state. */
  onRetry: (enableUpnp: boolean) => void;
}

/**
 * One line under the host's addresses saying whether people outside the local
 * network can reach this server, and what to do when they can't.
 */
export function PortForwardStatus({ status, port, upnpEnabled, busy, onRetry }: Props) {
  const portLabel = <span className="font-mono text-fw-text">{port}</span>;
  const state = status?.state ?? "checking";
  const inside = status?.internalPort && status.internalPort !== port ? status.internalPort : null;
  const toHere = inside && (
    <>
      {" "}
      to port <span className="font-mono text-fw-text">{inside}</span> of this computer
    </>
  );

  const retry = (label: string, enable = false) => (
    <button
      onClick={() => onRetry(enable)}
      disabled={busy}
      className="inline-flex items-center gap-1 ml-1.5 px-1.5 py-0.5 rounded border border-fw-border text-fw-text hover:border-fw-accent transition-colors disabled:opacity-50"
    >
      <RefreshCw size={9} /> {label}
    </button>
  );

  let icon = <Router size={11} className="text-fw-muted shrink-0 mt-px" />;
  let tone = "text-fw-muted";
  let body: React.ReactNode;

  switch (state) {
    case "checking":
      icon = <Loader2 size={11} className="text-fw-muted shrink-0 mt-px animate-spin" />;
      body = upnpEnabled ? (
        <>Checking port {portLabel} and asking your router to forward it (UPnP)…</>
      ) : (
        <>Checking whether port {portLabel} is reachable from the internet…</>
      );
      break;
    case "mapped":
      icon = <CheckCircle2 size={11} className="text-emerald-400 shrink-0 mt-px" />;
      tone = status?.doubleNat ? "text-amber-300" : "text-emerald-300";
      body = (
        <>
          Your router forwards port {portLabel} to this computer (UPnP). The forward is removed when
          you stop hosting.
          {status?.message && <span className="block text-amber-300">{status.message}</span>}
        </>
      );
      break;
    case "open":
    case "forwarded":
      icon = <CheckCircle2 size={11} className="text-emerald-400 shrink-0 mt-px" />;
      tone = "text-emerald-300";
      body = <>{status?.message ?? "Port is reachable from the internet."} Nothing was changed on your router.</>;
      break;
    case "disabled":
      body = (
        <>
          Teammates outside your network can join once port {portLabel} is forwarded{toHere} on your router.
          {retry("Forward automatically", true)}
        </>
      );
      break;
    case "conflict":
    case "failed":
      icon = <AlertTriangle size={11} className="text-amber-400 shrink-0 mt-px" />;
      tone = "text-amber-300";
      body = (
        <>
          {state === "failed" ? "Automatic port forwarding didn't work: " : ""}
          {sentence(status?.message)}
          {state === "failed" && (
            <> You can still forward port {portLabel}{toHere} by hand in your router's settings.</>
          )}
          {retry("Retry")}
        </>
      );
      break;
    default:
      return null;
  }

  return (
    <div className={`fw-fade-in flex items-start gap-1.5 text-[10px] leading-snug pt-0.5 ${tone}`} role="status">
      {icon}
      <span>{body}</span>
    </div>
  );
}
