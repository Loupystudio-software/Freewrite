import { useRef } from "react";
import type { Project } from "@freewrite/core";
import { useProjectStore } from "./projectStore";

/**
 * Picks something out of the project and keeps returning the previous value
 * while `equal` says nothing it cares about changed. Every edit replaces the
 * project object, so components that only show a part of it (the sidebar's
 * titles, the top bar's counts) use this to skip re-rendering on unrelated edits.
 */
export function useProjectSelector<T>(select: (project: Project | null) => T, equal: (a: T, b: T) => boolean): T {
  const last = useRef<{ value: T } | null>(null);
  return useProjectStore((s) => {
    const next = select(s.project);
    if (last.current && equal(last.current.value, next)) return last.current.value;
    last.current = { value: next };
    return next;
  });
}

/** Two lists hold the same items as far as the given fields go (same order). */
export function sameItemsBy<T>(...keys: (keyof T)[]) {
  return (a: readonly T[] | undefined, b: readonly T[] | undefined): boolean => {
    if (a === b) return true;
    if (!a || !b || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      const x = a[i];
      const y = b[i];
      if (x === y) continue;
      for (const k of keys) if (x[k] !== y[k]) return false;
    }
    return true;
  };
}
