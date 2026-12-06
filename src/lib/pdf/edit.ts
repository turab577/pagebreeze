import type { PDFPage, PDFRef } from "@cantoo/pdf-lib";
import {
  baseName,
  canvasToBlob,
  hexToRgb01,
  loadPdf,
  needsUnicodeFont,
  openPdfjs,
  parsePageSet,
  pdfBlob,
  pdfLib,
  readBytes,
  renderPageToCanvas,
  renderTextImage,
  UserError,
  winAnsiSafe,
  type ToolResult,
} from "./core";
import { carryStructure, cleanUpCopy, dropUnreachable, forgetReplacedPages } from "./carry";
import type { TextEdit, TextEditResult } from "./textedit";
import type { FontFace } from "./fontembed";

type Progress = (done: number, total: number) => void;

/**
 * Pages can carry a /Rotate value. Users work in "display" space (top-left
 * origin, as seen on screen). This maps display points to PDF user space and
 * tells you which rotation to draw with so content appears upright.
 */
export function displaySpace(page: PDFPage) {
  // CropBox is the visible area (what pdf.js renders); defaults to MediaBox.
  const { x: ox, y: oy, width: pw, height: ph } = page.getCropBox();
  const r = (((page.getRotation().angle % 360) + 360) % 360) as 0 | 90 | 180 | 270;
  const W = r % 180 ? ph : pw;
  const H = r % 180 ? pw : ph;
  const map = (dx: number, dy: number) => {
    switch (r) {
      case 90:
        return { x: ox + dy, y: oy + dx };
      case 180:
        return { x: ox + pw - dx, y: oy + dy };
      case 270:
        return { x: ox + pw - dy, y: oy + ph - dx };
      default:
        return { x: ox + dx, y: oy + ph - dy };
    }
  };
  return { W, H, r, map };
}

/* ----------------------------- Page numbers ------------------------------ */

export async function addPageNumbers(
  file: File,
  opts: { position: string; format: string; start: number; size: number; skipFirst: boolean; color: string },
): Promise<ToolResult> {
  const { StandardFonts, rgb, degrees } = await pdfLib();
  const doc = await loadPdf(file);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const pages = doc.getPages();
  const size = Number(opts.size) || 11;
  const c = hexToRgb01(opts.color || "#000000");
  const start = Number.isFinite(Number(opts.start)) ? Number(opts.start) : 1;
  const numbered = opts.skipFirst ? pages.length - 1 : pages.length;
  for (const [i, page] of pages.entries()) {
    if (opts.skipFirst && i === 0) continue;
    const n = start + i - (opts.skipFirst ? 1 : 0);
    const total = start + numbered - 1;
    const text = opts.format.replace("{n}", String(n)).replace("{total}", String(total));
    const { W, H, r, map } = displaySpace(page);
    // Labels in other scripts ("صفحہ 1") are drawn with the browser's fonts.
    const asImage = needsUnicodeFont(text) ? await renderTextImage(text, { size, color: opts.color || "#000000" }) : null;
    const tw = asImage ? asImage.width : font.widthOfTextAtSize(text, size);
    const margin = 28;
    const [v, h] = opts.position.split("-");
    const dx = h === "left" ? margin : h === "right" ? W - margin - tw : (W - tw) / 2;
    const dy = v === "top" ? margin + size : H - margin;
    if (asImage) {
      const p = map(dx, dy + asImage.baseline);
      const img = await doc.embedPng(asImage.png);
      page.drawImage(img, { x: p.x, y: p.y, width: asImage.width, height: asImage.height, rotate: degrees(r) });
    } else {
      const p = map(dx, dy);
      page.drawText(text, { x: p.x, y: p.y, size, font, color: rgb(c.r, c.g, c.b), rotate: degrees(r) });
    }
  }
  return { files: [{ name: `${baseName(file)}-numbered.pdf`, blob: pdfBlob(await doc.save()) }] };
}

/* ------------------------------- Watermark ------------------------------- */

export type WatermarkOpts = {
  kind: string;
  text: string;
  size: number;
  color: string;
  image: string;
  scale: number;
  opacity: number;
  angle: string;
  position: string;
  tile: boolean;
  layer: string;
  pages: string;
};

export async function addWatermark(file: File, opts: WatermarkOpts): Promise<ToolResult> {
  const isImage = opts.kind === "image";
  if (isImage && !opts.image) throw new UserError("Choose an image to use as the watermark.");
  if (!isImage && !opts.text?.trim()) throw new UserError("Enter the watermark text.");

  const { StandardFonts, rgb, degrees } = await pdfLib();
  const doc = await loadPdf(file);
  const opacity = Math.min(1, Math.max(0.05, Number(opts.opacity) / 100 || 0.3));
  const angle = parseInt(opts.angle, 10) || 0;
  const theta = angle * (Math.PI / 180);
  const set = parsePageSet(opts.pages ?? "", doc.getPageCount());
  const behind = opts.layer === "behind";

  // Prepare the mark once; its size on each page is computed per page.
  const fontSize = Number(opts.size) || 48;
  // Text in other scripts (Arabic, Urdu, Hindi, Chinese, Cyrillic...) is drawn
  // with the browser's fonts and placed as a transparent image.
  const textImage = !isImage && needsUnicodeFont(opts.text)
    ? await renderTextImage(opts.text.trim(), { size: fontSize, bold: true, color: opts.color || "#64748b" })
    : null;
  const font = isImage || textImage ? null : await doc.embedFont(StandardFonts.HelveticaBold);
  const text = isImage || textImage ? "" : winAnsiSafe(opts.text);
  const c = hexToRgb01(opts.color || "#64748b");
  const img = isImage
    ? opts.image.startsWith("data:image/jpeg")
      ? await doc.embedJpg(dataUrlBytes(opts.image))
      : await doc.embedPng(dataUrlBytes(opts.image))
    : textImage
      ? await doc.embedPng(textImage.png)
      : null;

  doc.getPages().forEach((page, i) => {
    if (!set.has(i)) return;
    const { W, H, r, map } = displaySpace(page);

    let w: number;
    let h: number;
    if (textImage) {
      w = textImage.width;
      h = textImage.height;
    } else if (img) {
      w = (Math.min(100, Math.max(5, Number(opts.scale) || 40)) / 100) * W;
      h = w * (img.height / img.width);
    } else {
      w = font!.widthOfTextAtSize(text, fontSize);
      h = fontSize * 0.7;
    }
    const hx = w / 2;
    const hy = h / 2;
    // Half-extent of the rotated mark, used to keep corner positions on the page.
    const bx = Math.abs(hx * Math.cos(theta)) + Math.abs(hy * Math.sin(theta));
    const by = Math.abs(hx * Math.sin(theta)) + Math.abs(hy * Math.cos(theta));

    const drawAt = (cx: number, cy: number) => {
      // Centre the rotated mark on display point (cx, cy).
      const ax = cx - (hx * Math.cos(theta) - hy * Math.sin(theta));
      const ay = cy + (hx * Math.sin(theta) + hy * Math.cos(theta));
      const p = map(ax, ay);
      const rotate = degrees(r + angle);
      if (img) {
        page.drawImage(img, { x: p.x, y: p.y, width: w, height: h, opacity, rotate });
      } else {
        page.drawText(text, { x: p.x, y: p.y, size: fontSize, font: font!, color: rgb(c.r, c.g, c.b), opacity, rotate });
      }
    };

    if (opts.tile) {
      const stepX = bx * 2 + Math.max(40, W * 0.08);
      const stepY = by * 2 + Math.max(40, H * 0.08);
      for (let y = stepY / 2, row = 0; y < H + stepY; y += stepY, row++) {
        for (let x = row % 2 ? stepX / 2 : 0; x < W + stepX; x += stepX) drawAt(x, y);
      }
    } else {
      const m = Math.min(W, H) * 0.05;
      const [v, hz] = (opts.position || "middle-center").split("-");
      const cx = hz === "left" ? m + bx : hz === "right" ? W - m - bx : W / 2;
      const cy = v === "top" ? m + by : v === "bottom" ? H - m - by : H / 2;
      drawAt(cx, cy);
    }

    if (behind) {
      // pdf-lib appended our marks as their own content stream (wrapped in q/Q).
      // Moving that stream to the front draws the mark underneath the page content.
      const ref = (page as unknown as { contentStreamRef?: unknown }).contentStreamRef;
      const contents = page.node.Contents();
      if (ref && contents && "asArray" in contents) {
        const arr = contents as unknown as { asArray(): unknown[]; remove(i: number): void; insert(i: number, v: unknown): void };
        const idx = arr.asArray().indexOf(ref);
        if (idx > 0) {
          arr.remove(idx);
          arr.insert(0, ref);
        }
      }
    }
  });
  const suffix = isImage ? "image-watermark" : "watermarked";
  return { files: [{ name: `${baseName(file)}-${suffix}.pdf`, blob: pdfBlob(await doc.save()) }] };
}

/* ------------------------------- Metadata -------------------------------- */

export async function editMetadata(
  file: File,
  opts: { title: string; author: string; subject: string; keywords: string; creator: string; clear: boolean },
): Promise<ToolResult> {
  const { PDFDocument } = await pdfLib();
  let doc;
  try {
    doc = await PDFDocument.load(await readBytes(file), { updateMetadata: false });
  } catch {
    throw new UserError("Could not open this PDF. If it is password protected, unlock it first.");
  }
  if (opts.clear) {
    doc.setTitle("");
    doc.setAuthor("");
    doc.setSubject("");
    doc.setKeywords([]);
    doc.setCreator("");
    doc.setProducer("");
  }
  if (opts.title) doc.setTitle(opts.title);
  if (opts.author) doc.setAuthor(opts.author);
  if (opts.subject) doc.setSubject(opts.subject);
  if (opts.keywords) doc.setKeywords(opts.keywords.split(",").map((k) => k.trim()).filter(Boolean));
  if (opts.creator) doc.setCreator(opts.creator);
  return { files: [{ name: `${baseName(file)}.pdf`, blob: pdfBlob(await doc.save()) }] };
}

/* ------------------------------- Security -------------------------------- */

export async function protectPdf(
  file: File,
  opts: { password: string; confirm: string; allowPrint: boolean; allowCopy: boolean; allowModify: boolean },
): Promise<ToolResult> {
  if (!opts.password) throw new UserError("Enter a password.");
  if (opts.password !== opts.confirm) throw new UserError("The passwords don't match.");
  const doc = await loadPdf(file);
  // The owner password is what lifts the print/copy/edit restrictions. If it
  // equalled the open password, anyone who can open the file could remove them,
  // so use a random one that nobody knows.
  const ownerPassword = Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) => b.toString(16).padStart(2, "0")).join("");
  doc.encrypt({
    userPassword: opts.password,
    ownerPassword,
    permissions: {
      printing: opts.allowPrint ? "highResolution" : false,
      copying: !!opts.allowCopy,
      modifying: !!opts.allowModify,
      annotating: !!opts.allowModify,
      fillingForms: true,
      contentAccessibility: true,
      documentAssembly: !!opts.allowModify,
    },
  });
  return { files: [{ name: `${baseName(file)}-protected.pdf`, blob: pdfBlob(await doc.save()) }] };
}

export async function unlockPdf(file: File, opts: { password: string }): Promise<ToolResult> {
  const { PDFDocument } = await pdfLib();
  const bytes = await readBytes(file);
  let src;
  try {
    const probe = await PDFDocument.load(bytes, { ignoreEncryption: true });
    if (!probe.isEncrypted) {
      throw new UserError("This PDF isn't password-protected or restricted, so there is nothing to unlock.");
    }
    // An empty password opens files that are only restricted (no password needed to view them).
    src = await PDFDocument.load(bytes, { password: opts.password ?? "" });
  } catch (e) {
    if ((e as Error).name === "UserError") throw e;
    const msg = (e as Error).message || "";
    if (/password|encrypted/i.test(msg)) {
      throw new UserError(
        opts.password ? "That password is incorrect. Check it and try again." : "This PDF needs a password to open. Enter it above.",
      );
    }
    throw new UserError("Could not open this PDF. It may be damaged. Try Repair PDF first.");
  }
  const out = await PDFDocument.create();
  const indexes = src.getPageIndices();
  const pages = await out.copyPages(src, indexes);
  pages.forEach((p) => out.addPage(p));
  await carryStructure(src, out, indexes, pages, { info: true });
  cleanUpCopy(await pdfLib(), out);
  return { files: [{ name: `${baseName(file)}-unlocked.pdf`, blob: pdfBlob(await out.save()) }] };
}

/* ---------------------------- Visual editor ------------------------------ */

/** All positions are fractions (0-1) of the page as displayed. */
export type EditItem = {
  id: string;
  page: number; // zero-based
  type: "text" | "image" | "rect";
  x: number;
  y: number;
  w: number;
  h: number;
  text?: string;
  /** Font size in PDF points */
  size?: number;
  color?: string;
  bold?: boolean;
  src?: string; // data URL (png/jpeg)
};

function dataUrlBytes(url: string) {
  const b64 = url.split(",")[1] ?? "";
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/**
 * Real redaction: each page that has a box is re-rendered as an image with the
 * boxes painted in, then put back in place of the original page. The text,
 * images and links that were under the boxes no longer exist in the file.
 * Returns the indexes of the pages that were replaced.
 */
async function redactPages(file: File, doc: Awaited<ReturnType<typeof loadPdf>>, items: EditItem[]): Promise<Set<number>> {
  const byPage = new Map<number, EditItem[]>();
  for (const it of items) if (it.type === "rect") byPage.set(it.page, [...(byPage.get(it.page) ?? []), it]);
  if (!byPage.size) return new Set();
  const L = await pdfLib();
  const pdf = await openPdfjs(file);
  const replaced: { old: PDFRef; oldAnnots: PDFRef[]; now: PDFRef }[] = [];
  try {
    for (const [index, boxes] of byPage) {
      if (index >= doc.getPageCount()) continue;
      const oldPage = doc.getPage(index);
      const annots = oldPage.node.lookup(L.PDFName.of("Annots"));
      const oldAnnots = annots instanceof L.PDFArray ? annots.asArray().filter((a): a is PDFRef => a instanceof L.PDFRef) : [];
      const { W, H } = displaySpace(oldPage);
      // Scale for about 200 dpi, capped so huge pages stay within canvas limits.
      const scale = Math.min(200 / 72, 4000 / Math.max(W, H));
      // Form fields and comments are painted into the image too.
      const canvas = await renderPageToCanvas(pdf, index + 1, scale, { annotations: true });
      const ctx = canvas.getContext("2d")!;
      for (const b of boxes) {
        ctx.fillStyle = b.color || "#000000";
        ctx.fillRect(b.x * canvas.width, b.y * canvas.height, b.w * canvas.width, b.h * canvas.height);
      }
      const jpg = await doc.embedJpg(await readBytes(await canvasToBlob(canvas, "image/jpeg", 0.92)));
      canvas.width = canvas.height = 0;
      doc.removePage(index);
      const page = doc.insertPage(index, [W, H]);
      page.drawImage(jpg, { x: 0, y: 0, width: W, height: H });
      replaced.push({ old: oldPage.ref, oldAnnots, now: page.ref });
    }
  } finally {
    await pdf.loadingTask.destroy();
  }
  // The original pages (and their text) must not survive anywhere in the file.
  forgetReplacedPages(L, doc, replaced);
  return new Set(byPage.keys());
}

export async function applyEdits(
  file: File,
  items: EditItem[],
  suffix = "edited",
  opts: { redact?: boolean; textEdits?: TextEdit[]; faces?: Map<string, FontFace> } = {},
): Promise<ToolResult> {
  const textEdits = opts.textEdits ?? [];
  if (!items.length && !textEdits.length) throw new UserError("Change some text or add an item to the page first.");
  const L = await pdfLib();
  const { StandardFonts, rgb, degrees } = L;
  const doc = await loadPdf(file);
  const redacted = opts.redact ? await redactPages(file, doc, items) : new Set<number>();
  let textResult: TextEditResult | null = null;
  if (textEdits.length) {
    const { applyTextEdits } = await import("./textedit");
    textResult = await applyTextEdits(doc, textEdits, opts.faces);
    // The replaced content streams still hold the old text; remove them from the file.
    dropUnreachable(L, doc);
  }
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const pages = doc.getPages();
  const imageCache = new Map<string, Awaited<ReturnType<typeof doc.embedPng>>>();
  for (const it of items) {
    const page = pages[it.page];
    if (!page) continue;
    const { W, H, r, map } = displaySpace(page);
    const dx = it.x * W;
    const dy = it.y * H;
    const dw = it.w * W;
    const dh = it.h * H;
    if (it.type === "rect") {
      if (redacted.has(it.page)) continue; // already painted into the page image
      const c = hexToRgb01(it.color || "#ffffff");
      const p = map(dx, dy + dh);
      page.drawRectangle({ x: p.x, y: p.y, width: dw, height: dh, color: rgb(c.r, c.g, c.b), rotate: degrees(r) });
    } else if (it.type === "image" && it.src) {
      let img = imageCache.get(it.src);
      if (!img) {
        img = it.src.startsWith("data:image/png")
          ? await doc.embedPng(dataUrlBytes(it.src))
          : await doc.embedJpg(dataUrlBytes(it.src));
        imageCache.set(it.src, img);
      }
      const p = map(dx, dy + dh);
      page.drawImage(img, { x: p.x, y: p.y, width: dw, height: dh, rotate: degrees(r) });
    } else if (it.type === "text" && it.text) {
      const font = it.bold ? bold : regular;
      const size = it.size ?? 14;
      const c = hexToRgb01(it.color || "#000000");
      const lines = it.text.split("\n");
      for (const [li, line] of lines.entries()) {
        const baseline = dy + li * size * 1.2 + size * 0.95;
        if (needsUnicodeFont(line)) {
          // Other scripts are drawn with the browser's fonts as a transparent image.
          const ti = await renderTextImage(line, { size, bold: it.bold, color: it.color || "#000000" });
          const img = await doc.embedPng(ti.png);
          const p = map(dx, baseline + ti.baseline);
          page.drawImage(img, { x: p.x, y: p.y, width: ti.width, height: ti.height, rotate: degrees(r) });
        } else {
          const p = map(dx, baseline);
          page.drawText(winAnsiSafe(line), { x: p.x, y: p.y, size, font, color: rgb(c.r, c.g, c.b), rotate: degrees(r) });
        }
      }
    }
  }
  const notes: string[] = [];
  if (textResult) {
    const textFailed = textResult.failed;
    const changed = textEdits.length - textFailed;
    if (changed) notes.push(`Changed ${changed} paragraph${changed === 1 ? "" : "s"} of text.`);
    const subs = textResult.substituted;
    if (subs.length) {
      const missing = [...new Set(subs.flatMap((x) => x.missing))];
      notes.push(
        `${subs.length} paragraph${subs.length === 1 ? " was" : "s were"} written in a similar standard font` +
          (missing.length
            ? `, because the document's font doesn't contain ${missing.slice(0, 8).map((c) => `"${c}"`).join(", ")}.`
            : " (bold was changed)."),
      );
    }
    if (textFailed) {
      notes.push(
        `${textFailed} paragraph${textFailed === 1 ? "" : "s"} couldn't be changed${redacted.size ? " (text on pages with a hide-content box can't be edited)" : ""}.`,
      );
    }
  }
  const boxNote = redacted.size
    ? `Content under the boxes was permanently removed. ${redacted.size === 1 ? "That page is" : `Those ${redacted.size} pages are`} now an image, so ${redacted.size === 1 ? "its" : "their"} text can't be selected.`
    : items.some((i) => i.type === "rect")
      ? "The boxes only cover content. The text underneath is still in the file and can be copied."
      : undefined;
  if (boxNote) notes.push(boxNote);
  return { files: [{ name: `${baseName(file)}-${suffix}.pdf`, blob: pdfBlob(await doc.save()) }], note: notes.join(" ") || undefined };
}

/* ---------------------------------- OCR ---------------------------------- */

export async function ocr(files: File[], opts: { lang: string }, onProgress?: Progress): Promise<ToolResult> {
  const { createWorker } = await import("tesseract.js");
  const worker = await createWorker(opts.lang || "eng");
  const sources: { label: string; get: () => Promise<HTMLCanvasElement | File> }[] = [];
  const docs = [];
  for (const file of files) {
    if (file.type === "application/pdf" || /\.pdf$/i.test(file.name)) {
      const doc = await openPdfjs(file);
      docs.push(doc);
      for (let n = 1; n <= doc.numPages; n++) {
        sources.push({ label: `${file.name} — page ${n}`, get: () => renderPageToCanvas(doc, n, 2.2) });
      }
    } else {
      sources.push({ label: file.name, get: async () => file });
    }
  }
  const parts: string[] = [];
  try {
    for (let i = 0; i < sources.length; i++) {
      const input = await sources[i].get();
      const { data } = await worker.recognize(input);
      parts.push(sources.length > 1 ? `===== ${sources[i].label} =====\n${data.text.trim()}` : data.text.trim());
      if (input instanceof HTMLCanvasElement) input.width = input.height = 0;
      onProgress?.(i + 1, sources.length);
    }
  } finally {
    await worker.terminate();
    for (const d of docs) await d.loadingTask.destroy();
  }
  const text = parts.join("\n\n");
  if (!text.trim()) throw new UserError("No text could be recognized. Try a clearer scan or another language.");
  const name = files.length === 1 ? baseName(files[0]) : "ocr";
  return {
    text,
    files: [{ name: `${name}-text.txt`, blob: new Blob([text], { type: "text/plain;charset=utf-8" }) }],
  };
}

