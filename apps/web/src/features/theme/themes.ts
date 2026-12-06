import { useSettingsStore } from "../../stores/settingsStore";

export interface UiTheme {
  id: string;
  label: string;
  description: string;
  mode: "dark" | "light";
  /** Colors for the picker's preview card: background, panel, text, accent. */
  swatch: [string, string, string, string];
}

/** The order here is the order of the picker. Styles live in index.css. */
export const UI_THEMES: UiTheme[] = [
  {
    id: "default",
    label: "Freewrite",
    description: "The original dark look.",
    mode: "dark",
    swatch: ["#1a1a1a", "#1f1f1f", "#e0e0e0", "#4f8ef7"],
  },
  {
    id: "daylight",
    label: "Daylight",
    description: "Bright and plain, for well-lit rooms.",
    mode: "light",
    swatch: ["#f3f4f6", "#ffffff", "#1f2328", "#2563eb"],
  },
  {
    id: "frutiger",
    label: "Frutiger Aero",
    description: "Sky gradients, frosted glass, glossy buttons.",
    mode: "light",
    swatch: ["#bfe6ff", "#fafdff", "#0c3452", "#0ea5e9"],
  },
  {
    id: "gradients",
    label: "2010s Gradients",
    description: "Indigo night with purple-to-pink gloss.",
    mode: "dark",
    swatch: ["#181926", "#232538", "#e8e8f5", "#8b5cf6"],
  },
  {
    id: "minimalist",
    label: "Minimalist",
    description: "Flat greys, no shadows, one quiet accent.",
    mode: "dark",
    swatch: ["#121212", "#121212", "#d4d4d4", "#5e81ac"],
  },
  {
    id: "focused",
    label: "Focused",
    description: "Warm and dim. Side panels fade until you need them.",
    mode: "dark",
    swatch: ["#161412", "#1b1916", "#d8d0c4", "#d08c4a"],
  },
  {
    id: "pc98",
    label: "PC-98",
    description: "Black and blue, pixel edges, monospace, scanlines.",
    mode: "dark",
    swatch: ["#000000", "#080828", "#ffffff", "#ff55ff"],
  },
];

export function getUiTheme(id: string): UiTheme {
  return UI_THEMES.find((t) => t.id === id) ?? UI_THEMES[0];
}

function apply(): void {
  const theme = getUiTheme(useSettingsStore.getState().uiTheme);
  const root = document.documentElement;
  root.dataset.theme = theme.id;
  root.dataset.themeMode = theme.mode;
}

/** Applies the saved theme now and whenever it changes; no restart needed. */
export function initUiTheme(): void {
  apply();
  useSettingsStore.subscribe((state, prev) => {
    if (state.uiTheme !== prev.uiTheme) apply();
  });
}

/**
 * Background colors a location map gets when nobody picked one (the editor's
 * and the file format's defaults). Maps with these follow the visual theme.
 */
export const DEFAULT_MAP_BACKGROUNDS = ["", "#14161b", "#16181d"];

/** CSS background for a location map: the theme's canvas color unless the user chose a color. */
export function mapBackground(saved: string | undefined): string {
  const color = saved || "#14161b";
  return DEFAULT_MAP_BACKGROUNDS.includes(color.toLowerCase()) ? `var(--fw-map-bg, ${color})` : color;
}
