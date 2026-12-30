import { z } from "zod";
import { NameSchema } from "./name.js";

// Moodboards (issue #22): a free canvas of notes, pictures, videos and
// freehand drawings, with links between items. A conversation can show one
// as its background (issue #15), where the same drawing code is used.
// Team material only: never part of a DS4U export.

const PointSchema = z.object({ x: z.number(), y: z.number() });

/** "website" (#163) is a live web page, the same embed as a GDD Website section. */
export const MoodboardItemTypeSchema = z.enum(["note", "image", "video", "website"]);
export type MoodboardItemType = z.infer<typeof MoodboardItemTypeSchema>;

export const MoodboardItemSchema = z.object({
  id: z.string().uuid(),
  type: MoodboardItemTypeSchema,
  /** Top left corner, in canvas coordinates. */
  position: PointSchema,
  size: z.object({ width: z.number().positive(), height: z.number().positive() }),
  /** Note text (Markdown), or a caption for pictures and videos. */
  text: z.string().default(""),
  /** Picture or video source (http(s) URL or data: URL), or a website's address. */
  url: z.string().default(""),
  /** Note color, from MOODBOARD_COLORS; null = default. */
  color: z.string().nullable().default(null),
  /** Stacking order: higher is in front. */
  z: z.number().default(0),
});
export type MoodboardItem = z.infer<typeof MoodboardItemSchema>;

export const MoodboardLinkStyleSchema = z.enum(["solid", "dashed", "dotted"]);
export type MoodboardLinkStyle = z.infer<typeof MoodboardLinkStyleSchema>;

export const MoodboardArrowSchema = z.enum(["none", "end", "both"]);
export type MoodboardArrow = z.infer<typeof MoodboardArrowSchema>;

/** A relationship between two items, drawn as a line between them. */
export const MoodboardLinkSchema = z.object({
  id: z.string().uuid(),
  sourceId: z.string().uuid(),
  targetId: z.string().uuid(),
  label: z.string().default(""),
  /** A color from MOODBOARD_COLORS. */
  color: z.string().default("grey"),
  style: MoodboardLinkStyleSchema.default("solid"),
  arrow: MoodboardArrowSchema.default("end"),
  /** Line width in canvas pixels. */
  width: z.number().positive().default(2),
});
export type MoodboardLink = z.infer<typeof MoodboardLinkSchema>;

/** A freehand stroke. Points are canvas coordinates plus pen pressure (0-1). */
export const MoodboardStrokeSchema = z.object({
  id: z.string().uuid(),
  points: z.array(z.tuple([z.number(), z.number(), z.number()])),
  /** A color from MOODBOARD_COLORS. */
  color: z.string().default("black"),
  /** Pen size in canvas pixels. */
  size: z.number().positive().default(6),
  /** Highlighter strokes are wide, translucent and drawn under ink. */
  highlight: z.boolean().default(false),
  z: z.number().default(0),
});
export type MoodboardStroke = z.infer<typeof MoodboardStrokeSchema>;

/**
 * A group box drawn on the board (Ctrl-drag or Ctrl+G, #113): moving it
 * moves the items and strokes inside. Same shape as a dialogue node group
 * (FrameSchema in entry.ts), so both canvases share the group node.
 */
export const MoodboardFrameSchema = z.object({
  id: z.string().uuid(),
  title: z.string().default("Group"),
  /** Accent name from FRAME_COLORS (web app). */
  color: z.string().nullable().default(null),
  position: PointSchema,
  size: z.object({ width: z.number().positive(), height: z.number().positive() }),
});
export type MoodboardFrame = z.infer<typeof MoodboardFrameSchema>;

export const MoodboardSchema = z.object({
  id: z.string().uuid(),
  title: NameSchema,
  description: z.string().default(""),
  // Items of a kind this version doesn't know (made by a newer Freewrite) are
  // dropped rather than failing the whole project.
  items: z.preprocess(
    (v) => (Array.isArray(v) ? v.filter((it) => MoodboardItemTypeSchema.safeParse((it as { type?: unknown })?.type).success) : v),
    z.array(MoodboardItemSchema)
  ).default([]),
  links: z.array(MoodboardLinkSchema).default([]),
  strokes: z.array(MoodboardStrokeSchema).default([]),
  frames: z.array(MoodboardFrameSchema).default([]),
  createdAt: z.string().datetime().optional(),
  updatedAt: z.string().datetime().optional(),
  metadata: z.record(z.unknown()).default({}),
});
export type Moodboard = z.infer<typeof MoodboardSchema>;

/**
 * Named colors shared by notes, links and strokes. Items store the name, so
 * a theme could restyle them later; the hex is what gets drawn.
 */
export const MOODBOARD_COLORS: Record<string, string> = {
  black: "#1d1d1d",
  grey: "#9fa8b2",
  white: "#f5f5f5",
  red: "#e03131",
  orange: "#f76707",
  yellow: "#f1ac4b",
  green: "#099268",
  "light-green": "#40c057",
  blue: "#4465e9",
  "light-blue": "#4ba1f1",
  violet: "#ae3ec9",
  "light-violet": "#e085f4",
};

export function moodboardColor(name: string | null | undefined, fallback = "grey"): string {
  return MOODBOARD_COLORS[name ?? ""] ?? (name && /^#[0-9a-f]{3,8}$/i.test(name) ? name : MOODBOARD_COLORS[fallback]);
}
