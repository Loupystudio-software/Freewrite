import { create } from "zustand";
import { useSettingsStore } from "../../stores/settingsStore";
import type { WindowPlacement } from "../collaboration/desktopBridge";

/**
 * What the page shows behind its canvases, as <html data-backdrop="...">:
 * - absent: the theme's plain background (the default, untouched);
 * - "native": the window itself draws glass (Windows 11 acrylic, macOS vibrancy).
 *   The window gets its glass when it is created, so switching it on or off
 *   applies after a restart; until then the "glass" fallback below shows;
 * - "glass": no real blur (browser, Linux, Windows 10, "Light" quality). The
 *   desktop app shows the desktop picture blurred and lined up with the screen
 *   where it can find it (Windows, most Linux desktops), else a painted stand-in;
 * - "wallpaper": a picture the user picked.
 * Canvases then get a see-through tint of their theme color (index.css).
 */
export type AppliedBackdrop = "native" | "glass" | "wallpaper" | null;

const DB_NAME = "freewrite-wallpaper";
const STORE = "images";
const KEY = "current";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function dbGet(): Promise<Blob | null> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const req = db.transaction(STORE, "readonly").objectStore(STORE).get(KEY);
    req.onsuccess = () => resolve((req.result as Blob | undefined) ?? null);
    req.onerror = () => reject(req.error);
  });
}

async function dbPut(blob: Blob | null): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    if (blob) tx.objectStore(STORE).put(blob, KEY);
    else tx.objectStore(STORE).delete(KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

interface BackdropState {
  applied: AppliedBackdrop;
  /** Real glass the desktop window can draw, if any. */
  nativeGlass: "acrylic" | "vibrancy" | null;
  /** This run's window was created with real glass. */
  nativeActive: boolean;
  /** Real glass saved for the next start. */
  nativeSaved: boolean;
  /** Object URL of the wallpaper picture, kept in IndexedDB on this computer. */
  wallpaperUrl: string | null;
  wallpaperName: string | null;
  /** Object URL of the desktop picture (desktop app, Windows and Linux). */
  desktopUrl: string | null;
  /** Where the page sits on its display, to line the desktop picture up. */
  placement: WindowPlacement | null;
}

export const useBackdropStore = create<BackdropState>(() => ({
  applied: null,
  nativeGlass: null,
  nativeActive: false,
  nativeSaved: false,
  wallpaperUrl: null,
  wallpaperName: null,
  desktopUrl: null,
  placement: null,
}));

let desktopKnown = { path: "", mtimeMs: 0 };
let placementUnsub: (() => void) | null = null;

/** Loads (or refreshes) the desktop picture; drops it when there is none. */
async function loadDesktopWallpaper(): Promise<void> {
  const desktop = window.freewriteDesktop;
  if (!desktop?.getDesktopWallpaper) return;
  try {
    const found = await desktop.getDesktopWallpaper(desktopKnown.path, desktopKnown.mtimeMs);
    const prev = useBackdropStore.getState().desktopUrl;
    if (!found) {
      if (prev) URL.revokeObjectURL(prev);
      desktopKnown = { path: "", mtimeMs: 0 };
      useBackdropStore.setState({ desktopUrl: null });
      return;
    }
    if (!found.data) return; // unchanged
    if (prev) URL.revokeObjectURL(prev);
    desktopKnown = { path: found.path, mtimeMs: found.mtimeMs };
    useBackdropStore.setState({ desktopUrl: URL.createObjectURL(new Blob([found.data])) });
  } catch {
    // Keep whatever we had; the stand-in shows otherwise.
  }
}

/** Follows the window around while the desktop picture is shown. */
function followWindow(on: boolean): void {
  const desktop = window.freewriteDesktop;
  if (!on) {
    placementUnsub?.();
    placementUnsub = null;
    return;
  }
  if (placementUnsub || !desktop?.onWindowPlacement) return;
  placementUnsub = desktop.onWindowPlacement((placement) => useBackdropStore.setState({ placement }));
  desktop.getWindowPlacement?.().then((placement) => useBackdropStore.setState({ placement })).catch(() => {});
}

function showWallpaper(blob: Blob | null): void {
  const prev = useBackdropStore.getState().wallpaperUrl;
  if (prev) URL.revokeObjectURL(prev);
  useBackdropStore.setState({
    wallpaperUrl: blob ? URL.createObjectURL(blob) : null,
    wallpaperName: blob instanceof File ? blob.name : blob ? "Saved picture" : null,
  });
}

/** Saves a picture as the wallpaper (replacing the previous one). */
export async function setWallpaperFile(file: File): Promise<void> {
  if (!file.type.startsWith("image/")) throw new Error("That file is not a picture.");
  await dbPut(file);
  showWallpaper(file);
}

export async function clearWallpaper(): Promise<void> {
  await dbPut(null);
  showWallpaper(null);
}

let applyToken = 0;

async function apply(): Promise<void> {
  const token = ++applyToken;
  const s = useSettingsStore.getState();
  const root = document.documentElement;
  const desktop = window.freewriteDesktop;
  const { nativeGlass, nativeActive, nativeSaved } = useBackdropStore.getState();

  root.style.setProperty("--fw-backdrop-tint", String(s.backdropTint));
  root.style.setProperty("--fw-wallpaper-blur", `${s.wallpaperBlur}px`);

  const wantNative = s.backdrop === "glass" && s.glassQuality === "auto" && nativeGlass !== null;
  let applied: AppliedBackdrop = null;
  if (s.backdrop === "wallpaper") applied = "wallpaper";
  else if (s.backdrop === "glass") applied = "glass";
  // Real glass only where this window was created with it (never switched on
  // a live window: that leaves ghost frames on Windows 11, #117).
  if (wantNative && nativeActive) applied = "native";

  // Save the choice for the next start, only when it changes, so the default
  // setting never touches the window prefs.
  if (desktop?.setBackdrop && nativeGlass !== null && wantNative !== nativeSaved) {
    try {
      if (await desktop.setBackdrop(wantNative ? "glass" : "plain")) {
        useBackdropStore.setState({ nativeSaved: wantNative });
      }
    } catch {
      // Stays as saved; the setting still applies to the page.
    }
    if (token !== applyToken) return;
  }

  // Glass without real blur: the desktop picture, where the desktop app finds one.
  const useDesktop = applied === "glass" && s.glassQuality !== "light" && !!desktop?.getDesktopWallpaper;
  if (useDesktop) await loadDesktopWallpaper();
  if (token !== applyToken) return;
  followWindow(useDesktop);

  if (applied) root.dataset.backdrop = applied;
  else delete root.dataset.backdrop;
  useBackdropStore.setState({ applied });
}

/** Applies the backdrop setting now and whenever it changes. */
export function initBackdrop(): void {
  void apply();
  useSettingsStore.subscribe((state, prev) => {
    if (
      state.backdrop !== prev.backdrop ||
      state.glassQuality !== prev.glassQuality ||
      state.backdropTint !== prev.backdropTint ||
      state.wallpaperBlur !== prev.wallpaperBlur
    ) {
      void apply();
    }
  });
  // The desktop picture may have changed while Freewrite was in the background.
  window.addEventListener("focus", () => {
    if (placementUnsub) void loadDesktopWallpaper();
  });
  window.freewriteDesktop
    ?.getBackdropSupport?.()
    .then((support) => {
      useBackdropStore.setState({
        nativeGlass: support?.glass ?? null,
        nativeActive: support?.active === true,
        nativeSaved: support?.saved === true,
      });
      if (support?.glass) void apply();
    })
    .catch(() => {});
  if (typeof indexedDB !== "undefined") {
    dbGet()
      .then((blob) => {
        if (blob) showWallpaper(blob);
      })
      .catch(() => {});
  }
}
