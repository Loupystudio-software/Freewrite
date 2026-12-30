import { z } from "zod";
import { NameSchema } from "./name.js";
import { CustomFieldSchema } from "./customField.js";

export const DOCUMENT_CATEGORIES = [
  "gdd",
  "screenplay",
] as const;

export type DocumentCategory = (typeof DOCUMENT_CATEGORIES)[number];

/**
 * Categories that existed before and were the same template as the GDD
 * ("lore", "quest_brief", "notes", "other"). They, and any value this build
 * does not know, open as a GDD.
 */
export function normalizeDocumentCategory(value: unknown): DocumentCategory {
  return (DOCUMENT_CATEGORIES as readonly unknown[]).includes(value)
    ? (value as DocumentCategory)
    : "gdd";
}

export const DocumentCategorySchema = z.preprocess(
  (v) => (v === undefined ? v : normalizeDocumentCategory(v)),
  z.enum(DOCUMENT_CATEGORIES)
);

export const DocumentSectionTypeSchema = z.enum([
  "text",
  "todo",
  "table",
  "screenplay",
  "callout",
  /** Shows a moodboard (target id in linkedEntityIds[0]). GDDs only. */
  "moodboard",
  /** Shows a conversation's graph (target id in linkedEntityIds[0]). GDDs only. */
  "conversation",
  /** Shows a relationship graph (target id in linkedEntityIds[0]; "project" = the whole project). GDDs only. */
  "relationships",
  /** Embeds a website (URL in content, frame height in metadata.height). Never exported. */
  "website",
  /** Music notation in ABC (content), with a rendered score preview. GDDs only. Never exported. */
  "music",
]);

/** Section types that show another file instead of Markdown. */
export const REFERENCE_SECTION_TYPES = ["moodboard", "conversation", "relationships"] as const;

export type DocumentSectionType = z.infer<typeof DocumentSectionTypeSchema>;

export const DocumentSectionSchema = z.object({
  id: z.string().uuid(),
  title: z.string().default("Untitled Section"),
  level: z.number().int().min(1).max(3).default(1),
  type: DocumentSectionTypeSchema.default("text"),
  content: z.string().default(""),
  collapsed: z.boolean().default(false),
  linkedEntityIds: z.array(z.string()).default([]),
  metadata: z.record(z.unknown()).default({}),
});

export type DocumentSection = z.infer<typeof DocumentSectionSchema>;

export const DocumentSchema = z.object({
  id: z.string().uuid(),
  externalId: z.number().int().optional().nullable(),
  title: NameSchema,
  category: DocumentCategorySchema.default("gdd"),
  description: z.string().default(""),
  tags: z.array(z.string()).default([]),
  sections: z.array(DocumentSectionSchema).default([]),
  fields: z.array(CustomFieldSchema).default([]),
  createdAt: z.string().datetime().optional(),
  updatedAt: z.string().datetime().optional(),
  metadata: z.record(z.unknown()).default({}),
});

export type NarrativeDocument = z.infer<typeof DocumentSchema>;
