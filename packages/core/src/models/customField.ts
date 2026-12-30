import { z } from "zod";
import { NameSchema } from "./name.js";

export const CustomFieldTypeSchema = z.enum([
  "Text",
  "Number",
  "Boolean",
  "Files",
  "Actor",
  "Item",
  "Location",
  /** A translation: DS4U names these fields after a language ("fr", "Menu Text fr"). */
  "Localization",
]);

export type CustomFieldType = z.infer<typeof CustomFieldTypeSchema>;

export const CustomFieldSchema = z.object({
  title: NameSchema,
  type: CustomFieldTypeSchema.default("Text"),
  value: z.string().default(""),
});

export type CustomField = z.infer<typeof CustomFieldSchema>;
