import React from "react";
import { Minus, Square, Copy, X } from "lucide-react";
import { useWindowChrome } from "../../features/window/windowChrome";

/**
 * Minimize / maximize / close at the right end of the top bar, shown in the
 * desktop app on Windows and Linux when the system title bar is hidden.
 */
export function WindowControls() {
  const hidden = useWindowChrome((s) => s.hidden);
  const maximized = useWindowChrome((s) => s.maximized);
  const desktop = window.freewriteDesktop;
  if (!hidden || !desktop?.windowControl || desktop.platform === "darwin") return null;

  const button =
    "fw-window-control h-10 w-11 flex items-center justify-center text-fw-muted hover:text-fw-text hover:bg-fw-text/10 transition-colors";
  return (
    <div className="flex items-stretch -mr-3 ml-1 self-stretch" data-sound="off">
      <button className={button} onClick={() => desktop.windowControl?.("minimize")} title="Minimize" aria-label="Minimize">
        <Minus size={15} />
      </button>
      <button
        className={button}
        onClick={() => desktop.windowControl?.("toggle-maximize")}
        title={maximized ? "Restore" : "Maximize"}
        aria-label={maximized ? "Restore" : "Maximize"}
      >
        {maximized ? <Copy size={12} className="-scale-x-100" /> : <Square size={12} />}
      </button>
      <button
        className={`${button} hover:!bg-red-600 hover:!text-white`}
        onClick={() => desktop.windowControl?.("close")}
        title="Close"
        aria-label="Close"
      >
        <X size={16} />
      </button>
    </div>
  );
}
