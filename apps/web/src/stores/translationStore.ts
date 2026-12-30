import { create } from "zustand";
import type { ProjectLanguage } from "@freewrite/core";
import { useProjectStore } from "./projectStore";

interface TranslationState {
  /** Code of the language shown beside the original, or null for the original alone. Personal, not saved. */
  language: string | null;
  setLanguage: (code: string | null) => void;
  /** Shows a language if the project has it (a search result in a translation). */
  showLanguage: (code: string) => void;
  windowOpen: boolean;
  setWindowOpen: (open: boolean) => void;
}

export const useTranslationStore = create<TranslationState>((set) => ({
  language: null,
  setLanguage: (language) => set({ language }),
  showLanguage: (code) => {
    if (useProjectStore.getState().project?.localization?.languages.some((l) => l.code === code)) set({ language: code });
  },
  windowOpen: false,
  setWindowOpen: (windowOpen) => set({ windowOpen }),
}));

const NONE: ProjectLanguage[] = [];

export function useProjectLanguages(): ProjectLanguage[] {
  return useProjectStore((s) => s.project?.localization?.languages) ?? NONE;
}

/** The language being translated, or null: none picked, or no longer in the project. */
export function useShownLanguage(): ProjectLanguage | null {
  const code = useTranslationStore((s) => s.language);
  return useProjectLanguages().find((l) => l.code === code) ?? null;
}

export function languageLabel(l: ProjectLanguage): string {
  return l.name || l.code;
}
