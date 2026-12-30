import { useEffect, useMemo, useState } from "react";
import { playFoldSound } from "../../features/audio/uiSounds";
import { ancestorPaths, buildPathTree, NAME_SEPARATOR } from "../../features/naming/pathTree";

/** Folded folders per list, kept while the app is open so reopening a window finds them as left. */
const remembered = new Map<string, ReadonlySet<string>>();

const NONE: ReadonlySet<string> = new Set();

/**
 * Folder tree and fold state for a window that lists named things. Selecting
 * or renaming an item unfolds the folders around it; a search unfolds
 * everything it found, without touching what was folded before.
 */
export function useNameFolders<T extends { id: string; name: string }>(
  listKey: string,
  items: readonly T[],
  selected: T | undefined,
  search: string
) {
  const tree = useMemo(() => buildPathTree(items, (i) => i.name, NAME_SEPARATOR), [items]);
  const [folded, setFolded] = useState<ReadonlySet<string>>(() => remembered.get(listKey) ?? NONE);
  const [foldedInSearch, setFoldedInSearch] = useState<ReadonlySet<string>>(NONE);
  const searching = search.trim() !== "";

  useEffect(() => {
    remembered.set(listKey, folded);
  }, [listKey, folded]);
  useEffect(() => setFoldedInSearch(NONE), [search]);

  const selectedId = selected?.id;
  const selectedName = selected?.name;
  useEffect(() => {
    const around = selectedName ? ancestorPaths(selectedName) : [];
    setFolded((prev) => (around.some((p) => prev.has(p)) ? new Set([...prev].filter((p) => !around.includes(p))) : prev));
  }, [selectedId, selectedName]);

  const collapsed = searching ? foldedInSearch : folded;
  const toggle = (path: string) => {
    const folding = !collapsed.has(path);
    playFoldSound(!folding);
    (searching ? setFoldedInSearch : setFolded)((prev) => {
      const next = new Set(prev);
      if (folding) next.add(path);
      else next.delete(path);
      return next;
    });
  };

  return { tree, collapsed, toggle };
}
