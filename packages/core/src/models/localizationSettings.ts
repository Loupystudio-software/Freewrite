import { z } from "zod";

/** A language the project is translated into. DS4U names its fields after the code ("Menu Text fr"). */
export const ProjectLanguageSchema = z.object({
  code: z.string().min(1),
  name: z.string().default(""),
});
export type ProjectLanguage = z.infer<typeof ProjectLanguageSchema>;

export const LocalizationSettingsSchema = z.object({
  /** Name of the language the project is written in; its texts are the normal ones. */
  mainLanguage: z.string().default(""),
  languages: z.array(ProjectLanguageSchema).default([]),
});
export type LocalizationSettings = z.infer<typeof LocalizationSettingsSchema>;
