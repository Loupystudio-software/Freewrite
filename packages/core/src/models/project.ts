import { z } from "zod";
import { NameSchema } from "./name.js";
import { ActorSchema } from "./actor.js";
import { VariableSchema } from "./variable.js";
import { ItemSchema } from "./item.js";
import { DocumentSchema } from "./document.js";
import { LocationSchema } from "./location.js";
import { MoodboardSchema } from "./moodboard.js";
import { RelationshipGraphSchema, RelationshipStyleSchema } from "./relationship.js";
import { LuaSettingsSchema } from "./luaSettings.js";
import { FieldPresetSchema } from "./fieldPreset.js";
import { LocalizationSettingsSchema } from "./localizationSettings.js";
import { SequencerSettingsSchema } from "./sequencerSettings.js";

/** What every schema version shares: project info, database and settings. */
export const ProjectBaseSchema = z.object({
  format: z.literal("freewrite"),
  project: z.object({
    id: z.string().uuid(),
    name: NameSchema,
    description: z.string().default(""),
    author: z.string().default(""),
    createdAt: z.string().datetime(),
    updatedAt: z.string().datetime(),
  }),
  actors: z.array(ActorSchema).default([]),
  /** Pictures picked for actors (issue #189), by picture key: see assets/actorPictures. */
  pictureFiles: z.record(z.object({ name: z.string(), url: z.string() })).default({}),
  variables: z.array(VariableSchema).default([]),
  items: z.array(ItemSchema).default([]),
  locations: z.array(LocationSchema).default([]),
  documents: z.array(DocumentSchema).default([]),
  /** Moodboards (issue #22), listed with documents but a type of their own. */
  moodboards: z.array(MoodboardSchema).default([]),
  /** Saved relationship graphs, listed with documents. */
  relationshipGraphs: z.array(RelationshipGraphSchema).default([]),
  /** How each relationship style is drawn and exported to Love/Hate. */
  relationshipStyles: z.array(RelationshipStyleSchema).default([]),
  /** Custom Lua functions and third-party Lua packs (issue #21). */
  lua: LuaSettingsSchema.default({}),
  /** Third-party sequencer packs, custom commands and shortcuts. */
  sequencer: SequencerSettingsSchema.default({}),
  /** The languages the project is translated into (issue #194). */
  localization: LocalizationSettingsSchema.default({}),
  /** Custom fields the project uses often, offered where fields are added. */
  fieldPresets: z.array(FieldPresetSchema).default([]),
  metadata: z.object({
    applicationVersion: z.string(),
    exportSettings: z.record(z.unknown()).default({}),
  }),
});
