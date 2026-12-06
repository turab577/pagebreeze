import type { PDFDict, PDFNumber as PDFNumberT, PDFRawStream as PDFRawStreamT, PDFRef as PDFRefT } from "@cantoo/pdf-lib";
import {
  baseName,
  canvasToBlob,
  formatBytes,
  loadPdf,
  openPdfjs,
  PAGE_SIZES,
  pdfBlob,
  pdfLib,
  readBytes,
  renderPageToCanvas,
  type ToolResult,
  withoutJpegOrientation,
} from "./core";
import { carryStructure, cleanUpCopy } from "./carry";

type Progress = (done: number, total: number) => void;

function toGrayscale(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext("2d")!;
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const v = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    d[i] = d[i + 1] = d[i + 2] = v;
  }
  ctx.putImageData(img, 0, 0);
}

/** Re-render each page as a JPEG image inside a new PDF. */
export async function rasterizePdf(
  file: Blob,
  opts: { scale: number; quality: number; grayscale?: boolean; password?: string },
  onProgress?: Progress,
) {
  const { PDFDocument } = await pdfLib();
  const doc = await openPdfjs(file, opts.password);
  const out = await PDFDocument.create();
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    const { width, height } = page.getViewport({ scale: 1 });
    const canvas = await renderPageToCanvas(doc, n, opts.scale);
    if (opts.grayscale) toGrayscale(canvas);
    const jpg = await out.embedJpg(await readBytes(await canvasToBlob(canvas, "image/jpeg", opts.quality)));
    const p = out.addPage([width, height]);
    p.drawImage(jpg, { x: 0, y: 0, width, height });
    canvas.width = canvas.height = 0;
    onProgress?.(n, doc.numPages);
  }
  await doc.loadingTask.destroy();
  return out.save();
}

type PdfDoc = Awaited<ReturnType<typeof loadPdf>>;

/**
 * Re-encode the photos and scans inside a PDF as smaller JPEGs, in place.
 * Text, links, bookmarks, form fields and metadata are untouched because only
 * image streams change. Images that wouldn't get meaningfully smaller, or
 * whose format we can't safely round-trip (CMYK, 16-bit, masks, JPEG 2000,
 * fax and JBIG2 scans, custom Decode arrays), are left exactly as they were.
 */
async function recompressImages(
  doc: PdfDoc,
  opts: { maxSide: number; quality: number },
  onProgress?: Progress,
): Promise<number> {
  const { PDFName, PDFRawStream, PDFArray, PDFRef, PDFNumber, decodePDFRawStream } = await pdfLib();
  const N = (n: string) => PDFName.of(n);
  const ctx = doc.context;
  const objects = ctx.enumerateIndirectObjects();

  // Soft masks and stencil masks are images too, but must stay as they are.
  const masks = new Set<string>();
  for (const [, obj] of objects) {
    if (!(obj instanceof PDFRawStream)) continue;
    for (const key of ["SMask", "Mask"]) {
      const v = obj.dict.get(N(key));
      if (v instanceof PDFRef) masks.add(v.toString());
    }
  }

  const components = (dict: PDFDict): number => {
    const cs = dict.lookup(N("ColorSpace"));
    if (cs === N("DeviceRGB")) return 3;
    if (cs === N("DeviceGray")) return 1;
    if (cs instanceof PDFArray && cs.size() === 2 && cs.lookup(0) === N("ICCBased")) {
      const icc = cs.lookup(1);
      const n = icc instanceof PDFRawStream ? icc.dict.lookup(N("N")) : undefined;
      if (n instanceof PDFNumber && (n.asNumber() === 3 || n.asNumber() === 1)) return n.asNumber();
    }
    return 0;
  };
  const filterOf = (dict: PDFDict) => {
    const f = dict.lookup(N("Filter"));
    if (f instanceof PDFArray) return f.size() === 1 ? f.lookup(0) : undefined;
    return f;
  };

  const jobs = objects.filter(([ref, obj]) => {
    if (!(obj instanceof PDFRawStream) || masks.has(ref.toString())) return false;
    const d = obj.dict;
    if (d.lookup(N("Subtype")) !== N("Image")) return false;
    if (d.has(N("Decode")) || d.lookup(N("ImageMask"))?.toString() === "true") return false;
    const bpc = d.lookup(N("BitsPerComponent"));
    if (!(bpc instanceof PDFNumber) || bpc.asNumber() !== 8 || !components(d)) return false;
    const f = filterOf(d);
    if (f === N("DCTDecode")) return obj.contents.length > 20_000;
    // Lossless images (screenshots, diagrams): only large ones are worth turning into JPEG.
    return f === N("FlateDecode") && !d.has(N("DecodeParms")) && obj.contents.length > 100_000;
  });

  let saved = 0;
  for (let i = 0; i < jobs.length; i++) {
    const [ref, obj] = jobs[i] as [PDFRefT, PDFRawStreamT];
    const d = obj.dict;
    try {
      const w = (d.lookup(N("Width")) as PDFNumberT).asNumber();
      const h = (d.lookup(N("Height")) as PDFNumberT).asNumber();
      const comps = components(d);
      const isJpeg = filterOf(d) === N("DCTDecode");
      let source: CanvasImageSource;
      if (isJpeg) {
        // PDF viewers ignore EXIF rotation inside embedded JPEGs; browsers apply it.
        // Neutralise the tag so we decode the pixels exactly as the PDF shows them.
        source = await createImageBitmap(new Blob([withoutJpegOrientation(obj.contents) as BlobPart], { type: "image/jpeg" }));
      } else {
        const raw = decodePDFRawStream(obj).decode();
        if (raw.length < w * h * comps) continue;
        const rgba = new Uint8ClampedArray(w * h * 4);
        for (let p = 0, s = 0; p < w * h; p++, s += comps) {
          rgba[p * 4] = raw[s];
          rgba[p * 4 + 1] = raw[s + (comps === 3 ? 1 : 0)];
          rgba[p * 4 + 2] = raw[s + (comps === 3 ? 2 : 0)];
          rgba[p * 4 + 3] = 255;
        }
        source = await createImageBitmap(new ImageData(rgba, w, h));
      }
      const scale = Math.min(1, opts.maxSide / Math.max(w, h));
      const nw = Math.max(1, Math.round(w * scale));
      const nh = Math.max(1, Math.round(h * scale));
      const canvas = document.createElement("canvas");
      canvas.width = nw;
      canvas.height = nh;
      const c2d = canvas.getContext("2d")!;
      c2d.imageSmoothingQuality = "high";
      c2d.drawImage(source, 0, 0, nw, nh);
      if ("close" in source) source.close();
      const jpeg = await readBytes(await canvasToBlob(canvas, "image/jpeg", opts.quality));
      canvas.width = canvas.height = 0;
      // Lossy re-encoding must pay for itself.
      if (jpeg.length < obj.contents.length * (isJpeg ? 0.9 : 0.6)) {
        const dict = d.clone(ctx);
        dict.set(N("Width"), PDFNumber.of(nw));
        dict.set(N("Height"), PDFNumber.of(nh));
        dict.set(N("Filter"), N("DCTDecode"));
        dict.delete(N("DecodeParms"));
        // The canvas always produces an RGB JPEG.
        if (comps === 1) dict.set(N("ColorSpace"), N("DeviceRGB"));
        ctx.assign(ref, PDFRawStream.of(dict, jpeg));
        saved += obj.contents.length - jpeg.length;
      }
    } catch {
      // An image we can't decode is kept as it is.
    }
    onProgress?.(i + 1, jobs.length);
  }
  return saved;
}

export async function compressPdf(file: File, opts: { level: string }, onProgress?: Progress): Promise<ToolResult> {
  let bytes: Uint8Array;
  // Recommended and Strong shrink the images and keep everything else. Image-only
  // re-renders every page as a picture: smallest, but text is no longer selectable.
  const images: Record<string, { maxSide: number; quality: number }> = {
    recommended: { maxSide: 2200, quality: 0.72 },
    strong: { maxSide: 1500, quality: 0.55 },
  };
  const level = opts.level === "extreme" ? "extreme" : opts.level in images || opts.level === "lossless" ? opts.level : "recommended";
  if (level === "extreme") {
    bytes = await rasterizePdf(file, { scale: 0.85, quality: 0.3 }, onProgress);
  } else {
    const doc = await loadPdf(file);
    if (level !== "lossless") await recompressImages(doc, images[level], onProgress);
    doc.setProducer("PageBreeze");
    bytes = await doc.save({ useObjectStreams: true });
  }
  const before = file.size;
  const after = bytes.byteLength;
  if (after >= before * 0.99) {
    return {
      files: [{ name: `${baseName(file)}-compressed.pdf`, blob: file }],
      note:
        level === "extreme"
          ? `This PDF is already well optimized (${formatBytes(before)}), so it was left unchanged.`
          : `This PDF is already well optimized (${formatBytes(before)}), so it was left unchanged. "Image-only" can make it smaller, but the text will no longer be selectable.`,
    };
  }
  const pct = Math.round((1 - after / before) * 100);
  return {
    files: [{ name: `${baseName(file)}-compressed.pdf`, blob: pdfBlob(bytes) }],
    note:
      `Reduced from ${formatBytes(before)} to ${formatBytes(after)} (${pct}% smaller).` +
      (level === "extreme" ? " Pages are now images, so the text can't be selected or searched." : " Text, links and bookmarks are kept."),
  };
}

export async function grayscalePdf(file: File, opts: { quality: string }, onProgress?: Progress): Promise<ToolResult> {
  const scale = opts.quality === "high" ? 2.5 : opts.quality === "low" ? 1.2 : 1.8;
  const bytes = await rasterizePdf(file, { scale, quality: 0.82, grayscale: true }, onProgress);
  return { files: [{ name: `${baseName(file)}-grayscale.pdf`, blob: pdfBlob(bytes) }] };
}

export async function flattenPdf(file: File): Promise<ToolResult> {
  const doc = await loadPdf(file);
  const form = doc.getForm();
  const count = form.getFields().length;
  if (count) form.flatten();
  return {
    files: [{ name: `${baseName(file)}-flattened.pdf`, blob: pdfBlob(await doc.save()) }],
    note: count ? `Flattened ${count} form field(s).` : "No form fields found — the PDF was saved unchanged.",
  };
}

export async function repairPdf(file: File, _opts: unknown, onProgress?: Progress): Promise<ToolResult> {
  const { PDFDocument } = await pdfLib();
  const name = `${baseName(file)}-repaired.pdf`;
  try {
    const src = await PDFDocument.load(await readBytes(file), {
      ignoreEncryption: true,
      throwOnInvalidObject: false,
    });
    const out = await PDFDocument.create();
    const indexes = src.getPageIndices();
    const pages = await out.copyPages(src, indexes);
    pages.forEach((p) => out.addPage(p));
    if (!pages.length) throw new Error("no pages");
    await carryStructure(src, out, indexes, pages, { info: true });
    cleanUpCopy(await pdfLib(), out);
    return { files: [{ name, blob: pdfBlob(await out.save()) }], note: "Rebuilt the PDF structure." };
  } catch {
    // pdf.js is very tolerant of broken files: re-render what it can read.
    const bytes = await rasterizePdf(file, { scale: 2, quality: 0.85 }, onProgress);
    return {
      files: [{ name, blob: pdfBlob(bytes) }],
      note: "The structure was badly damaged, so the readable pages were re-rendered into a new PDF.",
    };
  }
}

export async function resizePdf(file: File, opts: { size: string; orientation: string }): Promise<ToolResult> {
  const { PDFDocument, degrees } = await pdfLib();
  const src = await loadPdf(file);
  const out = await PDFDocument.create();
  const [bw, bh] = PAGE_SIZES[opts.size] ?? PAGE_SIZES.a4;
  const embedded = await out.embedPages(src.getPages());
  src.getPages().forEach((srcPage, i) => {
    const e = embedded[i];
    const rot = srcPage.getRotation().angle % 180 !== 0;
    const ew = rot ? e.height : e.width;
    const eh = rot ? e.width : e.height;
    const landscape = opts.orientation === "landscape" || (opts.orientation === "auto" && ew > eh);
    const [pw, ph] = landscape ? [bh, bw] : [bw, bh];
    const s = Math.min(pw / ew, ph / eh);
    const page = out.addPage([pw, ph]);
    const w = ew * s;
    const h = eh * s;
    const x = (pw - w) / 2;
    const y = (ph - h) / 2;
    const angle = ((srcPage.getRotation().angle % 360) + 360) % 360;
    if (angle === 90) page.drawPage(e, { x, y: y + h, xScale: s, yScale: s, rotate: degrees(-90) });
    else if (angle === 270) page.drawPage(e, { x: x + w, y, xScale: s, yScale: s, rotate: degrees(90) });
    else page.drawPage(e, { x, y, xScale: s, yScale: s });
    if (angle === 180) page.setRotation(degrees(180));
  });
  return { files: [{ name: `${baseName(file)}-${opts.size}.pdf`, blob: pdfBlob(await out.save()) }] };
}

export async function cropPdf(
  file: File,
  opts: { top: number; right: number; bottom: number; left: number },
): Promise<ToolResult> {
  const doc = await loadPdf(file);
  const clamp = (v: number) => Math.min(45, Math.max(0, Number(v) || 0)) / 100;
  for (const page of doc.getPages()) {
    const { x, y, width, height } = page.getMediaBox();
    // Margins are given relative to what the reader sees, so account for rotation.
    const angle = ((page.getRotation().angle % 360) + 360) % 360;
    let [t, r, b, l] = [clamp(opts.top), clamp(opts.right), clamp(opts.bottom), clamp(opts.left)];
    if (angle === 90) [t, r, b, l] = [l, t, r, b];
    else if (angle === 180) [t, r, b, l] = [b, l, t, r];
    else if (angle === 270) [t, r, b, l] = [r, b, l, t];
    const nx = x + width * l;
    const ny = y + height * b;
    const nw = width * (1 - l - r);
    const nh = height * (1 - t - b);
    page.setMediaBox(nx, ny, nw, nh);
    page.setCropBox(nx, ny, nw, nh);
  }
  return { files: [{ name: `${baseName(file)}-cropped.pdf`, blob: pdfBlob(await doc.save()) }] };
}
