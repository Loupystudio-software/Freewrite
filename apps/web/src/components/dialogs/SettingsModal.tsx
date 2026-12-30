import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Settings, X, Monitor, Users, Server, Volume2, VolumeX, Play } from "lucide-react";
import { CURSOR_SKINS } from "../../features/cursors/cursorSkins";
import {
  TRAILS,
  TrailRenderer,
  resolveTrail,
  type TrailChoice,
} from "../../features/cursors/cursorTrails";
import { refreshOwnPointer } from "../../features/presence/activity";
import {
  SECURE_HOSTING_GUIDE_URL,
  type CertificateCheck,
} from "../../features/collaboration/desktopBridge";
import { useMyRole } from "../../features/collaboration/roles";
import { useDrawInDialogues } from "../../features/drawing/tempInk";
import {
  useSettingsStore,
  type InlineDialogueField,
  type MotionPreference,
  type CursorColorMode,
  type BackdropMode,
  type GlassQuality,
  parseTopBarLabels,
  parseGridParallax,
  parseQuickNotesSize,
  parseTypingStyle,
  parseVoiceSpeed,
  parseVoiceBank,
} from "../../stores/settingsStore";
import { previewVoice } from "../../features/audio/typingVoice";
import { clearWallpaper, setWallpaperFile, useBackdropStore } from "../../features/backdrop/backdrop";
import { toast } from "../../stores/feedbackStore";
import { saveHideTitleBar, useWindowChrome } from "../../features/window/windowChrome";
import { canUseProjectFiles } from "../../features/collaboration/fileAccess";
import { useProjectStore } from "../../stores/projectStore";
import {
  collaborationManager,
  COLOR_PALETTE,
  CURSOR_RATES,
  TEMP_INK_LIFETIMES,
  type ConnectionState,
} from "../../features/collaboration/collaborationManager";
import { playUiSound, previewSoundTheme } from "../../features/audio/uiSounds";
import { SOUND_THEME_LIST } from "../../features/audio/soundThemes";
import { SoundPackPicker } from "./SoundPackPicker";
import { UI_THEMES } from "../../features/theme/themes";
import { useModalSound } from "../../features/audio/useModalSound";
import { useDiscordStore } from "../../features/discord/discordPresence";
import { themeAsset } from "../../features/discord/discordActivity";
import { APP_VERSION } from "../../features/version/version";
import { GRAPH_FLOWS, useRoomGraphFlow, type GraphFlow } from "../../features/canvas/flow";
import {
  RELEASES_URL,
  canUpdate,
  useUpdateStore,
  type UpdateChannel,
  type UpdateInstallState,
} from "../../features/version/updates";
import { useShallow } from "zustand/react/shallow";

export type SettingsTab = "local" | "collaboration" | "server";

interface Props {
  initialTab?: SettingsTab;
  onClose: () => void;
  onOpenCollaboration: () => void;
}

const TABS: { id: SettingsTab; label: string; icon: React.ReactNode; hint: string }[] = [
  { id: "local", label: "Local", icon: <Monitor size={13} />, hint: "This computer only" },
  { id: "collaboration", label: "Collaboration", icon: <Users size={13} />, hint: "How others see you" },
  { id: "server", label: "Server / Host", icon: <Server size={13} />, hint: "Connecting and hosting" },
];

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-1">
      <h3 className="text-[11px] font-semibold text-fw-muted uppercase tracking-wider px-1 pb-0.5">
        {title}
      </h3>
      <div className="bg-fw-bg/60 border border-fw-border rounded divide-y divide-fw-border/70">
        {children}
      </div>
    </section>
  );
}

function Row({
  label,
  hint,
  children,
  htmlFor,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
  htmlFor?: string;
}) {
  return (
    <div className="flex items-center justify-between gap-4 px-3 py-2">
      <label htmlFor={htmlFor} className="flex-1 min-w-0">
        <div className="text-xs text-fw-text">{label}</div>
        {hint && <div className="text-[10px] text-fw-muted mt-0.5 leading-snug">{hint}</div>}
      </label>
      <div className="shrink-0 flex items-center gap-2">{children}</div>
    </div>
  );
}

function Toggle({
  id,
  checked,
  onChange,
  disabled,
}: {
  id?: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <button
      id={id}
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative w-8 h-[18px] rounded-full border transition-colors disabled:opacity-40 ${
        checked ? "bg-fw-accent border-fw-accent" : "bg-fw-panel border-fw-border"
      }`}
    >
      <span
        className={`absolute top-[2px] left-[2px] w-3 h-3 rounded-full bg-white shadow transition-transform duration-200 ${
          checked ? "translate-x-[14px]" : ""
        }`}
      />
    </button>
  );
}

const selectClass =
  "bg-fw-bg border border-fw-border rounded px-1.5 py-1 text-xs text-fw-text focus:outline-none focus:border-fw-accent";
const inputClass =
  "bg-fw-bg border border-fw-border rounded px-2 py-1 text-xs text-fw-text focus:outline-none focus:border-fw-accent";

function LocalTab() {
  const s = useSettingsStore();
  return (
    <div className="space-y-4">
      <Section title="Appearance">
        <div className="p-2.5 grid grid-cols-2 gap-2" role="radiogroup" aria-label="Visual theme">
          {UI_THEMES.map((theme) => {
            const active = s.uiTheme === theme.id;
            const [bg, panel, text, accent] = theme.swatch;
            return (
              <button
                key={theme.id}
                role="radio"
                aria-checked={active}
                onClick={() => s.setUiTheme(theme.id)}
                className={`flex items-stretch gap-2 text-left p-1.5 rounded border transition-colors ${
                  active ? "border-fw-accent bg-fw-accent/10" : "border-fw-border hover:border-fw-muted"
                }`}
              >
                {/* Miniature of the app in this theme: top bar, sidebar, canvas, accent button. */}
                <div
                  className="w-16 h-11 shrink-0 rounded-sm overflow-hidden border border-black/20 flex flex-col"
                  style={{ backgroundColor: bg }}
                  aria-hidden
                >
                  <div className="h-2 shrink-0" style={{ backgroundColor: panel }} />
                  <div className="flex flex-1">
                    <div className="w-3.5" style={{ backgroundColor: panel }} />
                    <div className="flex-1 flex flex-col items-center justify-center gap-1">
                      <div className="w-6 h-0.5 rounded" style={{ backgroundColor: text, opacity: 0.7 }} />
                      <div className="w-4 h-1.5 rounded-sm" style={{ backgroundColor: accent }} />
                    </div>
                  </div>
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-medium text-fw-text">{theme.label}</div>
                  <div className="text-[10px] text-fw-muted leading-snug mt-0.5">{theme.description}</div>
                </div>
              </button>
            );
          })}
        </div>
      </Section>

      <WindowSettings />

      <Section title="Dialogue editor">
        <Row label="Snap nodes to grid" htmlFor="set-snap">
          <Toggle id="set-snap" checked={s.snapToGrid} onChange={s.setSnapToGrid} />
        </Row>
        <Row
          label="Shift + drag keeps the same actor"
          hint="Dropping a link on empty canvas creates a new entry. By default it has the same actor, and Shift gives it the other participant. Turn this on to swap the two. Hold Ctrl instead to link to an existing entry or another conversation."
          htmlFor="set-shift-drag"
        >
          <Toggle id="set-shift-drag" checked={s.shiftDragSameActor} onChange={s.setShiftDragSameActor} />
        </Row>
        <GraphFlowRow />
        <Row label="Double-click edits" htmlFor="set-inline">
          <select
            id="set-inline"
            value={s.inlineDialogueField}
            onChange={(e) => s.setInlineDialogueField(e.target.value as InlineDialogueField)}
            className={selectClass}
          >
            <option value="dialogueText">Spoken line</option>
            <option value="menuText">Choice line (menu text)</option>
          </select>
        </Row>
      </Section>

      <Section title="Links">
        <Row
          label="Post and website previews"
          hint={`Bare links to X posts show the post, and other web pages show a card with their title and picture${
            window.freewriteDesktop?.getLinkPreview ? "" : " (cards need the desktop app)"
          }. Loading a preview tells that site you looked at the link. Write <link> to keep one link plain.`}
          htmlFor="set-link-previews"
        >
          <Toggle id="set-link-previews" checked={s.linkPreviews} onChange={s.setLinkPreviews} />
        </Row>
        <Row
          label="Pause idle websites"
          hint={
            window.freewriteDesktop?.captureEmbed
              ? "Websites in moodboards and documents turn into a still picture a few seconds after you stop using them, so they don't slow the app down. They pick up where they were when you use them again. Playing videos and music carry on."
              : "Websites on a moodboard pause while they are too small to read, so they don't slow the app down. The desktop app also pauses the ones you aren't using."
          }
          htmlFor="set-pause-websites"
        >
          <Toggle id="set-pause-websites" checked={s.pauseIdleWebsites} onChange={s.setPauseIdleWebsites} />
        </Row>
      </Section>

      <Section title="Welcome screen">
        <Row
          label="Quick notes"
          hint="What the project you pin for quick notes shows: one of its moodboards, or a text notepad."
          htmlFor="set-quick-notes-kind"
        >
          <select
            id="set-quick-notes-kind"
            value={s.quickNotesKind}
            onChange={(e) => s.setQuickNotesKind(e.target.value === "document" ? "document" : "moodboard")}
            className={selectClass}
          >
            <option value="moodboard">Moodboard</option>
            <option value="document">Text notes</option>
          </select>
        </Row>
        <Row label="Quick notes moodboard size" htmlFor="set-quick-notes-size">
          <select
            id="set-quick-notes-size"
            value={s.quickNotesSize}
            disabled={s.quickNotesKind !== "moodboard"}
            onChange={(e) => s.setQuickNotesSize(parseQuickNotesSize(e.target.value))}
            className={`${selectClass} disabled:opacity-40`}
          >
            <option value="small">Small</option>
            <option value="medium">Medium</option>
            <option value="large">Large</option>
          </select>
        </Row>
      </Section>

      <Section title="Sound">
        <Row label="Interface sounds" hint="Short sounds for actions like creating, connecting and saving." htmlFor="set-sound">
          <Toggle id="set-sound" checked={s.soundEnabled} onChange={s.setSoundEnabled} />
        </Row>
        <Row label="Volume" htmlFor="set-volume">
          {s.soundVolume === 0 ? (
            <VolumeX size={13} className="text-fw-muted" />
          ) : (
            <Volume2 size={13} className="text-fw-muted" />
          )}
          <input
            id="set-volume"
            type="range"
            min={0}
            max={100}
            step={5}
            disabled={!s.soundEnabled}
            value={Math.round(s.soundVolume * 100)}
            onChange={(e) => s.setSoundVolume(Number(e.target.value) / 100)}
            onPointerUp={() => playUiSound("notify")}
            onKeyUp={() => playUiSound("notify")}
            className="w-28 accent-fw-accent disabled:opacity-40"
          />
          <span className="w-8 text-right text-[10px] font-mono text-fw-muted">
            {Math.round(s.soundVolume * 100)}%
          </span>
        </Row>
        <Row label="Button clicks" hint="A light tick on every button press." htmlFor="set-clicks">
          <Toggle
            id="set-clicks"
            checked={s.clickSounds}
            disabled={!s.soundEnabled}
            onChange={s.setClickSounds}
          />
        </Row>
        <Row
          label="Typing"
          hint="A sound while typing in text fields: soft key ticks, or a babbling voice that speaks each letter."
          htmlFor="set-typing"
        >
          {s.typingSounds && (
            <select
              aria-label="Typing sound"
              value={s.typingStyle}
              disabled={!s.soundEnabled}
              onChange={(e) => {
                const style = parseTypingStyle(e.target.value);
                s.setTypingStyle(style);
                if (style === "voice") previewVoice();
              }}
              className={selectClass}
            >
              <option value="ticks">Key ticks</option>
              <option value="voice">Voice</option>
            </select>
          )}
          <Toggle
            id="set-typing"
            checked={s.typingSounds}
            disabled={!s.soundEnabled}
            onChange={s.setTypingSounds}
          />
        </Row>
        {s.typingSounds && s.typingStyle === "voice" && <TypingVoiceRows />}
        <Row
          label="Drag, scroll and menus"
          hint="Soft sounds when you pick up or drop something, scroll, draw with the pen, or choose from a dropdown."
          htmlFor="set-motion-sounds"
        >
          <Toggle
            id="set-motion-sounds"
            checked={s.motionSounds}
            disabled={!s.soundEnabled}
            onChange={s.setMotionSounds}
          />
        </Row>
        <div className="px-3 py-2.5">
          <div className="flex items-center justify-between mb-2">
            <div>
              <div className="text-xs text-fw-text">Sound theme</div>
              <div className="text-[10px] text-fw-muted mt-0.5">Pick one to hear it.</div>
            </div>
            <button
              data-sound="off"
              disabled={!s.soundEnabled}
              onClick={() => previewSoundTheme()}
              className="flex items-center gap-1 px-2 py-1 rounded border border-fw-border text-fw-muted hover:text-fw-text hover:border-fw-text transition-colors disabled:opacity-40"
            >
              <Play size={10} /> Play samples
            </button>
          </div>
          <div className="grid grid-cols-3 gap-1.5" role="radiogroup" aria-label="Sound theme">
            {SOUND_THEME_LIST.map((theme) => {
              const active = s.soundTheme === theme.id;
              return (
                <button
                  key={theme.id}
                  role="radio"
                  aria-checked={active}
                  data-sound="off"
                  disabled={!s.soundEnabled}
                  onClick={() => {
                    s.setSoundTheme(theme.id);
                    previewSoundTheme(theme.id);
                  }}
                  className={`text-left px-2 py-1.5 rounded border transition-colors disabled:opacity-40 ${
                    active
                      ? "border-fw-accent bg-fw-accent/15"
                      : "border-fw-border hover:border-fw-text bg-fw-panel/60"
                  }`}
                >
                  <div className="text-xs font-medium text-fw-text">{theme.label}</div>
                  <div className="text-[10px] text-fw-muted leading-snug mt-0.5">
                    {theme.description}
                  </div>
                </button>
              );
            })}
          </div>
          <SoundPackPicker />
        </div>
      </Section>

      <Section title="Motion">
        <Row
          label="Animations"
          hint="Reduced turns off movement such as pop-ins and slides. System follows your OS accessibility setting."
          htmlFor="set-motion"
        >
          <select
            id="set-motion"
            value={s.motion}
            onChange={(e) => s.setMotion(e.target.value as MotionPreference)}
            className={selectClass}
          >
            <option value="system">Follow system</option>
            <option value="full">Full</option>
            <option value="reduced">Reduced</option>
          </select>
        </Row>
        <Row
          label="Idle animation"
          hint="Sleepy Z's float up in the bottom right corner after 5 minutes without moving the mouse or typing."
          htmlFor="set-idle"
        >
          <Toggle id="set-idle" checked={s.idleAnimations} onChange={s.setIdleAnimations} />
        </Row>
      </Section>

      <UpdateSettings />
      {window.freewriteDesktop?.setDiscordActivity && <DiscordSettings />}
    </div>
  );
}

/** Restarts the desktop app to apply window settings, once nothing is unsaved. */
function restartForWindowSettings() {
  if (useProjectStore.getState().isDirty && canUseProjectFiles()) {
    toast("Save your project first, then restart.", "error");
    return;
  }
  void window.freewriteDesktop?.relaunch?.();
}

function RestartNowButton() {
  return (
    <button
      onClick={restartForWindowSettings}
      className="px-2 py-1 rounded border border-fw-accent/60 text-xs text-fw-text hover:border-fw-accent transition-colors"
    >
      Restart now
    </button>
  );
}

/** Desktop app only: hide the system title bar (applies after a restart). */
function TitleBarRow() {
  const { available, hidden, saved } = useWindowChrome();
  if (!available) return null;
  const pending = saved !== hidden;
  return (
    <Row
      label="Hide the title bar"
      hint={
        pending
          ? "Applies when Freewrite restarts."
          : window.freewriteDesktop?.platform === "darwin"
            ? "Drops the system title bar. The top bar moves the window, and the window buttons sit at its left."
            : "Drops the system title bar. The top bar moves the window, and minimize, maximize and close sit right of the settings button."
      }
      htmlFor="set-hide-title-bar"
    >
      {pending && <RestartNowButton />}
      <Toggle
        id="set-hide-title-bar"
        checked={saved}
        onChange={(v) => {
          void saveHideTitleBar(v).then((ok) => {
            if (!ok) toast("Couldn't save the title bar setting.", "error");
          });
        }}
      />
    </Row>
  );
}

const BACKDROPS: { id: BackdropMode; label: string; description: string }[] = [
  { id: "plain", label: "Plain", description: "The theme's background and grid." },
  { id: "glass", label: "Glass", description: "Blurs what is behind the window." },
  { id: "wallpaper", label: "Wallpaper", description: "A picture of your choice." },
];

/** Top bar layout and what shows behind conversations, documents and locations. */
function WindowSettings() {
  const s = useSettingsStore();
  const nativeGlass = useBackdropStore((b) => b.nativeGlass);
  const nativeActive = useBackdropStore((b) => b.nativeActive);
  const applied = useBackdropStore((b) => b.applied);
  const wallpaperName = useBackdropStore((b) => b.wallpaperName);
  const wallpaperUrl = useBackdropStore((b) => b.wallpaperUrl);
  const desktopUrl = useBackdropStore((b) => b.desktopUrl);
  const fileInput = useRef<HTMLInputElement>(null);

  // Real glass is set up when the window opens, so it waits for a restart.
  const glassPending = nativeGlass !== null && s.glassQuality === "auto" && !nativeActive;
  const glassHint = glassPending
    ? `Real glass, drawn by ${nativeGlass === "vibrancy" ? "macOS" : "Windows"}, applies when Freewrite restarts.`
    : applied === "native"
      ? `Real glass, drawn by ${nativeGlass === "vibrancy" ? "macOS" : "Windows"}.`
      : s.glassQuality === "light"
        ? "Light: a painted stand-in, no real blur. Easier on slower computers."
        : desktopUrl && s.glassQuality === "desktop"
          ? "Your desktop picture, blurred and lined up with the screen. Windows behind Freewrite don't show through."
        : desktopUrl
          ? "Your desktop picture, blurred and lined up with the screen. Windows behind Freewrite don't show through: that needs Windows 11 or macOS."
          : "This system can't blur what's behind the window, so Freewrite paints a stand-in. Real glass needs the desktop app on Windows 11 or macOS.";

  const pickWallpaper = async (file: File | undefined) => {
    if (!file) return;
    try {
      await setWallpaperFile(file);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Couldn't use that picture.", "error");
    }
  };

  return (
    <Section title="Window and background">
      <TitleBarRow />
      <Row
        label="Project name in the middle"
        hint="Shows the logo and project name at the center of the top bar instead of on the left."
        htmlFor="set-title-centered"
      >
        <Toggle id="set-title-centered" checked={s.titleCentered} onChange={s.setTitleCentered} />
      </Row>
      <Row
        label="Top bar button names"
        hint="Auto shows icons only when the window is too narrow for the names. Small always shows icons only. A hidden name appears when you hover its button."
        htmlFor="set-top-bar-labels"
      >
        <select
          id="set-top-bar-labels"
          value={s.topBarLabels}
          onChange={(e) => s.setTopBarLabels(parseTopBarLabels(e.target.value))}
          className={selectClass}
        >
          <option value="auto">Auto</option>
          <option value="small">Small</option>
          <option value="full">Full</option>
        </select>
      </Row>
      <Row
        label="Grid parallax"
        hint="The canvas grid shifts a little as you move the mouse, for a sense of depth. Only the grid moves, so snapping is unchanged. Only you see it, and it's off under reduced motion."
        htmlFor="set-grid-parallax"
      >
        <select
          id="set-grid-parallax"
          value={s.gridParallax}
          onChange={(e) => s.setGridParallax(parseGridParallax(e.target.value))}
          className={selectClass}
        >
          <option value="off">Off</option>
          <option value="subtle">Subtle</option>
          <option value="strong">Strong</option>
        </select>
      </Row>
      <div className="px-3 py-2.5">
        <div className="text-xs text-fw-text">Canvas background</div>
        <div className="text-[10px] text-fw-muted mt-0.5 mb-2">
          Behind conversations, documents, locations and boards. The grid stays on top.
        </div>
        <div className="grid grid-cols-3 gap-1.5" role="radiogroup" aria-label="Canvas background">
          {BACKDROPS.map((b) => {
            const active = s.backdrop === b.id;
            return (
              <button
                key={b.id}
                role="radio"
                aria-checked={active}
                onClick={() => s.setBackdrop(b.id)}
                className={`text-left px-2 py-1.5 rounded border transition-colors ${
                  active ? "border-fw-accent bg-fw-accent/15" : "border-fw-border hover:border-fw-text bg-fw-panel/60"
                }`}
              >
                <div className="text-xs font-medium text-fw-text">{b.label}</div>
                <div className="text-[10px] text-fw-muted leading-snug mt-0.5">{b.description}</div>
              </button>
            );
          })}
        </div>
      </div>
      {s.backdrop === "glass" && (
        <Row label="Glass effect" hint={glassHint} htmlFor="set-glass-quality">
          {glassPending && <RestartNowButton />}
          <select
            id="set-glass-quality"
            value={s.glassQuality}
            onChange={(e) => s.setGlassQuality(e.target.value as GlassQuality)}
            className={selectClass}
          >
            <option value="auto">Best available</option>
            {(nativeGlass === "acrylic" || s.glassQuality === "desktop") && (
              <option value="desktop">Desktop picture</option>
            )}
            <option value="light">Light (no blur)</option>
          </select>
        </Row>
      )}
      {s.backdrop === "wallpaper" && (
        <>
          <Row
            label="Picture"
            hint={wallpaperName ? `${wallpaperName}. Kept on this computer only.` : "None yet: the glass stand-in shows until you pick one."}
          >
            {wallpaperUrl && (
              <div
                className="w-10 h-6 rounded-sm border border-fw-border bg-cover bg-center"
                style={{ backgroundImage: `url("${wallpaperUrl}")` }}
                aria-hidden
              />
            )}
            <input
              ref={fileInput}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                void pickWallpaper(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
            <button
              onClick={() => fileInput.current?.click()}
              className="px-2 py-1 rounded border border-fw-border text-xs text-fw-muted hover:text-fw-text hover:border-fw-text transition-colors"
            >
              {wallpaperUrl ? "Change…" : "Choose picture…"}
            </button>
            {wallpaperUrl && (
              <button
                onClick={() => void clearWallpaper()}
                className="px-2 py-1 rounded border border-fw-border text-xs text-fw-muted hover:text-fw-error hover:border-fw-error transition-colors"
              >
                Remove
              </button>
            )}
          </Row>
          <Row label="Picture blur" htmlFor="set-wallpaper-blur">
            <input
              id="set-wallpaper-blur"
              type="range"
              min={0}
              max={40}
              step={1}
              value={s.wallpaperBlur}
              onChange={(e) => s.setWallpaperBlur(Number(e.target.value))}
              className="w-28 accent-fw-accent"
            />
            <span className="w-8 text-right text-[10px] font-mono text-fw-muted">{s.wallpaperBlur}px</span>
          </Row>
        </>
      )}
      {s.backdrop !== "plain" && (
        <Row
          label="Tint"
          hint="How much of the theme's canvas color covers the background. Higher is easier to read."
          htmlFor="set-backdrop-tint"
        >
          <input
            id="set-backdrop-tint"
            type="range"
            min={0}
            max={90}
            step={5}
            value={Math.round(s.backdropTint * 100)}
            onChange={(e) => s.setBackdropTint(Number(e.target.value) / 100)}
            className="w-28 accent-fw-accent"
          />
          <span className="w-8 text-right text-[10px] font-mono text-fw-muted">
            {Math.round(s.backdropTint * 100)}%
          </span>
        </Row>
      )}
    </Section>
  );
}

/** Pitch, speed and volume of the typing voice (#157), shown when it is picked. */
function TypingVoiceRows() {
  const s = useSettingsStore();
  const pitchLabel = s.voicePitch === 0 ? "0" : s.voicePitch > 0 ? `+${s.voicePitch}` : String(s.voicePitch);
  return (
    <>
      <Row
        label="Voice"
        hint="Nova and Onyx are AI-generated voices (OpenAI text-to-speech, from the animalese-js project by moeru-ai). Classic is the letter recording from the original animalese.js by Josh Simmons (CC BY 4.0). Synth is built in and needs no download."
        htmlFor="set-voice-bank"
      >
        <select
          id="set-voice-bank"
          value={s.voiceBank}
          disabled={!s.soundEnabled}
          onChange={(e) => {
            s.setVoiceBank(parseVoiceBank(e.target.value));
            setTimeout(previewVoice, 0);
          }}
          className={selectClass}
        >
          <option value="nova">Nova</option>
          <option value="onyx">Onyx</option>
          <option value="classic">Classic</option>
          <option value="synth">Synth</option>
        </select>
      </Row>
      <Row
        label="Voice pitch"
        hint="Collaborators hear your voice at this pitch when they hover the file you're typing in."
        htmlFor="set-voice-pitch"
      >
        <input
          id="set-voice-pitch"
          type="range"
          min={-12}
          max={12}
          step={1}
          disabled={!s.soundEnabled}
          value={s.voicePitch}
          onChange={(e) => s.setVoicePitch(Number(e.target.value))}
          onPointerUp={() => previewVoice()}
          onKeyUp={() => previewVoice()}
          className="w-28 accent-fw-accent disabled:opacity-40"
        />
        <span className="w-8 text-right text-[10px] font-mono text-fw-muted">{pitchLabel}</span>
      </Row>
      <Row
        label="Voice speed"
        hint="Letters typed faster than the voice can talk are skipped, so fast typing stays a soft babble."
        htmlFor="set-voice-speed"
      >
        <select
          id="set-voice-speed"
          value={s.voiceSpeed}
          disabled={!s.soundEnabled}
          onChange={(e) => {
            s.setVoiceSpeed(parseVoiceSpeed(e.target.value));
            setTimeout(previewVoice, 0);
          }}
          className={selectClass}
        >
          <option value="calm">Calm</option>
          <option value="normal">Normal</option>
          <option value="chatty">Chatty</option>
        </select>
      </Row>
      <Row label="Voice volume" htmlFor="set-voice-volume">
        <button
          data-sound="off"
          disabled={!s.soundEnabled}
          onClick={() => previewVoice()}
          className="px-2 py-1 rounded border border-fw-border text-xs text-fw-muted hover:text-fw-text hover:border-fw-text transition-colors disabled:opacity-40"
        >
          Hear it
        </button>
        <input
          id="set-voice-volume"
          type="range"
          min={0}
          max={100}
          step={5}
          disabled={!s.soundEnabled}
          value={Math.round(s.voiceVolume * 100)}
          onChange={(e) => s.setVoiceVolume(Number(e.target.value) / 100)}
          onPointerUp={() => previewVoice()}
          onKeyUp={() => previewVoice()}
          className="w-28 accent-fw-accent disabled:opacity-40"
        />
        <span className="w-8 text-right text-[10px] font-mono text-fw-muted">{Math.round(s.voiceVolume * 100)}%</span>
      </Row>
    </>
  );
}

const CHANNEL_HINTS: Record<UpdateChannel, string> = {
  stable: "Only stable releases.",
  beta: "Weekly betas, released every Sunday at midnight (Paris time), and their fixes.",
  nightly: "Every daily build. Untested, may break.",
  off: "Never checks. You can still check by hand.",
};

/** Discord Rich Presence (desktop app only). */
function DiscordSettings() {
  const s = useSettingsStore();
  const status = useDiscordStore((d) => d.status);
  let state: React.ReactNode = null;
  if (status && !status.configured)
    state = <span className="text-fw-muted">This build has no Discord application id, so nothing is shown.</span>;
  else if (s.discordPresence && status)
    state = status.connected ? (
      <span className="text-fw-success">Connected to Discord{status.user ? ` as ${status.user.username}` : ""}.</span>
    ) : (
      <span className="text-fw-muted">Discord isn't running. Freewrite connects when it starts.</span>
    );
  return (
    <Section title="Discord">
      <Row
        label="Show on my Discord status"
        hint="Your profile shows Freewrite, the open project and what kind of file you're on. In a room, friends can ask to join or get your invites."
        htmlFor="set-discord"
      >
        <Toggle id="set-discord" checked={s.discordPresence} onChange={s.setDiscordPresence} />
      </Row>
      {s.discordPresence && (
        <>
          <Row
            label="Project name"
            hint='Off: shows "Working on a project" instead of its name.'
            htmlFor="set-discord-project"
          >
            <Toggle id="set-discord-project" checked={s.discordShowProject} onChange={s.setDiscordShowProject} />
          </Row>
          <Row
            label="Theme icon"
            hint={`A small badge with this theme's logo, and its name on hover (${
              themeAsset(s.uiTheme) === "freewrite_simple_w"
                ? "the plain white logo for this theme"
                : themeAsset(s.uiTheme) === "freewrite_simple_b"
                  ? "the plain black logo"
                  : "its own logo"
            }).`}
            htmlFor="set-discord-theme"
          >
            <Toggle id="set-discord-theme" checked={s.discordShowTheme} onChange={s.setDiscordShowTheme} />
          </Row>
        </>
      )}
      {state && <div className="px-3 py-1.5 text-[10px]">{state}</div>}
    </Section>
  );
}

function UpdateSettings() {
  const channel = useSettingsStore((s) => s.updateChannel);
  const setChannel = useSettingsStore((s) => s.setUpdateChannel);
  const { status, update, error, check, support, install, loadSupport, download, restart } = useUpdateStore(
    useShallow((s) => ({ status: s.status, update: s.update, error: s.error, check: s.check, support: s.support, install: s.install, loadSupport: s.loadSupport, download: s.download, restart: s.restart }))
  );
  const checkChannel: UpdateChannel = channel === "off" ? "beta" : channel;
  const hosted = !canUpdate();
  useEffect(() => {
    if (!support) void loadSupport();
  }, [support, loadSupport]);

  let result: React.ReactNode = null;
  if (status === "checking") result = <span className="text-fw-muted">Checking…</span>;
  else if (status === "up-to-date") result = <span className="text-fw-success">You have the latest version.</span>;
  else if (status === "failed") result = <span className="text-fw-error">Couldn't check: {error}</span>;
  else if (status === "available" && update)
    result = (
      <div className="flex flex-col gap-1.5">
        <a href={update.url} target="_blank" rel="noreferrer" className="text-fw-accent hover:underline">
          Freewrite {update.version} is available ({update.channel}). Open the release page.
        </a>
        {support?.canInstall ? (
          <InstallUpdate version={update.version} install={install} onDownload={download} onRestart={restart} />
        ) : (
          support?.reason && <span className="text-fw-muted">{support.reason}</span>
        )}
      </div>
    );
  if (install.status === "ready" && install.version && !(status === "available" && update))
    result = <InstallUpdate version={install.version} install={install} onDownload={download} onRestart={restart} />;

  return (
    <Section title="Updates">
      <Row
        label="Check on startup"
        hint={
          hosted
            ? "This web version is always up to date. The setting applies to the desktop app and downloaded builds."
            : CHANNEL_HINTS[channel]
        }
        htmlFor="set-update-channel"
      >
        <select
          id="set-update-channel"
          value={channel}
          onChange={(e) => setChannel(e.target.value as UpdateChannel)}
          className={selectClass}
        >
          <option value="stable">Stable</option>
          <option value="beta">Beta</option>
          <option value="nightly">Nightly</option>
          <option value="off">Don't check</option>
        </select>
      </Row>
      <Row
        label={`Freewrite ${APP_VERSION}`}
        hint={
          support?.canInstall
            ? "Updates come from the project's GitHub releases. Nothing is downloaded until you click Install."
            : "Updates come from the project's GitHub releases. Nothing is downloaded or installed for you."
        }
      >
        <a href={RELEASES_URL} target="_blank" rel="noreferrer" className="text-fw-muted hover:text-fw-text underline">
          All releases
        </a>
        <button
          onClick={() => check(checkChannel)}
          disabled={status === "checking"}
          className="px-2 py-1 rounded border border-fw-border bg-fw-panel hover:border-fw-accent text-fw-text disabled:opacity-50 transition-colors"
        >
          Check now
        </button>
      </Row>
      {result && <div className="fw-pop-in px-3 py-2 text-[11px]">{result}</div>}
    </Section>
  );
}

/** Download / progress / restart for one-click updates (setup.exe, AppImage). */
function InstallUpdate({
  version,
  install,
  onDownload,
  onRestart,
}: {
  version: string;
  install: UpdateInstallState;
  onDownload: () => Promise<void>;
  onRestart: () => Promise<void>;
}) {
  const button =
    "shrink-0 whitespace-nowrap self-start px-2 py-1 rounded border border-fw-border bg-fw-panel hover:border-fw-accent text-fw-text disabled:opacity-50 transition-colors";
  if (install.status === "ready" && install.version === version)
    return (
      <div className="flex items-center gap-2">
        <span className="text-fw-success">Freewrite {version} is downloaded. It installs when you quit.</span>
        <button onClick={() => void onRestart()} className={button}>
          Restart now
        </button>
      </div>
    );
  if (install.status === "downloading")
    return (
      <div className="flex items-center gap-2" aria-live="polite">
        <div className="h-1.5 w-40 rounded bg-fw-border overflow-hidden">
          <div className="h-full bg-fw-accent transition-[width]" style={{ width: `${install.percent}%` }} />
        </div>
        <span className="text-fw-muted">Downloading… {Math.round(install.percent)}%</span>
      </div>
    );
  return (
    <div className="flex items-center gap-2">
      <button onClick={() => void onDownload()} className={button}>
        {install.status === "failed" ? "Try again" : `Install ${version}`}
      </button>
      {install.status === "failed" && <span className="text-fw-error">{install.error}</span>}
    </div>
  );
}

function CollaborationTab() {
  const collabAlerts = useSettingsStore((s) => s.collabAlerts);
  const remoteSoundVolume = useSettingsStore((s) => s.remoteSoundVolume);
  const setRemoteSoundVolume = useSettingsStore((s) => s.setRemoteSoundVolume);
  const soundEnabled = useSettingsStore((s) => s.soundEnabled);
  const setCollabAlerts = useSettingsStore((s) => s.setCollabAlerts);
  const [name, setName] = useState(collaborationManager.getLocalUser().name);
  const [color, setColor] = useState(collaborationManager.getLocalUser().color);

  const pickColor = (c: string) => {
    setColor(c);
    collaborationManager.setLocalUserColor(c);
    refreshOwnPointer();
  };

  return (
    <div className="space-y-4">
      <Section title="Your identity">
        <Row label="Display name" hint="Shown to everyone in the room." htmlFor="set-name">
          <input
            id="set-name"
            value={name}
            maxLength={32}
            onChange={(e) => setName(e.target.value)}
            onBlur={() => collaborationManager.setLocalUserName(name)}
            onKeyDown={(e) => {
              if (e.key === "Enter") (e.target as HTMLInputElement).blur();
            }}
            className={`${inputClass} w-40`}
          />
        </Row>
        <Row label="Color" hint="Used for your avatar, your cursor and your selections.">
          <div className="flex items-center gap-1">
            {COLOR_PALETTE.map((c) => (
              <button
                key={c}
                onClick={() => pickColor(c)}
                className={`w-4 h-4 rounded-full border transition-transform hover:scale-110 ${
                  color.toLowerCase() === c ? "border-white ring-2 ring-white/30" : "border-black/40"
                }`}
                style={{ backgroundColor: c }}
                title={c}
                aria-label={`Color ${c}`}
              />
            ))}
            <input
              type="color"
              value={color}
              onChange={(e) => pickColor(e.target.value)}
              className="w-5 h-5 ml-1 bg-transparent border-0 p-0 cursor-pointer"
              title="Custom color"
            />
          </div>
        </Row>
        <Row label="Preview">
          <div
            className="w-6 h-6 rounded-full flex items-center justify-center font-bold text-white text-[10px] shadow border border-black/40"
            style={{ backgroundColor: color }}
          >
            {(name || "?").slice(0, 2).toUpperCase()}
          </div>
        </Row>
      </Section>

      <Section title="Session">
        <Row
          label="Join and leave alerts"
          hint="A notification and sound when a collaborator joins or leaves."
          htmlFor="set-collab-alerts"
        >
          <Toggle id="set-collab-alerts" checked={collabAlerts} onChange={setCollabAlerts} />
        </Row>
        <Row
          label="Collaborators' sounds"
          hint="Volume of sounds from other people's edits, relative to your own."
          htmlFor="set-remote-volume"
        >
          <input
            id="set-remote-volume"
            type="range"
            min={0}
            max={100}
            step={5}
            disabled={!soundEnabled}
            value={Math.round(remoteSoundVolume * 100)}
            onChange={(e) => setRemoteSoundVolume(Number(e.target.value) / 100)}
            onPointerUp={() => playUiSound("create", { remote: true })}
            onKeyUp={() => playUiSound("create", { remote: true })}
            className="w-28 accent-fw-accent disabled:opacity-40"
          />
          <span className="w-8 text-right text-[10px] font-mono text-fw-muted">
            {Math.round(remoteSoundVolume * 100)}%
          </span>
        </Row>
      </Section>

      <CursorSettings />

      <SkinSettings color={color} />
    </div>
  );
}

/** Your cursor style (seen by collaborators) and your own activity effects. */
function SkinSettings({ color }: { color: string }) {
  const s = useSettingsStore();
  return (
    <Section title="Your cursor">
      <div className="px-3 py-2.5 space-y-2">
        <div className="text-[11px] text-fw-muted">
          Style collaborators see for your pointer, in your color.
        </div>
        <div className="grid grid-cols-4 gap-1.5" role="radiogroup" aria-label="Cursor style">
          {CURSOR_SKINS.map((skin) => {
            const active = s.cursorSkin === skin.id;
            return (
              <button
                key={skin.id}
                role="radio"
                aria-checked={active}
                onClick={() => s.setCursorSkin(skin.id)}
                className={`flex flex-col items-center gap-1 rounded border px-1 py-1.5 text-[10px] transition-colors ${
                  active
                    ? "border-fw-accent bg-fw-accent/10 text-fw-text"
                    : "border-fw-border text-fw-muted hover:text-fw-text hover:border-fw-text/40"
                }`}
                title={skin.label}
              >
                <span
                  className={`fw-skin fw-skin-preview ${s.cursorAnimations && skin.animation ? skin.animation : ""}`}
                  style={{ ["--fw-cursor-color" as string]: color }}
                  dangerouslySetInnerHTML={{ __html: skin.svg(color, `pick-${skin.id}`) }}
                />
                {skin.label}
              </button>
            );
          })}
        </div>
      </div>
      <Row label="Trail" hint="What your cursor leaves behind as it moves, for collaborators." htmlFor="set-trail">
        <select
          id="set-trail"
          value={s.cursorTrail}
          onChange={(e) => s.setCursorTrail(e.target.value as TrailChoice)}
          className={selectClass}
        >
          <option value="auto">
            Match style ({TRAILS.find((t) => t.id === resolveTrail("auto", s.cursorSkin))?.label})
          </option>
          {TRAILS.map((t) => (
            <option key={t.id} value={t.id}>
              {t.label}
            </option>
          ))}
          <option value="none">None</option>
        </select>
      </Row>
      <TrailPreview color={color} />
      <Row
        label="Trail on my pointer"
        hint="Draw your trail behind your own mouse pointer too."
        htmlFor="set-own-trail"
      >
        <Toggle
          id="set-own-trail"
          checked={s.ownTrail}
          disabled={s.cursorTrail === "none"}
          onChange={s.setOwnTrail}
        />
      </Row>
      <Row
        label="Use it for my pointer too"
        hint="Your own mouse pointer takes this style. Text fields keep their usual caret."
        htmlFor="set-own-pointer"
      >
        <Toggle id="set-own-pointer" checked={s.skinOwnPointer} onChange={s.setSkinOwnPointer} />
      </Row>
      <Row label="Cursor animations" hint="Idle twinkle, bob or sway, for every cursor you see." htmlFor="set-cursor-anim">
        <Toggle id="set-cursor-anim" checked={s.cursorAnimations} onChange={s.setCursorAnimations} />
      </Row>
      <Row
        label="Writing streak shine"
        hint="After about 20 seconds of steady writing, your field and your cursor shine until you pause."
        htmlFor="set-streak"
      >
        <Toggle id="set-streak" checked={s.streakEffect} onChange={s.setStreakEffect} />
      </Row>
      <Row
        label="Click effects"
        hint="A small ring where you click. It shakes when you click very fast."
        htmlFor="set-click-fx"
      >
        <Toggle id="set-click-fx" checked={s.clickEffects} onChange={s.setClickEffects} />
      </Row>
    </Section>
  );
}

/** A strip to try your trail on: move the mouse over it. */
function TrailPreview({ color }: { color: string }) {
  const { cursorTrail, cursorSkin } = useSettingsStore(
    useShallow((s) => ({ cursorTrail: s.cursorTrail, cursorSkin: s.cursorSkin }))
  );
  const kind = resolveTrail(cursorTrail, cursorSkin);
  const ref = useRef<HTMLCanvasElement>(null);
  const renderer = useRef<TrailRenderer | null>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const r = new TrailRenderer(canvas);
    r.resize(canvas.clientWidth, canvas.clientHeight);
    renderer.current = r;
    return () => {
      r.destroy();
      renderer.current = null;
    };
  }, [kind]);
  if (!kind) return null;
  return (
    <div className="px-3 py-2">
      <div className="relative h-14 rounded border border-dashed border-fw-border bg-fw-surface overflow-hidden">
        <canvas
          ref={ref}
          className="absolute inset-0 w-full h-full"
          data-testid="trail-preview"
          onPointerMove={(e) => {
            const box = e.currentTarget.getBoundingClientRect();
            renderer.current?.feed("preview", e.clientX - box.left, e.clientY - box.top, kind, color);
          }}
          onPointerLeave={() => renderer.current?.drop("preview")}
        />
        <span className="pointer-events-none absolute inset-0 flex items-center justify-center text-[10px] text-fw-muted">
          Move your mouse here to try it
        </span>
      </div>
    </div>
  );
}

function CursorSettings() {
  const s = useSettingsStore();
  return (
    <Section title="Collaborators' cursors">
      <Row label="Show cursors" hint="Pointers of people in the same file as you." htmlFor="set-cursors">
        <Toggle id="set-cursors" checked={s.showCursors} onChange={s.setShowCursors} />
      </Row>
      <Row label="Name labels" htmlFor="set-cursor-labels">
        <Toggle
          id="set-cursor-labels"
          checked={s.cursorLabels}
          disabled={!s.showCursors}
          onChange={s.setCursorLabels}
        />
      </Row>
      <Row label="Roles on labels" hint="Adds each person's role after their name, like “Alice · Host”." htmlFor="set-cursor-roles">
        <Toggle
          id="set-cursor-roles"
          checked={s.cursorRoleTags}
          disabled={!s.showCursors || !s.cursorLabels}
          onChange={s.setCursorRoleTags}
        />
      </Row>
      <Row label="Cursor colors" hint="Each person's own color, a color per role, or one calm color for everyone." htmlFor="set-cursor-colors">
        <select
          id="set-cursor-colors"
          value={s.cursorColorMode}
          onChange={(e) => s.setCursorColorMode(e.target.value as CursorColorMode)}
          className={selectClass}
        >
          <option value="user">Their colors</option>
          <option value="role">By role</option>
          <option value="single">One color</option>
        </select>
      </Row>
      <Row label="Their cursor styles" hint="Off draws everyone with the plain arrow." htmlFor="set-show-skins">
        <Toggle
          id="set-show-skins"
          checked={s.showSkins}
          disabled={!s.showCursors}
          onChange={s.setShowSkins}
        />
      </Row>
      <Row
        label="Activity effects"
        hint="Ripples where they click, and typing, dragging and fast-click effects on their cursor."
        htmlFor="set-ripples"
      >
        <Toggle id="set-ripples" checked={s.actionEffects} onChange={s.setActionEffects} />
      </Row>
      <Row
        label="Off-screen markers"
        hint="A marker at the edge of your view when someone clicks where you can't see."
        htmlFor="set-offscreen"
      >
        <Toggle id="set-offscreen" checked={s.offscreenMarkers} onChange={s.setOffscreenMarkers} />
      </Row>
      <Row
        label="Their trails"
        hint="The effect each cursor leaves behind while it moves. Off when motion is reduced."
        htmlFor="set-show-trails"
      >
        <Toggle
          id="set-show-trails"
          checked={s.showTrails}
          disabled={!s.showCursors}
          onChange={s.setShowTrails}
        />
      </Row>
      <Row
        label="Who's in each file"
        hint="A badge next to files others have open in the sidebar: their initials, or how many."
        htmlFor="set-file-badges"
      >
        <Toggle id="set-file-badges" checked={s.fileBadges} onChange={s.setFileBadges} />
      </Row>
      <Row
        label="Sidebar rumble"
        hint="A file in the sidebar shakes a little while someone works in it (three at most)."
        htmlFor="set-rumble"
      >
        <Toggle id="set-rumble" checked={s.sidebarRumble} onChange={s.setSidebarRumble} />
      </Row>
      <Row label="Click and pencil sounds" hint="A soft tick for collaborators' clicks and a pencil for their pen strokes, at their volume." htmlFor="set-remote-clicks">
        <Toggle
          id="set-remote-clicks"
          checked={s.actionSounds}
          disabled={!s.soundEnabled}
          onChange={s.setActionSounds}
        />
      </Row>
      <Row
        label="Typing on hover"
        hint="Hover a file in the sidebar to faintly hear someone typing in it."
        htmlFor="set-hover-typing"
      >
        <Toggle
          id="set-hover-typing"
          checked={s.hoverTypingSound}
          disabled={!s.soundEnabled}
          onChange={s.setHoverTypingSound}
        />
      </Row>
      <Row
        label="Quieter when far away"
        hint="Collaborators' sounds fade with their distance from your pointer."
        htmlFor="set-distance"
      >
        <Toggle
          id="set-distance"
          checked={s.distanceSound}
          disabled={!s.soundEnabled}
          onChange={s.setDistanceSound}
        />
      </Row>
    </Section>
  );
}

/** Local graph flow; locked while the room's host has set one for everyone. */
function GraphFlowRow() {
  const graphFlow = useSettingsStore((st) => st.graphFlow);
  const setGraphFlow = useSettingsStore((st) => st.setGraphFlow);
  const roomFlow = useRoomGraphFlow();
  return (
    <Row
      label="Graph flow"
      hint={
        roomFlow
          ? "The room's host set the flow for everyone. Yours applies again when they clear it or you leave."
          : "Which way links run between entries in conversations."
      }
      htmlFor="set-graph-flow"
    >
      <select
        id="set-graph-flow"
        disabled={!!roomFlow}
        value={roomFlow ?? graphFlow}
        onChange={(e) => setGraphFlow(e.target.value as GraphFlow)}
        className={`${selectClass} disabled:opacity-40`}
      >
        {GRAPH_FLOWS.map((f) => (
          <option key={f.value} value={f.value}>
            {f.label}
          </option>
        ))}
      </select>
    </Row>
  );
}

/** Graph flow for everyone in the room, or each person's own (host only). */
function RoomGraphFlowRow() {
  const [status, setStatus] = useState<ConnectionState>(collaborationManager.status);
  useEffect(() => collaborationManager.onStatusChange(setStatus), []);
  const role = useMyRole();
  const roomFlow = useRoomGraphFlow();
  const connected = status === "connected";
  const canChange = connected && role === "host";
  return (
    <Row
      label="Graph flow"
      hint={
        !connected
          ? "Join a room to change it. It is saved in the room."
          : canChange
          ? "Pick one to apply it to everyone in this room, or let each person use their own."
          : "Only the room's host can change this."
      }
      htmlFor="set-room-graph-flow"
    >
      <select
        id="set-room-graph-flow"
        disabled={!canChange}
        value={roomFlow ?? ""}
        onChange={(e) => collaborationManager.setRoomGraphFlow((e.target.value || null) as GraphFlow | null)}
        className={`${selectClass} disabled:opacity-40`}
      >
        <option value="">Each person's choice</option>
        {GRAPH_FLOWS.map((f) => (
          <option key={f.value} value={f.value}>
            {f.label} (everyone)
          </option>
        ))}
      </select>
    </Row>
  );
}

function CursorRateRow() {
  const [status, setStatus] = useState<ConnectionState>(collaborationManager.status);
  const [rate, setRate] = useState(collaborationManager.getCursorRate());
  useEffect(() => collaborationManager.onStatusChange((st) => {
    setStatus(st);
    setRate(collaborationManager.getCursorRate());
  }), []);
  const role = useMyRole();
  // A remote change (the host picking another rate) updates the menu too.
  useEffect(() => collaborationManager.onRoomChange(() => setRate(collaborationManager.getCursorRate())), []);
  const connected = status === "connected";
  const canChange = connected && role === "host";
  return (
    <Row
      label="Cursor update rate"
      hint={
        !connected
          ? "Join a room to change it. It is saved in the room and applies to everyone."
          : canChange
          ? "Applies to everyone in this room. Lower is lighter on the network; cursors glide in between."
          : "Only the room's host can change this. It applies to everyone in the room."
      }
      htmlFor="set-cursor-rate"
    >
      <select
        id="set-cursor-rate"
        disabled={!canChange}
        value={rate}
        onChange={(e) => {
          const r = Number(e.target.value);
          collaborationManager.setCursorRate(r);
          setRate(r);
        }}
        className={`${selectClass} disabled:opacity-40`}
      >
        {CURSOR_RATES.map((r) => (
          <option key={r} value={r}>
            {r} per second
          </option>
        ))}
      </select>
    </Row>
  );
}

/** Whether anyone in the room can draw on dialogues (host, per room, #15). */
function DrawInDialoguesRow() {
  const [status, setStatus] = useState<ConnectionState>(collaborationManager.status);
  useEffect(() => collaborationManager.onStatusChange(setStatus), []);
  const on = useDrawInDialogues();
  const role = useMyRole();
  const connected = status === "connected";
  const canChange = connected && role === "host";
  return (
    <Row
      label="Draw in dialogues"
      hint={
        !connected
          ? "Join a room to change it. Drawing on dialogues is always on offline."
          : canChange
          ? "Lets everyone in this room draw on dialogue canvases. Moodboards stay drawable either way."
          : "Only the room's host can change this."
      }
      htmlFor="set-draw-in-dialogues"
    >
      <Toggle
        id="set-draw-in-dialogues"
        checked={on}
        disabled={!canChange}
        onChange={(v) => collaborationManager.setDrawInDialogues(v)}
      />
    </Row>
  );
}

/** How long the temporary pen of read-only collaborators lasts (host, per room). */
function TempInkRow() {
  const [status, setStatus] = useState<ConnectionState>(collaborationManager.status);
  const [secs, setSecs] = useState(collaborationManager.getTempInkSeconds());
  useEffect(() => collaborationManager.onStatusChange((st) => {
    setStatus(st);
    setSecs(collaborationManager.getTempInkSeconds());
  }), []);
  useEffect(() => collaborationManager.onRoomChange(() => setSecs(collaborationManager.getTempInkSeconds())), []);
  const role = useMyRole();
  const connected = status === "connected";
  const canChange = connected && role === "host";
  return (
    <Row
      label="Temporary pen lifetime"
      hint={
        !connected
          ? "Read-only collaborators draw with a temporary pen on existing moodboards. Join a room to set how long it lasts."
          : canChange
          ? "How long the temporary pen of read-only collaborators stays visible before it fades."
          : "Only the room's host can change this."
      }
      htmlFor="set-temp-ink"
    >
      <select
        id="set-temp-ink"
        disabled={!canChange}
        value={secs}
        onChange={(e) => {
          const v = Number(e.target.value);
          collaborationManager.setTempInkSeconds(v);
          setSecs(v);
        }}
        className={`${selectClass} disabled:opacity-40`}
      >
        {TEMP_INK_LIFETIMES.map((v) => (
          <option key={v} value={v}>
            {v < 60 ? `${v} seconds` : `${v / 60} minute${v > 60 ? "s" : ""}`}
          </option>
        ))}
      </select>
    </Row>
  );
}

/** A file path field with a native "Browse" button (desktop only). */
function PathField({
  id,
  value,
  placeholder,
  kind,
  onChange,
}: {
  id: string;
  value: string;
  placeholder: string;
  kind: "cert" | "key";
  onChange: (v: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return (
    <>
      <input
        id={id}
        value={draft}
        placeholder={placeholder}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => onChange(draft)}
        title={draft}
        className={`${inputClass} w-40 font-mono`}
      />
      <button
        onClick={async () => {
          const picked = await window.freewriteDesktop?.pickFile?.(kind);
          if (picked) onChange(picked);
        }}
        className="px-2 py-1 rounded border border-fw-border text-fw-text hover:border-fw-accent transition-colors"
      >
        Browse…
      </button>
    </>
  );
}

/**
 * Secure hosting (WSS, issue #17): the certificate the desktop server uses,
 * checked as soon as both files are set so problems show before hosting.
 */
function SecureHostingRows() {
  const { hostSecure, setHostSecure, hostAutoCert, setHostAutoCert, hostCertPath, setHostCertPath, hostKeyPath, setHostKeyPath } = useSettingsStore(
    useShallow((s) => ({ hostSecure: s.hostSecure, setHostSecure: s.setHostSecure, hostAutoCert: s.hostAutoCert, setHostAutoCert: s.setHostAutoCert, hostCertPath: s.hostCertPath, setHostCertPath: s.setHostCertPath, hostKeyPath: s.hostKeyPath, setHostKeyPath: s.setHostKeyPath }))
  );
  const [check, setCheck] = useState<CertificateCheck | null>(null);

  useEffect(() => {
    setCheck(null);
    const desktop = window.freewriteDesktop;
    if (!hostCertPath || !hostKeyPath || !desktop?.checkCertificate) return;
    let cancelled = false;
    desktop
      .checkCertificate(hostCertPath, hostKeyPath)
      .then((res) => !cancelled && setCheck(res))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [hostCertPath, hostKeyPath]);

  return (
    <>
      <Row
        label="Secure hosting (WSS)"
        hint="Encrypts everything between you and your collaborators. Uses an automatic certificate, or your own."
        htmlFor="set-secure"
      >
        <Toggle id="set-secure" checked={hostSecure} onChange={setHostSecure} />
      </Row>
      {hostSecure && (
        <Row
          label="Automatic certificate"
          hint="Gets a free certificate for your public IP address from Let's Encrypt, using Caddy (downloaded once, 18 MB). No domain name needed, but port 443 must reach this computer: turn on automatic port forwarding above, or forward it yourself. Certificates are listed publicly, so your IP address will be too. Turning this on accepts the Let's Encrypt terms of service."
          htmlFor="set-auto-cert"
        >
          <Toggle id="set-auto-cert" checked={hostAutoCert} onChange={setHostAutoCert} />
        </Row>
      )}
      {hostSecure && !hostAutoCert && (
        <>
          <Row label="Certificate" hint="PEM file, with the chain (Let's Encrypt: fullchain.pem)." htmlFor="set-cert">
            <PathField id="set-cert" kind="cert" value={hostCertPath} placeholder="fullchain.pem" onChange={setHostCertPath} />
          </Row>
          <Row label="Private key" hint="PEM file without a passphrase (Let's Encrypt: privkey.pem)." htmlFor="set-key">
            <PathField id="set-key" kind="key" value={hostKeyPath} placeholder="privkey.pem" onChange={setHostKeyPath} />
          </Row>
          {check && (
            <div className="px-3 py-1.5 text-[10px] leading-snug space-y-0.5" role="status">
              {check.ok ? (
                <>
                  <div className="text-emerald-300">
                    Certificate OK for {check.info.hostnames.join(", ") || "no host name"}, valid until{" "}
                    {new Date(check.info.validTo).toLocaleDateString()}.
                  </div>
                  {check.info.warnings.map((w) => (
                    <div key={w} className="text-amber-300">
                      {w}
                    </div>
                  ))}
                </>
              ) : (
                <div className="text-fw-error">{check.error}</div>
              )}
            </div>
          )}
        </>
      )}
      <Row label="Need help?" hint="Step-by-step options: an automatic certificate, your own, a reverse proxy, or a tunnel.">
        <a
          href={SECURE_HOSTING_GUIDE_URL}
          target="_blank"
          rel="noreferrer"
          className="px-2.5 py-1 rounded border border-fw-border text-fw-text hover:border-fw-accent transition-colors"
        >
          Open guide
        </a>
      </Row>
    </>
  );
}

function ServerTab({ onOpenCollaboration }: { onOpenCollaboration: () => void }) {
  const { defaultServerUrl, setDefaultServerUrl, hostPort, setHostPort, hostUpnp, setHostUpnp, hostDiscordPublic, setHostDiscordPublic } = useSettingsStore(
    useShallow((s) => ({ defaultServerUrl: s.defaultServerUrl, setDefaultServerUrl: s.setDefaultServerUrl, hostPort: s.hostPort, setHostPort: s.setHostPort, hostUpnp: s.hostUpnp, setHostUpnp: s.setHostUpnp, hostDiscordPublic: s.hostDiscordPublic, setHostDiscordPublic: s.setHostDiscordPublic }))
  );
  const [url, setUrl] = useState(defaultServerUrl);
  const [port, setPort] = useState(String(hostPort));
  const isDesktop = Boolean(window.freewriteDesktop?.isDesktop);
  const urlInvalid = url.trim() !== "" && !/^wss?:\/\/.+/i.test(url.trim());

  return (
    <div className="space-y-4">
      <Section title="Joining">
        <Row
          label="Default server"
          hint="Pre-filled in the Collaborate dialog. Leave empty to use this computer's host port."
          htmlFor="set-server"
        >
          <input
            id="set-server"
            value={url}
            placeholder={`ws://localhost:${hostPort}`}
            onChange={(e) => setUrl(e.target.value)}
            onBlur={() => !urlInvalid && setDefaultServerUrl(url)}
            className={`${inputClass} w-52 font-mono ${urlInvalid ? "border-fw-error" : ""}`}
          />
        </Row>
        {urlInvalid && (
          <div className="px-3 py-1.5 text-[10px] text-fw-error">
            The address should start with ws:// or wss://
          </div>
        )}
      </Section>

      <Section title="Session">
        <CursorRateRow />
        <DrawInDialoguesRow />
        <TempInkRow />
        <RoomGraphFlowRow />
      </Section>

      <Section title="Hosting">
        <Row
          label="Host port"
          hint={
            isDesktop
              ? "Port the built-in server listens on when you host."
              : "Hosting needs the desktop app. The port is still used for the default address."
          }
          htmlFor="set-port"
        >
          <input
            id="set-port"
            type="number"
            min={1}
            max={65535}
            value={port}
            onChange={(e) => setPort(e.target.value)}
            onBlur={() => {
              setHostPort(Number(port));
              setPort(String(useSettingsStore.getState().hostPort));
            }}
            className={`${inputClass} w-24 font-mono`}
          />
        </Row>
        {isDesktop && (
          <Row
            label="Automatic port forwarding (UPnP)"
            hint="While you host, asks your router to open the host port (443 with an automatic certificate) to the internet, and closes it when you stop. Never changes a forward that points to another device."
            htmlFor="set-upnp"
          >
            <Toggle id="set-upnp" checked={hostUpnp} onChange={setHostUpnp} />
          </Row>
        )}
        {isDesktop && <SecureHostingRows />}
        {isDesktop && (
          <Row
            label="Public on Discord"
            hint="Rooms you host show a Join button on your Discord status, so anyone who sees it can join. Rooms with a password never do: invite people from Discord instead, and they type the password."
            htmlFor="set-discord-public"
          >
            <Toggle id="set-discord-public" checked={hostDiscordPublic} onChange={setHostDiscordPublic} />
          </Row>
        )}
        <Row label="Start, stop and share the server" hint="Live controls are in the Collaborate dialog.">
          <button
            onClick={onOpenCollaboration}
            className="px-2.5 py-1 rounded border border-fw-border text-fw-text hover:border-fw-accent transition-colors"
          >
            Open Collaborate
          </button>
        </Row>
      </Section>
    </div>
  );
}

export function SettingsModal({ initialTab = "local", onClose, onOpenCollaboration }: Props) {
  useModalSound();
  const [tab, setTab] = useState<SettingsTab>(initialTab);

  // Portal to <body>: the modal is opened from the top bar, and themes style
  // .fw-chrome with backdrop-filter (Frutiger) or opacity (Focused). A
  // backdrop-filter makes the bar the containing block of "fixed" children,
  // which squeezed the whole modal into the 40px bar.
  return createPortal(
    <div
      className="fw-modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4 select-none"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Settings"
        className="fw-modal-panel bg-fw-panel border border-fw-border rounded-lg w-full max-w-2xl h-[520px] max-h-[90vh] shadow-2xl flex flex-col text-xs text-fw-text overflow-hidden"
      >
        <div className="flex items-center justify-between px-4 py-3 border-b border-fw-border shrink-0">
          <div className="flex items-center gap-2">
            <Settings size={15} className="text-fw-accent" />
            <h2 className="text-sm font-semibold tracking-wide uppercase">Settings</h2>
          </div>
          <button
            onClick={onClose}
            className="p-1 text-fw-muted hover:text-fw-text rounded transition-colors"
            title="Close"
            autoFocus
          >
            <X size={16} />
          </button>
        </div>

        <div className="flex flex-1 min-h-0">
          <nav className="w-44 shrink-0 border-r border-fw-border bg-fw-bg/40 p-2 space-y-1" role="tablist">
            {TABS.map((t) => (
              <button
                key={t.id}
                role="tab"
                aria-selected={tab === t.id}
                onClick={() => setTab(t.id)}
                className={`w-full text-left px-2.5 py-2 rounded transition-colors ${
                  tab === t.id
                    ? "bg-fw-accent/15 text-fw-text border border-fw-accent/40"
                    : "text-fw-muted hover:text-fw-text hover:bg-fw-panel border border-transparent"
                }`}
              >
                <div className="flex items-center gap-1.5 font-medium">
                  {t.icon}
                  {t.label}
                </div>
                <div className="text-[10px] text-fw-muted mt-0.5 ml-[19px]">{t.hint}</div>
              </button>
            ))}
          </nav>

          <div key={tab} className="fw-panel-swap flex-1 overflow-y-auto p-4" role="tabpanel">
            {tab === "local" && <LocalTab />}
            {tab === "collaboration" && <CollaborationTab />}
            {tab === "server" && <ServerTab onOpenCollaboration={onOpenCollaboration} />}
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
