import React from "react";
import { Download, ExternalLink, Globe } from "lucide-react";

const HTML_EXPORT_ISSUE = "https://github.com/Loupystudio-software/Freewrite/issues/24";

/** Placeholder for the HTML export (issue #24): says what is planned until the export exists. */
export function HtmlExportTab() {
  return (
    <div className="space-y-4">
      <p className="text-fw-muted text-[11px] leading-relaxed">
        Turn your conversations into a playable demo: one HTML file that opens in a web browser, to share with
        playtesters without Unity or your project file.
      </p>

      <div className="p-3 bg-fw-bg rounded border border-fw-border flex flex-col space-y-3">
        <div>
          <div className="flex items-center gap-1.5 font-semibold text-fw-text mb-1">
            <Globe size={15} className="text-fw-accent" />
            <span>Playable demo (.html)</span>
            <span className="ml-auto px-1.5 py-0.5 rounded border border-fw-border text-[10px] font-normal text-fw-muted">
              Coming soon
            </span>
          </div>
          <p className="text-[10px] text-fw-muted leading-relaxed">
            This export isn't ready yet. Until then, you can play a conversation in Freewrite with the Simulate button.
          </p>
        </div>
        <button
          disabled
          className="flex items-center justify-center gap-1.5 w-full py-1.5 bg-fw-panel border border-fw-border text-fw-muted rounded font-medium text-xs opacity-60 cursor-not-allowed"
        >
          <Download size={13} />
          <span>Download .html</span>
        </button>
      </div>

      <a
        href={HTML_EXPORT_ISSUE}
        target="_blank"
        rel="noreferrer"
        className="inline-flex items-center gap-1 text-[11px] text-fw-accent hover:underline"
      >
        <ExternalLink size={11} />
        Follow its progress on GitHub
      </a>
    </div>
  );
}
