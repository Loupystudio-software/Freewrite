import { z } from "zod";

export const SequencerParamTypeSchema = z.enum([
  "text",
  "number",
  "duration",
  "boolean",
  "subject",
  "object",
  "audio",
  "angle",
  "actor",
  "variable",
  "entry",
  "message",
]);

export const CustomSequencerCommandSchema = z.object({
  id: z.string().uuid(),
  name: z.string().regex(/^[A-Za-z_][A-Za-z0-9_]*$/),
  /** Submenu in the point-and-click command picker. */
  group: z.string().default("Custom"),
  description: z.string().default(""),
  params: z
    .array(
      z.object({
        name: z.string().default(""),
        type: SequencerParamTypeSchema.default("text"),
        optional: z.boolean().default(false),
      })
    )
    .default([]),
});

export type CustomSequencerCommand = z.infer<typeof CustomSequencerCommandSchema>;

/** A {{name}} that the game registers with Sequencer.RegisterShortcut or a Sequencer Shortcuts component. */
export const SequenceShortcutSchema = z.object({
  id: z.string().uuid(),
  name: z.string().regex(/^[A-Za-z0-9_.\- ]+$/),
  /** The sequence the shortcut expands to. */
  value: z.string().default(""),
  description: z.string().default(""),
});

export type SequenceShortcut = z.infer<typeof SequenceShortcutSchema>;

/** Project-wide sequencer options: third-party command packs, custom commands and shortcuts. */
export const SequencerSettingsSchema = z.object({
  enabledPacks: z.array(z.string()).default([]),
  customCommands: z.array(CustomSequencerCommandSchema).default([]),
  shortcuts: z.array(SequenceShortcutSchema).default([]),
});

export type SequencerSettings = z.infer<typeof SequencerSettingsSchema>;

export const EMPTY_SEQUENCER_SETTINGS: SequencerSettings = { enabledPacks: [], customCommands: [], shortcuts: [] };
