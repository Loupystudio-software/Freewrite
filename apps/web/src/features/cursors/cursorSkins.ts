// Cursor styles (issue #29). Each style is a small 24x24 SVG drawn in the
// person's color, with a hotspot (the pixel that points) and an optional idle
// animation. The same SVG is used for collaborators' cursors and, if you turn
// it on, your own mouse pointer.

export interface CursorSkin {
  id: string;
  label: string;
  /** The point of the image that marks the pointer position. */
  hotspot: { x: number; y: number };
  /** CSS class (in index.css) that animates the cursor while idle, if any. */
  animation?: string;
  /** SVG markup. `uid` keeps gradient ids unique when several cursors share a page. */
  svg: (color: string, uid: string) => string;
}

/** The classic arrow outline, tip at (3, 2). */
const ARROW = "M3 2 L3 19 L7.6 14.6 L10.6 21 L13.4 19.7 L10.5 13.5 L17 13.5 Z";

const wrap = (body: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">${body}</svg>`;

function pixelArrow(color: string): string {
  // Rows of a chunky pixel arrow, each [startColumn, width].
  const rows: [number, number][] = [
    [0, 1], [0, 2], [0, 3], [0, 4], [0, 5], [0, 6], [0, 7], [0, 8], [0, 9], [0, 10],
    [0, 6], [0, 3], [3, 2], [4, 2], [5, 2],
  ];
  const outline = rows
    .map(([x, w], y) => `<rect x="${x - 0.5}" y="${y - 0.5}" width="${w + 1}" height="2"/>`)
    .join("");
  const fill = rows.map(([x, w], y) => `<rect x="${x}" y="${y}" width="${w}" height="1"/>`).join("");
  return `<g transform="translate(3 2) scale(1.25)" shape-rendering="crispEdges"><g fill="#000">${outline}</g><g fill="${color}">${fill}</g></g>`;
}

export const CURSOR_SKINS: CursorSkin[] = [
  {
    id: "modern",
    label: "Modern",
    hotspot: { x: 3, y: 2 },
    svg: (c) =>
      wrap(`<path d="${ARROW}" fill="${c}" stroke="#fff" stroke-width="1.4" stroke-linejoin="round"/>`),
  },
  {
    id: "minimal",
    label: "Minimalist",
    hotspot: { x: 12, y: 12 },
    svg: (c) => wrap(`<circle cx="12" cy="12" r="4.5" fill="${c}" stroke="#fff" stroke-width="1.5"/>`),
  },
  {
    id: "focused",
    label: "Focused",
    hotspot: { x: 12, y: 12 },
    animation: "fw-skin-spin",
    svg: (c) =>
      wrap(
        `<circle class="fw-skin-part" cx="12" cy="12" r="7.5" fill="none" stroke="#fff" stroke-width="3.2" stroke-dasharray="9 3"/>` +
          `<circle class="fw-skin-part" cx="12" cy="12" r="7.5" fill="none" stroke="${c}" stroke-width="1.8" stroke-dasharray="9 3"/>` +
          `<circle cx="12" cy="12" r="1.8" fill="${c}" stroke="#fff" stroke-width="0.8"/>`
      ),
  },
  {
    id: "anime",
    label: "Anime",
    hotspot: { x: 3, y: 2 },
    animation: "fw-skin-twinkle",
    svg: (c) =>
      wrap(
        `<path d="${ARROW}" fill="${c}" stroke="#fff" stroke-width="1.4" stroke-linejoin="round"/>` +
          `<path class="fw-skin-part" d="M18.5 1.5 L19.6 4.9 L23 6 L19.6 7.1 L18.5 10.5 L17.4 7.1 L14 6 L17.4 4.9 Z" fill="#fff" stroke="${c}" stroke-width="0.8" stroke-linejoin="round"/>`
      ),
  },
  {
    id: "cute",
    label: "Cute",
    hotspot: { x: 3, y: 2 },
    animation: "fw-skin-bob",
    svg: (c) =>
      wrap(
        `<path d="${ARROW}" fill="${c}" stroke="#fff" stroke-width="2.2" stroke-linejoin="round"/>` +
          `<circle cx="6.2" cy="11" r="0.9" fill="#fff"/><circle cx="9" cy="11.6" r="0.9" fill="#fff"/>` +
          `<path class="fw-skin-part" d="M18 23 l-3.2-3.1 a1.8 1.8 0 0 1 3.2-2.3 a1.8 1.8 0 0 1 3.2 2.3 z" fill="#fb7185" stroke="#fff" stroke-width="0.9"/>`
      ),
  },
  {
    id: "gem",
    label: "Gem",
    hotspot: { x: 3, y: 2 },
    animation: "fw-skin-glint",
    svg: (c, uid) =>
      wrap(
        `<defs><linearGradient id="gem-${uid}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff"/><stop offset="0.45" stop-color="${c}"/><stop offset="1" stop-color="${c}" stop-opacity="0.65"/></linearGradient></defs>` +
          `<path d="${ARROW}" fill="url(#gem-${uid})" stroke="#fff" stroke-width="1.1" stroke-linejoin="round"/>` +
          `<path d="M3 2 L9 12 L17 13.5 M9 12 L7.6 14.6 M9 12 L3 19 M9 12 L10.5 13.5" stroke="#fff" stroke-opacity="0.7" stroke-width="0.7" fill="none"/>` +
          `<path class="fw-skin-part" d="M6 4.5 L6.6 6.4 L8.5 7 L6.6 7.6 L6 9.5 L5.4 7.6 L3.5 7 L5.4 6.4 Z" fill="#fff"/>`
      ),
  },
  {
    id: "frutiger",
    label: "Frutiger",
    hotspot: { x: 3, y: 2 },
    animation: "fw-skin-glow",
    svg: (c, uid) =>
      wrap(
        `<defs><linearGradient id="aero-${uid}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff"/><stop offset="0.5" stop-color="${c}"/><stop offset="1" stop-color="${c}"/></linearGradient></defs>` +
          `<path d="${ARROW}" fill="url(#aero-${uid})" stroke="#fff" stroke-width="1" stroke-linejoin="round"/>` +
          `<path d="M4.3 4.6 L4.3 11 Q7.5 8 11.6 8.9 Z" fill="#fff" opacity="0.6"/>` +
          `<circle cx="18.5" cy="19" r="2.6" fill="${c}" fill-opacity="0.35" stroke="#fff" stroke-width="0.7"/><circle cx="17.7" cy="18.2" r="0.7" fill="#fff"/>`
      ),
  },
  {
    id: "pc98",
    label: "PC-98",
    hotspot: { x: 3, y: 2 },
    svg: (c) => wrap(pixelArrow(c)),
  },
  {
    id: "industrial",
    label: "Industrial",
    hotspot: { x: 3, y: 2 },
    svg: (c, uid) =>
      wrap(
        `<defs><pattern id="haz-${uid}" width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="4" height="4" fill="${c}"/><rect width="2" height="4" fill="#1f2937"/></pattern></defs>` +
          `<path d="${ARROW}" fill="url(#haz-${uid})" stroke="#cbd5e1" stroke-width="1.8" stroke-linejoin="miter"/>` +
          `<circle cx="5.4" cy="12.6" r="1.4" fill="#9ca3af" stroke="#111827" stroke-width="0.6"/><path d="M4.6 12.6 H6.2" stroke="#111827" stroke-width="0.5"/>`
      ),
  },
  {
    id: "nature",
    label: "Nature",
    hotspot: { x: 3, y: 2 },
    animation: "fw-skin-sway",
    svg: (c) =>
      wrap(
        `<path d="M3 2 C15 3.5 21 12 14 19.5 C9.5 22.5 4.5 17 3 2 Z" fill="${c}" stroke="#14532d" stroke-width="1.2" stroke-linejoin="round"/>` +
          `<path d="M3 2 Q9 9 12.5 18.5 M7 8.5 L10.5 8 M8.8 12.2 L12.6 11.8 M6.8 10.6 L6.6 14" stroke="#ecfccb" stroke-width="0.8" fill="none" stroke-linecap="round"/>`
      ),
  },
  {
    id: "creepy",
    label: "Creepy",
    hotspot: { x: 3, y: 2 },
    animation: "fw-skin-flicker",
    svg: (c) =>
      wrap(
        `<path d="M3 2 L3 18 L5 16.2 L5.8 19.4 L8 15.6 L10.5 21 L12.8 19.8 L10.6 14.6 L13.2 15.2 L12.4 13.2 L17 13 L14.4 11 Z" fill="#140a0c" stroke="${c}" stroke-width="1.3" stroke-linejoin="bevel"/>` +
          `<path class="fw-skin-part" d="M5.8 19.4 q0 2.6 0.8 3.4 q0.8 -0.8 0.8 -3.2 Z" fill="${c}"/>` +
          `<circle cx="6" cy="9.5" r="0.9" fill="${c}"/><circle cx="8.6" cy="11.4" r="0.9" fill="${c}"/>`
      ),
  },
];

export const DEFAULT_SKIN = CURSOR_SKINS[0];

export function getSkin(id: string | null | undefined): CursorSkin {
  return CURSOR_SKINS.find((s) => s.id === id) ?? DEFAULT_SKIN;
}

/** Only plain hex colors from other people are drawn; anything else gets a fallback. */
export function safeColor(color: unknown, fallback = "#4f8ef7"): string {
  return typeof color === "string" && /^#[0-9a-f]{6}$/i.test(color) ? color : fallback;
}

let uidCounter = 0;
export const nextSkinUid = () => `s${++uidCounter}`;

/** A CSS `cursor` value that draws this style as the mouse pointer. */
export function skinCssCursor(skin: CursorSkin, color: string): string {
  const svg = skin.svg(safeColor(color), "own");
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}") ${skin.hotspot.x} ${skin.hotspot.y}, auto`;
}
