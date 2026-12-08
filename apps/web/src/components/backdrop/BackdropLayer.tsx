import React from "react";
import { useBackdropStore } from "../../features/backdrop/backdrop";
import { useSettingsStore } from "../../stores/settingsStore";

/**
 * Paints what sits behind the canvases when the backdrop setting is not the
 * plain default: a wallpaper picture, or a stand-in for glass where the window
 * can't blur the desktop itself. Real glass ("native") needs nothing here.
 */
export function BackdropLayer() {
  const applied = useBackdropStore((s) => s.applied);
  const wallpaperUrl = useBackdropStore((s) => s.wallpaperUrl);
  const desktopUrl = useBackdropStore((s) => s.desktopUrl);
  const placement = useBackdropStore((s) => s.placement);
  const glassQuality = useSettingsStore((s) => s.glassQuality);
  if (applied === null || applied === "native") return null;

  if (applied === "wallpaper" && wallpaperUrl) {
    return (
      <div className="fw-backdrop-layer" aria-hidden>
        <div className="fw-backdrop-wallpaper" style={{ backgroundImage: `url("${wallpaperUrl}")` }} />
      </div>
    );
  }

  // Glass without real blur: the desktop picture, blurred and lined up with
  // the screen so the window looks see-through (desktop app only).
  if (applied === "glass" && glassQuality !== "light" && desktopUrl && placement) {
    return (
      <div className="fw-backdrop-layer" aria-hidden>
        <div
          className="fw-backdrop-desktop"
          style={{
            width: placement.displayWidth,
            height: placement.displayHeight,
            transform: `translate(${-placement.x}px, ${-placement.y}px)`,
            backgroundImage: `url("${desktopUrl}")`,
          }}
        />
      </div>
    );
  }

  // Glass stand-in, also shown in wallpaper mode until a picture is chosen.
  return (
    <div className="fw-backdrop-layer" aria-hidden>
      <div className="fw-backdrop-glass" />
    </div>
  );
}
