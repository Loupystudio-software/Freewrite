/**
 * Names that hold a separator show up as nested groups, the way the Dialogue
 * System for Unity lists them: "PHONE/LoveLetter" is "LoveLetter" inside a
 * "PHONE" group. Only the display is nested; names are stored unchanged.
 */

/** Conversations group on "/" like DS4U's conversation picker. */
export const CONVERSATION_SEPARATOR = "/";

/** Documents and locations group the same way in the sidebar. */
export const NAME_SEPARATOR = CONVERSATION_SEPARATOR;

export interface PathNode<T> {
  /** This level's part of the name ("LoveLetter"). */
  segment: string;
  /** Full path to this node ("PHONE/LoveLetter"). */
  path: string;
  /** Set on leaves: the item this row stands for. */
  item?: T;
  /** Groups and leaves below this one, in first-seen order. */
  children: PathNode<T>[];
}

/** Splits a name into its non-empty parts ("PHONE//Love/" -> PHONE, Love). */
export function splitPath(name: string, separator: string): string[] {
  return name.split(separator).filter((p) => p.trim() !== "");
}

/** Builds the group tree. Groups come where their first item comes. */
export function buildPathTree<T>(
  items: readonly T[],
  nameOf: (item: T) => string,
  separator: string,
  nested = true
): PathNode<T> {
  const root: PathNode<T> = { segment: "", path: "", children: [] };
  for (const item of items) {
    const name = nameOf(item);
    const parts = nested ? splitPath(name, separator) : [];
    if (parts.length === 0) parts.push(name);
    let node = root;
    for (let i = 0; i < parts.length - 1; i++) {
      let group = node.children.find((c) => c.segment === parts[i] && !c.item);
      if (!group) {
        group = { segment: parts[i], path: parts.slice(0, i + 1).join(separator), children: [] };
        node.children.push(group);
      }
      node = group;
    }
    node.children.push({ segment: parts[parts.length - 1], path: parts.join(separator), item, children: [] });
  }
  return root;
}

/** The group at a path, or the root when there is none. */
export function findGroup<T>(root: PathNode<T>, path: string, separator: string): PathNode<T> {
  let node = root;
  for (const part of splitPath(path, separator)) {
    const next = node.children.find((c) => c.segment === part && !c.item);
    if (!next) return root;
    node = next;
  }
  return node;
}

/** The group path above an item's name ("PHONE" for "PHONE/LoveLetter"). */
export function parentPath(name: string, separator: string): string {
  return splitPath(name, separator).slice(0, -1).join(separator);
}

/** Every item under a node, at any depth. */
export function leavesOf<T>(node: PathNode<T>): T[] {
  return node.children.flatMap((c) => (c.item !== undefined ? [c.item] : leavesOf(c)));
}
