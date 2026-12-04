// Short synthesized UI sounds, so the app ships no audio assets.
// Every sound goes through playUiSound, which applies the mute and volume settings.

import { useSettingsStore } from "../../stores/settingsStore";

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
  | "simEnd";

let ctx: AudioContext | null = null;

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

function tone(ac: AudioContext, out: AudioNode, pitch: number, o: ToneOptions): void {
  const start = ac.currentTime + (o.at ?? 0);
  const end = start + o.dur;
  const osc = ac.createOscillator();
  const g = ac.createGain();
  osc.type = o.type ?? "sine";
  osc.frequency.setValueAtTime(o.freq * pitch, start);
  if (o.to) osc.frequency.exponentialRampToValueAtTime(o.to * pitch, end);
  g.gain.setValueAtTime(0.0001, start);
  g.gain.exponentialRampToValueAtTime(o.gain, start + Math.min(0.01, o.dur / 4));
  g.gain.exponentialRampToValueAtTime(0.0001, end);
  osc.connect(g).connect(out);
  osc.start(start);
  osc.stop(end + 0.02);
}

/** A band-passed noise burst, swept between two centre frequencies. */
function noise(
  ac: AudioContext,
  out: AudioNode,
  o: { from: number; to: number; dur: number; gain: number; at?: number }
): void {
  const start = ac.currentTime + (o.at ?? 0);
  const len = Math.ceil(ac.sampleRate * o.dur);
  const buffer = ac.createBuffer(1, len, ac.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  const src = ac.createBufferSource();
  src.buffer = buffer;
  const filter = ac.createBiquadFilter();
  filter.type = "bandpass";
  filter.Q.value = 1.2;
  filter.frequency.setValueAtTime(o.from, start);
  filter.frequency.exponentialRampToValueAtTime(o.to, start + o.dur);
  const g = ac.createGain();
  g.gain.setValueAtTime(0.0001, start);
  g.gain.exponentialRampToValueAtTime(o.gain, start + o.dur * 0.2);
  g.gain.exponentialRampToValueAtTime(0.0001, start + o.dur);
  src.connect(filter).connect(g).connect(out);
  src.start(start);
  src.stop(start + o.dur + 0.02);
}

type Recipe = (ac: AudioContext, out: AudioNode, pitch: number) => void;

// Gains are relative to the master volume and kept low on purpose: these are
// meant to be felt more than heard.
const RECIPES: Record<UiSoundName, Recipe> = {
  click: (ac, out, p) => tone(ac, out, p, { freq: 1800, to: 1200, dur: 0.025, gain: 0.025 }),
  foldOpen: (ac, out, p) => tone(ac, out, p, { freq: 520, to: 760, dur: 0.09, gain: 0.06 }),
  foldClose: (ac, out, p) => tone(ac, out, p, { freq: 640, to: 420, dur: 0.09, gain: 0.06 }),
  create: (ac, out, p) => {
    tone(ac, out, p, { freq: 440, to: 660, dur: 0.07, gain: 0.07 });
    tone(ac, out, p, { freq: 880, dur: 0.1, gain: 0.04, at: 0.05 });
  },
  delete: (ac, out, p) => {
    noise(ac, out, { from: 2400, to: 300, dur: 0.18, gain: 0.08 });
    tone(ac, out, p, { freq: 300, to: 150, type: "triangle", dur: 0.14, gain: 0.05 });
  },
  connect: (ac, out, p) => {
    tone(ac, out, p, { freq: 660, dur: 0.06, gain: 0.05 });
    tone(ac, out, p, { freq: 990, dur: 0.12, gain: 0.05, at: 0.05 });
  },
  disconnect: (ac, out, p) => {
    tone(ac, out, p, { freq: 990, dur: 0.05, gain: 0.04 });
    tone(ac, out, p, { freq: 660, to: 500, dur: 0.1, gain: 0.04, at: 0.04 });
  },
  open: (ac, out) => noise(ac, out, { from: 600, to: 2600, dur: 0.14, gain: 0.035 }),
  close: (ac, out) => noise(ac, out, { from: 2400, to: 500, dur: 0.12, gain: 0.03 }),
  success: (ac, out, p) => {
    tone(ac, out, p, { freq: 523.25, dur: 0.1, gain: 0.05 });
    tone(ac, out, p, { freq: 659.25, dur: 0.1, gain: 0.05, at: 0.07 });
    tone(ac, out, p, { freq: 783.99, dur: 0.18, gain: 0.05, at: 0.14 });
  },
  error: (ac, out, p) => {
    tone(ac, out, p, { freq: 220, type: "triangle", dur: 0.1, gain: 0.08 });
    tone(ac, out, p, { freq: 185, type: "triangle", dur: 0.16, gain: 0.08, at: 0.09 });
  },
  notify: (ac, out, p) => {
    tone(ac, out, p, { freq: 1046.5, dur: 0.22, gain: 0.04 });
    tone(ac, out, p, { freq: 2093, dur: 0.12, gain: 0.012 });
  },
  join: (ac, out, p) => {
    tone(ac, out, p, { freq: 587.33, dur: 0.12, gain: 0.045 });
    tone(ac, out, p, { freq: 880, dur: 0.2, gain: 0.045, at: 0.1 });
  },
  leave: (ac, out, p) => {
    tone(ac, out, p, { freq: 880, dur: 0.12, gain: 0.04 });
    tone(ac, out, p, { freq: 587.33, dur: 0.2, gain: 0.04, at: 0.1 });
  },
  simLine: (ac, out, p) => tone(ac, out, p, { freq: 740, to: 820, dur: 0.05, gain: 0.035 }),
  simChoice: (ac, out, p) => {
    tone(ac, out, p, { freq: 392, type: "triangle", dur: 0.08, gain: 0.06 });
    tone(ac, out, p, { freq: 587.33, dur: 0.12, gain: 0.04, at: 0.05 });
  },
  simEnd: (ac, out, p) => {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) =>
      tone(ac, out, p, { freq: f, dur: 0.35 - i * 0.04, gain: 0.04, at: i * 0.08 })
    );
  },
};

const lastPlayed = new Map<UiSoundName, number>();
const streak = new Map<UiSoundName, number>();

/**
 * Plays a named UI sound, unless sounds are muted. Repeats within a short window
 * are throttled, and quick repeats climb slightly in pitch so spamming a button
 * sounds playful rather than grating.
 */
export function playUiSound(name: UiSoundName): void {
  try {
    const { soundEnabled, soundVolume } = useSettingsStore.getState();
    if (!soundEnabled || soundVolume <= 0) return;

    const now = performance.now();
    const last = lastPlayed.get(name) ?? 0;
    if (now - last < 35) return;
    const combo = now - last < 220 ? Math.min((streak.get(name) ?? 0) + 1, 6) : 0;
    streak.set(name, combo);
    lastPlayed.set(name, now);

    const ac = getContext();
    if (!ac) return;
    const master = ac.createGain();
    // Perceived loudness is closer to the square of the slider position.
    master.gain.value = soundVolume * soundVolume * 2;
    master.connect(ac.destination);

    const jitter = 1 + (Math.random() - 0.5) * 0.03;
    const pitch = jitter * (1 + combo * 0.035);
    RECIPES[name](ac, master, pitch);
  } catch {
    // Audio is decorative; never let it break the UI.
  }
}

/** A soft click, pitched up when a section opens and down when it folds. */
export function playFoldSound(opening: boolean): void {
  playUiSound(opening ? "foldOpen" : "foldClose");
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
