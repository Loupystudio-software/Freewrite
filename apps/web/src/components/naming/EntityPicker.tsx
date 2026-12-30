import type { ComponentProps } from "react";
import type { Actor, GraphEntityKind } from "@freewrite/core";
import { NamePicker, type NameOption } from "../lua/NamePicker";
import { NAME_SEPARATOR } from "../../features/naming/pathTree";
import { KIND_LABELS } from "../../features/relationships/relationships";

/** NamePicker settings for actors, quests, items and locations: "/" makes folders. */
export const FOLDERS = { nested: true, separator: NAME_SEPARATOR, leafLabel: true, searchable: true, menuWidth: 200 };

/** A NamePicker for project entities, in the folders their names make. */
export function EntityPicker(props: ComponentProps<typeof NamePicker>) {
  return <NamePicker {...FOLDERS} {...props} />;
}

export function nameOptions(list: readonly { id: string; name: string }[] | undefined): NameOption[] {
  return (list ?? []).map((x) => ({ value: x.id, label: x.name }));
}

export function actorOptions(actors: readonly Actor[] | undefined, markPlayer = false): NameOption[] {
  return (actors ?? []).map((a) => ({ value: a.id, label: markPlayer && a.isPlayer ? `${a.name} (Player)` : a.name }));
}

/** Entities of several kinds, each kind in a folder of its own. */
export function kindOptions(list: readonly { id: string; kind: GraphEntityKind; name: string }[]): NameOption[] {
  return (Object.keys(KIND_LABELS) as GraphEntityKind[]).flatMap((kind) =>
    list.filter((e) => e.kind === kind).map((e) => ({ value: e.id, label: `${KIND_LABELS[kind]}${NAME_SEPARATOR}${e.name}` }))
  );
}
