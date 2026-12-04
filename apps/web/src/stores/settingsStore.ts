import { create } from "zustand";

const SNAP_KEY = "fw_snap_to_grid";

/** Grid spacing of the dialogue canvas, shared by the background dots and snapping. */
export const CANVAS_GRID_SIZE = 20;

function readSnapSetting(): boolean {
  try {
    const raw = localStorage.getItem(SNAP_KEY);
    return raw === null ? true : raw === "true";
  } catch {
    return true;
  }
}

interface SettingsStoreState {
  snapToGrid: boolean;
  setSnapToGrid: (value: boolean) => void;
  toggleSnapToGrid: () => void;
}

export const useSettingsStore = create<SettingsStoreState>((set, get) => ({
  snapToGrid: readSnapSetting(),

  setSnapToGrid: (value) => {
    try {
      localStorage.setItem(SNAP_KEY, String(value));
    } catch {
      // Storage unavailable: keep the setting for this session only.
    }
    set({ snapToGrid: value });
  },

  toggleSnapToGrid: () => get().setSnapToGrid(!get().snapToGrid),
}));
