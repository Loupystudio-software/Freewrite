import { create } from "zustand";
import { parseTrailChoice, type TrailChoice } from "../features/cursors/cursorTrails";
import type { UpdateChannel } from "../features/version/updates";
import { APP_VERSION } from "../features/version/version";
import { parseGraphFlow, type GraphFlow } from "../features/canvas/flowTypes";

const SNAP_KEY = "fw_snap_to_grid";
const SHOW_MINIMAP_KEY = "fw_show_minimap";
const SIMULATOR_PORTRAITS_KEY = "fw_simulator_portraits";
const LINK_PREVIEWS_KEY = "fw_link_previews";
const PAUSE_IDLE_WEBSITES_KEY = "fw_pause_idle_websites";
const GRAPH_FLOW_KEY = "fw_graph_flow";
const TITLE_CENTERED_KEY = "fw_title_centered";
const TOP_BAR_LABELS_KEY = "fw_top_bar_labels";
const FOCUS_MODE_KEY = "fw_focus_mode";
const BACKDROP_KEY = "fw_backdrop";
const GLASS_QUALITY_KEY = "fw_glass_quality";
const BACKDROP_TINT_KEY = "fw_backdrop_tint";
const WALLPAPER_BLUR_KEY = "fw_wallpaper_blur";
const QUICK_NOTES_KIND_KEY = "fw_quick_notes_kind";
const QUICK_NOTES_SIZE_KEY = "fw_quick_notes_size";
/** Recent-file key of the project pinned for quick notes (features/welcome/quickNotes.ts). */
export const QUICK_NOTES_PIN_KEY = "fw_quick_notes";
const IDLE_ANIMATIONS_KEY = "fw_idle_animations";
const GRID_PARALLAX_KEY = "fw_grid_parallax";
const UPDATE_CHANNEL_KEY = "fw_update_channel";
const SHIFT_DRAG_KEY = "fw_shift_drag_same_actor";
const INLINE_FIELD_KEY = "fw_inline_dialogue_field";
const SOUND_ENABLED_KEY = "fw_sound_enabled";
const SOUND_VOLUME_KEY = "fw_sound_volume";
const CLICK_SOUNDS_KEY = "fw_click_sounds";
const MOTION_KEY = "fw_motion";
const UI_THEME_KEY = "fw_ui_theme";
const SOUND_THEME_KEY = "fw_sound_theme";
const REMOTE_VOLUME_KEY = "fw_remote_sound_volume";
const TYPING_SOUNDS_KEY = "fw_typing_sounds";
export const TYPING_STYLE_KEY = "fw_typing_style";
export const VOICE_PITCH_KEY = "fw_voice_pitch";
const VOICE_SPEED_KEY = "fw_voice_speed";
export const VOICE_BANK_KEY = "fw_voice_bank";
const VOICE_VOLUME_KEY = "fw_voice_volume";
const MOTION_SOUNDS_KEY = "fw_motion_sounds";
const HOVER_TYPING_KEY = "fw_hover_typing_sound";
const COLLAB_ALERTS_KEY = "fw_collab_alerts";
const SHOW_CURSORS_KEY = "fw_show_cursors";
const CURSOR_LABELS_KEY = "fw_cursor_labels";
const CURSOR_ROLE_TAGS_KEY = "fw_cursor_role_tags";
const CURSOR_COLOR_MODE_KEY = "fw_cursor_color_mode";
const ACTION_EFFECTS_KEY = "fw_action_effects";
const ACTION_SOUNDS_KEY = "fw_action_sounds";
const DISTANCE_SOUND_KEY = "fw_distance_sound";
const CURSOR_SKIN_KEY = "fw_cursor_skin";
const SKIN_OWN_POINTER_KEY = "fw_skin_own_pointer";
const CURSOR_ANIMATIONS_KEY = "fw_cursor_animations";
const STREAK_EFFECT_KEY = "fw_streak_effect";
const CLICK_EFFECTS_KEY = "fw_click_effects";
const SHOW_SKINS_KEY = "fw_show_skins";
const OFFSCREEN_MARKERS_KEY = "fw_offscreen_markers";
const SIDEBAR_RUMBLE_KEY = "fw_sidebar_rumble";
const SHOW_TRAILS_KEY = "fw_show_trails";
/** Shared with collaborationManager, which reads it for the awareness user. */
export const CURSOR_TRAIL_KEY = "fw_cursor_trail";
const OWN_TRAIL_KEY = "fw_own_trail";
const FILE_BADGES_KEY = "fw_file_badges";
const SERVER_URL_KEY = "fw_collab_server_url";
/** Shared with the Collaborate dialog, which reads and writes the same key. */
export const HOST_PORT_KEY = "fw_collab_port";
const HOST_UPNP_KEY = "fw_host_upnp";
const HOST_SECURE_KEY = "fw_host_secure";
const HOST_AUTO_CERT_KEY = "fw_host_auto_cert";
const HOST_CERT_KEY = "fw_host_cert_path";
const HOST_KEY_KEY = "fw_host_key_path";
const HOST_DISCORD_PUBLIC_KEY = "fw_host_discord_public";
const DISCORD_PRESENCE_KEY = "fw_discord_presence";
const DISCORD_SHOW_PROJECT_KEY = "fw_discord_show_project";
const DISCORD_SHOW_THEME_KEY = "fw_discord_show_theme";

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

/**
 * What shows behind canvases (conversations, documents, locations...):
 * the theme's plain background, glass, or a picture of your choice.
 */
export type BackdropMode = "plain" | "glass" | "wallpaper";

/**
 * "auto" uses the system's real blur where the window supports it (Windows 11,
 * macOS) and a painted stand-in elsewhere; "light" always uses the stand-in,
 * which costs nothing to draw.
 */
/** auto = real glass where the window can draw it, else the desktop picture;
 *  desktop = always the desktop picture; light = painted stand-in. */
export type GlassQuality = "auto" | "desktop" | "light";

/** How remote cursors are colored: each user's own color, their role's color, or one shared color. */
export type CursorColorMode = "user" | "role" | "single";

/** Grid spacing of the dialogue canvas, shared by the background dots and snapping. */
export const CANVAS_GRID_SIZE = 20;

export const DEFAULT_HOST_PORT = 1234;

export type TopBarLabels = "auto" | "small" | "full";

/** Canvas grid parallax (issue #164): how far the grid follows the local pointer. */
/** Typing sound (issue #157): soft key ticks, or an animalese-style babbling voice. */
export type TypingStyle = "ticks" | "voice";
export type VoiceSpeed = "calm" | "normal" | "chatty";

export function parseTypingStyle(value: string | null): TypingStyle {
  return value === "voice" ? "voice" : "ticks";
}

/** Sound of the typing voice: sample banks (public/voices) or the built-in synth. */
export type VoiceBank = "nova" | "onyx" | "classic" | "synth";

export function parseVoiceBank(value: unknown): VoiceBank {
  return value === "onyx" || value === "classic" || value === "synth" ? value : "nova";
}

export function parseVoiceSpeed(value: string | null): VoiceSpeed {
  return value === "calm" || value === "chatty" ? value : "normal";
}

/** Voice pitch in semitones, -12 to 12. */
export function parseVoicePitch(value: string | null): number {
  const n = value === null ? NaN : Math.round(Number(value));
  return Number.isFinite(n) ? Math.max(-12, Math.min(12, n)) : 0;
}

/** What the welcome screen's quick notes show (#180): a moodboard, or the text notepad. */
export type QuickNotesKind = "moodboard" | "document";
export type QuickNotesSize = "small" | "medium" | "large";

export function parseQuickNotesSize(value: string | null): QuickNotesSize {
  return value === "small" || value === "large" ? value : "medium";
}

/**
 * Moodboard by default. A project pinned before moodboards were an option
 * keeps its text notes; the answer is stored, so a later pin doesn't count.
 */
function readQuickNotesKind(): QuickNotesKind {
  const raw = read(QUICK_NOTES_KIND_KEY);
  if (raw === "moodboard" || raw === "document") return raw;
  const kind = read(QUICK_NOTES_PIN_KEY) ? "document" : "moodboard";
  write(QUICK_NOTES_KIND_KEY, kind);
  return kind;
}

export type GridParallax = "off" | "subtle" | "strong";

export function parseGridParallax(value: string | null): GridParallax {
  return value === "subtle" || value === "strong" ? value : "off";
}

export function parseTopBarLabels(value: string | null): TopBarLabels {
  return value === "small" || value === "full" ? value : "auto";
}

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

/** Default update channel: the one the running build came from (nightly or beta). */
function readUpdateChannel(): UpdateChannel {
  const v = read(UPDATE_CHANNEL_KEY);
  if (v === "stable" || v === "beta" || v === "nightly" || v === "off") return v;
  return /n\d+$/.test(APP_VERSION) ? "nightly" : "beta";
}

interface SettingsStoreState {
  // Local: dialogue editor
  snapToGrid: boolean;
  setSnapToGrid: (value: boolean) => void;
  toggleSnapToGrid: () => void;
  /** Minimap in the corner of the conversation canvas; toggled from the canvas controls. */
  showMinimap: boolean;
  toggleMinimap: () => void;
  /** Actor portraits next to the lines of the dialogue simulator. */
  simulatorPortraits: boolean;
  toggleSimulatorPortraits: () => void;
  /**
   * Bare links to X posts and other websites preview under their line (#107).
   * Loading one tells that site the link was opened, so it can be turned off.
   */
  linkPreviews: boolean;
  setLinkPreviews: (value: boolean) => void;
  /** Embedded websites nobody is using stop drawing until they are used again (#185). */
  pauseIdleWebsites: boolean;
  setPauseIdleWebsites: (value: boolean) => void;
  /** Which way conversation graphs read, unless the room's host set one for everyone. */
  graphFlow: GraphFlow;
  setGraphFlow: (value: GraphFlow) => void;
  /**
   * A link dropped on empty canvas creates an entry with the same actor, or
   * with Shift the other participant. When true, the two are swapped.
   */
  shiftDragSameActor: boolean;
  setShiftDragSameActor: (value: boolean) => void;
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
  typingStyle: TypingStyle;
  setTypingStyle: (value: TypingStyle) => void;
  /** Typing voice pitch in semitones (-12 to 12). Collaborators hear it too. */
  voicePitch: number;
  setVoicePitch: (value: number) => void;
  voiceBank: VoiceBank;
  setVoiceBank: (value: VoiceBank) => void;
  voiceSpeed: VoiceSpeed;
  setVoiceSpeed: (value: VoiceSpeed) => void;
  /** Typing voice loudness, 0 to 1, on top of the master volume. */
  voiceVolume: number;
  setVoiceVolume: (value: number) => void;
  /** Sounds for dragging, scrolling and picking from dropdown menus. */
  motionSounds: boolean;
  setMotionSounds: (value: boolean) => void;
  /** Faint typing when hovering a sidebar file a collaborator is typing in. */
  hoverTypingSound: boolean;
  setHoverTypingSound: (value: boolean) => void;
  /** Id of a theme in UI_THEMES. Unknown ids fall back to "default". */
  uiTheme: string;
  setUiTheme: (value: string) => void;
  motion: MotionPreference;
  setMotion: (value: MotionPreference) => void;
  /** Project name in the middle of the top bar instead of on the left. */
  titleCentered: boolean;
  setTitleCentered: (value: boolean) => void;
  /**
   * Button names in the top bar (issue #122): "full" always shows them, "small"
   * shows icons only (names on hover), "auto" hides them when the window is too
   * narrow to fit them.
   */
  topBarLabels: TopBarLabels;
  setTopBarLabels: (value: TopBarLabels) => void;
  /** Focus (issue #123): side panels hidden so the center view fills the window. */
  focusMode: boolean;
  setFocusMode: (value: boolean) => void;
  backdrop: BackdropMode;
  setBackdrop: (value: BackdropMode) => void;
  glassQuality: GlassQuality;
  setGlassQuality: (value: GlassQuality) => void;
  /** How much of the theme's canvas color covers the glass or picture (0 to 0.9). */
  backdropTint: number;
  setBackdropTint: (value: number) => void;
  /** Blur of the wallpaper picture, in pixels. */
  wallpaperBlur: number;
  setWallpaperBlur: (value: number) => void;
  /** A small animation (sleepy Z's) after 5 minutes without input. */
  /** Background grid shifts a little with the local pointer (#164). Never synced. */
  gridParallax: GridParallax;
  setGridParallax: (value: GridParallax) => void;
  idleAnimations: boolean;
  setIdleAnimations: (value: boolean) => void;
  quickNotesKind: QuickNotesKind;
  setQuickNotesKind: (value: QuickNotesKind) => void;
  /** Size of the quick notes moodboard on the welcome screen. */
  quickNotesSize: QuickNotesSize;
  setQuickNotesSize: (value: QuickNotesSize) => void;

  // Local: updates
  /** Which releases to look for on startup; "off" never checks. */
  updateChannel: UpdateChannel;
  setUpdateChannel: (value: UpdateChannel) => void;

  // Collaboration
  collabAlerts: boolean;
  setCollabAlerts: (value: boolean) => void;

  showCursors: boolean;
  setShowCursors: (value: boolean) => void;
  cursorLabels: boolean;
  setCursorLabels: (value: boolean) => void;
  /** Show each person's role next to their name on cursor labels. */
  cursorRoleTags: boolean;
  setCursorRoleTags: (value: boolean) => void;
  cursorColorMode: CursorColorMode;
  setCursorColorMode: (value: CursorColorMode) => void;
  /** Ripples where collaborators click. */
  actionEffects: boolean;
  setActionEffects: (value: boolean) => void;
  /** A soft sound for collaborators' clicks. */
  actionSounds: boolean;
  setActionSounds: (value: boolean) => void;
  /** Collaborators' sounds get quieter the further they are from your pointer. */
  distanceSound: boolean;
  setDistanceSound: (value: boolean) => void;

  /** Id of your cursor style (features/cursors/cursorSkins.ts), seen by collaborators. */
  cursorSkin: string;
  setCursorSkin: (value: string) => void;
  /** Also use your cursor style for your own mouse pointer. */
  skinOwnPointer: boolean;
  setSkinOwnPointer: (value: boolean) => void;
  /** Idle animations of cursor styles (twinkle, bob, sway...). */
  cursorAnimations: boolean;
  setCursorAnimations: (value: boolean) => void;
  /** A shine after writing steadily for a while, on your fields and your cursor for others. */
  streakEffect: boolean;
  setStreakEffect: (value: boolean) => void;
  /** Small rings where you click, and a shake when you click very fast. */
  clickEffects: boolean;
  setClickEffects: (value: boolean) => void;
  /** Show collaborators' cursor styles; off draws everyone with the plain arrow. */
  showSkins: boolean;
  setShowSkins: (value: boolean) => void;
  /** Markers at the edge of the view for collaborators' clicks you can't see. */
  offscreenMarkers: boolean;
  setOffscreenMarkers: (value: boolean) => void;
  /** Sidebar items shake a little when a collaborator works in that file. */
  sidebarRumble: boolean;
  setSidebarRumble: (value: boolean) => void;
  /** Draw the trails collaborators' cursors leave behind them. */
  showTrails: boolean;
  setShowTrails: (value: boolean) => void;
  /** Your trail, seen by collaborators: "auto" follows your cursor style. */
  cursorTrail: TrailChoice;
  setCursorTrail: (value: TrailChoice) => void;
  /** Also draw your trail behind your own mouse pointer. */
  ownTrail: boolean;
  setOwnTrail: (value: boolean) => void;
  /** Collaborator badges next to the files they have open, in the sidebar. */
  fileBadges: boolean;
  setFileBadges: (value: boolean) => void;

  // Server / host
  defaultServerUrl: string;
  setDefaultServerUrl: (value: string) => void;
  hostPort: number;
  setHostPort: (value: number) => void;
  /** Ask the router to forward the host port (UPnP) while hosting. Off by default. */
  hostUpnp: boolean;
  setHostUpnp: (value: boolean) => void;
  /** With hostSecure: get a certificate automatically (Caddy + Let's Encrypt). Off by default. */
  hostAutoCert: boolean;
  setHostAutoCert: (value: boolean) => void;
  /** Host over WSS with the certificate below. Off by default (plain ws://). */
  hostSecure: boolean;
  setHostSecure: (value: boolean) => void;
  /** PEM certificate (may include the chain) and private key, on this computer. */
  hostCertPath: string;
  setHostCertPath: (value: string) => void;
  hostKeyPath: string;
  setHostKeyPath: (value: string) => void;
  /** Rooms you host show a Join button on Discord when they have no password. Off by default. */
  hostDiscordPublic: boolean;
  setHostDiscordPublic: (value: boolean) => void;

  // Discord (desktop app)
  /** Show what you're working on in your Discord status. */
  discordPresence: boolean;
  setDiscordPresence: (value: boolean) => void;
  /** Show the project's name, or only "Working on a project". */
  discordShowProject: boolean;
  setDiscordShowProject: (value: boolean) => void;
  /** Small icon: the current theme's logo, with its name on hover. Off by default. */
  discordShowTheme: boolean;
  setDiscordShowTheme: (value: boolean) => void;
}

export const useSettingsStore = create<SettingsStoreState>((set, get) => ({
  snapToGrid: readBool(SNAP_KEY, true),
  setSnapToGrid: (value) => {
    write(SNAP_KEY, String(value));
    set({ snapToGrid: value });
  },
  toggleSnapToGrid: () => get().setSnapToGrid(!get().snapToGrid),
  graphFlow: parseGraphFlow(read(GRAPH_FLOW_KEY)) ?? "down",
  setGraphFlow: (value) => {
    write(GRAPH_FLOW_KEY, value);
    set({ graphFlow: value });
  },
  showMinimap: readBool(SHOW_MINIMAP_KEY, true),
  toggleMinimap: () => {
    const value = !get().showMinimap;
    write(SHOW_MINIMAP_KEY, String(value));
    set({ showMinimap: value });
  },
  simulatorPortraits: readBool(SIMULATOR_PORTRAITS_KEY, false),
  toggleSimulatorPortraits: () => {
    const value = !get().simulatorPortraits;
    write(SIMULATOR_PORTRAITS_KEY, String(value));
    set({ simulatorPortraits: value });
  },
  linkPreviews: readBool(LINK_PREVIEWS_KEY, true),
  setLinkPreviews: (value) => {
    write(LINK_PREVIEWS_KEY, String(value));
    set({ linkPreviews: value });
  },
  pauseIdleWebsites: readBool(PAUSE_IDLE_WEBSITES_KEY, true),
  setPauseIdleWebsites: (value) => {
    write(PAUSE_IDLE_WEBSITES_KEY, String(value));
    set({ pauseIdleWebsites: value });
  },
  shiftDragSameActor: readBool(SHIFT_DRAG_KEY, false),
  setShiftDragSameActor: (value) => {
    write(SHIFT_DRAG_KEY, String(value));
    set({ shiftDragSameActor: value });
  },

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
  typingStyle: parseTypingStyle(read(TYPING_STYLE_KEY)),
  setTypingStyle: (value) => {
    write(TYPING_STYLE_KEY, value);
    set({ typingStyle: value });
  },
  voicePitch: parseVoicePitch(read(VOICE_PITCH_KEY)),
  setVoicePitch: (value) => {
    const v = parseVoicePitch(String(value));
    write(VOICE_PITCH_KEY, String(v));
    set({ voicePitch: v });
  },
  voiceBank: parseVoiceBank(read(VOICE_BANK_KEY)),
  setVoiceBank: (value) => {
    write(VOICE_BANK_KEY, value);
    set({ voiceBank: value });
  },
  voiceSpeed: parseVoiceSpeed(read(VOICE_SPEED_KEY)),
  setVoiceSpeed: (value) => {
    write(VOICE_SPEED_KEY, value);
    set({ voiceSpeed: value });
  },
  voiceVolume: readFraction(VOICE_VOLUME_KEY, 0.7),
  setVoiceVolume: (value) => {
    const v = Math.min(1, Math.max(0, value));
    write(VOICE_VOLUME_KEY, String(v));
    set({ voiceVolume: v });
  },

  motionSounds: readBool(MOTION_SOUNDS_KEY, true),
  setMotionSounds: (value) => {
    write(MOTION_SOUNDS_KEY, String(value));
    set({ motionSounds: value });
  },

  hoverTypingSound: readBool(HOVER_TYPING_KEY, true),
  setHoverTypingSound: (value) => {
    write(HOVER_TYPING_KEY, String(value));
    set({ hoverTypingSound: value });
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

  titleCentered: readBool(TITLE_CENTERED_KEY, false),
  setTitleCentered: (value) => {
    write(TITLE_CENTERED_KEY, String(value));
    set({ titleCentered: value });
  },
  topBarLabels: parseTopBarLabels(read(TOP_BAR_LABELS_KEY)),
  setTopBarLabels: (value) => {
    write(TOP_BAR_LABELS_KEY, value);
    set({ topBarLabels: value });
  },
  focusMode: readBool(FOCUS_MODE_KEY, false),
  setFocusMode: (value) => {
    write(FOCUS_MODE_KEY, String(value));
    set({ focusMode: value });
  },
  backdrop: ((v) => (v === "glass" || v === "wallpaper" ? v : "plain"))(read(BACKDROP_KEY)),
  setBackdrop: (value) => {
    write(BACKDROP_KEY, value);
    set({ backdrop: value });
  },
  glassQuality: ((v) => (v === "light" || v === "desktop" ? v : "auto"))(read(GLASS_QUALITY_KEY)),
  setGlassQuality: (value) => {
    write(GLASS_QUALITY_KEY, value);
    set({ glassQuality: value });
  },
  backdropTint: Math.min(0.9, readFraction(BACKDROP_TINT_KEY, 0.55)),
  setBackdropTint: (value) => {
    const v = Math.min(0.9, Math.max(0, value));
    write(BACKDROP_TINT_KEY, String(v));
    set({ backdropTint: v });
  },
  wallpaperBlur: ((n) => (Number.isFinite(n) ? Math.min(40, Math.max(0, n)) : 0))(Number(read(WALLPAPER_BLUR_KEY) ?? 0)),
  setWallpaperBlur: (value) => {
    const v = Math.min(40, Math.max(0, Math.round(value)));
    write(WALLPAPER_BLUR_KEY, String(v));
    set({ wallpaperBlur: v });
  },
  gridParallax: parseGridParallax(read(GRID_PARALLAX_KEY)),
  setGridParallax: (value) => {
    write(GRID_PARALLAX_KEY, value);
    set({ gridParallax: value });
  },
  idleAnimations: readBool(IDLE_ANIMATIONS_KEY, true),
  setIdleAnimations: (value) => {
    write(IDLE_ANIMATIONS_KEY, String(value));
    set({ idleAnimations: value });
  },
  quickNotesKind: readQuickNotesKind(),
  setQuickNotesKind: (value) => {
    write(QUICK_NOTES_KIND_KEY, value);
    set({ quickNotesKind: value });
  },
  quickNotesSize: parseQuickNotesSize(read(QUICK_NOTES_SIZE_KEY)),
  setQuickNotesSize: (value) => {
    write(QUICK_NOTES_SIZE_KEY, value);
    set({ quickNotesSize: value });
  },

  updateChannel: readUpdateChannel(),
  setUpdateChannel: (value) => {
    write(UPDATE_CHANNEL_KEY, value);
    set({ updateChannel: value });
  },

  collabAlerts: readBool(COLLAB_ALERTS_KEY, true),
  setCollabAlerts: (value) => {
    write(COLLAB_ALERTS_KEY, String(value));
    set({ collabAlerts: value });
  },

  showCursors: readBool(SHOW_CURSORS_KEY, true),
  setShowCursors: (value) => {
    write(SHOW_CURSORS_KEY, String(value));
    set({ showCursors: value });
  },

  cursorLabels: readBool(CURSOR_LABELS_KEY, true),
  setCursorLabels: (value) => {
    write(CURSOR_LABELS_KEY, String(value));
    set({ cursorLabels: value });
  },

  cursorRoleTags: readBool(CURSOR_ROLE_TAGS_KEY, false),
  setCursorRoleTags: (value) => {
    write(CURSOR_ROLE_TAGS_KEY, String(value));
    set({ cursorRoleTags: value });
  },

  cursorColorMode: ((v) => (v === "single" || v === "role" ? v : "user"))(read(CURSOR_COLOR_MODE_KEY)),
  setCursorColorMode: (value) => {
    write(CURSOR_COLOR_MODE_KEY, value);
    set({ cursorColorMode: value });
  },

  actionEffects: readBool(ACTION_EFFECTS_KEY, true),
  setActionEffects: (value) => {
    write(ACTION_EFFECTS_KEY, String(value));
    set({ actionEffects: value });
  },

  actionSounds: readBool(ACTION_SOUNDS_KEY, true),
  setActionSounds: (value) => {
    write(ACTION_SOUNDS_KEY, String(value));
    set({ actionSounds: value });
  },

  distanceSound: readBool(DISTANCE_SOUND_KEY, false),
  setDistanceSound: (value) => {
    write(DISTANCE_SOUND_KEY, String(value));
    set({ distanceSound: value });
  },

  cursorSkin: read(CURSOR_SKIN_KEY) || "modern",
  setCursorSkin: (value) => {
    write(CURSOR_SKIN_KEY, value);
    set({ cursorSkin: value });
  },
  skinOwnPointer: readBool(SKIN_OWN_POINTER_KEY, false),
  setSkinOwnPointer: (value) => {
    write(SKIN_OWN_POINTER_KEY, String(value));
    set({ skinOwnPointer: value });
  },
  cursorAnimations: readBool(CURSOR_ANIMATIONS_KEY, true),
  setCursorAnimations: (value) => {
    write(CURSOR_ANIMATIONS_KEY, String(value));
    set({ cursorAnimations: value });
  },
  streakEffect: readBool(STREAK_EFFECT_KEY, true),
  setStreakEffect: (value) => {
    write(STREAK_EFFECT_KEY, String(value));
    set({ streakEffect: value });
  },
  clickEffects: readBool(CLICK_EFFECTS_KEY, true),
  setClickEffects: (value) => {
    write(CLICK_EFFECTS_KEY, String(value));
    set({ clickEffects: value });
  },
  showSkins: readBool(SHOW_SKINS_KEY, true),
  setShowSkins: (value) => {
    write(SHOW_SKINS_KEY, String(value));
    set({ showSkins: value });
  },
  offscreenMarkers: readBool(OFFSCREEN_MARKERS_KEY, true),
  setOffscreenMarkers: (value) => {
    write(OFFSCREEN_MARKERS_KEY, String(value));
    set({ offscreenMarkers: value });
  },
  sidebarRumble: readBool(SIDEBAR_RUMBLE_KEY, true),
  setSidebarRumble: (value) => {
    write(SIDEBAR_RUMBLE_KEY, String(value));
    set({ sidebarRumble: value });
  },
  showTrails: readBool(SHOW_TRAILS_KEY, true),
  setShowTrails: (value) => {
    write(SHOW_TRAILS_KEY, String(value));
    set({ showTrails: value });
  },
  cursorTrail: parseTrailChoice(read(CURSOR_TRAIL_KEY)),
  setCursorTrail: (value) => {
    write(CURSOR_TRAIL_KEY, value);
    set({ cursorTrail: value });
  },
  ownTrail: readBool(OWN_TRAIL_KEY, false),
  setOwnTrail: (value) => {
    write(OWN_TRAIL_KEY, String(value));
    set({ ownTrail: value });
  },
  fileBadges: readBool(FILE_BADGES_KEY, true),
  setFileBadges: (value) => {
    write(FILE_BADGES_KEY, String(value));
    set({ fileBadges: value });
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
  hostUpnp: readBool(HOST_UPNP_KEY, false),
  setHostUpnp: (value) => {
    write(HOST_UPNP_KEY, String(value));
    set({ hostUpnp: value });
  },
  hostSecure: readBool(HOST_SECURE_KEY, false),
  setHostSecure: (value) => {
    write(HOST_SECURE_KEY, String(value));
    set({ hostSecure: value });
  },
  hostAutoCert: readBool(HOST_AUTO_CERT_KEY, false),
  setHostAutoCert: (value) => {
    write(HOST_AUTO_CERT_KEY, String(value));
    set({ hostAutoCert: value });
  },
  hostCertPath: read(HOST_CERT_KEY) ?? "",
  setHostCertPath: (value) => {
    write(HOST_CERT_KEY, value.trim());
    set({ hostCertPath: value.trim() });
  },
  hostKeyPath: read(HOST_KEY_KEY) ?? "",
  setHostKeyPath: (value) => {
    write(HOST_KEY_KEY, value.trim());
    set({ hostKeyPath: value.trim() });
  },
  hostDiscordPublic: readBool(HOST_DISCORD_PUBLIC_KEY, false),
  setHostDiscordPublic: (value) => {
    write(HOST_DISCORD_PUBLIC_KEY, String(value));
    set({ hostDiscordPublic: value });
  },
  discordPresence: readBool(DISCORD_PRESENCE_KEY, true),
  setDiscordPresence: (value) => {
    write(DISCORD_PRESENCE_KEY, String(value));
    set({ discordPresence: value });
  },
  discordShowProject: readBool(DISCORD_SHOW_PROJECT_KEY, true),
  setDiscordShowProject: (value) => {
    write(DISCORD_SHOW_PROJECT_KEY, String(value));
    set({ discordShowProject: value });
  },
  discordShowTheme: readBool(DISCORD_SHOW_THEME_KEY, false),
  setDiscordShowTheme: (value) => {
    write(DISCORD_SHOW_THEME_KEY, String(value));
    set({ discordShowTheme: value });
  },
}));
