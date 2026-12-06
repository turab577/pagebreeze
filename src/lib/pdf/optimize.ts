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
} from "./core";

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

export async function compressPdf(file: File, opts: { level: string }, onProgress?: Progress): Promise<ToolResult> {
  let bytes: Uint8Array;
  if (opts.level === "lossless") {
    const doc = await loadPdf(file);
    doc.setProducer("PageBreeze");
    bytes = await doc.save({ useObjectStreams: true });
  } else {
    const settings: Record<string, { scale: number; quality: number }> = {
      recommended: { scale: 1.5, quality: 0.6 },
      strong: { scale: 1.1, quality: 0.45 },
      extreme: { scale: 0.85, quality: 0.3 },
    };
    bytes = await rasterizePdf(file, settings[opts.level] ?? settings.recommended, onProgress);
  }
  const before = file.size;
  const after = bytes.byteLength;
  if (after >= before) {
    return {
      files: [{ name: `${baseName(file)}-compressed.pdf`, blob: file }],
      note: `This PDF is already well optimized (${formatBytes(before)}). Try a stronger level for a smaller file.`,
    };
  }
  const pct = Math.round((1 - after / before) * 100);
  return {
    files: [{ name: `${baseName(file)}-compressed.pdf`, blob: pdfBlob(bytes) }],
    note: `Reduced from ${formatBytes(before)} to ${formatBytes(after)} (${pct}% smaller).`,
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
    const pages = await out.copyPages(src, src.getPageIndices());
    pages.forEach((p) => out.addPage(p));
    if (!pages.length) throw new Error("no pages");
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
