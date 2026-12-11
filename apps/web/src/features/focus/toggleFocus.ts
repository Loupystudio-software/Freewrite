import { flushSync } from "react-dom";
import { useSettingsStore } from "../../stores/settingsStore";
import { useProjectStore } from "../../stores/projectStore";
import { playUiSound } from "../audio/uiSounds";
import { isMotionReduced } from "../motion/motion";

type ViewTransitionDocument = Document & { startViewTransition?: (update: () => void) => unknown };

/**
 * Flips Focus (issue #123; welcome page #159). In a project the side panels
 * slide on their own; on the welcome page the logo, buttons, quick notes and
 * mascot change places, so that switch morphs with a view transition where
 * the browser has one (instant under reduced motion).
 */
export function toggleFocusMode(): void {
  const settings = useSettingsStore.getState();
  const next = !settings.focusMode;
  playUiSound(next ? "foldClose" : "foldOpen");
  const doc = document as ViewTransitionDocument;
  if (!useProjectStore.getState().project && doc.startViewTransition && !isMotionReduced()) {
    doc.startViewTransition(() => flushSync(() => settings.setFocusMode(next)));
  } else {
    settings.setFocusMode(next);
  }
}
