// PDF → HTML, Markdown, EPUB, CSV and WebP.
// All formats are built from the PDF's text layer, so scanned PDFs need OCR first.

import type { PDFDocumentProxy } from "pdfjs-dist";
import { linesToTable } from "./convert";
import {
  baseName,
  canvasToBlob,
  extractLines,
  openPdfjs,
  parsePageSet,
  renderPageToCanvas,
  UserError,
  type OutputFile,
  type TextLine,
  type ToolResult,
} from "./core";

type Progress = (done: number, total: number) => void;

const NO_TEXT = "No text found. This looks like a scanned PDF. Run it through the OCR tool first, then convert the result.";

/* --------------------------- Structure detection --------------------------- */

type Run = { text: string; bold: boolean };
export type Block = { type: "h1" | "h2" | "h3" | "p"; runs: Run[] };

function median(values: number[]) {
  if (!values.length) return 11;
  const v = [...values].sort((a, b) => a - b);
  return v[Math.floor(v.length / 2)];
}

/** Turns a line's positioned items into text runs, re-inserting the spaces pdf.js drops. */
function lineRuns(line: TextLine): Run[] {
  const runs: Run[] = [];
  let lastEnd: number | null = null;
  for (const it of line.items) {
    const gap = lastEnd === null ? 0 : it.x - lastEnd;
    const space = lastEnd !== null && gap > it.size * 0.15 && !it.str.startsWith(" ") ? " " : "";
    const prev = runs[runs.length - 1];
    if (prev && prev.bold === it.bold) prev.text += space + it.str;
    else runs.push({ text: space + it.str, bold: it.bold });
    lastEnd = it.x + it.width;
  }
  return runs;
}

/** Appends `next` to `runs`, joining words hyphenated across a line break. */
function joinLine(runs: Run[], next: Run[]) {
  const last = runs[runs.length - 1];
  const first = next[0];
  if (!last || !first) {
    runs.push(...next);
    return;
  }
  const hyphenated = /[a-z]-$/.test(last.text) && /^[a-z]/.test(first.text.trimStart());
  if (hyphenated) last.text = last.text.slice(0, -1);
  else if (!last.text.endsWith(" ")) last.text += " ";
  if (last.bold === first.bold) {
    last.text += first.text.trimStart();
    runs.push(...next.slice(1));
  } else {
    runs.push({ ...first, text: first.text.trimStart() }, ...next.slice(1));
  }
}

/** Reads a page and groups its lines into headings and paragraphs. */
async function pageBlocks(doc: PDFDocumentProxy, n: number, body: number): Promise<Block[]> {
  const lines = await extractLines(doc, n);
  const blocks: Block[] = [];
  let group: TextLine[] = [];

  const flush = () => {
    if (!group.length) return;
    const size = Math.max(...group.map((l) => l.height));
    const runs: Run[] = [];
    group.forEach((l) => joinLine(runs, lineRuns(l)));
    const text = runs.map((r) => r.text).join("").trim();
    if (text) {
      const allBold = runs.every((r) => r.bold || !r.text.trim());
      const short = text.length < 90 && group.length <= 2;
      const type: Block["type"] =
        size >= body * 1.6 ? "h1" : size >= body * 1.25 ? "h2" : allBold && short && !/[.:,;]$/.test(text) ? "h3" : "p";
      blocks.push({ type, runs: type === "p" ? runs : [{ text, bold: false }] });
    }
    group = [];
  };

  lines.forEach((line, i) => {
    const prev = lines[i - 1];
    if (prev) {
      const gap = prev.y - line.y;
      const sizeChange = Math.abs(prev.height - line.height) > 1.5;
      if (gap > Math.max(prev.height, line.height) * 1.6 || sizeChange) flush();
    }
    group.push(line);
  });
  flush();
  return blocks;
}

/** Extracts the whole document as pages of blocks, plus its title. */
async function extractDocument(file: File, onProgress?: Progress) {
  const doc = await openPdfjs(file);
  try {
    // Body size = the most common text size, sampled from up to 5 pages.
    const sizes: number[] = [];
    for (let n = 1; n <= Math.min(doc.numPages, 5); n++) {
      for (const l of await extractLines(doc, n)) for (const it of l.items) sizes.push(Math.round(it.size));
    }
    const body = median(sizes);

    const pages: Block[][] = [];
    for (let n = 1; n <= doc.numPages; n++) {
      pages.push(await pageBlocks(doc, n, body));
      onProgress?.(n, doc.numPages);
    }
    if (!pages.some((p) => p.length)) throw new UserError(NO_TEXT);

    let title = "";
    try {
      const meta = await doc.getMetadata();
      title = String((meta.info as { Title?: string })?.Title ?? "").trim();
    } catch {
      /* metadata is optional */
    }
    if (!title) {
      const firstHeading = pages.flat().find((b) => b.type !== "p");
      title = firstHeading ? firstHeading.runs.map((r) => r.text).join("") : baseName(file);
    }
    return { pages, title: title.slice(0, 200) };
  } finally {
    await doc.loadingTask.destroy();
  }
}

/* ---------------------------------- HTML ---------------------------------- */

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function blockHtml(b: Block) {
  const inner = b.runs
    .map((r) => (r.bold && r.text.trim() ? `<strong>${esc(r.text)}</strong>` : esc(r.text)))
    .join("")
    .trim();
  return `<${b.type}>${inner}</${b.type}>`;
}

export async function pdfToHtml(
  file: File,
  opts: { pageBreaks: boolean; styled: boolean },
  onProgress?: Progress,
): Promise<ToolResult> {
  const { pages, title } = await extractDocument(file, onProgress);
  const sep = opts.pageBreaks ? '\n<hr class="page-break">\n' : "\n";
  const body = pages.map((p) => p.map(blockHtml).join("\n")).join(sep);
  const css = opts.styled
    ? `
  <style>
    body { max-width: 46rem; margin: 3rem auto; padding: 0 1.25rem; font: 17px/1.65 Georgia, "Times New Roman", serif; color: #1f2937; }
    h1, h2, h3 { font-family: system-ui, -apple-system, "Segoe UI", sans-serif; line-height: 1.25; color: #111827; }
    h1 { font-size: 2rem; margin: 2.2rem 0 1rem; }
    h2 { font-size: 1.45rem; margin: 2rem 0 .75rem; }
    h3 { font-size: 1.1rem; margin: 1.6rem 0 .5rem; }
    p { margin: 0 0 1rem; }
    hr.page-break { border: 0; border-top: 1px dashed #d1d5db; margin: 2.5rem 0; }
    @media print { hr.page-break { break-after: page; border: 0; } }
  </style>`
    : "";
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(title)}</title>${css}
</head>
<body>
${body}
</body>
</html>
`;
  return {
    text: html,
    files: [{ name: `${baseName(file)}.html`, blob: new Blob([html], { type: "text/html;charset=utf-8" }) }],
  };
}

/* -------------------------------- Markdown -------------------------------- */

function mdEscape(s: string) {
  return s.replace(/([\\`*_[\]])/g, "\\$1").replace(/^(\s*)([#>+-]|\d+\.)(\s)/, "$1\\$2$3");
}

function blockMd(b: Block) {
  if (b.type !== "p") {
    const hashes = b.type === "h1" ? "#" : b.type === "h2" ? "##" : "###";
    return `${hashes} ${mdEscape(b.runs.map((r) => r.text).join("").trim())}`;
  }
  return b.runs
    .map((r) => {
      const t = mdEscape(r.text);
      if (!r.bold || !t.trim()) return t;
      // Keep surrounding spaces outside the ** markers.
      const lead = t.match(/^\s*/)![0];
      const trail = t.match(/\s*$/)![0];
      return `${lead}**${t.trim()}**${trail}`;
    })
    .join("")
    .trim();
}

export async function pdfToMarkdown(file: File, opts: { pageBreaks: boolean }, onProgress?: Progress): Promise<ToolResult> {
  const { pages } = await extractDocument(file, onProgress);
  const sep = opts.pageBreaks ? "\n\n---\n\n" : "\n\n";
  const md = pages.map((p) => p.map(blockMd).join("\n\n")).filter(Boolean).join(sep) + "\n";
  return {
    text: md,
    files: [{ name: `${baseName(file)}.md`, blob: new Blob([md], { type: "text/markdown;charset=utf-8" }) }],
  };
}

/* ---------------------------------- EPUB ---------------------------------- */

function xhtml(title: string, body: string) {
  return `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="en" xml:lang="en">
<head><meta charset="utf-8"/><title>${esc(title)}</title><link rel="stylesheet" type="text/css" href="style.css"/></head>
<body>
${body}
</body>
</html>
`;
}

export async function pdfToEpub(file: File, opts: { title: string; author: string }, onProgress?: Progress): Promise<ToolResult> {
  const { pages, title: detected } = await extractDocument(file, onProgress);
  const title = opts.title?.trim() || detected;
  const author = opts.author?.trim() || "Unknown";

  // Start a new chapter at every top-level heading; without headings, group 10 pages per chapter.
  const blocks = pages.flatMap((p, i) => p.map((b) => ({ b, page: i })));
  const byHeading = blocks.filter((x) => x.b.type === "h1").length >= 2;
  const chapters: { key: string; title: string; blocks: Block[] }[] = [];
  for (const { b, page } of blocks) {
    const chunk = Math.floor(page / 10);
    const key = byHeading ? "" : String(chunk);
    const startNew = !chapters.length || (byHeading ? b.type === "h1" : chapters[chapters.length - 1].key !== key);
    if (startNew) {
      const label = byHeading && b.type === "h1"
        ? b.runs.map((r) => r.text).join("")
        : byHeading
          ? title
          : `Pages ${chunk * 10 + 1}–${Math.min(chunk * 10 + 10, pages.length)}`;
      chapters.push({ key, title: label, blocks: [] });
    }
    chapters[chapters.length - 1].blocks.push(b);
  }
  if (chapters.length === 1) chapters[0].title = title;

  const JSZip = (await import("jszip")).default;
  const zip = new JSZip();
  // The mimetype entry must come first and be stored uncompressed.
  zip.file("mimetype", "application/epub+zip", { compression: "STORE" });
  zip.file(
    "META-INF/container.xml",
    `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>
</container>
`,
  );
  zip.file(
    "OEBPS/style.css",
    `body { font-family: serif; line-height: 1.55; margin: 0 4%; }
h1, h2, h3 { font-family: sans-serif; line-height: 1.25; page-break-after: avoid; }
p { margin: 0 0 .8em; text-align: left; }
`,
  );
  chapters.forEach((c, i) => {
    zip.file(`OEBPS/chapter-${i + 1}.xhtml`, xhtml(c.title, c.blocks.map(blockHtml).join("\n")));
  });
  const navItems = chapters.map((c, i) => `<li><a href="chapter-${i + 1}.xhtml">${esc(c.title)}</a></li>`).join("\n");
  zip.file(
    "OEBPS/nav.xhtml",
    xhtml("Contents", `<nav epub:type="toc" id="toc"><h1>Contents</h1><ol>\n${navItems}\n</ol></nav>`),
  );
  const uid = `urn:uuid:${crypto.randomUUID()}`;
  zip.file(
    "OEBPS/toc.ncx",
    `<?xml version="1.0" encoding="UTF-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">
<head><meta name="dtb:uid" content="${uid}"/></head>
<docTitle><text>${esc(title)}</text></docTitle>
<navMap>
${chapters.map((c, i) => `<navPoint id="n${i + 1}" playOrder="${i + 1}"><navLabel><text>${esc(c.title)}</text></navLabel><content src="chapter-${i + 1}.xhtml"/></navPoint>`).join("\n")}
</navMap>
</ncx>
`,
  );
  const modified = new Date().toISOString().replace(/\.\d+Z$/, "Z");
  zip.file(
    "OEBPS/content.opf",
    `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="bookid">${uid}</dc:identifier>
    <dc:title>${esc(title)}</dc:title>
    <dc:creator>${esc(author)}</dc:creator>
    <dc:language>en</dc:language>
    <meta property="dcterms:modified">${modified}</meta>
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
    <item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>
    <item id="css" href="style.css" media-type="text/css"/>
${chapters.map((_, i) => `    <item id="c${i + 1}" href="chapter-${i + 1}.xhtml" media-type="application/xhtml+xml"/>`).join("\n")}
  </manifest>
  <spine toc="ncx">
${chapters.map((_, i) => `    <itemref idref="c${i + 1}"/>`).join("\n")}
  </spine>
</package>
`,
  );
  const blob = await zip.generateAsync({ type: "blob", mimeType: "application/epub+zip" });
  return { files: [{ name: `${baseName(file)}.epub`, blob }] };
}

/* ----------------------------------- CSV ----------------------------------- */

function csvRow(cells: string[], delim: string) {
  return cells
    .map((c) => (c.includes(delim) || /["\r\n]/.test(c) || /^\s|\s$/.test(c) ? `"${c.replace(/"/g, '""')}"` : c))
    .join(delim);
}

export async function pdfToCsv(
  file: File,
  opts: { delimiter: string; perPage: boolean },
  onProgress?: Progress,
): Promise<ToolResult> {
  const delim = opts.delimiter === "semicolon" ? ";" : opts.delimiter === "tab" ? "\t" : ",";
  const ext = delim === "\t" ? "tsv" : "csv";
  const doc = await openPdfjs(file);
  const tables: string[][][] = [];
  try {
    for (let n = 1; n <= doc.numPages; n++) {
      tables.push(linesToTable(await extractLines(doc, n)));
      onProgress?.(n, doc.numPages);
    }
  } finally {
    await doc.loadingTask.destroy();
  }
  if (!tables.some((t) => t.length)) throw new UserError(NO_TEXT);

  // Pad rows so every line has the same number of columns.
  const toCsv = (rows: string[][]) => {
    const width = Math.max(1, ...rows.map((r) => r.length));
    // A UTF-8 byte-order mark lets Excel open accented characters correctly.
    return "\uFEFF" + rows.map((r) => csvRow([...r, ...Array(width - r.length).fill("")], delim)).join("\r\n") + "\r\n";
  };
  const type = `text/${ext === "tsv" ? "tab-separated-values" : "csv"};charset=utf-8`;

  if (opts.perPage) {
    const files: OutputFile[] = tables
      .map((t, i) => ({ t, i }))
      .filter(({ t }) => t.length)
      .map(({ t, i }) => ({ name: `${baseName(file)}-page-${i + 1}.${ext}`, blob: new Blob([toCsv(t)], { type }) }));
    return { files };
  }
  const all = tables.filter((t) => t.length).flatMap((t, i) => (i ? [[], ...t] : t));
  return { files: [{ name: `${baseName(file)}.${ext}`, blob: new Blob([toCsv(all)], { type }) }] };
}

/* ---------------------------------- WebP ---------------------------------- */

export async function pdfToWebp(
  file: File,
  opts: { quality: string; compression: string; pages: string },
  onProgress?: Progress,
): Promise<ToolResult> {
  const doc = await openPdfjs(file);
  try {
    const set = parsePageSet(opts.pages ?? "", doc.numPages);
    const scale = opts.quality === "high" ? 3 : opts.quality === "low" ? 1 : 2;
    const q = opts.compression === "lossless" ? 1 : opts.compression === "small" ? 0.7 : 0.88;
    const pages = [...set].sort((a, b) => a - b);
    const outputs: OutputFile[] = [];
    let done = 0;
    for (const i of pages) {
      const canvas = await renderPageToCanvas(doc, i + 1, scale);
      const blob = await canvasToBlob(canvas, "image/webp", q);
      canvas.width = canvas.height = 0;
      if (blob.type !== "image/webp") {
        throw new UserError(
          "Your browser can't create WebP images (Safari doesn't support it yet). Use PDF to PNG or PDF to JPG, or open this page in Chrome, Edge or Firefox.",
        );
      }
      outputs.push({ name: `${baseName(file)}-page-${i + 1}.webp`, blob });
      onProgress?.(++done, pages.length);
    }
    return { files: outputs };
  } finally {
    await doc.loadingTask.destroy();
  }
}
