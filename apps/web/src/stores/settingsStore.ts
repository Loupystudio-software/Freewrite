import { create } from "zustand";

const SNAP_KEY = "fw_snap_to_grid";
const INLINE_FIELD_KEY = "fw_inline_dialogue_field";
const SOUND_ENABLED_KEY = "fw_sound_enabled";
const SOUND_VOLUME_KEY = "fw_sound_volume";
const CLICK_SOUNDS_KEY = "fw_click_sounds";
const MOTION_KEY = "fw_motion";
const UI_THEME_KEY = "fw_ui_theme";
const SOUND_THEME_KEY = "fw_sound_theme";
const REMOTE_VOLUME_KEY = "fw_remote_sound_volume";
const TYPING_SOUNDS_KEY = "fw_typing_sounds";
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

function readFraction(key: string, fallback: number): number {
  const raw = read(key);
  const n = raw === null ? NaN : Number(raw);
  return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : fallback;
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
  /** Id of a theme in SOUND_THEMES. Unknown ids fall back to "modern". */
  soundTheme: string;
  setSoundTheme: (value: string) => void;
  /** Volume of sounds from collaborators' actions, relative to the main volume. */
  remoteSoundVolume: number;
  setRemoteSoundVolume: (value: number) => void;
  typingSounds: boolean;
  setTypingSounds: (value: boolean) => void;
  /** Id of a theme in UI_THEMES. Unknown ids fall back to "default". */
  uiTheme: string;
  setUiTheme: (value: string) => void;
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

  soundVolume: readFraction(SOUND_VOLUME_KEY, 0.6),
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

  soundTheme: read(SOUND_THEME_KEY) ?? "modern",
  setSoundTheme: (value) => {
    write(SOUND_THEME_KEY, value);
    set({ soundTheme: value });
  },

  remoteSoundVolume: readFraction(REMOTE_VOLUME_KEY, 0.5),
  setRemoteSoundVolume: (value) => {
    const v = Math.min(1, Math.max(0, value));
    write(REMOTE_VOLUME_KEY, String(v));
    set({ remoteSoundVolume: v });
  },

  typingSounds: readBool(TYPING_SOUNDS_KEY, false),
  setTypingSounds: (value) => {
    write(TYPING_SOUNDS_KEY, String(value));
    set({ typingSounds: value });
  },

  uiTheme: read(UI_THEME_KEY) ?? "default",
  setUiTheme: (value) => {
    write(UI_THEME_KEY, value);
    set({ uiTheme: value });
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
