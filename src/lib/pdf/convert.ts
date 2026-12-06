import type { Content, TDocumentDefinitions } from "pdfmake/interfaces";
import {
  baseName,
  canvasToBlob,
  extractLines,
  jpegOrientation,
  missingScriptNote,
  lineText,
  openPdfjs,
  parsePageSet,
  PAGE_SIZES,
  pdfBlob,
  pdfLib,
  readBytes,
  renderPageToCanvas,
  UserError,
  type OutputFile,
  type TextLine,
  type ToolResult,
} from "./core";

type Progress = (done: number, total: number) => void;

async function getPdfMake() {
  const mod = await import("pdfmake/build/pdfmake");
  const vfsMod = await import("pdfmake/build/vfs_fonts");
  const pdfMake = ((mod as { default?: unknown }).default ?? mod) as typeof import("pdfmake/build/pdfmake");
  const vfs = (vfsMod as { default?: unknown }).default ?? vfsMod;
  pdfMake.addVirtualFileSystem(vfs as never);
  return pdfMake;
}

async function makePdf(def: TDocumentDefinitions) {
  const pdfMake = await getPdfMake();
  return pdfMake.createPdf(def).getBlob();
}

/* ------------------------------- Word → PDF ------------------------------- */

function constrainImages(node: unknown, maxW: number) {
  if (Array.isArray(node)) {
    node.forEach((n) => constrainImages(n, maxW));
    return;
  }
  if (!node || typeof node !== "object") return;
  const n = node as Record<string, unknown>;
  if (typeof n.image === "string") {
    const w = typeof n.width === "number" ? n.width : maxW;
    const h = typeof n.height === "number" ? n.height : undefined;
    if (w > maxW) {
      n.width = maxW;
      if (h) n.height = (h * maxW) / w;
    } else if (!n.width) {
      n.fit = [maxW, 700];
    }
  }
  for (const key of ["stack", "columns", "ul", "ol", "text", "table", "body"]) {
    if (n[key] && typeof n[key] === "object") constrainImages(n[key], maxW);
  }
}

export async function wordToPdf(file: File, opts: { size: string }): Promise<ToolResult> {
  if (!/\.docx$/i.test(file.name)) {
    throw new UserError("Please choose a .docx file. Old .doc files must be saved as .docx first.");
  }
  const mammoth = await import("mammoth");
  const htmlToPdfmake = (await import("html-to-pdfmake")).default;
  let html: string;
  try {
    html = (await mammoth.convertToHtml({ arrayBuffer: await file.arrayBuffer() })).value;
  } catch {
    throw new UserError("Could not read this Word document. Make sure it is a valid .docx file.");
  }
  // pdfmake only supports JPEG and PNG images.
  html = html.replace(/<img[^>]+src="data:image\/(?!png|jpe?g)[^"]*"[^>]*>/gi, "");
  const content = htmlToPdfmake(html || "<p></p>", { window, tableAutoSize: true }) as Content;
  const [w] = PAGE_SIZES[opts.size] ?? PAGE_SIZES.a4;
  constrainImages(content, w - 112);
  const blob = await makePdf({
    pageSize: opts.size === "letter" ? "LETTER" : "A4",
    pageMargins: [56, 56, 56, 56],
    content,
    defaultStyle: { fontSize: 11, lineHeight: 1.25 },
  });
  const plain = new DOMParser().parseFromString(html, "text/html").body.textContent ?? "";
  return { files: [{ name: `${baseName(file)}.pdf`, blob }], note: missingScriptNote(plain) };
}

/* ------------------------------ Images → PDF ------------------------------ */

async function imageToEmbeddable(file: File): Promise<{ bytes: Uint8Array; type: "png" | "jpg" }> {
  if (/^image\/jpe?g$/i.test(file.type) || /\.jpe?g$/i.test(file.name)) {
    const bytes = await readBytes(file);
    if (jpegOrientation(bytes) === 1) return { bytes, type: "jpg" };
    // Rotated photo: let the browser apply the EXIF orientation, then re-encode.
    const bmp = await createImageBitmap(file, { imageOrientation: "from-image" }).catch(() => null);
    if (!bmp) return { bytes, type: "jpg" };
    const canvas = document.createElement("canvas");
    canvas.width = bmp.width;
    canvas.height = bmp.height;
    canvas.getContext("2d")!.drawImage(bmp, 0, 0);
    bmp.close();
    const upright = await readBytes(await canvasToBlob(canvas, "image/jpeg", 0.92));
    canvas.width = canvas.height = 0;
    return { bytes: upright, type: "jpg" };
  }
  if (file.type === "image/png" || /\.png$/i.test(file.name)) {
    return { bytes: await readBytes(file), type: "png" };
  }
  // Anything else the browser can decode (webp, gif, bmp, avif...) → PNG
  const bmp = await createImageBitmap(file).catch(() => {
    throw new UserError(`"${file.name}" is not a supported image.`);
  });
  const canvas = document.createElement("canvas");
  canvas.width = bmp.width;
  canvas.height = bmp.height;
  canvas.getContext("2d")!.drawImage(bmp, 0, 0);
  return { bytes: await readBytes(await canvasToBlob(canvas, "image/png")), type: "png" };
}

export async function imagesToPdf(
  files: File[],
  opts: { size: string; orientation: string; margin: string },
): Promise<ToolResult> {
  const { PDFDocument } = await pdfLib();
  const out = await PDFDocument.create();
  const margin = opts.margin === "large" ? 48 : opts.margin === "small" ? 20 : 0;
  for (const file of files) {
    const { bytes, type } = await imageToEmbeddable(file);
    const img = type === "jpg" ? await out.embedJpg(bytes).catch(async () => {
      // Some "jpg" files are actually PNG/WebP; fall back to re-encoding.
      const re = await imageToEmbeddable(new File([file], "x.webp", { type: "image/webp" }));
      return out.embedPng(re.bytes);
    }) : await out.embedPng(bytes);
    let pw: number, ph: number;
    if (opts.size === "fit") {
      pw = img.width + margin * 2;
      ph = img.height + margin * 2;
    } else {
      const [w, h] = PAGE_SIZES[opts.size] ?? PAGE_SIZES.a4;
      const landscape = opts.orientation === "landscape" || (opts.orientation === "auto" && img.width > img.height);
      [pw, ph] = landscape ? [h, w] : [w, h];
    }
    const page = out.addPage([pw, ph]);
    const s = Math.min((pw - margin * 2) / img.width, (ph - margin * 2) / img.height, opts.size === "fit" ? 1 : Infinity);
    const w = img.width * s;
    const h = img.height * s;
    page.drawImage(img, { x: (pw - w) / 2, y: (ph - h) / 2, width: w, height: h });
  }
  const name = files.length === 1 ? baseName(files[0]) : "images";
  return { files: [{ name: `${name}.pdf`, blob: pdfBlob(await out.save()) }] };
}

/* ------------------------------ Excel → PDF ------------------------------- */

export async function excelToPdf(file: File, opts: { orientation: string; gridlines: boolean }): Promise<ToolResult> {
  const XLSX = await import("xlsx");
  let wb;
  try {
    wb = XLSX.read(await file.arrayBuffer(), { type: "array", cellDates: true });
  } catch {
    throw new UserError("Could not read this spreadsheet.");
  }
  const content: Content[] = [];
  wb.SheetNames.forEach((sheetName, idx) => {
    const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[sheetName], {
      header: 1,
      raw: false,
      defval: "",
      blankrows: false,
    });
    if (!rows.length) return;
    const cols = Math.max(...rows.map((r) => r.length));
    const body = rows.map((r) =>
      Array.from({ length: cols }, (_, i) => ({ text: String(r[i] ?? ""), fontSize: cols > 10 ? 7 : 9 })),
    );
    content.push({
      text: sheetName,
      style: "sheet",
      ...(idx > 0 ? { pageBreak: "before" as const } : {}),
    });
    content.push({
      table: { headerRows: 1, body, widths: Array(cols).fill("auto") },
      layout: opts.gridlines ? undefined : "lightHorizontalLines",
    });
  });
  if (!content.length) throw new UserError("This spreadsheet is empty.");
  const blob = await makePdf({
    pageSize: "A4",
    pageOrientation: opts.orientation === "portrait" ? "portrait" : "landscape",
    pageMargins: [28, 32, 28, 32],
    content,
    styles: { sheet: { fontSize: 13, bold: true, margin: [0, 0, 0, 8] } },
  });
  const allText = JSON.stringify(content);
  return { files: [{ name: `${baseName(file)}.pdf`, blob }], note: missingScriptNote(allText) };
}

/* ------------------------------- Text → PDF ------------------------------- */

export async function textToPdf(files: File[], opts: { fontSize: number; size: string; mono: boolean }): Promise<ToolResult> {
  const outputs: OutputFile[] = [];
  let note: string | undefined;
  for (const file of files) {
    const text = await file.text();
    note ??= missingScriptNote(text);
    const blob = await makePdf({
      pageSize: opts.size === "letter" ? "LETTER" : "A4",
      pageMargins: [50, 50, 50, 50],
      content: [{ text: text || " ", preserveLeadingSpaces: true }],
      defaultStyle: { fontSize: Number(opts.fontSize) || 11, lineHeight: 1.3, characterSpacing: opts.mono ? 0.2 : 0 },
    });
    outputs.push({ name: `${baseName(file)}.pdf`, blob });
  }
  return { files: outputs, note };
}

/* ------------------------------ PDF → Images ------------------------------ */

export async function pdfToImages(
  file: File,
  opts: { format: "jpg" | "png"; quality: string; pages: string },
  onProgress?: Progress,
): Promise<ToolResult> {
  const doc = await openPdfjs(file);
  const set = parsePageSet(opts.pages ?? "", doc.numPages);
  const scale = opts.quality === "high" ? 3 : opts.quality === "low" ? 1 : 2;
  const outputs: OutputFile[] = [];
  const pages = [...set].sort((a, b) => a - b);
  let done = 0;
  for (const i of pages) {
    const canvas = await renderPageToCanvas(doc, i + 1, scale);
    const blob =
      opts.format === "png" ? await canvasToBlob(canvas, "image/png") : await canvasToBlob(canvas, "image/jpeg", 0.92);
    outputs.push({ name: `${baseName(file)}-page-${i + 1}.${opts.format}`, blob });
    canvas.width = canvas.height = 0;
    onProgress?.(++done, pages.length);
  }
  await doc.loadingTask.destroy();
  return { files: outputs };
}

/* ------------------------------- PDF → Text ------------------------------- */

export async function pdfToText(file: File, _o: unknown, onProgress?: Progress): Promise<ToolResult> {
  const doc = await openPdfjs(file);
  const parts: string[] = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const lines = await extractLines(doc, n);
    parts.push(lines.map(lineText).join("\n"));
    onProgress?.(n, doc.numPages);
  }
  await doc.loadingTask.destroy();
  const text = parts.join("\n\n");
  if (!text.trim()) {
    throw new UserError("No text found. This looks like a scanned PDF — try the OCR tool instead.");
  }
  return {
    text,
    files: [{ name: `${baseName(file)}.txt`, blob: new Blob([text], { type: "text/plain;charset=utf-8" }) }],
  };
}

/* ------------------------------- PDF → Word ------------------------------- */

export async function pdfToWord(file: File, _o: unknown, onProgress?: Progress): Promise<ToolResult> {
  const docx = await import("docx");
  const doc = await openPdfjs(file);
  const sections: import("docx").ISectionOptions[] = [];
  let anyText = false;
  for (let n = 1; n <= doc.numPages; n++) {
    const lines = await extractLines(doc, n);
    const paragraphs: import("docx").Paragraph[] = [];
    // Group consecutive lines into paragraphs based on vertical gaps.
    let current: typeof lines = [];
    const flush = () => {
      if (!current.length) return;
      const size = Math.round(Math.max(...current.map((l) => l.height)));
      const runs: import("docx").TextRun[] = [];
      current.forEach((line, li) => {
        line.items.forEach((it, ii) => {
          const prev = ii > 0 ? line.items[ii - 1] : null;
          const needsSpace = prev && it.x - (prev.x + prev.width) > it.size * 0.15 && !it.str.startsWith(" ");
          runs.push(
            new docx.TextRun({
              text: (needsSpace ? " " : "") + it.str,
              bold: it.bold,
              size: Math.max(12, Math.round(it.size * 2)),
            }),
          );
        });
        if (li < current.length - 1) runs.push(new docx.TextRun({ text: " " }));
      });
      paragraphs.push(
        new docx.Paragraph({
          children: runs,
          heading: size >= 20 ? docx.HeadingLevel.HEADING_1 : size >= 15 ? docx.HeadingLevel.HEADING_2 : undefined,
          spacing: { after: 160 },
        }),
      );
      current = [];
    };
    lines.forEach((line, i) => {
      const prev = lines[i - 1];
      if (prev) {
        const gap = prev.y - line.y;
        const sizeChange = Math.abs(prev.height - line.height) > 1.5;
        if (gap > Math.max(prev.height, line.height) * 1.6 || sizeChange) flush();
      }
      current.push(line);
    });
    flush();
    if (paragraphs.length) anyText = true;
    sections.push({ children: paragraphs.length ? paragraphs : [new docx.Paragraph("")] });
    onProgress?.(n, doc.numPages);
  }
  await doc.loadingTask.destroy();
  if (!anyText) {
    throw new UserError("No text found. This looks like a scanned PDF — use the OCR tool to extract its text.");
  }
  const out = new docx.Document({
    styles: { default: { document: { run: { font: "Calibri" } } } },
    sections,
  });
  const blob = await docx.Packer.toBlob(out);
  return { files: [{ name: `${baseName(file)}.docx`, blob }] };
}

/* ---------------------------- Table detection ----------------------------- */

/** Groups a page's text lines into rows and aligned columns (used by Excel and CSV export). */
export function linesToTable(lines: TextLine[]): string[][] {
  // Collect column start positions across the page to align cells.
  const rows: { x: number; text: string }[][] = lines.map((line) => {
    const cells: { x: number; text: string }[] = [];
    let cur: { x: number; text: string; end: number } | null = null;
    for (const it of line.items) {
      const gap = cur ? it.x - cur.end : Infinity;
      if (cur && gap < it.size * 0.9) {
        cur.text += (gap > it.size * 0.15 && !it.str.startsWith(" ") ? " " : "") + it.str;
        cur.end = it.x + it.width;
      } else {
        if (cur) cells.push({ x: cur.x, text: cur.text.trim() });
        cur = { x: it.x, text: it.str, end: it.x + it.width };
      }
    }
    if (cur) cells.push({ x: cur.x, text: cur.text.trim() });
    return cells.filter((c) => c.text);
  });
  const starts: number[] = [];
  rows.flat().map((c) => c.x).sort((a, b) => a - b).forEach((x) => {
    if (!starts.length || x - starts[starts.length - 1] > 12) starts.push(x);
  });
  return rows.map((cells) => {
    const row: string[] = [];
    for (const c of cells) {
      let col = 0;
      for (let i = 0; i < starts.length; i++) if (c.x >= starts[i] - 6) col = i;
      while (row[col] !== undefined && row[col] !== "") col++;
      row[col] = c.text;
    }
    return Array.from(row, (v) => v ?? "");
  });
}

/* ------------------------------ PDF → Excel ------------------------------- */

/**
 * Turn a cell's text into a number only when that loses nothing. IDs, ZIP
 * codes and phone numbers ("00123", "02134") keep their leading zeros, long
 * digit strings (card or account numbers) keep every digit, and odd comma
 * patterns ("1,2") stay text.
 */
export function toCellValue(v: string): string | number {
  const m = v.match(/^(-?)(\d{1,3}(?:,\d{3})+|\d+)?(\.\d+)?$/);
  if (!m || (!m[2] && !m[3])) return v;
  const [, , int = "", frac = ""] = m;
  const digits = int.replace(/,/g, "");
  if (digits.length > 1 && digits.startsWith("0")) return v;
  if (digits.length + frac.length - (frac ? 1 : 0) > 15) return v;
  return Number(v.replace(/,/g, ""));
}

export async function pdfToExcel(file: File, opts: { oneSheet: boolean }, onProgress?: Progress): Promise<ToolResult> {
  const XLSX = await import("xlsx");
  const doc = await openPdfjs(file);
  const wb = XLSX.utils.book_new();
  const all: string[][] = [];
  let any = false;
  for (let n = 1; n <= doc.numPages; n++) {
    const lines = await extractLines(doc, n);
    const aoa = linesToTable(lines);
    const typed = aoa.map((r) => r.map(toCellValue));
    if (aoa.length) any = true;
    if (opts.oneSheet) {
      all.push(...(typed as string[][]), []);
    } else {
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(typed.length ? typed : [[""]]), `Page ${n}`);
    }
    onProgress?.(n, doc.numPages);
  }
  await doc.loadingTask.destroy();
  if (!any) throw new UserError("No text found in this PDF. Scanned PDFs need OCR first.");
  if (opts.oneSheet) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(all), "Data");
  const buf = XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
  return {
    files: [
      {
        name: `${baseName(file)}.xlsx`,
        blob: new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }),
      },
    ],
  };
}

/* ---------------------------- PDF → PowerPoint ---------------------------- */

export async function pdfToPowerpoint(file: File, _o: unknown, onProgress?: Progress): Promise<ToolResult> {
  const PptxGenJS = (await import("pptxgenjs")).default;
  const doc = await openPdfjs(file);
  const first = (await doc.getPage(1)).getViewport({ scale: 1 });
  const pptx = new PptxGenJS();
  const W = 10;
  const H = (first.height / first.width) * W;
  pptx.defineLayout({ name: "PDF", width: W, height: H });
  pptx.layout = "PDF";
  for (let n = 1; n <= doc.numPages; n++) {
    const canvas = await renderPageToCanvas(doc, n, 2);
    const data = canvas.toDataURL("image/jpeg", 0.9);
    const ratio = canvas.height / canvas.width;
    const slide = pptx.addSlide();
    // Fit the page inside the slide, centered.
    let w = W;
    let h = W * ratio;
    if (h > H) {
      h = H;
      w = H / ratio;
    }
    slide.addImage({ data, x: (W - w) / 2, y: (H - h) / 2, w, h });
    canvas.width = canvas.height = 0;
    onProgress?.(n, doc.numPages);
  }
  await doc.loadingTask.destroy();
  const blob = (await pptx.write({ outputType: "blob" })) as Blob;
  return { files: [{ name: `${baseName(file)}.pptx`, blob }] };
}
