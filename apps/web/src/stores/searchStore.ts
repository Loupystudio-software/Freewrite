import { create } from "zustand";
import type { SearchGroup, SearchKind, TextTarget } from "@freewrite/core";

export type SearchFilter = "all" | SearchGroup | SearchKind;

/** The match shown in the editors, while the small results bar is up. */
export interface ActiveMatch {
  /** Key of the text it is in. */
  textKey: string;
  /** Which match of that text. */
  index: number;
}

/** What a dialog opened by the search should show. A new object on every jump. */
export interface DialogFocus {
  target: TextTarget;
}

interface SearchStoreState {
  windowOpen: boolean;
  query: string;
  filter: SearchFilter;
  matchCase: boolean;
  wholeWord: boolean;
  /** Key of the row chosen in the window. */
  rowKey: string | null;
  active: ActiveMatch | null;
  /** Set on every jump: closes the open dialogs, and opens the target's own. */
  dialogFocus: DialogFocus | null;

  openWindow: () => void;
  closeWindow: () => void;
  set: (patch: Partial<Pick<SearchStoreState, "query" | "filter" | "matchCase" | "wholeWord" | "rowKey" | "active" | "dialogFocus">>) => void;
  /** Forgets the search (another project was opened, or none). */
  reset: () => void;
}

/** Project-wide search (issue #200). The last search is kept while the project is open. */
export const useSearchStore = create<SearchStoreState>((set) => ({
  windowOpen: false,
  query: "",
  filter: "all",
  matchCase: false,
  wholeWord: false,
  rowKey: null,
  active: null,
  dialogFocus: null,

  openWindow: () => set({ windowOpen: true }),
  closeWindow: () => set({ windowOpen: false }),
  set: (patch) => set(patch),
  reset: () => set({ windowOpen: false, query: "", filter: "all", rowKey: null, active: null, dialogFocus: null }),
}));
