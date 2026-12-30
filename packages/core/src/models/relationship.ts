import { z } from "zod";
import { NameSchema } from "./name.js";
import type { CustomField } from "./customField.js";

// Relationships between actors (and quests/items, locations, documents),
// shown in relationship graphs. They live in DS4U custom fields so a .asset
// round trip keeps them, and map onto Pixel Crushers' Love/Hate factions.
//
// Field format (a DS4U Text field per relationship):
//
//   title:  "Relationship", "Relationship 2", "Relationship 3", ...
//   value:  <target>|<style>[|<affinity>][|<Trait>=<value>...]
//
//   target    "Actor:12", "Item:3" (quests too: DS4U keeps them in the Item
//             table), "Location:4" = DS4U ID of that table; or a Freewrite
//             GUID (documents, which DS4U has no table for, or a target
//             without a DS4U ID).
//   style     free name: "Family", "Rival", "Member of"... used to filter.
//   affinity  -100..100, Love/Hate's Affinity trait (relationship trait 0).
//   Trait=v   any other Love/Hate relationship trait, e.g. "Trust=40".
//
// Examples: "Actor:3|Sister|75", "Actor:8|Member of", "Item:2|Quest giver".
//
// Love/Hate: each actor is a Faction (FactionDatabase.factions), and each
// relationship field becomes one Relationship {factionID, inheritable,
// traits[]} in the source faction's list, traits[0] = affinity. Styles marked
// "membership" become Faction.parents instead (Love/Hate's faction tree).

export const RELATIONSHIP_FIELD_TITLE = "Relationship";

/** "Relationship", "Relationship 2", ... (any case). */
const FIELD_TITLE_RE = /^relationship(?:\s*\d+)?$/i;

export function isRelationshipField(field: Pick<CustomField, "title">): boolean {
  return FIELD_TITLE_RE.test(field.title.trim());
}

/** The DS4U table a target ID belongs to. Quests are in the Item table. */
export type RelationshipTable = "Actor" | "Item" | "Location";

export interface RelationshipValue {
  /** DS4U table of a numeric target, or null for a GUID target. */
  table: RelationshipTable | null;
  /** DS4U ID (as text) when table is set, else a Freewrite GUID. */
  ref: string;
  style: string;
  /** -100..100, or null when not set. */
  affinity: number | null;
  /** Other Love/Hate relationship traits, by name. */
  traits: Record<string, number>;
}

const TABLE_ALIASES: Record<string, RelationshipTable> = {
  actor: "Actor",
  item: "Item",
  quest: "Item",
  location: "Location",
};

export const AFFINITY_MIN = -100;
export const AFFINITY_MAX = 100;

const clampAffinity = (n: number) => Math.max(AFFINITY_MIN, Math.min(AFFINITY_MAX, Math.round(n)));

/** Reads a relationship field's value; null when it names no target. */
export function parseRelationshipValue(value: string): RelationshipValue | null {
  const parts = value.split("|").map((p) => p.trim());
  const target = parts[0] ?? "";
  if (!target) return null;
  let table: RelationshipTable | null = null;
  let ref = target;
  const m = /^([A-Za-z]+)\s*:\s*(\S+)$/.exec(target);
  if (m && TABLE_ALIASES[m[1].toLowerCase()]) {
    table = TABLE_ALIASES[m[1].toLowerCase()];
    ref = m[2];
  }
  const style = parts[1] ?? "";
  let affinity: number | null = null;
  const traits: Record<string, number> = {};
  for (const part of parts.slice(2)) {
    if (!part) continue;
    const kv = /^([^=]+)=\s*(-?\d+(?:\.\d+)?)$/.exec(part);
    if (kv) {
      const name = kv[1].trim();
      if (name.toLowerCase() === "affinity") affinity = clampAffinity(Number(kv[2]));
      else traits[name] = Number(kv[2]);
    } else if (affinity === null && /^[+-]?\d+(?:\.\d+)?$/.test(part)) {
      affinity = clampAffinity(Number(part));
    }
  }
  return { table, ref, style, affinity, traits };
}

/** Writes a relationship field's value, the inverse of parseRelationshipValue. */
export function formatRelationshipValue(v: Pick<RelationshipValue, "table" | "ref" | "style"> & Partial<RelationshipValue>): string {
  const target = v.table ? `${v.table}:${v.ref}` : v.ref;
  const parts = [target, (v.style ?? "").replace(/\|/g, "/").trim()];
  const extra = Object.entries(v.traits ?? {}).map(([k, n]) => `${k.replace(/[|=]/g, "")}=${n}`);
  if (v.affinity !== null && v.affinity !== undefined) parts.push(String(clampAffinity(v.affinity)));
  else if (extra.length) parts.push("");
  parts.push(...extra);
  return parts.join("|");
}

/** "Relationship", then "Relationship 2", "Relationship 3"... first free one. */
export function nextRelationshipFieldTitle(fields: Pick<CustomField, "title">[]): string {
  const taken = new Set(fields.map((f) => f.title.trim().toLowerCase()));
  if (!taken.has("relationship")) return RELATIONSHIP_FIELD_TITLE;
  for (let n = 2; ; n++) if (!taken.has(`relationship ${n}`)) return `${RELATIONSHIP_FIELD_TITLE} ${n}`;
}

// --- Styles ------------------------------------------------------------------

export const RelationshipLineSchema = z.enum(["solid", "dashed", "dotted"]);
export type RelationshipLine = z.infer<typeof RelationshipLineSchema>;

/**
 * How a relationship style is drawn, and what it becomes in Love/Hate. Styles
 * used in fields but not listed here are drawn with a color from their name.
 */
export const RelationshipStyleSchema = z.object({
  name: NameSchema,
  /** A color name from MOODBOARD_COLORS, or a hex color. */
  color: z.string().default("grey"),
  line: RelationshipLineSchema.default("solid"),
  /** Love/Hate: the target becomes a parent faction instead of a relationship. */
  membership: z.boolean().default(false),
});
export type RelationshipStyle = z.infer<typeof RelationshipStyleSchema>;

/** Colors handed to styles that have none, picked by name so they stay put. */
export const STYLE_COLOR_CYCLE = ["blue", "red", "green", "violet", "orange", "light-blue", "yellow", "light-violet", "light-green", "grey"];

export function defaultStyleColor(name: string): string {
  let h = 0;
  for (const ch of name.toLowerCase()) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return STYLE_COLOR_CYCLE[h % STYLE_COLOR_CYCLE.length];
}

/** The style for a name: the project's entry, or a default one. Names match without case. */
export function resolveStyle(styles: RelationshipStyle[] | undefined, name: string): RelationshipStyle {
  const key = name.trim().toLowerCase();
  const found = styles?.find((s) => s.name.trim().toLowerCase() === key);
  return found ?? { name: name.trim() || "Related", color: defaultStyleColor(name || "Related"), line: "solid", membership: false };
}

// --- Graph documents -----------------------------------------------------------

export const GraphEntityKindSchema = z.enum(["actor", "item", "location", "document"]);
export type GraphEntityKind = z.infer<typeof GraphEntityKindSchema>;

/**
 * A saved view of the project's relationships: which styles and kinds show,
 * and optionally one entity at its center with the relationships around it.
 */
export const RelationshipGraphSchema = z.object({
  id: z.string().uuid(),
  title: NameSchema,
  description: z.string().default(""),
  /** Entity at the center (local graph), or null for the whole project. */
  focusId: z.string().nullable().default(null),
  /** Steps from the focus that show (1-5). Ignored without a focus. */
  depth: z.number().int().min(1).max(5).default(1),
  /** Styles switched off, by lower-case name. New styles show by default. */
  hiddenStyles: z.array(z.string()).default([]),
  /** Kinds of entities switched off. */
  hiddenKinds: z.array(GraphEntityKindSchema).default([]),
  /** Show entities that have no relationship in view. */
  showOrphans: z.boolean().default(false),
  createdAt: z.string().datetime().optional(),
  updatedAt: z.string().datetime().optional(),
  metadata: z.record(z.unknown()).default({}),
});
export type RelationshipGraph = z.infer<typeof RelationshipGraphSchema>;

export type RelationshipGraphView = Pick<RelationshipGraph, "focusId" | "depth" | "hiddenStyles" | "hiddenKinds" | "showOrphans">;

export const DEFAULT_GRAPH_VIEW: RelationshipGraphView = {
  focusId: null,
  depth: 1,
  hiddenStyles: [],
  hiddenKinds: [],
  showOrphans: false,
};
