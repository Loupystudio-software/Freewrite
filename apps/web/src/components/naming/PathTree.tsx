import React from "react";
import { ChevronRight, Folder, FolderOpen } from "lucide-react";
import { leavesOf, type PathNode } from "../../features/naming/pathTree";

/** Pixels each folder level is indented by. */
export const INDENT = 12;

/**
 * Names that hold "/" nest in folders, like DS4U's conversation picker:
 * "PHONE/LoveLetter" sits in a "PHONE" folder. The sidebar and the Actors and
 * Quests windows use it; `groupKey` keeps each list's fold state apart.
 */
export function PathTree<T>({
  node,
  depth,
  groupKey,
  noun,
  nounPlural = `${noun}s`,
  collapsed,
  onToggleGroup,
  renderLeaf,
  renderGroupExtras,
}: {
  node: PathNode<T>;
  depth: number;
  groupKey: (path: string) => string;
  noun: string;
  nounPlural?: string;
  collapsed: ReadonlySet<string>;
  onToggleGroup: (key: string) => void;
  renderLeaf: (item: T, segment: string, depth: number) => React.ReactNode;
  renderGroupExtras: (items: T[]) => React.ReactNode;
}) {
  return (
    <ul className="space-y-0.5" role={depth === 0 ? "tree" : "group"}>
      {node.children.map((child) => {
        if (child.item !== undefined) return renderLeaf(child.item, child.segment, depth);
        const key = groupKey(child.path);
        const open = !collapsed.has(key);
        const items = leavesOf(child);
        return (
          <li key={`group:${child.path}`} role="treeitem" aria-expanded={open} data-testid={`${noun}-group`}>
            <button
              type="button"
              data-sound="off"
              onClick={() => onToggleGroup(key)}
              style={{ paddingLeft: 4 + depth * INDENT }}
              className="w-full flex items-center gap-1 pr-2 py-1.5 rounded-sm text-xs text-fw-text hover:bg-fw-bg transition-colors text-left"
              title={`${child.path} (${items.length} ${items.length === 1 ? noun : nounPlural})`}
            >
              <ChevronRight
                size={11}
                className={`shrink-0 text-fw-muted transition-transform duration-200 ${open ? "rotate-90" : ""}`}
              />
              {open ? (
                <FolderOpen size={13} className="shrink-0 opacity-70" />
              ) : (
                <Folder size={13} className="shrink-0 opacity-70" />
              )}
              <span className="truncate">{child.segment}</span>
              {!open && (
                <>
                  <span className="text-[10px] text-fw-muted/80">{items.length}</span>
                  {renderGroupExtras(items)}
                </>
              )}
            </button>
            <div
              className={`grid transition-[grid-template-rows,opacity,visibility] duration-200 ease-out ${
                open ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0 invisible"
              }`}
              aria-hidden={!open}
            >
              <div className="overflow-hidden min-h-0 pt-0.5">
                <PathTree
                  node={child}
                  depth={depth + 1}
                  groupKey={groupKey}
                  noun={noun}
                  nounPlural={nounPlural}
                  collapsed={collapsed}
                  onToggleGroup={onToggleGroup}
                  renderLeaf={renderLeaf}
                  renderGroupExtras={renderGroupExtras}
                />
              </div>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
