// Short synthesized UI sounds, so the app ships no audio assets. Sound packs
// (soundPacks.ts) can replace any of them with audio files.
// Every sound goes through playUiSound, which applies the mute, volume and
// sound theme settings.

import { useSettingsStore } from "../../stores/settingsStore";
import { SOUND_THEMES, type SoundTheme } from "./soundThemes";
import {
  getSoundPack,
  isPackId,
  packSamples,
  useSoundPackStore,
  warmSoundPack,
  type SoundPack,
} from "./soundPacks";
import { speakKey } from "./typingVoice";

export type UiSoundName =
  | "click"
  | "foldOpen"
  | "foldClose"
  | "create"
  | "delete"
  | "connect"
  | "disconnect"
  | "open"
  | "close"
  | "success"
  | "error"
  | "notify"
  | "join"
  | "leave"
  | "simLine"
  | "simChoice"
  | "simEnd"
  | "type"
  | "typeEnter"
  | "drag"
  | "drop"
  | "scroll"
  | "select"
  | "draw";

let ctx: AudioContext | null = null;

/** The shared audio context (created and resumed on demand), or null without WebAudio. */
export function getAudioContext(): AudioContext | null {
  return getContext();
}

function getContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!ctx) ctx = new Ctor();
  if (ctx.state === "suspended") void ctx.resume();
  return ctx;
}

interface ToneOptions {
  freq: number;
  /** Frequency to glide to by the end of the note. */
  to?: number;
  type?: OscillatorType;
  /** Start offset in seconds from now. */
  at?: number;
  dur: number;
  gain: number;
}

interface NoiseOptions {
  /** Band-pass centre frequency at the start and end of the burst. */
  from: number;
  to: number;
  dur: number;
  gain: number;
  at?: number;
}

/**
 * What a recipe plays through. The voice applies the current theme, so one
 * recipe per sound produces a different character in each theme.
 */
interface Voice {
  tone: (o: ToneOptions) => void;
  noise: (o: NoiseOptions) => void;
}

function createVoice(ac: AudioContext, out: AudioNode, pitch: number, theme: SoundTheme): Voice {
  const oscillator = (
    type: OscillatorType,
    freq: number,
    to: number | undefined,
    start: number,
    dur: number,
    gain: number
  ) => {
    const end = start + dur;
    const osc = ac.createOscillator();
    const g = ac.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    if (to) {
      if (theme.stepped) {
        // Chiptune style: jump to the target halfway instead of gliding.
        osc.frequency.setValueAtTime(to, start + dur / 2);
      } else {
        osc.frequency.exponentialRampToValueAtTime(to, end);
      }
    }
    g.gain.setValueAtTime(0.0001, start);
    g.gain.exponentialRampToValueAtTime(gain, start + Math.min(0.01, dur / 4));
    if (theme.stepped) {
      // Square waves hold their level, then cut off sharply.
      g.gain.setValueAtTime(gain, Math.max(start + 0.01, end - 0.015));
    }
    g.gain.exponentialRampToValueAtTime(0.0001, end);
    osc.connect(g).connect(out);
    osc.start(start);
    osc.stop(end + 0.02);
  };

  const tone = (o: ToneOptions) => {
    const start = ac.currentTime + (o.at ?? 0) * theme.tempo;
    const freq = o.freq * pitch * theme.pitch;
    let to = o.to ? o.to * pitch * theme.pitch : undefined;
    if (!to && theme.bounce) to = freq * theme.bounce;
    const dur = o.dur * theme.decay;
    const gain = o.gain * theme.gain;
    const type = theme.wave ?? o.type ?? "sine";
    oscillator(type, freq, to, start, dur, gain);
    if (theme.bell) {
      // An inharmonic partial gives a glassy, bell-like ring.
      oscillator("sine", freq * 2.76, to ? to * 2.76 : undefined, start, dur * 0.7, gain * theme.bell);
    }
  };

  const noise = (o: NoiseOptions) => {
    const start = ac.currentTime + (o.at ?? 0) * theme.tempo;
    if (theme.noiseAsTone) {
      // No hiss in chiptune: a fast three-step arpeggio along the sweep instead.
      const steps = [o.from, Math.sqrt(o.from * o.to), o.to];
      const stepDur = (o.dur * theme.decay) / 3;
      steps.forEach((f, i) =>
        oscillator(
          theme.wave ?? "square",
          Math.min(f * theme.pitch, 2000),
          undefined,
          start + i * stepDur,
          stepDur,
          o.gain * theme.gain * 0.6
        )
      );
      return;
    }
    const dur = o.dur * theme.decay;
    const len = Math.ceil(ac.sampleRate * dur);
    const buffer = ac.createBuffer(1, len, ac.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    const src = ac.createBufferSource();
    src.buffer = buffer;
    const filter = ac.createBiquadFilter();
    filter.type = "bandpass";
    filter.Q.value = theme.noiseQ;
    filter.frequency.setValueAtTime(o.from * theme.pitch, start);
    filter.frequency.exponentialRampToValueAtTime(o.to * theme.pitch, start + dur);
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, start);
    g.gain.exponentialRampToValueAtTime(o.gain * theme.gain, start + dur * 0.2);
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    src.connect(filter).connect(g).connect(out);
    src.start(start);
    src.stop(start + dur + 0.02);
  };

  return { tone, noise };
}

type Recipe = (v: Voice) => void;

// Gains are relative to the master volume and kept low on purpose: these are
// meant to be felt more than heard.
const RECIPES: Record<UiSoundName, Recipe> = {
  click: (v) => v.tone({ freq: 1800, to: 1200, dur: 0.025, gain: 0.025 }),
  foldOpen: (v) => v.tone({ freq: 520, to: 760, dur: 0.09, gain: 0.06 }),
  foldClose: (v) => v.tone({ freq: 640, to: 420, dur: 0.09, gain: 0.06 }),
  create: (v) => {
    v.tone({ freq: 440, to: 660, dur: 0.07, gain: 0.07 });
    v.tone({ freq: 880, dur: 0.1, gain: 0.04, at: 0.05 });
  },
  delete: (v) => {
    v.noise({ from: 2400, to: 300, dur: 0.18, gain: 0.08 });
    v.tone({ freq: 300, to: 150, type: "triangle", dur: 0.14, gain: 0.05 });
  },
  connect: (v) => {
    v.tone({ freq: 660, dur: 0.06, gain: 0.05 });
    v.tone({ freq: 990, dur: 0.12, gain: 0.05, at: 0.05 });
  },
  disconnect: (v) => {
    v.tone({ freq: 990, dur: 0.05, gain: 0.04 });
    v.tone({ freq: 660, to: 500, dur: 0.1, gain: 0.04, at: 0.04 });
  },
  open: (v) => v.noise({ from: 600, to: 2600, dur: 0.14, gain: 0.035 }),
  close: (v) => v.noise({ from: 2400, to: 500, dur: 0.12, gain: 0.03 }),
  success: (v) => {
    v.tone({ freq: 523.25, dur: 0.1, gain: 0.05 });
    v.tone({ freq: 659.25, dur: 0.1, gain: 0.05, at: 0.07 });
    v.tone({ freq: 783.99, dur: 0.18, gain: 0.05, at: 0.14 });
  },
  error: (v) => {
    v.tone({ freq: 220, type: "triangle", dur: 0.1, gain: 0.08 });
    v.tone({ freq: 185, type: "triangle", dur: 0.16, gain: 0.08, at: 0.09 });
  },
  notify: (v) => {
    v.tone({ freq: 1046.5, dur: 0.22, gain: 0.04 });
    v.tone({ freq: 2093, dur: 0.12, gain: 0.012 });
  },
  join: (v) => {
    v.tone({ freq: 587.33, dur: 0.12, gain: 0.045 });
    v.tone({ freq: 880, dur: 0.2, gain: 0.045, at: 0.1 });
  },
  leave: (v) => {
    v.tone({ freq: 880, dur: 0.12, gain: 0.04 });
    v.tone({ freq: 587.33, dur: 0.2, gain: 0.04, at: 0.1 });
  },
  simLine: (v) => v.tone({ freq: 740, to: 820, dur: 0.05, gain: 0.035 }),
  simChoice: (v) => {
    v.tone({ freq: 392, type: "triangle", dur: 0.08, gain: 0.06 });
    v.tone({ freq: 587.33, dur: 0.12, gain: 0.04, at: 0.05 });
  },
  simEnd: (v) => {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) =>
      v.tone({ freq: f, dur: 0.35 - i * 0.04, gain: 0.04, at: i * 0.08 })
    );
  },
  type: (v) => v.tone({ freq: 2400, to: 1900, dur: 0.018, gain: 0.014 }),
  typeEnter: (v) => v.tone({ freq: 900, to: 700, dur: 0.04, gain: 0.022 }),
  // Picking something up: a short soft lift. Putting it down: a lower thud.
  drag: (v) => v.tone({ freq: 380, to: 560, type: "triangle", dur: 0.05, gain: 0.03 }),
  drop: (v) => {
    v.tone({ freq: 300, to: 200, type: "triangle", dur: 0.06, gain: 0.035 });
    v.noise({ from: 900, to: 400, dur: 0.05, gain: 0.012 });
  },
  // A faint ratchet tick, throttled by initMotionSounds().
  scroll: (v) => v.tone({ freq: 1300, to: 1100, dur: 0.012, gain: 0.008 }),
  select: (v) => {
    v.tone({ freq: 700, dur: 0.035, gain: 0.03 });
    v.tone({ freq: 1050, dur: 0.05, gain: 0.025, at: 0.03 });
  },
  // Pencil on paper: a short, soft scratch of filtered noise, repeated while the
  // stroke moves (throttled by the drawing layer, see DRAW_TICK_MS).
  draw: (v) => v.noise({ from: 3200, to: 2400, dur: 0.06, gain: 0.014 }),
};

/** At most one pencil scratch this often while a stroke moves. */
export const DRAW_TICK_MS = 70;

const lastPlayed = new Map<UiSoundName, number>();
const streak = new Map<UiSoundName, number>();

export interface PlayOptions {
  /** The action came from another collaborator: use the collaborators' volume. */
  remote?: boolean;
  /** Play in this theme instead of the selected one (used for previews). */
  theme?: string;
  /** Extra loudness factor from 0 to 1, e.g. for distance-based fading. */
  gain?: number;
}

/**
 * Plays a named UI sound, unless sounds are muted. Repeats within a short window
 * are throttled, and quick repeats climb slightly in pitch so spamming a button
 * sounds playful rather than grating.
 */
export function playUiSound(name: UiSoundName, options: PlayOptions = {}): void {
  try {
    const settings = useSettingsStore.getState();
    if (!settings.soundEnabled) return;
    const volume =
      settings.soundVolume *
      (options.remote ? settings.remoteSoundVolume : 1) *
      Math.min(1, Math.max(0, options.gain ?? 1));
    if (volume <= 0) return;
    const ac = getContext();
    if (!ac) return;

    // A sound pack plays its file for this sound if it has one, and otherwise
    // its fallback synth theme (or nothing).
    const themeId = options.theme ?? settings.soundTheme;
    const pack = isPackId(themeId) ? getSoundPack(themeId) : undefined;
    let samples: AudioBuffer[] | undefined;
    if (pack) {
      samples = packSamples(pack, name, ac);
      if (samples === undefined) return; // still decoding: the next play has it
      if (samples.length === 0 && pack.fallback === "none") return;
    }
    const theme =
      SOUND_THEMES[pack ? pack.fallback : themeId] ?? SOUND_THEMES.modern;
    const useSample = !!samples && samples.length > 0;
    if (!useSample && theme.muted?.includes(name)) return;

    const now = performance.now();
    const last = lastPlayed.get(name) ?? 0;
    if (now - last < 35) return;
    // Typing, scrolling and drawing are fast by nature; only other sounds climb in pitch on repeats.
    const isTyping = name === "type" || name === "typeEnter" || name === "scroll" || name === "draw";
    const combo =
      !isTyping && now - last < 220 ? Math.min((streak.get(name) ?? 0) + 1, 6) : 0;
    streak.set(name, combo);
    lastPlayed.set(name, now);

    if (useSample) {
      playSample(ac, samples!, volume * (pack?.volume ?? 1), combo);
      return;
    }

    const master = ac.createGain();
    // Perceived loudness is closer to the square of the slider position.
    master.gain.value = volume * volume * 2;

    let out: AudioNode = master;
    if (theme.lowpass) {
      const lp = ac.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = theme.lowpass;
      lp.connect(master);
      out = lp;
    }
    master.connect(ac.destination);
    if (theme.echo) {
      const delay = ac.createDelay(0.5);
      delay.delayTime.value = theme.echo.time;
      const wet = ac.createGain();
      wet.gain.value = theme.echo.level;
      master.connect(delay).connect(wet).connect(ac.destination);
    }

    const jitter = 1 + (Math.random() - 0.5) * 0.03;
    const pitch = jitter * (1 + combo * 0.035);
    RECIPES[name](createVoice(ac, out, pitch, theme));
  } catch {
    // Audio is decorative; never let it break the UI.
  }
}

/** Plays one of a sound's samples, nudged in pitch on quick repeats like the synth sounds. */
function playSample(ac: AudioContext, samples: AudioBuffer[], volume: number, combo: number): void {
  const src = ac.createBufferSource();
  src.buffer = samples[Math.floor(Math.random() * samples.length)];
  src.playbackRate.value = (1 + (Math.random() - 0.5) * 0.03) * (1 + combo * 0.035);
  const g = ac.createGain();
  // Samples are recorded at full level; keep them near the synth sounds' loudness.
  g.gain.value = volume * volume * 0.6;
  src.connect(g).connect(ac.destination);
  src.start();
}

/** Starts decoding a sound pack's files, so its first sounds aren't skipped. */
export function prepareSoundPack(pack: SoundPack): void {
  const ac = getContext();
  if (ac) warmSoundPack(pack, ac);
}

/** Loads saved sound packs and decodes the selected one, so it is ready to play. */
export function initSoundPacks(): void {
  void useSoundPackStore
    .getState()
    .load()
    .then(() => {
      const pack = getSoundPack(useSettingsStore.getState().soundTheme);
      if (pack) prepareSoundPack(pack);
    });
}

/** A soft click, pitched up when a section opens and down when it folds. */
export function playFoldSound(opening: boolean): void {
  playUiSound(opening ? "foldOpen" : "foldClose");
}

/** Plays a short sequence that shows off a theme, for the settings preview. */
export function previewSoundTheme(themeId?: string): void {
  let demo: UiSoundName[] = ["create", "connect", "success", "simEnd"];
  const id = themeId ?? useSettingsStore.getState().soundTheme;
  const pack = isPackId(id) ? getSoundPack(id) : undefined;
  if (pack) {
    // Show off the pack's own files first.
    const own = demo.filter((n) => pack.samples[n]?.length);
    const extra = (Object.keys(pack.samples) as UiSoundName[]).filter((n) => !own.includes(n));
    demo = [...own, ...extra].slice(0, 4);
    prepareSoundPack(pack);
  }
  demo.forEach((name, i) => setTimeout(() => playUiSound(name, { theme: themeId }), i * 380));
}

const CLICKABLE = 'button, [role="button"], select, input[type="checkbox"], input[type="radio"]';

/**
 * Plays a light tick on any button press, when click sounds are on.
 * Elements (or their ancestors) marked data-sound="off" are skipped, for
 * controls that already play their own sound.
 */
export function initClickSounds(): void {
  document.addEventListener(
    "pointerdown",
    (e) => {
      if (e.button !== 0 || !useSettingsStore.getState().clickSounds) return;
      const target = e.target as Element | null;
      const el = target?.closest?.(CLICKABLE);
      if (!el || el.closest('[data-sound="off"]')) return;
      if ((el as HTMLButtonElement).disabled) return;
      playUiSound("click");
    },
    { capture: true, passive: true }
  );
}

const TEXT_INPUT = 'textarea, [contenteditable=""], [contenteditable="true"], input:not([type]), input[type="text"], input[type="search"], input[type="number"], input[type="url"], input[type="email"]';

/** Optional soft key ticks, or the babbling voice, while typing in text fields. */
export function initTypingSounds(): void {
  document.addEventListener(
    "keydown",
    (e) => {
      if (!useSettingsStore.getState().typingSounds) return;
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      const target = e.target as Element | null;
      if (!target?.closest?.(TEXT_INPUT) || target.closest('[data-sound="off"]')) return;
      // The typing voice (#157) speaks letters; keys it leaves silent stay silent.
      if (useSettingsStore.getState().typingStyle === "voice") {
        speakKey(e.key);
        return;
      }
      if (e.key === "Enter") playUiSound("typeEnter");
      else if (e.key.length === 1 || e.key === "Backspace" || e.key === "Delete") playUiSound("type");
    },
    { capture: true, passive: true }
  );
}

/** Things that can be picked up and moved: canvas nodes, map elements, drag handles. */
const DRAGGABLE = '.react-flow__node, [draggable="true"], [data-fw-draggable]';
/** Pointer travel (px) before a press counts as a drag. */
const DRAG_THRESHOLD = 4;
/** At most one scroll tick this often, so a fast wheel reads as a soft ratchet. */
const SCROLL_TICK_MS = 90;

/**
 * Optional sounds for moving things around: picking up and dropping a node or
 * map element, scrolling and zooming, and choosing from a dropdown menu.
 * Elements marked data-sound="off" are skipped.
 */
export function initMotionSounds(): void {
  const enabled = () => useSettingsStore.getState().motionSounds;
  const quiet = (el: Element | null) => !!el?.closest?.('[data-sound="off"]');

  let press: { x: number; y: number; dragging: boolean } | null = null;
  document.addEventListener(
    "pointerdown",
    (e) => {
      press = null;
      if (e.button !== 0) return;
      const target = e.target as Element | null;
      if (!target?.closest?.(DRAGGABLE) || target.closest(TEXT_INPUT) || quiet(target)) return;
      press = { x: e.clientX, y: e.clientY, dragging: false };
    },
    { capture: true, passive: true }
  );
  document.addEventListener(
    "pointermove",
    (e) => {
      if (!press || press.dragging || !(e.buttons & 1)) return;
      if (Math.hypot(e.clientX - press.x, e.clientY - press.y) < DRAG_THRESHOLD) return;
      press.dragging = true;
      if (enabled()) playUiSound("drag");
    },
    { capture: true, passive: true }
  );
  const release = () => {
    if (press?.dragging && enabled()) playUiSound("drop");
    press = null;
  };
  document.addEventListener("pointerup", release, { capture: true, passive: true });
  document.addEventListener("pointercancel", () => (press = null), { capture: true, passive: true });

  let lastScroll = 0;
  document.addEventListener(
    "wheel",
    (e) => {
      if (!enabled() || quiet(e.target as Element | null)) return;
      const now = performance.now();
      if (now - lastScroll < SCROLL_TICK_MS) return;
      lastScroll = now;
      playUiSound("scroll");
    },
    { capture: true, passive: true }
  );

  document.addEventListener(
    "change",
    (e) => {
      const target = e.target as Element | null;
      if (!enabled() || !(target instanceof HTMLSelectElement) || quiet(target)) return;
      playUiSound("select");
    },
    { capture: true, passive: true }
  );
}
