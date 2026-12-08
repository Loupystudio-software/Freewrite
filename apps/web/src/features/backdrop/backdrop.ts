import { create } from "zustand";
import { useSettingsStore } from "../../stores/settingsStore";

/**
 * What the page shows behind its canvases, as <html data-backdrop="...">:
 * - absent: the theme's plain background (the default, untouched);
 * - "native": the window itself draws glass (Windows 11 acrylic, macOS vibrancy);
 * - "glass": a painted stand-in for glass, for the browser, Linux, Windows 10
 *   and slower computers;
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
  /** Object URL of the wallpaper picture, kept in IndexedDB on this computer. */
  wallpaperUrl: string | null;
  wallpaperName: string | null;
}

export const useBackdropStore = create<BackdropState>(() => ({
  applied: null,
  nativeGlass: null,
  wallpaperUrl: null,
  wallpaperName: null,
}));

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

let nativeOn = false;
let applyToken = 0;

async function apply(): Promise<void> {
  const token = ++applyToken;
  const s = useSettingsStore.getState();
  const root = document.documentElement;
  const desktop = window.freewriteDesktop;
  const { nativeGlass } = useBackdropStore.getState();

  root.style.setProperty("--fw-backdrop-tint", String(s.backdropTint));
  root.style.setProperty("--fw-wallpaper-blur", `${s.wallpaperBlur}px`);

  const wantNative = s.backdrop === "glass" && s.glassQuality === "auto" && nativeGlass !== null;
  let applied: AppliedBackdrop = null;
  if (s.backdrop === "wallpaper") applied = "wallpaper";
  else if (s.backdrop === "glass") applied = "glass";

  // Only talk to the window when its glass has to change, so the default
  // setting never touches it.
  if (desktop?.setBackdrop && (wantNative || nativeOn)) {
    try {
      nativeOn = await desktop.setBackdrop(wantNative ? "glass" : "plain");
    } catch {
      nativeOn = false;
    }
    if (token !== applyToken) return;
    if (wantNative && nativeOn) applied = "native";
  }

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
  window.freewriteDesktop
    ?.getBackdropSupport?.()
    .then((support) => {
      useBackdropStore.setState({ nativeGlass: support?.glass ?? null });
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
