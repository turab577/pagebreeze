// Shared browser-side helpers. Heavy libraries are imported lazily so each
// tool page only downloads what it needs.

import type { PDFDocumentProxy } from "pdfjs-dist";

export type OutputFile = { name: string; blob: Blob };
export type ToolResult = {
  files: OutputFile[];
  /** Optional text shown in the result panel (e.g. extracted text) */
  text?: string;
  /** Optional note shown above the downloads */
  note?: string;
};

export const pdfLib = () => import("@cantoo/pdf-lib");

let pdfjsPromise: Promise<typeof import("pdfjs-dist")> | null = null;
export function pdfjs() {
  if (!pdfjsPromise) {
    pdfjsPromise = import("pdfjs-dist/legacy/build/pdf.mjs").then((m) => {
      const lib = m as unknown as typeof import("pdfjs-dist");
      lib.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
      return lib;
    });
  }
  return pdfjsPromise;
}

export async function readBytes(file: Blob) {
  return new Uint8Array(await file.arrayBuffer());
}

export function baseName(file: { name: string }) {
  return file.name.replace(/\.[^.]+$/, "") || "document";
}

export function pdfBlob(bytes: Uint8Array) {
  return new Blob([bytes as BlobPart], { type: "application/pdf" });
}

export class UserError extends Error {
  name = "UserError";
}

/** Load a document with pdf-lib, giving friendly errors. */
export async function loadPdf(file: Blob, password?: string) {
  const { PDFDocument } = await pdfLib();
  const bytes = await readBytes(file);
  try {
    return await PDFDocument.load(bytes, password ? { password } : { ignoreEncryption: false });
  } catch (e) {
    const msg = (e as Error).message || "";
    if (/encrypted/i.test(msg)) {
      throw new UserError("This PDF is password protected. Unlock it first with the Unlock PDF tool.");
    }
    if (/password/i.test(msg)) throw new UserError("Incorrect password.");
    throw new UserError("This file doesn't look like a valid PDF. Try the Repair PDF tool.");
  }
}

/** Open a document with pdf.js for rendering / text extraction. */
export async function openPdfjs(file: Blob, password?: string): Promise<PDFDocumentProxy> {
  const lib = await pdfjs();
  const data = await readBytes(file);
  try {
    return await lib.getDocument({ data, password }).promise;
  } catch (e) {
    const name = (e as Error).name;
    if (name === "PasswordException") {
      throw new UserError("This PDF is password protected. Unlock it first with the Unlock PDF tool.");
    }
    throw new UserError("Could not read this PDF. It may be damaged.");
  }
}

export async function renderPageToCanvas(
  doc: PDFDocumentProxy,
  pageNumber: number,
  scale: number,
  opts: { annotations?: boolean } = {},
) {
  const page = await doc.getPage(pageNumber);
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.floor(viewport.width));
  canvas.height = Math.max(1, Math.floor(viewport.height));
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  // annotationMode 1 (ENABLE) paints form fields and comments into the image;
  // the default leaves form fields out because viewers draw them separately.
  await page.render({ canvas, canvasContext: ctx, viewport, ...(opts.annotations ? { annotationMode: 1 } : {}) }).promise;
  page.cleanup();
  return canvas;
}

/**
 * Finds the EXIF orientation tag (1-8) in a JPEG. Phone cameras store pixels
 * sideways and set this tag instead of rotating them. Returns the tag's value
 * and the byte offset of that value, or null when the file has none.
 */
export function findJpegOrientation(bytes: Uint8Array): { value: number; offset: number; little: boolean } | null {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (dv.byteLength < 4 || dv.getUint16(0) !== 0xffd8) return null;
  let off = 2;
  while (off + 4 <= dv.byteLength) {
    const marker = dv.getUint16(off);
    if ((marker & 0xff00) !== 0xff00 || marker === 0xffda) return null; // bad marker or start of image data
    const len = dv.getUint16(off + 2);
    if (marker === 0xffe1 && off + 10 <= dv.byteLength && dv.getUint32(off + 4) === 0x45786966) {
      const tiff = off + 10; // after "Exif\0\0"
      if (tiff + 8 > dv.byteLength) return null;
      const little = dv.getUint16(tiff) === 0x4949;
      const ifd = tiff + dv.getUint32(tiff + 4, little);
      if (ifd + 2 > dv.byteLength) return null;
      const count = dv.getUint16(ifd, little);
      for (let i = 0; i < count; i++) {
        const entry = ifd + 2 + i * 12;
        if (entry + 12 > dv.byteLength) return null;
        if (dv.getUint16(entry, little) === 0x0112) {
          return { value: dv.getUint16(entry + 8, little), offset: entry + 8, little };
        }
      }
      return null;
    }
    off += 2 + len;
  }
  return null;
}

/** EXIF orientation of a JPEG, 1 (upright) when absent or invalid. */
export function jpegOrientation(bytes: Uint8Array): number {
  const v = findJpegOrientation(bytes)?.value ?? 1;
  return v >= 1 && v <= 8 ? v : 1;
}

/**
 * A copy of the JPEG with its EXIF orientation set to 1, so browsers decode
 * the pixels exactly as stored. Use it for JPEGs inside PDFs: PDF viewers
 * ignore EXIF, and decoding must match what they show.
 */
export function withoutJpegOrientation(bytes: Uint8Array): Uint8Array {
  const found = findJpegOrientation(bytes);
  if (!found || found.value === 1) return bytes;
  const copy = bytes.slice();
  new DataView(copy.buffer).setUint16(found.offset, 1, found.little);
  return copy;
}

export function canvasToBlob(canvas: HTMLCanvasElement, type = "image/png", quality?: number) {
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Canvas export failed"))), type, quality),
  );
}

/**
 * Parse a page selection like "1-3, 5, 8-" into groups of zero-based indexes.
 * Each comma-separated part becomes one group.
 */
export function parseRanges(input: string, pageCount: number): number[][] {
  const groups: number[][] = [];
  const parts = input.split(/[,;]+/).map((s) => s.trim()).filter(Boolean);
  if (!parts.length) throw new UserError("Please enter page numbers, e.g. 1-3, 5");
  for (const part of parts) {
    const m = part.match(/^(\d*)\s*-\s*(\d*)$/);
    let from: number, to: number;
    if (m) {
      from = m[1] ? parseInt(m[1], 10) : 1;
      to = m[2] ? parseInt(m[2], 10) : pageCount;
    } else if (/^\d+$/.test(part)) {
      from = to = parseInt(part, 10);
    } else {
      throw new UserError(`"${part}" is not a valid page range.`);
    }
    if (from < 1 || to < 1 || from > pageCount || to > pageCount) {
      throw new UserError(`Page range "${part}" is outside this document (1-${pageCount}).`);
    }
    const group: number[] = [];
    const step = from <= to ? 1 : -1;
    for (let i = from; step > 0 ? i <= to : i >= to; i += step) group.push(i - 1);
    groups.push(group);
  }
  return groups;
}

export function parsePageSet(input: string, pageCount: number): Set<number> {
  if (!input.trim() || /^all$/i.test(input.trim())) {
    return new Set(Array.from({ length: pageCount }, (_, i) => i));
  }
  return new Set(parseRanges(input, pageCount).flat());
}

export async function zipFiles(files: OutputFile[], zipName: string): Promise<OutputFile> {
  const JSZip = (await import("jszip")).default;
  const zip = new JSZip();
  const used = new Set<string>();
  for (const f of files) {
    let name = f.name;
    let n = 2;
    while (used.has(name)) name = f.name.replace(/(\.[^.]+)?$/, `-${n++}$1`);
    used.add(name);
    zip.file(name, f.blob);
  }
  const blob = await zip.generateAsync({ type: "blob" });
  return { name: zipName, blob };
}

export function hexToRgb01(hex: string) {
  const h = hex.replace("#", "");
  const n = parseInt(h.length === 3 ? h.split("").map((c) => c + c).join("") : h, 16);
  return { r: ((n >> 16) & 255) / 255, g: ((n >> 8) & 255) / 255, b: (n & 255) / 255 };
}

export function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

/** Standard fonts only support WinAnsi characters; replace anything else. */
export function winAnsiSafe(text: string) {
  return text
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, "-")
    .replace(/[^\x20-\x7E\xA0-\xFF\n€]/g, "?");
}

/**
 * True when text has characters the built-in PDF fonts (WinAnsi) can't show,
 * such as Arabic, Urdu, Hindi, Chinese or Cyrillic. Characters winAnsiSafe
 * maps to an equivalent (smart quotes, dashes) don't count.
 */
export function needsUnicodeFont(text: string) {
  return /[^\x20-\x7E\xA0-\xFF\n\r\t‘’“”–—€]/.test(text);
}

/** Script ranges the bundled Roboto font covers (Latin, Greek, Cyrillic, punctuation, symbols). */
const ROBOTO_RANGES = /[^\s\u0000-\u052F\u1D00-\u1FFF\u2000-\u2BFF\uFB00-\uFB06\uFE00-\uFE0F]/u;

/**
 * For the Word, Excel and Text to PDF tools: a note when the text uses a
 * script the PDF font can't show, so those characters would be missing.
 */
export function missingScriptNote(text: string): string | undefined {
  if (!ROBOTO_RANGES.test(text)) return undefined;
  return "Some characters in this file (for example Arabic, Urdu, Hindi, Chinese or emoji) can't be shown by this converter yet, so they are missing from the PDF. Latin, Greek and Cyrillic text is complete.";
}

/**
 * Draws one line of text with the browser's own fonts, which cover every
 * script and handle right-to-left and joined letters (Arabic, Urdu).
 * Returns a transparent PNG plus its size in PDF points at `size`.
 */
/** Width in points of text drawn by renderTextImage (browser fonts). */
export function measureTextImage(text: string, opts: { size: number; bold?: boolean }): number {
  const ctx = document.createElement("canvas").getContext("2d")!;
  ctx.font = `${opts.bold ? "bold " : ""}${opts.size * 4}px Helvetica, Arial, "Noto Sans", "Segoe UI", sans-serif`;
  return ctx.measureText(text).width / 4;
}

export async function renderTextImage(
  text: string,
  opts: { size: number; bold?: boolean; color: string },
): Promise<{ png: Uint8Array; width: number; height: number; baseline: number }> {
  const k = 4; // pixels per point: sharp when printed or zoomed
  const font = `${opts.bold ? "bold " : ""}${opts.size * k}px Helvetica, Arial, "Noto Sans", "Segoe UI", sans-serif`;
  const measure = document.createElement("canvas").getContext("2d")!;
  measure.font = font;
  const m = measure.measureText(text);
  const ascent = Math.max(m.actualBoundingBoxAscent || 0, opts.size * k * 0.95);
  const descent = Math.max(m.actualBoundingBoxDescent || 0, opts.size * k * 0.25);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.ceil(m.width + opts.size * k * 0.1));
  canvas.height = Math.max(1, Math.ceil(ascent + descent));
  const ctx = canvas.getContext("2d")!;
  ctx.font = font;
  ctx.fillStyle = opts.color;
  ctx.textBaseline = "alphabetic";
  ctx.fillText(text, 0, ascent);
  const png = await readBytes(await canvasToBlob(canvas, "image/png"));
  const out = { png, width: canvas.width / k, height: canvas.height / k, baseline: descent / k };
  canvas.width = canvas.height = 0;
  return out;
}

export const PAGE_SIZES: Record<string, [number, number]> = {
  a4: [595.28, 841.89],
  letter: [612, 792],
  legal: [612, 1008],
  a3: [841.89, 1190.55],
  a5: [419.53, 595.28],
};

/** Extracts text lines from one pdf.js page, top to bottom. */
export type TextLine = {
  y: number;
  height: number;
  items: { x: number; width: number; str: string; size: number; bold: boolean }[];
};

export async function extractLines(doc: PDFDocumentProxy, pageNumber: number): Promise<TextLine[]> {
  const page = await doc.getPage(pageNumber);
  const content = await page.getTextContent();
  const styles = content.styles as Record<string, { fontFamily?: string }>;
  const lines: TextLine[] = [];
  for (const raw of content.items) {
    if (!("str" in raw)) continue;
    const item = raw as { str: string; transform: number[]; width: number; height: number; fontName: string };
    // pdf.js emits whitespace items spanning gaps; we re-infer spacing from positions.
    if (!item.str.trim()) continue;
    const [a, b, , , x, y] = item.transform;
    const size = Math.hypot(a, b) || item.height || 10;
    const family = `${item.fontName} ${styles[item.fontName]?.fontFamily ?? ""}`;
    const bold = /bold|black|heavy|semibold/i.test(family);
    let line = lines.find((l) => Math.abs(l.y - y) < Math.max(2, size * 0.4));
    if (!line) {
      line = { y, height: size, items: [] };
      lines.push(line);
    }
    line.height = Math.max(line.height, size);
    line.items.push({ x, width: item.width, str: item.str, size, bold });
  }
  page.cleanup();
  lines.sort((l1, l2) => l2.y - l1.y);
  for (const l of lines) l.items.sort((i1, i2) => i1.x - i2.x);
  return lines;
}

export function lineText(line: TextLine) {
  let out = "";
  let lastEnd: number | null = null;
  for (const it of line.items) {
    if (lastEnd !== null && it.x - lastEnd > it.size * 0.15 && !out.endsWith(" ") && !it.str.startsWith(" ")) {
      out += " ";
    }
    out += it.str;
    lastEnd = it.x + it.width;
  }
  return out;
}
