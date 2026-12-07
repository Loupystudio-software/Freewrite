// Turning dropped, pasted or picked files into moodboard media. Pictures are
// stored in the project as data URLs, scaled down so a board stays light
// enough to sync; videos are usually better linked than embedded.

import { fitSize, youTubeId } from "./drawing";

/** Longest side of a stored picture, in pixels. */
const MAX_IMAGE_SIDE = 1600;
/** Videos above this size are refused as files: link them instead. */
export const MAX_VIDEO_BYTES = 12 * 1024 * 1024;

function readAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Couldn't read that picture."));
    img.src = src;
  });
}

/** A picture file as a data URL (scaled down if large) and its natural size. */
export async function imageFileToData(file: Blob): Promise<{ url: string; width: number; height: number }> {
  const raw = await readAsDataUrl(file);
  const img = await loadImage(raw);
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  // GIFs would lose their animation and SVGs their sharpness.
  if (/image\/(gif|svg)/.test(file.type) || Math.max(w, h) <= MAX_IMAGE_SIDE) return { url: raw, width: w, height: h };
  const size = fitSize(w, h, MAX_IMAGE_SIDE);
  const canvas = document.createElement("canvas");
  canvas.width = size.width;
  canvas.height = size.height;
  canvas.getContext("2d")?.drawImage(img, 0, 0, size.width, size.height);
  const type = file.type === "image/png" ? "image/png" : "image/webp";
  return { url: canvas.toDataURL(type, 0.86), width: size.width, height: size.height };
}

/** Natural size of a picture at a URL (falls back to 16:9 when it can't load). */
export async function imageUrlSize(url: string): Promise<{ width: number; height: number }> {
  try {
    const img = await loadImage(url);
    return { width: img.naturalWidth, height: img.naturalHeight };
  } catch {
    return { width: 320, height: 180 };
  }
}

/** A video file as a data URL, or null when it is too large to embed. */
export async function videoFileToData(file: Blob): Promise<string | null> {
  if (file.size > MAX_VIDEO_BYTES) return null;
  return readAsDataUrl(file);
}

/** Embed URL of a YouTube video (privacy-enhanced domain), or null. */
export function youTubeEmbed(url: string): string | null {
  const id = youTubeId(url);
  return id ? `https://www.youtube-nocookie.com/embed/${id}` : null;
}

export function youTubeThumbnail(url: string): string | null {
  const id = youTubeId(url);
  return id ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : null;
}
