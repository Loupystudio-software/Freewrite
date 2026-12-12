// Animalese-style typing voice (issue #157): each typed letter "speaks" a tiny
// syllable, like characters babbling in cozy games. Two sounds:
// - sample banks (public/voices): AI-voiced kana from moeru-ai/animalese-js (MIT)
//   and the original letter recordings of Acedio/animalese.js (CC BY 4.0), played
//   sped up to the voice pitch, loaded only when picked;
// - a built-in synth: a buzzy source shaped by two formant filters into vowels,
//   with a noise burst for consonants. Also the fallback while a bank loads.
// No audio from any game.

import { useSettingsStore, type VoiceBank, type VoiceSpeed } from "../../stores/settingsStore";
import { getAudioContext } from "./uiSounds";

type Vowel = "a" | "e" | "i" | "o" | "u";
type Onset = "stop" | "hiss" | "soft" | null;

/** First and second formants (Hz) of each vowel, for a small, bright voice. */
const FORMANTS: Record<Vowel, [number, number]> = {
  a: [850, 1350],
  e: [480, 2150],
  i: [320, 2600],
  o: [520, 950],
  u: [360, 820],
};

/** How each consonant starts, and the vowel of its letter name ("bee", "kay", "ess"). */
const CONSONANTS: Record<string, [Onset, Vowel, number?]> = {
  b: ["stop", "e", 2200], c: ["hiss", "e", 5200], d: ["stop", "e", 2800], f: ["hiss", "e", 4200],
  g: ["stop", "e", 1800], h: ["hiss", "a", 1600], j: ["hiss", "a", 3200], k: ["stop", "a", 3000],
  l: ["soft", "e"], m: ["soft", "e"], n: ["soft", "e"], p: ["stop", "e", 1500],
  q: ["stop", "u", 2600], r: ["soft", "a"], s: ["hiss", "e", 6200], t: ["stop", "e", 4200],
  v: ["hiss", "e", 3800], w: ["soft", "u"], x: ["hiss", "e", 5600], y: ["soft", "a"], z: ["hiss", "e", 5000],
};

const VOWELS: Vowel[] = ["a", "e", "i", "o", "u"];

/** Syllable length and the shortest gap between two syllables, per speed. */
const SPEED: Record<VoiceSpeed, { dur: number; gap: number }> = {
  calm: { dur: 0.095, gap: 95 },
  normal: { dur: 0.072, gap: 62 },
  chatty: { dur: 0.052, gap: 40 },
};

/** Base pitch of the voice, before the user's pitch setting. */
const BASE_F0 = 330;

/** One syllable to say: vowel, onset and a pitch offset in semitones. */
export interface Syllable {
  vowel: Vowel;
  onset: Onset;
  /** Centre of the consonant noise band, Hz. */
  hiss?: number;
  semitones: number;
  /** Louder and a bit higher, for capitals and "!". */
  accent?: boolean;
  /** Pitch glides up instead of down, for "?". */
  rise?: boolean;
  /** The plain letter or digit typed ("backspace", "enter" for those keys), so sample banks can pick a sound. */
  key?: string;
}

/** Letter without accents, lower-cased ("É" -> "e"). */
function plain(ch: string): string {
  return ch.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

/**
 * The syllable a typed key speaks, or null for keys that stay silent (space,
 * most punctuation). Each letter keeps its own small pitch offset, so words have
 * a recognisable melody.
 */
export function syllableFor(key: string): Syllable | null {
  if (key === "Backspace" || key === "Delete") return { vowel: "u", onset: null, semitones: -5, key: "backspace" };
  if (key === "Enter") return { vowel: "o", onset: "soft", semitones: -3, key: "enter" };
  if (key.length !== 1 || key === " ") return null;
  if (key === "?") return { vowel: "e", onset: null, semitones: 2, rise: true };
  if (key === "!") return { vowel: "a", onset: null, semitones: 3, accent: true };
  const ch = plain(key);
  const accent = key !== key.toLowerCase();
  if (/[0-9]/.test(ch)) return { vowel: "i", onset: "stop", hiss: 3000, semitones: Number(ch) - 4, key: ch };
  if (VOWELS.includes(ch as Vowel)) {
    return { vowel: ch as Vowel, onset: null, semitones: VOWELS.indexOf(ch as Vowel) - 2, accent, key: ch };
  }
  const c = CONSONANTS[ch];
  if (c) {
    const semis = ((ch.charCodeAt(0) * 7) % 7) - 3;
    return { vowel: c[1], onset: c[0], hiss: c[2], semitones: semis, accent, key: ch };
  }
  const code = key.codePointAt(0) ?? 0;
  // Letters from other scripts still babble: pick a vowel and pitch from the code point.
  if (/\p{L}/u.test(key)) return { vowel: VOWELS[code % 5], onset: code % 3 === 0 ? "soft" : "stop", hiss: 2600, semitones: (code % 7) - 3 };
  return null;
}

let noiseBuffer: AudioBuffer | null = null;
function noise(ac: AudioContext): AudioBuffer {
  if (noiseBuffer && noiseBuffer.sampleRate === ac.sampleRate) return noiseBuffer;
  const len = Math.floor(ac.sampleRate * 0.08);
  noiseBuffer = ac.createBuffer(1, len, ac.sampleRate);
  const data = noiseBuffer.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  return noiseBuffer;
}

export interface SpeakOptions {
  /** Voice pitch in semitones from the default (-12 to 12). */
  pitch: number;
  /** Sample bank to speak with; the synth when absent or not loaded yet. */
  bank?: VoiceBank;
  speed: VoiceSpeed;
  /** 0 to 1, multiplied with the master volume. */
  volume: number;
  /** Start offset in seconds. */
  at?: number;
}

/** Kana unit each letter says in a sample bank: roughly the letter's own sound. */
const LETTER_UNITS: Record<string, string> = {
  a: "a", b: "ba", c: "chi", d: "da", e: "e", f: "fu", g: "ga", h: "ha", i: "i", j: "ja",
  k: "ke", l: "ra", m: "ma", n: "na", o: "o", p: "pa", q: "ku", r: "ri", s: "sa", t: "ta",
  u: "u", v: "bu", w: "wa", x: "ze", y: "ya", z: "zu",
};
const BANK_UNITS = [...new Set(Object.values(LETTER_UNITS))];

/**
 * The bank unit a syllable says, from the key that made it. Letter banks
 * (classic) have a unit per letter; kana banks get the letter's kana.
 */
function unitFor(syl: Syllable, units: Record<string, unknown>): string {
  if (syl.key && syl.key in units) return syl.key;
  const kana = kanaFor(syl);
  // In a letter bank, a kana falls back to its first letter ("pi" -> "p").
  return kana in units ? kana : kana[0];
}

function kanaFor(syl: Syllable): string {
  if (syl.key) {
    const unit = LETTER_UNITS[syl.key];
    if (unit) return unit;
    if (/^[0-9]$/.test(syl.key)) return "pi";
    if (syl.key === "backspace") return "n";
    if (syl.key === "enter") return "ho";
  }
  return syl.onset ? BANK_UNITS[Math.abs(syl.semitones * 7 + syl.vowel.charCodeAt(0)) % BANK_UNITS.length] : syl.vowel;
}

/** Pitch (Hz) the banks are played at before the pitch setting, like a cheerful villager. */
const BANK_BASE_HZ = 400;

interface LoadedBank {
  buffer: AudioBuffer;
  referenceHz: number;
  /** Unit name -> [start, length] in seconds within the sprite. */
  units: Record<string, [number, number]>;
}

const banks = new Map<VoiceBank, Promise<LoadedBank | null>>();
const ready = new Map<VoiceBank, LoadedBank>();

/** Loads a bank's sprite and index once; resolves null if it can't be loaded. */
export function loadVoiceBank(id: VoiceBank): Promise<LoadedBank | null> {
  if (id === "synth") return Promise.resolve(null);
  let p = banks.get(id);
  if (!p) {
    p = (async () => {
      try {
        const ac = getAudioContext();
        if (!ac) return null;
        const [index, audio] = await Promise.all([
          fetch(`./voices/${id}.json`).then((r) => (r.ok ? r.json() : Promise.reject(new Error(r.statusText)))),
          fetch(`./voices/${id}.ogg`).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(r.statusText)))),
        ]);
        const buffer = await ac.decodeAudioData(audio);
        const bank: LoadedBank = { buffer, referenceHz: Number(index.referenceHz) || 175, units: index.units };
        ready.set(id, bank);
        return bank;
      } catch {
        banks.delete(id); // try again next time
        return null;
      }
    })();
    banks.set(id, p);
  }
  return p;
}

/** Plays one bank unit sped up to the syllable's pitch. False when the bank isn't ready. */
function speakFromBank(syl: Syllable, o: SpeakOptions, level: number): boolean {
  const bank = o.bank && o.bank !== "synth" ? ready.get(o.bank) : undefined;
  if (!bank) {
    if (o.bank && o.bank !== "synth") void loadVoiceBank(o.bank);
    return false;
  }
  const unit = bank.units[unitFor(syl, bank.units)];
  const ac = getAudioContext();
  if (!unit || !ac) return false;
  const { dur } = SPEED[o.speed] ?? SPEED.normal;
  const jitter = (Math.random() - 0.5) * 0.6;
  const hz = BANK_BASE_HZ * Math.pow(2, (o.pitch + syl.semitones * 0.7 + jitter + (syl.accent ? 1.5 : 0)) / 12);
  const rate = hz / bank.referenceHz;
  const [start, length] = unit;
  // Clip long units so fast typing stays a babble; the last part fades out.
  const heard = Math.min(length / rate, dur * 1.7);
  const t0 = ac.currentTime + (o.at ?? 0);
  const src = ac.createBufferSource();
  src.buffer = bank.buffer;
  src.playbackRate.setValueAtTime(rate, t0);
  // A short fall at the end of each unit, like the real thing; questions rise instead.
  src.playbackRate.linearRampToValueAtTime(rate * Math.pow(2, (syl.rise ? 4 : -1.2) / 12), t0 + heard);
  const g = ac.createGain();
  // The banks are recorded loud: keep them level with the synth.
  const peak = level * 0.55;
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(peak, t0 + 0.004);
  g.gain.setValueAtTime(peak, Math.max(t0 + 0.005, t0 + heard - 0.02));
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + heard);
  src.connect(g).connect(ac.destination);
  src.start(t0, start, Math.min(length, heard * rate * 1.2));
  src.stop(t0 + heard + 0.01);
  src.onended = () => {
    src.disconnect();
    g.disconnect();
  };
  return true;
}

/**
 * Says one syllable. Every node is stopped and disconnected when it ends, so long
 * typing sessions don't pile up audio nodes.
 */
export function speakSyllable(syl: Syllable, o: SpeakOptions): void {
  const settings = useSettingsStore.getState();
  if (!settings.soundEnabled) return;
  const level = settings.soundVolume * settings.soundVolume * o.volume * (syl.accent ? 1.25 : 1);
  if (level <= 0) return;
  if (speakFromBank(syl, o, level)) return;
  const ac = getAudioContext();
  if (!ac) return;
  const { dur: baseDur } = SPEED[o.speed] ?? SPEED.normal;
  const t0 = ac.currentTime + (o.at ?? 0);
  const jitter = (Math.random() - 0.5) * 0.6;
  const f0 = BASE_F0 * Math.pow(2, (o.pitch + syl.semitones + jitter + (syl.accent ? 1.5 : 0)) / 12);
  const onsetLen = syl.onset === "hiss" ? 0.028 : syl.onset === "stop" ? 0.012 : 0;
  const vStart = t0 + onsetLen * 0.6;
  const vEnd = vStart + baseDur;

  const out = ac.createGain();
  out.gain.value = level * 0.9;
  out.connect(ac.destination);
  const nodes: AudioNode[] = [out];

  // Consonant: a short band of noise before the vowel.
  if (syl.onset === "stop" || syl.onset === "hiss") {
    const src = ac.createBufferSource();
    src.buffer = noise(ac);
    const bp = ac.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = syl.hiss ?? 3000;
    bp.Q.value = syl.onset === "hiss" ? 2.5 : 1.2;
    const g = ac.createGain();
    const peak = syl.onset === "hiss" ? 0.22 : 0.35;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(peak, t0 + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + onsetLen);
    src.connect(bp).connect(g).connect(out);
    src.start(t0);
    src.stop(t0 + onsetLen + 0.01);
    nodes.push(src, bp, g);
  }

  // Vowel: a buzzy source through two formant band-passes.
  const osc = ac.createOscillator();
  osc.type = "sawtooth";
  osc.frequency.setValueAtTime(syl.onset === "soft" ? f0 * 0.9 : f0, vStart);
  osc.frequency.linearRampToValueAtTime(syl.rise ? f0 * 1.25 : f0 * 0.94, vEnd);
  const env = ac.createGain();
  env.gain.setValueAtTime(0.0001, vStart);
  env.gain.exponentialRampToValueAtTime(1, vStart + (syl.onset === "soft" ? 0.018 : 0.006));
  env.gain.setValueAtTime(1, vEnd - baseDur * 0.35);
  env.gain.exponentialRampToValueAtTime(0.0001, vEnd);
  osc.connect(env);
  nodes.push(osc, env);
  const [f1, f2] = FORMANTS[syl.vowel];
  for (const [freq, q, gain] of [[f1, 6, 0.55], [f2, 9, 0.32]] as const) {
    const bp = ac.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = freq * (1 + o.pitch / 48); // smaller voices have higher formants
    bp.Q.value = q;
    const g = ac.createGain();
    g.gain.value = gain;
    env.connect(bp).connect(g).connect(out);
    nodes.push(bp, g);
  }
  osc.start(vStart);
  osc.stop(vEnd + 0.02);
  osc.onended = () => nodes.forEach((n) => n.disconnect());
}

let lastSpoken = 0;

/** Starts loading the picked bank as soon as the voice is on, so the first keys aren't synth. */
export function initTypingVoice(): void {
  const warm = () => {
    const s = useSettingsStore.getState();
    if (s.typingSounds && s.typingStyle === "voice" && s.voiceBank !== "synth") {
      // Wait for a user gesture: the audio context can't start before one.
      const go = () => void loadVoiceBank(useSettingsStore.getState().voiceBank);
      window.addEventListener("keydown", go, { once: true, capture: true });
      window.addEventListener("pointerdown", go, { once: true, capture: true });
    }
  };
  warm();
  useSettingsStore.subscribe((s, prev) => {
    if (s.voiceBank !== prev.voiceBank || s.typingStyle !== prev.typingStyle || s.typingSounds !== prev.typingSounds) warm();
  });
}

/** Speaks a typed key with the local voice settings, skipping keys typed faster than the voice can talk. */
export function speakKey(key: string): boolean {
  const syl = syllableFor(key);
  if (!syl) return false;
  const s = useSettingsStore.getState();
  const now = performance.now();
  const gap = (SPEED[s.voiceSpeed] ?? SPEED.normal).gap;
  if (now - lastSpoken < gap) return true;
  lastSpoken = now;
  speakSyllable(syl, { pitch: s.voicePitch, speed: s.voiceSpeed, volume: s.voiceVolume, bank: s.voiceBank });
  return true;
}

const SAMPLE = "Hi! Welcome to the shrine?";

/** Says a short line in the given voice, for the settings preview and collaborators' babble. */
export function speakLine(text: string, o: Omit<SpeakOptions, "at">): void {
  const { dur } = SPEED[o.speed] ?? SPEED.normal;
  let at = 0;
  for (const ch of text) {
    const syl = syllableFor(ch);
    if (syl) {
      speakSyllable(syl, { ...o, at });
      at += dur * 0.95;
    } else {
      at += dur * 0.8; // a short pause between words
    }
  }
}

/** Preview of the local voice settings. */
export function previewVoice(): void {
  const s = useSettingsStore.getState();
  const o = { pitch: s.voicePitch, speed: s.voiceSpeed, volume: s.voiceVolume, bank: s.voiceBank };
  // A bank still loading would start the preview in the synth: wait for it first.
  void loadVoiceBank(s.voiceBank).then(() => speakLine(SAMPLE, o));
}

const BABBLE = "abcdefghiklmnoprstuvwy";

/** A few random syllables in a collaborator's voice (hover-typing in the sidebar). */
export function babble(pitch: number, gain: number, count = 4, bank?: VoiceBank): void {
  const s = useSettingsStore.getState();
  let line = "";
  for (let i = 0; i < count; i++) line += BABBLE[Math.floor(Math.random() * BABBLE.length)];
  speakLine(line, { pitch, bank, speed: s.voiceSpeed, volume: s.voiceVolume * gain * s.remoteSoundVolume });
}
