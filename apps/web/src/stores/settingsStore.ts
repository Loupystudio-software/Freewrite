import { create } from "zustand";

const SNAP_KEY = "fw_snap_to_grid";
const INLINE_FIELD_KEY = "fw_inline_dialogue_field";

/**
 * Which line of a dialogue node double-click editing on the canvas changes:
 * the spoken line (dialogueText) or the choice line (menuText).
 */
export type InlineDialogueField = "dialogueText" | "menuText";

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

function readInlineFieldSetting(): InlineDialogueField {
  try {
    return localStorage.getItem(INLINE_FIELD_KEY) === "menuText" ? "menuText" : "dialogueText";
  } catch {
    return "dialogueText";
  }
}

interface SettingsStoreState {
  snapToGrid: boolean;
  setSnapToGrid: (value: boolean) => void;
  toggleSnapToGrid: () => void;
  inlineDialogueField: InlineDialogueField;
  setInlineDialogueField: (value: InlineDialogueField) => void;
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

  inlineDialogueField: readInlineFieldSetting(),

  setInlineDialogueField: (value) => {
    try {
      localStorage.setItem(INLINE_FIELD_KEY, value);
    } catch {
      // Storage unavailable: keep the setting for this session only.
    }
    set({ inlineDialogueField: value });
  },
}));
