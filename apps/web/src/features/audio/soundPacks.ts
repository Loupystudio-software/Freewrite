// Sample-based sound themes ("sound packs"). A pack maps UI sound names to
// audio files. Sounds a pack has no file for fall back to one of the
// synthesized themes (or stay silent). Packs a user imports are stored in
// IndexedDB, so they survive restarts, and they stay on this computer.
//
// Naming: a file is used for the sound whose name matches its file name, case
// ignored, e.g. click.wav, foldOpen.ogg, typeEnter.mp3. Variants such as
// type-2.wav or type_3.wav are picked at random each time. An optional
// pack.json can set { "name", "description", "fallback", "volume" }.

import { create } from "zustand";
import type { UiSoundName } from "./uiSounds";
import { SOUND_THEMES } from "./soundThemes";

/** Every UI sound name. A Record so the compiler flags a missing one. */
const SOUND_NAME_SET: Record<UiSoundName, true> = {
  click: true,
  foldOpen: true,
  foldClose: true,
  create: true,
  delete: true,
  connect: true,
  disconnect: true,
  open: true,
  close: true,
  success: true,
  error: true,
  notify: true,
  join: true,
  leave: true,
  simLine: true,
  simChoice: true,
  simEnd: true,
  type: true,
  typeEnter: true,
  drag: true,
  drop: true,
  scroll: true,
  select: true,
  draw: true,
};
export const UI_SOUND_NAMES = Object.keys(SOUND_NAME_SET) as UiSoundName[];
const BY_LOWER = new Map(UI_SOUND_NAMES.map((n) => [n.toLowerCase(), n]));

/** A file source: an imported file, or a URL for packs shipped with the app. */
type SampleSource = Blob | string;

export interface SoundPack {
  /** "pack:<uuid>" for imported packs. Used as the sound theme id. */
  id: string;
  label: string;
  description: string;
  /** Synth theme for sounds without a file, or "none" to leave them silent. */
  fallback: string;
  /** Loudness multiplier, to level the pack with the synth themes. */
  volume: number;
  samples: Partial<Record<UiSoundName, SampleSource[]>>;
  /** Shipped with the app; can't be removed. */
  builtin?: boolean;
}

/**
 * Packs shipped with the app. Put the files under apps/web/public/sounds/<id>/
 * and list them here with URLs like "sounds/<id>/click.ogg". Only add audio
 * whose license is compatible with GPL-3.0.
 */
const BUILTIN_PACKS: SoundPack[] = [];

/** Largest file accepted, to keep IndexedDB and decoding light. */
export const MAX_SAMPLE_BYTES = 2 * 1024 * 1024;
const AUDIO_EXT = /\.(wav|ogg|oga|mp3|m4a|aac|flac|webm|opus)$/i;

export function isPackId(id: string): boolean {
  return id.startsWith("pack:");
}

// ---------------------------------------------------------------------------
// Storage

const DB_NAME = "freewrite-sounds";
const STORE = "packs";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: "id" });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function dbAll(): Promise<SoundPack[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const req = db.transaction(STORE, "readonly").objectStore(STORE).getAll();
    req.onsuccess = () => resolve(req.result as SoundPack[]);
    req.onerror = () => reject(req.error);
  });
}

async function dbWrite(op: (store: IDBObjectStore) => void): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    op(tx.objectStore(STORE));
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

// ---------------------------------------------------------------------------
// Registry

interface SoundPackState {
  packs: SoundPack[];
  loaded: boolean;
  load: () => Promise<void>;
  add: (pack: SoundPack) => Promise<void>;
  remove: (id: string) => Promise<void>;
}

export const useSoundPackStore = create<SoundPackState>((set, get) => ({
  packs: BUILTIN_PACKS,
  loaded: false,
  load: async () => {
    if (get().loaded) return;
    try {
      const stored = await dbAll();
      set({ packs: [...BUILTIN_PACKS, ...stored], loaded: true });
    } catch {
      set({ loaded: true });
    }
  },
  add: async (pack) => {
    await dbWrite((s) => s.put(pack));
    set({ packs: [...get().packs.filter((p) => p.id !== pack.id), pack] });
  },
  remove: async (id) => {
    await dbWrite((s) => s.delete(id));
    buffers.delete(id);
    set({ packs: get().packs.filter((p) => p.id !== id) });
  },
}));

export function getSoundPack(id: string): SoundPack | undefined {
  return useSoundPackStore.getState().packs.find((p) => p.id === id);
}

// ---------------------------------------------------------------------------
// Import

/** The UI sound a file is for, from its name ("Type-2.wav" -> "type"), or null. */
export function soundNameForFile(fileName: string): UiSoundName | null {
  const base = fileName.replace(/^.*[\\/]/, "").replace(/\.[^.]+$/, "");
  const stem = base.replace(/[\s_-]*\d+$/, "").toLowerCase();
  return BY_LOWER.get(stem) ?? null;
}

export interface ImportResult {
  pack: SoundPack | null;
  /** Sounds that got at least one file. */
  sounds: number;
  /** Files skipped: unknown name, not audio, or too large. */
  skipped: string[];
}

/**
 * Builds a pack from picked files (a folder or a multi-select). The pack is
 * named after the folder, or pack.json's "name", or the fallback name.
 */
export async function importSoundPack(files: File[], fallbackName: string): Promise<ImportResult> {
  const samples: Partial<Record<UiSoundName, Blob[]>> = {};
  const skipped: string[] = [];
  let meta: { name?: string; description?: string; fallback?: string; volume?: number } = {};
  let folder = "";

  for (const file of files) {
    const path = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
    if (!folder && path.includes("/")) folder = path.split("/")[0];
    if (file.name.toLowerCase() === "pack.json") {
      try {
        meta = JSON.parse(await file.text());
      } catch {
        skipped.push(file.name);
      }
      continue;
    }
    const name = soundNameForFile(file.name);
    const isAudio = file.type.startsWith("audio/") || AUDIO_EXT.test(file.name);
    if (!name || !isAudio || file.size > MAX_SAMPLE_BYTES) {
      skipped.push(file.name);
      continue;
    }
    (samples[name] ??= []).push(file.slice(0, file.size, file.type));
  }

  const sounds = Object.keys(samples).length;
  if (sounds === 0) return { pack: null, sounds, skipped };

  const fallback =
    meta.fallback === "none" || (meta.fallback && SOUND_THEMES[meta.fallback]) ? meta.fallback : "modern";
  const volume = typeof meta.volume === "number" ? Math.min(2, Math.max(0, meta.volume)) : 1;
  const pack: SoundPack = {
    id: `pack:${crypto.randomUUID()}`,
    label: String(meta.name || folder || fallbackName).slice(0, 40),
    description:
      String(meta.description || "").slice(0, 120) ||
      `${sounds} of ${UI_SOUND_NAMES.length} sounds from files.`,
    fallback,
    volume,
    samples,
  };
  await useSoundPackStore.getState().add(pack);
  return { pack, sounds, skipped };
}

// ---------------------------------------------------------------------------
// Decoding

/** Decoded samples by pack, then sound. A promise while decoding. */
const buffers = new Map<string, Map<UiSoundName, AudioBuffer[] | Promise<void>>>();

async function decode(ac: AudioContext, src: SampleSource): Promise<AudioBuffer | null> {
  try {
    const data =
      typeof src === "string" ? await (await fetch(src)).arrayBuffer() : await src.arrayBuffer();
    return await ac.decodeAudioData(data);
  } catch {
    return null;
  }
}

/**
 * The decoded samples for one sound of a pack. Returns undefined the first
 * time and starts decoding, so the next play has them; an empty array means
 * the pack has no usable file for that sound.
 */
export function packSamples(pack: SoundPack, name: UiSoundName, ac: AudioContext): AudioBuffer[] | undefined {
  let byName = buffers.get(pack.id);
  if (!byName) buffers.set(pack.id, (byName = new Map()));
  const cached = byName.get(name);
  if (Array.isArray(cached)) return cached;
  if (cached) return undefined;
  const sources = pack.samples[name] ?? [];
  if (sources.length === 0) {
    byName.set(name, []);
    return [];
  }
  const map = byName;
  map.set(
    name,
    Promise.all(sources.map((s) => decode(ac, s))).then((list) => {
      map.set(name, list.filter((b): b is AudioBuffer => !!b));
    })
  );
  return undefined;
}

/** Decodes every sound of a pack ahead of time, e.g. right after picking it. */
export function warmSoundPack(pack: SoundPack, ac: AudioContext): void {
  for (const name of UI_SOUND_NAMES) packSamples(pack, name, ac);
}
