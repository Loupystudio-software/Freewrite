import { useSettingsStore } from "../../stores/settingsStore";

const QUERY = "(prefers-reduced-motion: reduce)";

function systemPrefersReduced(): boolean {
  try {
    return window.matchMedia(QUERY).matches;
  } catch {
    return false;
  }
}

/** True when animations should be skipped, from the in-app setting or the system. */
export function isMotionReduced(): boolean {
  const pref = useSettingsStore.getState().motion;
  if (pref === "reduced") return true;
  if (pref === "full") return false;
  return systemPrefersReduced();
}

function apply(): void {
  document.documentElement.toggleAttribute("data-reduced-motion", isMotionReduced());
}

/**
 * Keeps `data-reduced-motion` on <html> in sync with the setting and the system
 * preference, so the CSS can turn every animation and transition off in one place.
 */
export function initMotionPreference(): void {
  apply();
  useSettingsStore.subscribe((state, prev) => {
    if (state.motion !== prev.motion) apply();
  });
  try {
    window.matchMedia(QUERY).addEventListener("change", apply);
  } catch {
    // Older engines without matchMedia listeners: the setting still works.
  }
}
