import { z } from "zod";
import { NameSchema } from "./name.js";

export const VariableSchema = z.object({
  id: z.string().uuid(),
  externalId: z.number().int().optional().nullable(),
  name: NameSchema,
  type: z.enum(["boolean", "number", "string"]),
  initialValue: z.union([z.boolean(), z.number(), z.string()]),
  description: z.string().default(""),
  /** Extra data kept for round trips (e.g. DS4U .asset fields). */
  metadata: z.record(z.unknown()).optional(),
});

export type Variable = z.infer<typeof VariableSchema>;
