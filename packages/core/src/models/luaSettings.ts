import { z } from "zod";

export const LuaParamTypeSchema = z.enum([
  "string",
  "number",
  "boolean",
  "actor",
  "asset",
  "quest",
  "entry",
  "actorName",
]);

export const CustomLuaFunctionSchema = z.object({
  id: z.string().uuid(),
  name: z.string().regex(/^[A-Za-z_][A-Za-z0-9_]*$/),
  /** Submenu in the point-and-click function picker. */
  group: z.string().default("Custom"),
  description: z.string().default(""),
  params: z
    .array(z.object({ name: z.string().default(""), type: LuaParamTypeSchema.default("string") }))
    .default([]),
  /** Return type when the function can be used in conditions. */
  returns: z.enum(["boolean", "number", "string"]).nullable().default(null),
  /** Whether the function can be used as a script action. */
  action: z.boolean().default(true),
  /**
   * Optional Lua body the simulator runs in place of the game's C# function.
   * Parameters are available by their Lua names (see luaParamName).
   */
  simulator: z.string().default(""),
});

export type CustomLuaFunction = z.infer<typeof CustomLuaFunctionSchema>;

/** Project-wide Lua options: custom functions and enabled third-party packs. */
export const LuaSettingsSchema = z.object({
  customFunctions: z.array(CustomLuaFunctionSchema).default([]),
  enabledPacks: z.array(z.string()).default([]),
});

export type LuaSettings = z.infer<typeof LuaSettingsSchema>;
