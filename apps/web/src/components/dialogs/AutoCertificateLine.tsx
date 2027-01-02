import { AlertTriangle, Check, Copy, Loader2, Lock, RefreshCw } from "lucide-react";
import type { AutoCertificateStatus } from "../../features/collaboration/desktopBridge";

interface Props {
  status: AutoCertificateStatus | null;
  copied: boolean;
  onCopy: (url: string) => void;
  onRetry: () => void;
}

/** The encrypted address to share, or how far getting its certificate is. */
export function AutoCertificateLine({ status, copied, onCopy, onRetry }: Props) {
  if (status?.state === "ready" && status.url) {
    const url = status.url;
    return (
      <div className="fw-fade-in space-y-1">
        <div className="text-[10px] text-fw-muted">
          Share this encrypted address with teammates anywhere. Its certificate renews by itself:
        </div>
        <div className="flex items-center justify-between bg-fw-panel border border-fw-border/60 rounded px-2 py-1 font-mono text-[11px]">
          <span className="flex items-center gap-1.5 text-emerald-300 truncate">
            <Lock size={10} className="shrink-0" aria-label="Encrypted" />
            {url}
          </span>
          <button
            onClick={() => onCopy(url)}
            className="text-fw-muted hover:text-fw-strong ml-2 shrink-0"
            title="Copy URL"
          >
            {copied ? <Check size={12} /> : <Copy size={12} />}
          </button>
        </div>
      </div>
    );
  }

  if (status?.state === "failed") {
    return (
      <div className="fw-fade-in flex items-start gap-1.5 text-[10px] leading-snug text-amber-300" role="status">
        <AlertTriangle size={11} className="shrink-0 mt-px" />
        <span>
          No encrypted address: {status.message} Teammates on your network can still join.
          <button
            onClick={onRetry}
            className="inline-flex items-center gap-1 ml-1.5 px-1.5 py-0.5 rounded border border-fw-border text-fw-text hover:border-fw-accent transition-colors"
          >
            <RefreshCw size={9} /> Try again
          </button>
        </span>
      </div>
    );
  }

  return (
    <div className="flex items-start gap-1.5 text-[10px] leading-snug text-fw-muted" role="status">
      <Loader2 size={11} className="shrink-0 mt-px animate-spin" />
      <span>
        {status?.state === "downloading"
          ? `Downloading Caddy, only needed once (${status.progress ?? 0}%)…`
          : status?.state === "requesting"
          ? "Asking Let's Encrypt for a certificate…"
          : "Preparing an encrypted address…"}
      </span>
    </div>
  );
}
