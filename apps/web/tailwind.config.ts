import type { Config } from "tailwindcss";
import plugin from "tailwindcss/plugin";
import colors from "tailwindcss/colors";

/**
 * Visual themes (see src/features/theme) work by swapping CSS variables:
 * - `fw-*` colors are the app's own tokens, set per theme in index.css.
 * - Tailwind's hue palettes used by the app also read variables, so light
 *   themes can flip light-on-dark shades (text-blue-400, bg-red-950/40...)
 *   to their dark-on-light counterparts without touching components.
 */

const HUES = [
  "blue", "purple", "amber", "green", "red", "rose", "emerald", "sky", "yellow",
  "teal", "cyan", "indigo", "slate", "pink", "violet", "lime", "orange",
] as const;
const SHADES = ["50", "100", "200", "300", "400", "500", "600", "700", "800", "900", "950"] as const;

/** Light themes swap the extremes of each palette and keep the mid tones. */
const LIGHT_SHADE: Record<string, string> = {
  "50": "950", "100": "900", "200": "800", "300": "700", "400": "600",
  "500": "500", "600": "600", "700": "700",
  "800": "200", "900": "100", "950": "50",
};

function rgbTriplet(hex: string): string {
  const n = parseInt(hex.replace("#", ""), 16);
  return `${(n >> 16) & 255} ${(n >> 8) & 255} ${n & 255}`;
}

const palette = (hue: string) =>
  Object.fromEntries(SHADES.map((s) => [s, `rgb(var(--c-${hue}-${s}) / <alpha-value>)`]));

const token = (name: string) => `rgb(var(--fw-${name}) / <alpha-value>)`;

const config: Config = {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        ...Object.fromEntries(HUES.map((h) => [h, palette(h)])),
        fw: {
          bg: token("bg"),
          panel: token("panel"),
          surface: token("surface"),
          canvas: token("canvas"),
          border: token("border"),
          text: token("text"),
          /* Headings and bold text: white on dark themes, the text color on light ones. */
          strong: token("strong"),
          muted: token("muted"),
          accent: token("accent"),
          "accent-hover": token("accent-hover"),
          error: token("error"),
          warning: token("warning"),
          success: token("success"),
        },
      },
      borderRadius: {
        sm: "calc(0.125rem * var(--fw-radius-scale, 1))",
        DEFAULT: "calc(0.25rem * var(--fw-radius-scale, 1))",
        md: "calc(0.375rem * var(--fw-radius-scale, 1))",
        lg: "calc(0.5rem * var(--fw-radius-scale, 1))",
        xl: "calc(0.75rem * var(--fw-radius-scale, 1))",
      },
    },
  },
  plugins: [
    plugin(({ addBase }) => {
      const dark: Record<string, string> = {};
      const light: Record<string, string> = {};
      for (const hue of HUES) {
        const scale = colors[hue] as Record<string, string>;
        for (const s of SHADES) {
          dark[`--c-${hue}-${s}`] = rgbTriplet(scale[s]);
          light[`--c-${hue}-${s}`] = rgbTriplet(scale[LIGHT_SHADE[s]]);
        }
      }
      addBase({ ":root": dark, ':root[data-theme-mode="light"]': light });
    }),
  ],
};

export default config;
