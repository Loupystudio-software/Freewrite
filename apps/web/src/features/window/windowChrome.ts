import { create } from "zustand";

/**
 * Desktop app only: the system title bar can be hidden (Settings > Local).
 * It is chosen when the window is created, so a change applies after a restart.
 * While hidden, the top bar drags the window and, on Windows and Linux, holds
 * minimize / maximize / close (on macOS the traffic lights stay).
 * Sets <html data-frameless="controls|mac"> so the CSS can make room.
 */
interface WindowChromeState {
  /** The desktop app can hide its title bar (false in the browser). */
  available: boolean;
  /** Hidden in this run. */
  hidden: boolean;
  /** Saved choice, applied on the next start. */
  saved: boolean;
  maximized: boolean;
}

export const useWindowChrome = create<WindowChromeState>(() => ({
  available: false,
  hidden: false,
  saved: false,
  maximized: false,
}));

export function initWindowChrome(): void {
  const desktop = window.freewriteDesktop;
  if (!desktop?.getWindowChrome) return;
  desktop
    .getWindowChrome()
    .then((chrome) => {
      useWindowChrome.setState({
        available: true,
        hidden: chrome.hideTitleBar,
        saved: chrome.savedHideTitleBar,
        maximized: chrome.maximized,
      });
      if (chrome.hideTitleBar) {
        document.documentElement.dataset.frameless = desktop.platform === "darwin" ? "mac" : "controls";
      }
    })
    .catch(() => {});
  desktop.onWindowState?.((state) => useWindowChrome.setState({ maximized: state.maximized || state.fullScreen }));
}

export async function saveHideTitleBar(hide: boolean): Promise<boolean> {
  const ok = (await window.freewriteDesktop?.setHideTitleBar?.(hide)) ?? false;
  if (ok) useWindowChrome.setState({ saved: hide });
  return ok;
}
