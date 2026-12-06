import { z } from "zod";
import { ActorSchema } from "./actor.js";
import { LegacyConversationSchema } from "./conversation.js";
import { VariableSchema } from "./variable.js";
import { ItemSchema } from "./item.js";
import { DocumentSchema } from "./document.js";
import { LocationSchema } from "./location.js";
import { LuaSettingsSchema } from "./luaSettings.js";

/** Schema 1.0.0 (typed nodes). Read only to migrate old projects. */
export const LegacyProjectSchema = z.object({
  format: z.literal("freewrite"),
  schemaVersion: z.literal("1.0.0"),
  project: z.object({
    id: z.string().uuid(),
    name: z.string().min(1),
    description: z.string().default(""),
    author: z.string().default(""),
    createdAt: z.string().datetime(),
    updatedAt: z.string().datetime(),
  }),
  actors: z.array(ActorSchema).default([]),
  conversations: z.array(LegacyConversationSchema).default([]),
  variables: z.array(VariableSchema).default([]),
  items: z.array(ItemSchema).default([]),
  locations: z.array(LocationSchema).default([]),
  documents: z.array(DocumentSchema).default([]),
  /** Custom Lua functions and third-party Lua packs (issue #21). */
  lua: LuaSettingsSchema.default({}),
  metadata: z.object({
    applicationVersion: z.string(),
    exportSettings: z.record(z.unknown()).default({}),
  }),
});

export type LegacyProject = z.infer<typeof LegacyProjectSchema>;
