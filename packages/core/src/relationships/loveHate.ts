import { resolveStyle } from "../models/relationship.js";
import { buildRelationshipGraph, type RelationshipSource } from "./graph.js";

// What Freewrite's relationships become in a Pixel Crushers Love/Hate
// FactionDatabase. Not a file export yet: the shape the exporter will write,
// kept here so the mapping is tested from the start.
//
// Love/Hate (PixelCrushers.LoveHate):
//   FactionDatabase { relationshipTraitDefinitions[], factions[] }
//   Faction { id:int, name, description, parents:int[], relationships[] }
//   Relationship { factionID:int, inheritable:bool, traits:float[] }
//     traits[0] is always Affinity (-100..100).
//   Faction ID 0 is reserved for the player.

export interface LoveHateRelationship {
  factionID: number;
  inheritable: boolean;
  /** Indexed like relationshipTraitDefinitions; [0] = Affinity. */
  traits: number[];
}

export interface LoveHateFaction {
  id: number;
  name: string;
  description: string;
  /** Freewrite actor this faction comes from. */
  actorId: string;
  parents: number[];
  relationships: LoveHateRelationship[];
}

export interface LoveHateDatabase {
  /** Relationship trait names; [0] = "Affinity". */
  relationshipTraitDefinitions: string[];
  factions: LoveHateFaction[];
  warnings: string[];
}

export interface LoveHateOptions {
  /** Affinity written when a relationship sets none. Default 0. */
  defaultAffinity?: number;
  /** Relationship.inheritable. Default true, as in Love/Hate. */
  inheritable?: boolean;
}

type Source = Omit<RelationshipSource, "actors"> & { actors: (RelationshipSource["actors"][number] & { description?: string })[] };

/**
 * Actors become factions. The first player actor takes ID 0 (Love/Hate's
 * player faction); the others keep their DS4U actor ID when it is free, so a
 * faction and its DS4U actor share a number.
 */
export function toLoveHateDatabase(project: Source, options: LoveHateOptions = {}): LoveHateDatabase {
  const warnings: string[] = [];
  const data = buildRelationshipGraph(project);
  const ids = new Map<string, number>();
  const used = new Set<number>();
  const player = project.actors.find((a) => a.isPlayer);
  if (player) {
    ids.set(player.id, 0);
    used.add(0);
  }
  for (const a of project.actors) {
    if (ids.has(a.id)) continue;
    const ext = a.externalId;
    if (typeof ext === "number" && ext > 0 && !used.has(ext)) {
      ids.set(a.id, ext);
      used.add(ext);
    }
  }
  let next = 1;
  for (const a of project.actors) {
    if (ids.has(a.id)) continue;
    while (used.has(next)) next++;
    ids.set(a.id, next);
    used.add(next);
  }

  const traitNames = ["Affinity"];
  for (const e of data.edges) for (const t of Object.keys(e.traits)) if (!traitNames.includes(t)) traitNames.push(t);

  const nodeLabel = new Map(data.nodes.map((n) => [n.id, n.label]));
  const factions: LoveHateFaction[] = project.actors.map((a) => ({
    id: ids.get(a.id)!,
    name: a.name,
    description: a.description ?? "",
    actorId: a.id,
    parents: [],
    relationships: [],
  }));
  const byActor = new Map(factions.map((f) => [f.actorId, f]));

  for (const e of data.edges) {
    const from = byActor.get(e.sourceId);
    const to = byActor.get(e.targetId);
    if (!from) continue; // Only actors hold relationships in Love/Hate.
    if (!to) {
      warnings.push(`${nodeLabel.get(e.sourceId)} → ${nodeLabel.get(e.targetId)} (${e.style}) left out: Love/Hate relationships are between actors.`);
      continue;
    }
    if (resolveStyle(project.relationshipStyles, e.style).membership) {
      if (!from.parents.includes(to.id)) from.parents.push(to.id);
      continue;
    }
    const traits = traitNames.map((t, i) => (i === 0 ? e.affinity ?? options.defaultAffinity ?? 0 : e.traits[t] ?? 0));
    const existing = from.relationships.find((r) => r.factionID === to.id);
    if (existing) {
      // Love/Hate keeps one relationship per pair; the first field wins.
      warnings.push(`${from.name} → ${to.name}: more than one relationship, "${e.style}" left out.`);
      continue;
    }
    from.relationships.push({ factionID: to.id, inheritable: options.inheritable ?? true, traits });
  }
  for (const b of data.broken) warnings.push(`${nodeLabel.get(b.sourceId) ?? b.sourceId}: "${b.fieldTitle}" points to nothing (${b.value}).`);
  return { relationshipTraitDefinitions: traitNames, factions, warnings };
}
