import { create } from "zustand";

const SNAP_KEY = "fw_snap_to_grid";
const INLINE_FIELD_KEY = "fw_inline_dialogue_field";
const SOUND_ENABLED_KEY = "fw_sound_enabled";
const SOUND_VOLUME_KEY = "fw_sound_volume";
const CLICK_SOUNDS_KEY = "fw_click_sounds";
const MOTION_KEY = "fw_motion";
const COLLAB_ALERTS_KEY = "fw_collab_alerts";
const SERVER_URL_KEY = "fw_collab_server_url";
/** Shared with the Collaborate dialog, which reads and writes the same key. */
export const HOST_PORT_KEY = "fw_collab_port";

/**
 * Which line of a dialogue node double-click editing on the canvas changes:
 * the spoken line (dialogueText) or the choice line (menuText).
 */
export type InlineDialogueField = "dialogueText" | "menuText";

/**
 * How much the interface animates. "system" follows the operating system's
 * reduced-motion preference; the other two override it.
 */
export type MotionPreference = "system" | "reduced" | "full";

/** Grid spacing of the dialogue canvas, shared by the background dots and snapping. */
export const CANVAS_GRID_SIZE = 20;

export const DEFAULT_HOST_PORT = 1234;

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Storage unavailable: keep the setting for this session only.
  }
}

function readBool(key: string, fallback: boolean): boolean {
  const raw = read(key);
  return raw === null ? fallback : raw === "true";
}

function readVolume(): number {
  const raw = read(SOUND_VOLUME_KEY);
  const n = raw === null ? NaN : Number(raw);
  return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0.6;
}

function readMotion(): MotionPreference {
  const raw = read(MOTION_KEY);
  return raw === "reduced" || raw === "full" ? raw : "system";
}

function readPort(): number {
  const n = Number(read(HOST_PORT_KEY));
  return n >= 1 && n <= 65535 ? n : DEFAULT_HOST_PORT;
}

interface SettingsStoreState {
  // Local: dialogue editor
  snapToGrid: boolean;
  setSnapToGrid: (value: boolean) => void;
  toggleSnapToGrid: () => void;
  inlineDialogueField: InlineDialogueField;
  setInlineDialogueField: (value: InlineDialogueField) => void;

  // Local: sound and motion
  soundEnabled: boolean;
  setSoundEnabled: (value: boolean) => void;
  soundVolume: number;
  setSoundVolume: (value: number) => void;
  clickSounds: boolean;
  setClickSounds: (value: boolean) => void;
  motion: MotionPreference;
  setMotion: (value: MotionPreference) => void;

  // Collaboration
  collabAlerts: boolean;
  setCollabAlerts: (value: boolean) => void;

  // Server / host
  defaultServerUrl: string;
  setDefaultServerUrl: (value: string) => void;
  hostPort: number;
  setHostPort: (value: number) => void;
}

export const useSettingsStore = create<SettingsStoreState>((set, get) => ({
  snapToGrid: readBool(SNAP_KEY, true),
  setSnapToGrid: (value) => {
    write(SNAP_KEY, String(value));
    set({ snapToGrid: value });
  },
  toggleSnapToGrid: () => get().setSnapToGrid(!get().snapToGrid),

  inlineDialogueField: read(INLINE_FIELD_KEY) === "menuText" ? "menuText" : "dialogueText",
  setInlineDialogueField: (value) => {
    write(INLINE_FIELD_KEY, value);
    set({ inlineDialogueField: value });
  },

  soundEnabled: readBool(SOUND_ENABLED_KEY, true),
  setSoundEnabled: (value) => {
    write(SOUND_ENABLED_KEY, String(value));
    set({ soundEnabled: value });
  },

  soundVolume: readVolume(),
  setSoundVolume: (value) => {
    const v = Math.min(1, Math.max(0, value));
    write(SOUND_VOLUME_KEY, String(v));
    set({ soundVolume: v });
  },

  clickSounds: readBool(CLICK_SOUNDS_KEY, true),
  setClickSounds: (value) => {
    write(CLICK_SOUNDS_KEY, String(value));
    set({ clickSounds: value });
  },

  motion: readMotion(),
  setMotion: (value) => {
    write(MOTION_KEY, value);
    set({ motion: value });
  },

  collabAlerts: readBool(COLLAB_ALERTS_KEY, true),
  setCollabAlerts: (value) => {
    write(COLLAB_ALERTS_KEY, String(value));
    set({ collabAlerts: value });
  },

  defaultServerUrl: read(SERVER_URL_KEY) ?? "",
  setDefaultServerUrl: (value) => {
    const v = value.trim();
    write(SERVER_URL_KEY, v);
    set({ defaultServerUrl: v });
  },

  hostPort: readPort(),
  setHostPort: (value) => {
    const p = Math.max(1, Math.min(65535, Math.round(value) || DEFAULT_HOST_PORT));
    write(HOST_PORT_KEY, String(p));
    set({ hostPort: p });
  },
}));
