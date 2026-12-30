// Finding a project's assets in a folder of files: "Assets/Portraits/Hero.png",
// "Hero" and a Unity GUID all lead to the same picture. Shared by the simulator
// (#189) and the HTML export's assets folder (#190). Works on paths only, so the
// caller decides how files are read.

export interface AssetFile {
  /** Path inside the picked folder, with / or \ separators. */
  path: string;
  /** GUID from the file's Unity .meta file, when there is one. */
  guid?: string | null;
}

export type AssetKind = "image" | "audio";

/** File types a browser can show or play. */
const PLAYABLE: Record<AssetKind, string[]> = {
  image: ["png", "jpg", "jpeg", "webp", "gif", "avif", "svg", "bmp"],
  audio: ["mp3", "ogg", "wav", "m4a", "aac", "flac", "opus", "webm"],
};

/** Also dropped from a reference's name: Unity reads these, browsers don't. */
const OTHER_EXTENSIONS = ["psd", "psb", "tga", "tif", "tiff", "exr", "hdr", "aif", "aiff"];
const KNOWN_EXTENSIONS = new Set([...PLAYABLE.image, ...PLAYABLE.audio, ...OTHER_EXTENSIONS]);

/** Lower-case path with / separators and no leading "./" or "/". */
export function normalizeAssetPath(path: string): string {
  return path.trim().normalize("NFC").replace(/\\/g, "/").replace(/\/{2,}/g, "/").replace(/^(\.?\/)+/, "").toLowerCase();
}

/** Folders, name without a known extension, and that extension ("" when there is none). */
function splitPath(path: string): { dirs: string[]; stem: string; ext: string } {
  const dirs = normalizeAssetPath(path).split("/");
  const name = dirs.pop() ?? "";
  const dot = name.lastIndexOf(".");
  const ext = dot > 0 ? name.slice(dot + 1) : "";
  // "Dr. Mitsuki" and "hero_v1.2" have a dot but no extension.
  return KNOWN_EXTENSIONS.has(ext) ? { dirs, stem: name.slice(0, dot), ext } : { dirs, stem: name, ext: "" };
}

/** Whether a browser can show (or play) this file. */
export function isAssetOfKind(path: string, kind: AssetKind): boolean {
  return PLAYABLE[kind].includes(splitPath(path).ext);
}

/** A reference that is already an address: it needs no file. */
export function isWebAddress(ref: string): boolean {
  return /^(https?:\/\/|data:)/i.test(ref.trim());
}

export interface AssetIndex<T extends AssetFile = AssetFile> {
  byStem: Map<string, T[]>;
  byGuid: Map<string, T>;
}

export function indexAssetFiles<T extends AssetFile>(files: Iterable<T>): AssetIndex<T> {
  const index: AssetIndex<T> = { byStem: new Map(), byGuid: new Map() };
  for (const file of files) {
    const { stem } = splitPath(file.path);
    const same = index.byStem.get(stem);
    if (same) same.push(file);
    else index.byStem.set(stem, [file]);
    if (file.guid) index.byGuid.set(file.guid.toLowerCase(), file);
  }
  return index;
}

/**
 * The file a reference stands for. A GUID is exact; otherwise names are
 * compared without case, with or without the extension and in any subfolder.
 * When several files share the name, the one whose folders and extension look
 * most like the reference wins, then the one nearest the top.
 */
export function findAssetFile<T extends AssetFile>(
  index: AssetIndex<T>,
  ref: { name?: string | null; guid?: string | null },
  kind: AssetKind
): T | null {
  const exact = ref.guid ? index.byGuid.get(ref.guid.toLowerCase()) : undefined;
  if (exact && isAssetOfKind(exact.path, kind)) return exact;
  if (!ref.name?.trim() || isWebAddress(ref.name)) return null;

  const wanted = splitPath(ref.name);
  let best: { file: T; score: number; depth: number } | null = null;
  for (const file of index.byStem.get(wanted.stem) ?? []) {
    if (!isAssetOfKind(file.path, kind)) continue;
    const found = splitPath(file.path);
    let shared = 0;
    while (
      shared < wanted.dirs.length &&
      shared < found.dirs.length &&
      wanted.dirs[wanted.dirs.length - 1 - shared] === found.dirs[found.dirs.length - 1 - shared]
    )
      shared++;
    const score = shared * 2 + (wanted.ext && wanted.ext === found.ext ? 1 : 0);
    const depth = found.dirs.length;
    if (
      !best ||
      score > best.score ||
      (score === best.score && (depth < best.depth || (depth === best.depth && file.path < best.file.path)))
    )
      best = { file, score, depth };
  }
  return best?.file ?? null;
}

/** The GUID in a Unity .meta file. */
export function readMetaGuid(meta: string): string | null {
  return meta.match(/^guid:\s*([0-9a-f]{32})\s*$/im)?.[1].toLowerCase() ?? null;
}
