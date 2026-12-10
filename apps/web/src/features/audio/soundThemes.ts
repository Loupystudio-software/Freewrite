import type { UiSoundName } from "./uiSounds";

/**
 * A sound theme reshapes every synthesized UI sound: the same recipes are
 * played with a different waveform, pitch, length and color.
 */
export interface SoundTheme {
  id: string;
  label: string;
  description: string;
  /** Multiplies every frequency. */
  pitch: number;
  /** Forces one waveform for every tone; otherwise each recipe picks its own. */
  wave?: OscillatorType;
  /** Multiplies note lengths. */
  decay: number;
  /** Multiplies the gap between notes of a sequence. */
  tempo: number;
  /** Multiplies loudness, to keep themes level with each other. */
  gain: number;
  /** Notes without a glide get one up to this ratio, for a bouncy feel. */
  bounce?: number;
  /** Level of an added bell partial, for a glassy ring. */
  bell?: number;
  /** Jump between pitches instead of gliding, like old sound chips. */
  stepped?: boolean;
  /** Replace noise bursts with short tones, for themes without hiss. */
  noiseAsTone?: boolean;
  /** Band-pass sharpness of noise bursts: low is airy, high is whistly. */
  noiseQ: number;
  /** Low-pass cutoff in Hz, to soften the whole theme. */
  lowpass?: number;
  /** A quiet repeat after each sound. */
  echo?: { time: number; level: number };
  /** Sounds this theme leaves silent. */
  muted?: UiSoundName[];
}

export const SOUND_THEMES: Record<string, SoundTheme> = {
  modern: {
    id: "modern",
    label: "Modern",
    description: "Clean, short sine tones. The default.",
    pitch: 1,
    decay: 1,
    tempo: 1,
    gain: 1,
    noiseQ: 1.2,
  },
  focused: {
    id: "focused",
    label: "Focused",
    description: "Low, soft and sparse. Only the sounds that confirm something.",
    pitch: 0.7,
    wave: "sine",
    decay: 0.8,
    tempo: 1,
    gain: 0.7,
    noiseQ: 0.8,
    lowpass: 1400,
    muted: ["click", "open", "close", "simLine", "foldOpen", "foldClose", "type", "typeEnter", "scroll", "drag", "drop", "draw"],
  },
  cute: {
    id: "cute",
    label: "Cute",
    description: "High, bouncy boops.",
    pitch: 1.45,
    wave: "sine",
    decay: 1.1,
    tempo: 0.9,
    gain: 0.85,
    bounce: 1.3,
    noiseQ: 3,
  },
  nature: {
    id: "nature",
    label: "Nature",
    description: "Woody knocks and soft rustles.",
    pitch: 0.8,
    wave: "triangle",
    decay: 0.6,
    tempo: 1.1,
    gain: 1.2,
    noiseQ: 0.6,
    lowpass: 2200,
  },
  frutiger: {
    id: "frutiger",
    label: "Frutiger",
    description: "Glassy chimes with a little shimmer.",
    pitch: 1.2,
    wave: "sine",
    decay: 1.8,
    tempo: 1,
    gain: 0.75,
    bell: 0.35,
    noiseQ: 2,
    echo: { time: 0.11, level: 0.28 },
  },
  pc98: {
    id: "pc98",
    label: "PC-98",
    description: "Square-wave chiptune bleeps.",
    pitch: 1,
    wave: "square",
    decay: 0.9,
    tempo: 0.85,
    gain: 0.32,
    stepped: true,
    noiseAsTone: true,
    noiseQ: 1,
    lowpass: 5000,
  },
};

export const SOUND_THEME_LIST = Object.values(SOUND_THEMES);
