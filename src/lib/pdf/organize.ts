import {
  baseName,
  loadPdf,
  parsePageSet,
  parseRanges,
  pdfBlob,
  pdfLib,
  UserError,
  type OutputFile,
  type ToolResult,
} from "./core";
import { carryStructure, cleanUpCopy } from "./carry";

export async function mergePdfs(files: File[]): Promise<ToolResult> {
  if (files.length < 2) throw new UserError("Add at least two PDF files to merge.");
  const L = await pdfLib();
  const out = await L.PDFDocument.create();
  for (const [i, file] of files.entries()) {
    const src = await loadPdf(file);
    const indexes = src.getPageIndices();
    const pages = await out.copyPages(src, indexes);
    pages.forEach((p) => out.addPage(p));
    // Title and author come from the first file; bookmarks and forms from all of them.
    await carryStructure(src, out, indexes, pages, { info: i === 0, fieldSuffix: `_${i + 1}` });
  }
  cleanUpCopy(L, out);
  return { files: [{ name: "merged.pdf", blob: pdfBlob(await out.save()) }] };
}

/** A new PDF with the given pages, keeping metadata, bookmarks and form fields that apply to them. */
async function subset(src: Awaited<ReturnType<typeof loadPdf>>, indexes: number[], rotate?: number[]) {
  const L = await pdfLib();
  const out = await L.PDFDocument.create();
  const pages = await out.copyPages(src, indexes);
  pages.forEach((p, i) => {
    const r = rotate?.[i];
    if (r) p.setRotation(L.degrees((p.getRotation().angle + r + 360) % 360));
    out.addPage(p);
  });
  await carryStructure(src, out, indexes, pages, { info: true });
  cleanUpCopy(L, out);
  return pdfBlob(await out.save());
}

export async function splitPdf(
  file: File,
  opts: { mode: string; ranges: string; every: number },
): Promise<ToolResult> {
  const src = await loadPdf(file);
  const count = src.getPageCount();
  const name = baseName(file);
  let groups: number[][];
  if (opts.mode === "ranges") {
    groups = parseRanges(opts.ranges, count);
  } else if (opts.mode === "every") {
    const n = Math.max(1, Math.floor(opts.every || 1));
    groups = [];
    for (let i = 0; i < count; i += n) {
      groups.push(Array.from({ length: Math.min(n, count - i) }, (_, k) => i + k));
    }
  } else {
    groups = Array.from({ length: count }, (_, i) => [i]);
  }
  const outputs: OutputFile[] = [];
  for (const g of groups) {
    const label = g.length === 1 ? `${g[0] + 1}` : `${g[0] + 1}-${g[g.length - 1] + 1}`;
    outputs.push({ name: `${name}-pages-${label}.pdf`, blob: await subset(src, g) });
  }
  return { files: outputs };
}

export async function removePages(file: File, opts: { pages: string }): Promise<ToolResult> {
  const src = await loadPdf(file);
  const count = src.getPageCount();
  const remove = new Set(parseRanges(opts.pages, count).flat());
  const keep = src.getPageIndices().filter((i) => !remove.has(i));
  if (!keep.length) throw new UserError("You can't remove every page. Leave at least one.");
  return {
    files: [{ name: `${baseName(file)}-edited.pdf`, blob: await subset(src, keep) }],
    note: `Removed ${count - keep.length} page(s). ${keep.length} page(s) remain.`,
  };
}

export async function extractPages(file: File, opts: { pages: string; separate: boolean }): Promise<ToolResult> {
  const src = await loadPdf(file);
  const indexes = parseRanges(opts.pages, src.getPageCount()).flat();
  const name = baseName(file);
  if (opts.separate) {
    const outputs: OutputFile[] = [];
    for (const i of indexes) outputs.push({ name: `${name}-page-${i + 1}.pdf`, blob: await subset(src, [i]) });
    return { files: outputs };
  }
  return { files: [{ name: `${name}-extracted.pdf`, blob: await subset(src, indexes) }] };
}

export async function rotatePdf(file: File, opts: { angle: string; pages: string }): Promise<ToolResult> {
  const { degrees } = await pdfLib();
  const doc = await loadPdf(file);
  const set = parsePageSet(opts.pages, doc.getPageCount());
  const angle = parseInt(opts.angle, 10);
  doc.getPages().forEach((p, i) => {
    if (set.has(i)) p.setRotation(degrees((p.getRotation().angle + angle + 360) % 360));
  });
  return { files: [{ name: `${baseName(file)}-rotated.pdf`, blob: pdfBlob(await doc.save()) }] };
}

/** Used by the visual organizer: list of {index, rotate} in final order. */
export async function organizePdf(file: File, order: { index: number; rotate: number }[]): Promise<ToolResult> {
  if (!order.length) throw new UserError("Keep at least one page.");
  const src = await loadPdf(file);
  const blob = await subset(
    src,
    order.map((o) => o.index),
    order.map((o) => o.rotate),
  );
  return { files: [{ name: `${baseName(file)}-organized.pdf`, blob }] };
}
