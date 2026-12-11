// Moodboard import and export (#22): PNG, JPG, PDF, PureRef (.pur) and
// tldraw (.tldr). The file formats themselves live in @freewrite/core
// (moodboard/*); this side draws boards, encodes pictures and reads files.

import {
  exportMoodboardsToTldraw,
  fileBaseName,
  importMoodboardFromPureRef,
  importMoodboardsFromTldraw,
  importedBoardTitles,
  markdownToPlainText,
  moodboardColor,
  moodboardFileName,
  newMoodboard,
  writeImagePdf,
  writePureRef,
  writeZip,
  type Moodboard,
  type PureRefImage,
  type PureRefText,
} from "@freewrite/core";
import { v4 as uuidv4 } from "uuid";
import { blobBytes, canvasToBlob, loadDrawableImage, renderMoodboard, type ExportBackground } from "./render";
import { imageFileToData, youTubeThumbnail } from "../drawing/mediaFiles";
import { youTubeId } from "../drawing/drawing";

export type MoodboardExportFormat = "png" | "jpg" | "pdf" | "pur" | "tldr";

export const MOODBOARD_EXPORT_FORMATS: { id: MoodboardExportFormat; label: string; ext: string; multiFile: boolean }[] = [
  { id: "png", label: "PNG", ext: "png", multiFile: false },
  { id: "jpg", label: "JPG", ext: "jpg", multiFile: false },
  { id: "pdf", label: "PDF", ext: "pdf", multiFile: true },
  { id: "pur", label: "PureRef", ext: "pur", multiFile: false },
  { id: "tldr", label: "tldraw", ext: "tldr", multiFile: true },
];

/** File types the import picker accepts. */
export const MOODBOARD_IMPORT_ACCEPT = ".tldr,.pur,.pdf,.png,.jpg,.jpeg,.webp,.gif,image/png,image/jpeg,image/webp,image/gif";

export interface ExportedFile {
  blob: Blob;
  fileName: string;
  warnings: string[];
}

export interface ExportOptions {
  background?: ExportBackground;
  /** Used to name files holding several boards. */
  projectName?: string;
}

const safeName = (s: string) => moodboardFileName(s, "x").replace(/\.x$/, "");

// --- PureRef -------------------------------------------------------------------------

const PUR_MAX_SIDE = 2400;

async function pngOf(source: CanvasImageSource, w: number, h: number, maxSide = PUR_MAX_SIDE) {
  const s = Math.min(1, maxSide / Math.max(w, h));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(w * s));
  canvas.height = Math.max(1, Math.round(h * s));
  canvas.getContext("2d")!.drawImage(source, 0, 0, canvas.width, canvas.height);
  return { bytes: await blobBytes(await canvasToBlob(canvas, "image/png")), width: canvas.width, height: canvas.height };
}

function rgba(hex: string, a: number): [number, number, number, number] {
  const m = hex.match(/^#([0-9a-f]{6})/i);
  const n = m ? parseInt(m[1], 16) : 0xf1ac4b;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255, a];
}

async function boardToPureRef(board: Moodboard, warnings: Set<string>): Promise<Uint8Array> {
  const images: PureRefImage[] = [];
  const texts: PureRefText[] = [];
  let top = 0;
  for (const it of [...board.items].sort((a, b) => a.z - b.z)) {
    const z = (top = Math.max(top, it.z + 1));
    if (it.type === "note") {
      const text = markdownToPlainText(it.text);
      if (!text) continue;
      texts.push({
        text,
        x: it.position.x + 8,
        y: it.position.y + 8,
        scale: 1,
        z,
        color: [29, 29, 29, 255],
        background: rgba(moodboardColor(it.color, "yellow"), 235),
      });
      continue;
    }
    if (it.type === "website") {
      // A page can't live in PureRef: its address, as a text card (#163).
      texts.push({ text: `${it.text || "Website"}\n${it.url}`, x: it.position.x, y: it.position.y, scale: 1, z, color: [29, 29, 29, 255], background: [186, 230, 253, 235] });
      warnings.add("PureRef can't show web pages: websites became their address.");
      continue;
    }
    const isYouTube = it.type === "video" && youTubeId(it.url);
    const pictureUrl = it.type === "image" ? it.url : isYouTube ? youTubeThumbnail(it.url) ?? "" : "";
    const img = pictureUrl ? await loadDrawableImage(pictureUrl) : null;
    if (img) {
      const png = await pngOf(img, img.naturalWidth, img.naturalHeight);
      images.push({
        bytes: png.bytes,
        pixelWidth: png.width,
        pixelHeight: png.height,
        x: it.position.x,
        y: it.position.y,
        width: it.size.width,
        height: it.size.height,
        z,
        name: it.text || (it.type === "image" ? "picture" : "video"),
      });
    } else if (it.type === "image") {
      warnings.add("Some pictures couldn't be read (their site doesn't allow it) and were left out.");
    }
    if (it.type === "video") {
      texts.push({ text: `▶ ${it.text || "Video"}\n${/^data:/.test(it.url) ? "(video file)" : it.url}`, x: it.position.x, y: it.position.y + it.size.height + 6, scale: 1, z: z + 0.5, color: [236, 236, 236, 255], background: [20, 20, 20, 200] });
      if (!isYouTube) warnings.add("PureRef can't hold videos: they became a link.");
    }
  }
  if (board.strokes.length || board.links.length) {
    // Strokes and links, flattened into one transparent picture on top.
    const drawn = await renderMoodboard(board, { drawingsOnly: true, background: "transparent", scale: 1, padding: 8, maxSide: 6000 });
    const bytes = await blobBytes(await canvasToBlob(drawn.canvas, "image/png"));
    images.push({
      bytes,
      pixelWidth: drawn.canvas.width,
      pixelHeight: drawn.canvas.height,
      x: drawn.origin.x,
      y: drawn.origin.y,
      width: drawn.canvas.width / drawn.scale,
      height: drawn.canvas.height / drawn.scale,
      z: top + 1,
      name: "Drawings",
    });
  }
  if (board.frames.length) warnings.add("PureRef has no group boxes: they were left out.");
  return writePureRef({ images, texts });
}

// --- Export --------------------------------------------------------------------------

/** One file with the chosen boards (a .zip when the format holds one board per file). */
export async function exportMoodboards(boards: Moodboard[], format: MoodboardExportFormat, opts: ExportOptions = {}): Promise<ExportedFile> {
  if (!boards.length) throw new Error("Choose at least one moodboard.");
  const warnings = new Set<string>();
  const bundleName = boards.length === 1 ? safeName(boards[0].title) : `${safeName(opts.projectName || "Freewrite")} moodboards`;
  const background = opts.background ?? "light";

  if (format === "tldr") {
    const json = exportMoodboardsToTldraw(boards, { documentName: boards.length === 1 ? boards[0].title : opts.projectName ?? "" });
    return { blob: new Blob([json], { type: "application/vnd.tldraw+json" }), fileName: `${bundleName}.tldr`, warnings: [] };
  }

  if (format === "pdf") {
    const pages = [];
    for (const b of boards) {
      const r = await renderMoodboard(b, { background: background === "transparent" ? "light" : background, scale: 2, maxSide: 6000 });
      const jpeg = await blobBytes(await canvasToBlob(r.canvas, "image/jpeg", 0.9));
      // 1 canvas unit = 1 CSS pixel = 0.75 pt.
      pages.push({ label: b.title, jpeg, pixelWidth: r.canvas.width, pixelHeight: r.canvas.height, width: (r.canvas.width / r.scale) * 0.75, height: (r.canvas.height / r.scale) * 0.75 });
    }
    const pdf = writeImagePdf(pages, boards.length === 1 ? boards[0].title : opts.projectName ?? "Moodboards");
    return { blob: new Blob([pdf as BlobPart], { type: "application/pdf" }), fileName: `${bundleName}.pdf`, warnings: [] };
  }

  const files: { name: string; data: Uint8Array }[] = [];
  for (const b of boards) {
    if (format === "pur") {
      files.push({ name: moodboardFileName(b.title, "pur"), data: await boardToPureRef(b, warnings) });
    } else {
      const jpg = format === "jpg";
      const r = await renderMoodboard(b, { background: jpg && background === "transparent" ? "light" : background, scale: 2 });
      const blob = await canvasToBlob(r.canvas, jpg ? "image/jpeg" : "image/png", 0.92);
      files.push({ name: moodboardFileName(b.title, jpg ? "jpg" : "png"), data: await blobBytes(blob) });
    }
  }
  if (files.length === 1) {
    const mime = format === "pur" ? "application/octet-stream" : format === "jpg" ? "image/jpeg" : "image/png";
    return { blob: new Blob([files[0].data as BlobPart], { type: mime }), fileName: files[0].name, warnings: [...warnings] };
  }
  return { blob: new Blob([writeZip(files) as BlobPart], { type: "application/zip" }), fileName: `${bundleName} (${format.toUpperCase()}).zip`, warnings: [...warnings] };
}

export function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

// --- Import --------------------------------------------------------------------------

export interface ImportedBoards {
  boards: Moodboard[];
  warnings: string[];
}

/** Longest side of a rendered PDF page, in pixels. */
const PDF_PAGE_SIDE = 1600;
const PDF_MAX_PAGES = 60;

async function importPdf(file: File, warnings: string[]): Promise<Moodboard[]> {
  const pdfjs = await import("pdfjs-dist");
  const workerUrl = (await import("pdfjs-dist/build/pdf.worker.min.mjs?url")).default;
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  try {
    const count = Math.min(doc.numPages, PDF_MAX_PAGES);
    if (doc.numPages > count) warnings.push(`Only the first ${count} pages of "${file.name}" were imported.`);
    // Page labels name the boards (Freewrite's own PDFs label pages with board titles).
    const labels = (await doc.getPageLabels().catch(() => null)) ?? [];
    const names = Array.from({ length: count }, (_, i) => {
      const l = labels[i]?.trim();
      return l && !/^\d+$/.test(l) ? l : `Page ${i + 1}`;
    });
    const titles = importedBoardTitles(fileBaseName(file.name), names);
    const boards: Moodboard[] = [];
    for (let n = 1; n <= count; n++) {
      const page = await doc.getPage(n);
      const base = page.getViewport({ scale: 1 });
      const scale = PDF_PAGE_SIDE / Math.max(base.width, base.height);
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      const ctx = canvas.getContext("2d")!;
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvas, canvasContext: ctx, viewport }).promise;
      const board = newMoodboard(titles[n - 1]);
      // 1 pt = 4/3 CSS px: the page keeps its printed size on the board.
      board.items.push({
        id: uuidv4(),
        type: "image",
        position: { x: 0, y: 0 },
        size: { width: Math.round((base.width * 4) / 3), height: Math.round((base.height * 4) / 3) },
        text: "",
        url: canvas.toDataURL("image/jpeg", 0.86),
        color: null,
        z: 0,
      });
      boards.push(board);
      page.cleanup();
    }
    return boards;
  } finally {
    void doc.destroy();
  }
}

async function importPicture(file: File): Promise<Moodboard> {
  const data = await imageFileToData(file);
  const board = newMoodboard(fileBaseName(file.name));
  board.items.push({
    id: uuidv4(),
    type: "image",
    position: { x: 0, y: 0 },
    size: { width: data.width, height: data.height },
    text: "",
    url: data.url,
    color: null,
    z: 0,
  });
  return board;
}

/** Boards from the chosen files: one per picture, PureRef scene, or page of a PDF or tldraw file. */
export async function importMoodboardFiles(files: File[]): Promise<ImportedBoards> {
  const boards: Moodboard[] = [];
  const warnings: string[] = [];
  for (const file of files) {
    const ext = file.name.toLowerCase().split(".").pop() ?? "";
    try {
      if (ext === "tldr") {
        const r = importMoodboardsFromTldraw(await file.text(), file.name);
        boards.push(...r.boards);
        warnings.push(...r.warnings.map((w) => `${file.name}: ${w}`));
      } else if (ext === "pur") {
        const r = importMoodboardFromPureRef(new Uint8Array(await file.arrayBuffer()), file.name);
        boards.push(r.board);
        warnings.push(...r.warnings.map((w) => `${file.name}: ${w}`));
      } else if (ext === "pdf" || file.type === "application/pdf") {
        boards.push(...(await importPdf(file, warnings)));
      } else if (/^image\//.test(file.type) || ["png", "jpg", "jpeg", "webp", "gif"].includes(ext)) {
        boards.push(await importPicture(file));
      } else {
        warnings.push(`${file.name}: not a moodboard file Freewrite knows.`);
      }
    } catch (err) {
      warnings.push(`${file.name}: ${(err as Error).message || "couldn't be read."}`);
    }
  }
  return { boards, warnings };
}
