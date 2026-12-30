import { z } from "zod";
import { NameSchema } from "./name.js";
import { CustomFieldSchema } from "./customField.js";
import { ProjectBaseSchema } from "./project.js";

/**
 * Schema 1.0.0 (typed nodes and connections). Only read to migrate old
 * project files and shared rooms to the entry model (see migration/).
 */


const BaseNodeSchema = z.object({
  id: z.string().uuid(),
  externalId: z.number().int().optional().nullable(),
  position: z.object({ x: z.number(), y: z.number() }),
  metadata: z.record(z.unknown()).default({}),
});

export const StartNodeSchema = BaseNodeSchema.extend({
  type: z.literal("start"),
  label: z.string().default(""),
});

export const DialogueNodePrioritySchema = z.enum([
  "Low",
  "BelowNormal",
  "Normal",
  "AboveNormal",
  "High",
]);
export type DialogueNodePriority = z.infer<typeof DialogueNodePrioritySchema>;

const FalseConditionActionSchema = z.enum(["Block", "Passthrough"]);

export const DialogueNodeSchema = BaseNodeSchema.extend({
  type: z.literal("dialogue"),
  speakerId: z.string().uuid().nullable().default(null),
  conversantId: z.string().uuid().nullable().default(null),
  locationId: z.string().uuid().nullable().optional(),
  menuText: z.string().default(""),
  dialogueText: z.string().default(""),
  conditions: z.array(z.unknown()).default([]),
  actions: z.array(z.unknown()).default([]),
  conditionsString: z.string().default(""),
  script: z.string().default(""),
  sequence: z.string().default(""),
  falseConditionAction: FalseConditionActionSchema.default("Block"),
  priority: DialogueNodePrioritySchema.default("Normal"),
  fields: z.array(CustomFieldSchema).default([]),
});

export const PlayerResponseNodeSchema = BaseNodeSchema.extend({
  type: z.literal("player_response"),
  speakerId: z.string().uuid().nullable().default(null),
  conversantId: z.string().uuid().nullable().default(null),
  locationId: z.string().uuid().nullable().optional(),
  responseText: z.string().default(""),
  menuText: z.string().default(""),
  conditions: z.array(z.unknown()).default([]),
  actions: z.array(z.unknown()).default([]),
  conditionsString: z.string().default(""),
  script: z.string().default(""),
  sequence: z.string().default(""),
  falseConditionAction: FalseConditionActionSchema.default("Block"),
  priority: DialogueNodePrioritySchema.default("Normal"),
  fields: z.array(CustomFieldSchema).default([]),
});

export const ConditionNodeSchema = BaseNodeSchema.extend({
  type: z.literal("condition"),
  expression: z.string().default(""),
});

export const ActionNodeSchema = BaseNodeSchema.extend({
  type: z.literal("action"),
  actionType: z.string().default(""),
  parameters: z.record(z.unknown()).default({}),
});

export const EndNodeSchema = BaseNodeSchema.extend({
  type: z.literal("end"),
  label: z.string().default(""),
});

export const CommentNodeSchema = BaseNodeSchema.extend({
  type: z.literal("comment"),
  text: z.string().default(""),
});

export const DialogueNodeUnionSchema = z.discriminatedUnion("type", [
  StartNodeSchema,
  DialogueNodeSchema,
  PlayerResponseNodeSchema,
  ConditionNodeSchema,
  ActionNodeSchema,
  EndNodeSchema,
  CommentNodeSchema,
]);

export type StartNode = z.infer<typeof StartNodeSchema>;
export type DialogueNode = z.infer<typeof DialogueNodeSchema>;
export type PlayerResponseNode = z.infer<typeof PlayerResponseNodeSchema>;
export type ConditionNode = z.infer<typeof ConditionNodeSchema>;
export type ActionNode = z.infer<typeof ActionNodeSchema>;
export type EndNode = z.infer<typeof EndNodeSchema>;
export type CommentNode = z.infer<typeof CommentNodeSchema>;
export type AnyDialogueNode = z.infer<typeof DialogueNodeUnionSchema>;


export const ConnectionSchema = z.object({
  id: z.string().uuid(),
  sourceNodeId: z.string().uuid(),
  targetNodeId: z.string().uuid(),
  priority: z.number().int().default(0),
  conditions: z.array(z.unknown()).default([]),
  /**
   * Lua condition on the link itself (Freewrite extension: DS4U has no link
   * conditions, so exports leave it out).
   */
  conditionsString: z.string().default(""),
  metadata: z.record(z.unknown()).default({}),
});

export type Connection = z.infer<typeof ConnectionSchema>;


/** Schema 1.0.0 conversation (typed nodes and connections). */
export const LegacyConversationSchema = z.object({
  id: z.string().uuid(),
  externalId: z.number().int().optional().nullable(),
  title: NameSchema,
  description: z.string().default(""),
  actorId: z.string().uuid().nullable().default(null),
  conversantId: z.string().uuid().nullable().default(null),
  locationId: z.string().uuid().nullable().optional(),
  priority: DialogueNodePrioritySchema.default("Normal"),
  startNodeId: z.string().uuid().nullable().default(null),
  nodes: z.array(DialogueNodeUnionSchema).default([]),
  connections: z.array(ConnectionSchema).default([]),
  fields: z.array(CustomFieldSchema).default([]),
  metadata: z.record(z.unknown()).default({}),
});

export type LegacyConversation = z.infer<typeof LegacyConversationSchema>;

export const LegacyProjectSchema = ProjectBaseSchema.extend({
  schemaVersion: z.literal("1.0.0"),
  conversations: z.array(LegacyConversationSchema).default([]),
});
export type LegacyProject = z.infer<typeof LegacyProjectSchema>;
