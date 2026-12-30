import type { Actor } from "../models/actor.js";
import { normalizeAssetPath } from "./fileMatch.js";

/** One picture of an actor, as DS4U counts them: 1 is the portrait, 2 and up the alternates. */
export interface ActorPicture {
  /** N in [pic=N]; null for a texture that SetPortrait() names and the actor doesn't list. */
  number: number | null;
  /** Web address, Unity path or file name; empty when only a Unity reference is known. */
  name: string;
  /** Unity asset reference, for actors read from a .asset file. */
  guid?: string;
}

/** Pictures stored in the project itself, by picture key. */
export type PictureFiles = Record<string, { name: string; url: string }>;

/** GUID of a Unity object reference, or "" for {fileID: 0} and anything else. */
function guidOf(ref: unknown): string {
  const guid = ref && typeof ref === "object" ? (ref as { guid?: unknown }).guid : undefined;
  return typeof guid === "string" && !/^0*$/.test(guid) ? guid.toLowerCase() : "";
}

/** Pictures set in Unity: textures, or sprites where there is no texture. */
function unityGuids(actor: Actor): string[] {
  const extra = (actor.metadata?.ds4u as { extra?: Record<string, unknown> } | undefined)?.extra;
  if (!extra) return [];
  const list = (v: unknown) => (Array.isArray(v) ? v : []);
  const textures = list(extra.alternatePortraits);
  const sprites = list(extra.spritePortraits);
  const out = [guidOf(extra.portrait) || guidOf(extra.spritePortrait)];
  for (let i = 0; i < Math.max(textures.length, sprites.length); i++) out.push(guidOf(textures[i]) || guidOf(sprites[i]));
  while (out.length && !out[out.length - 1]) out.pop();
  return out;
}

/**
 * An actor's pictures, in [pic=N] order: the portrait, then the others. A
 * "Pictures" list that already starts with the portrait doesn't count it twice.
 */
export function actorPictures(actor: Actor): ActorPicture[] {
  const others = actor.pictures ?? [];
  const names = actor.portrait ? [actor.portrait, ...others.filter((p) => p !== actor.portrait)] : others;
  const guids = unityGuids(actor);
  return Array.from({ length: Math.max(names.length, guids.length) }, (_, i) => ({
    number: i + 1,
    name: names[i] ?? "",
    ...(guids[i] && { guid: guids[i] }),
  }));
}

/** Key of a picture in the project's pictureFiles; "" when there is nothing to key it by. */
export function pictureKey(picture: Pick<ActorPicture, "name" | "guid">): string {
  return picture.name ? normalizeAssetPath(picture.name) : picture.guid ? `guid:${picture.guid}` : "";
}

const lastName = (path: string) =>
  normalizeAssetPath(path)
    .split("/")
    .pop()!
    .replace(/\.[a-z]{3,4}$/, "");

/**
 * What the second parameter of SetPortrait() stands for: "default", "pic=N",
 * or a texture name. Null puts the actor's own portrait back.
 */
export function portraitFromCommand(actor: Actor, value: string): ActorPicture | null {
  const v = value.trim();
  if (!v || v.toLowerCase() === "default") return null;
  const pictures = actorPictures(actor);
  const n = v.match(/^pic\s*=\s*(\d+)$/i);
  if (n) return pictures[Number(n[1]) - 1] ?? null;
  return pictures.find((p) => p.name && lastName(p.name) === lastName(v)) ?? { number: null, name: v };
}

/** Changes the name of picture `number` (1-based), adds one past the end, or removes it when `name` is empty. */
export function renameActorPicture(actor: Actor, number: number, name: string): Pick<Actor, "portrait" | "pictures"> {
  const old = actorPictures(actor)[number - 1]?.name ?? "";
  const listed = old ? actor.pictures.indexOf(old) : -1;
  const pictures = [...actor.pictures];
  if (listed >= 0) pictures.splice(listed, 1, ...(name ? [name] : []));
  else if (number > 1 && name) pictures.push(name);
  return { portrait: number === 1 ? name || null : actor.portrait, pictures };
}

/** Drops stored pictures that no actor uses any more. Returns the same object when all are used. */
export function pruneUnusedPictures(files: PictureFiles, actors: Actor[]): PictureFiles {
  const used = new Set<string>();
  for (const a of actors)
    for (const p of actorPictures(a)) {
      used.add(pictureKey(p));
      if (p.guid) used.add(`guid:${p.guid}`);
    }
  const kept = Object.entries(files).filter(([key]) => used.has(key));
  return kept.length === Object.keys(files).length ? files : Object.fromEntries(kept);
}
