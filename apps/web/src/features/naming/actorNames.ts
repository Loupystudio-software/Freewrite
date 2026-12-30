import type { Actor } from "@freewrite/core";
import { leafName } from "./pathTree";

type Named = Pick<Actor, "name" | "fields">;

/**
 * The name an actor speaks under in node previews and the simulator: its
 * DS4U "Display Name" field, or the last part of its name ("Guard" for
 * "Village/Guard").
 */
export function shownActorName(actor: Named): string {
  const display = actor.fields?.find((f) => f.title === "Display Name")?.value?.trim();
  return display || leafName(actor.name);
}

/**
 * The actor a typed speaker name means: its full name or, when only one actor
 * fits, the shown or last part of it, so moving an actor into a folder doesn't
 * break the screenplays that name it.
 */
export function findActorByName<T extends Named>(actors: readonly T[], typed: string): T | undefined {
  const name = typed.trim().toLowerCase();
  if (!name) return undefined;
  const exact = actors.find((a) => a.name.toLowerCase() === name);
  if (exact) return exact;
  const short = actors.filter((a) => shownActorName(a).toLowerCase() === name || leafName(a.name).toLowerCase() === name);
  return short.length === 1 ? short[0] : undefined;
}
