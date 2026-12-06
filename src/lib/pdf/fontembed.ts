// Embedding a font file (from the user's computer) into a PDF, keeping only
// the glyphs needed, so edited text can be written in the document's exact
// typeface even when the PDF's own copy of the font lacks some letters.
//
// TrueType outlines (.ttf, and faces inside .ttc collections) are subset;
// CFF-flavoured OpenType (.otf) is embedded whole.

import type { PDFDocument, PDFRef } from "@cantoo/pdf-lib";
import { pdfLib } from "./core";

export type FontFace = {
  /** PostScript name from the font's name table */
  psName: string;
  fullName: string;
  unitsPerEm: number;
  numGlyphs: number;
  cff: boolean;
  /** Glyph id for a Unicode code point, or 0 */
  glyph: (cp: number) => number;
  /** Advance width in 1/1000 em */
  advance: (gid: number) => number;
  tables: Map<string, Uint8Array>;
  /** The original file, for CFF fonts embedded whole */
  file: Uint8Array;
};

const tag = (b: Uint8Array, o: number) => String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]);

function readName(t: Uint8Array | undefined, id: number): string {
  if (!t) return "";
  const dv = new DataView(t.buffer, t.byteOffset, t.byteLength);
  const count = dv.getUint16(2);
  const strings = dv.getUint16(4);
  let fallback = "";
  for (let k = 0; k < count; k++) {
    const r = 6 + k * 12;
    const platform = dv.getUint16(r);
    const nameId = dv.getUint16(r + 6);
    if (nameId !== id) continue;
    const len = dv.getUint16(r + 8);
    const off = strings + dv.getUint16(r + 10);
    const bytes = t.subarray(off, off + len);
    if (platform === 3 || platform === 0) {
      let s = "";
      for (let i = 0; i + 1 < bytes.length; i += 2) s += String.fromCharCode((bytes[i] << 8) | bytes[i + 1]);
      return s;
    }
    if (platform === 1 && !fallback) fallback = String.fromCharCode(...bytes);
  }
  return fallback;
}

/** Faces in a font file (one, or several for a .ttc collection). */
export function readFontFile(file: Uint8Array): FontFace[] {
  const dv = new DataView(file.buffer, file.byteOffset, file.byteLength);
  const offsets = tag(file, 0) === "ttcf" ? Array.from({ length: dv.getUint32(8) }, (_, k) => dv.getUint32(12 + k * 4)) : [0];
  const faces: FontFace[] = [];
  for (const start of offsets) {
    try {
      const face = readFace(file, dv, start);
      if (face) faces.push(face);
    } catch {
      /* skip a face we can't read */
    }
  }
  return faces;
}

function readFace(file: Uint8Array, dv: DataView, start: number): FontFace | null {
  const sig = dv.getUint32(start);
  if (sig !== 0x00010000 && sig !== 0x74727565 /* true */ && tag(file, start) !== "OTTO") return null;
  const tables = new Map<string, Uint8Array>();
  const n = dv.getUint16(start + 4);
  for (let k = 0; k < n; k++) {
    const r = start + 12 + k * 16;
    const off = dv.getUint32(r + 8);
    const len = dv.getUint32(r + 12);
    if (off + len <= file.length) tables.set(tag(file, r), file.subarray(off, off + len));
  }
  const head = tables.get("head");
  const hhea = tables.get("hhea");
  const hmtx = tables.get("hmtx");
  const maxp = tables.get("maxp");
  const cmap = tables.get("cmap");
  if (!head || !hhea || !hmtx || !maxp || !cmap) return null;
  const view = (t: Uint8Array) => new DataView(t.buffer, t.byteOffset, t.byteLength);
  const unitsPerEm = view(head).getUint16(18) || 1000;
  const numGlyphs = view(maxp).getUint16(4);
  const numHMetrics = view(hhea).getUint16(34);
  const hm = view(hmtx);
  const advance = (gid: number) => {
    const i = Math.min(gid, numHMetrics - 1);
    return i >= 0 && i * 4 + 2 <= hmtx.length ? (hm.getUint16(i * 4) * 1000) / unitsPerEm : 0;
  };

  // Unicode cmap: prefer full-repertoire (format 12) subtables.
  const cv = view(cmap);
  const subs: { p: number; e: number; off: number }[] = [];
  for (let k = 0; k < cv.getUint16(2); k++) {
    const r = 4 + k * 8;
    subs.push({ p: cv.getUint16(r), e: cv.getUint16(r + 2), off: cv.getUint32(r + 4) });
  }
  const rank = (s: { p: number; e: number }) =>
    s.p === 3 && s.e === 10 ? 0 : s.p === 0 && s.e >= 4 ? 1 : s.p === 3 && s.e === 1 ? 2 : s.p === 0 ? 3 : 9;
  const chosen = subs.filter((s) => rank(s) < 9).sort((a, b) => rank(a) - rank(b))[0];
  if (!chosen) return null;
  const st = chosen.off;
  const format = cv.getUint16(st);
  let glyph: (cp: number) => number;
  if (format === 12) {
    const groups = cv.getUint32(st + 12);
    glyph = (cp) => {
      let lo = 0;
      let hi = groups - 1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        const g = st + 16 + mid * 12;
        if (cp < cv.getUint32(g)) hi = mid - 1;
        else if (cp > cv.getUint32(g + 4)) lo = mid + 1;
        else return cv.getUint32(g + 8) + (cp - cv.getUint32(g));
      }
      return 0;
    };
  } else if (format === 4) {
    const segX2 = cv.getUint16(st + 6);
    const ends = st + 14;
    const starts = ends + segX2 + 2;
    const deltas = starts + segX2;
    const ranges = deltas + segX2;
    glyph = (cp) => {
      if (cp > 0xffff) return 0;
      for (let s = 0; s < segX2; s += 2) {
        if (cp > cv.getUint16(ends + s)) continue;
        const first = cv.getUint16(starts + s);
        if (cp < first) return 0;
        const delta = cv.getInt16(deltas + s);
        const ro = cv.getUint16(ranges + s);
        if (!ro) return (cp + delta) & 0xffff;
        const g = cv.getUint16(ranges + s + ro + (cp - first) * 2);
        return g ? (g + delta) & 0xffff : 0;
      }
      return 0;
    };
  } else return null;

  const name = tables.get("name");
  return {
    psName: readName(name, 6),
    fullName: readName(name, 4) || readName(name, 1),
    unitsPerEm,
    numGlyphs,
    cff: tables.has("CFF ") || tables.has("CFF2"),
    glyph: (cp) => {
      const g = glyph(cp);
      return g < numGlyphs ? g : 0;
    },
    advance,
    tables,
    file,
  };
}

/* ------------------------------ Matching -------------------------------- */

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/^[a-z]{6}\+/, "")
    .replace(/[^a-z0-9]/g, "")
    .replace(/(psmt|mt|ps)$/, "")
    .replace(/(regular|roman|normal|book)$/, "");

/** True when a font file's face is the font a PDF names (e.g. "Arial,Bold" ↔ "Arial-BoldMT"). */
export function sameFont(pdfName: string, face: { psName: string; fullName?: string }): boolean {
  const want = norm(pdfName);
  if (!want) return false;
  return norm(face.psName) === want || (!!face.fullName && norm(face.fullName) === want);
}

/* ------------------------------ Subsetting ------------------------------ */

const u16 = (v: number) => [(v >> 8) & 255, v & 255];
const u32 = (v: number) => [(v >>> 24) & 255, (v >> 16) & 255, (v >> 8) & 255, v & 255];

function checksum(b: Uint8Array) {
  let sum = 0;
  for (let i = 0; i < b.length; i += 4) {
    sum = (sum + (((b[i] << 24) | ((b[i + 1] ?? 0) << 16) | ((b[i + 2] ?? 0) << 8) | (b[i + 3] ?? 0)) >>> 0)) >>> 0;
  }
  return sum;
}

function buildSfnt(tables: Map<string, Uint8Array>): Uint8Array {
  const tags = [...tables.keys()].sort();
  const n = tags.length;
  const pow = 2 ** Math.floor(Math.log2(n));
  const header = [...u32(0x00010000), ...u16(n), ...u16(pow * 16), ...u16(Math.log2(pow)), ...u16(n * 16 - pow * 16)];
  let offset = 12 + n * 16;
  const dir: number[] = [];
  const bodies: Uint8Array[] = [];
  for (const t of tags) {
    const data = tables.get(t)!;
    const padded = new Uint8Array((data.length + 3) & ~3);
    padded.set(data);
    dir.push(...[...t].map((c) => c.charCodeAt(0)), ...u32(checksum(padded)), ...u32(offset), ...u32(data.length));
    bodies.push(padded);
    offset += padded.length;
  }
  const out = new Uint8Array(offset);
  out.set(header, 0);
  out.set(dir, 12);
  let o = 12 + n * 16;
  for (const b of bodies) {
    out.set(b, o);
    o += b.length;
  }
  // head.checkSumAdjustment
  const headAt = tags.indexOf("head");
  if (headAt >= 0) {
    const hv = new DataView(out.buffer);
    const headOff = hv.getUint32(12 + headAt * 16 + 8);
    hv.setUint32(headOff + 8, 0);
    hv.setUint32(headOff + 8, (0xb1b0afba - checksum(out)) >>> 0);
  }
  return out;
}

/** A TrueType font with only the given glyphs kept (glyph ids unchanged). */
function subsetTrueType(face: FontFace, keep: Set<number>): Uint8Array | null {
  const glyf = face.tables.get("glyf");
  const loca = face.tables.get("loca");
  const head = face.tables.get("head");
  if (!glyf || !loca || !head) return null;
  const long = new DataView(head.buffer, head.byteOffset).getInt16(50) === 1;
  const lv = new DataView(loca.buffer, loca.byteOffset, loca.byteLength);
  const at = (g: number) => (long ? lv.getUint32(g * 4) : lv.getUint16(g * 2) * 2);
  const gv = new DataView(glyf.buffer, glyf.byteOffset, glyf.byteLength);

  // Composite glyphs are built from other glyphs: keep those too.
  const all = new Set([0, ...keep]);
  const queue = [...all];
  while (queue.length) {
    const g = queue.pop()!;
    if (g >= face.numGlyphs) continue;
    const s = at(g);
    if (at(g + 1) - s < 10 || gv.getInt16(s) >= 0) continue;
    let p = s + 10;
    for (;;) {
      const flags = gv.getUint16(p);
      const comp = gv.getUint16(p + 2);
      if (!all.has(comp)) {
        all.add(comp);
        queue.push(comp);
      }
      p += 4 + (flags & 1 ? 4 : 2) + (flags & 8 ? 2 : flags & 0x40 ? 4 : flags & 0x80 ? 8 : 0);
      if (!(flags & 0x20)) break;
    }
  }

  const parts: Uint8Array[] = [];
  const newLoca = new Uint8Array((face.numGlyphs + 1) * 4);
  const nl = new DataView(newLoca.buffer);
  let off = 0;
  for (let g = 0; g < face.numGlyphs; g++) {
    nl.setUint32(g * 4, off);
    if (all.has(g)) {
      const data = glyf.subarray(at(g), at(g + 1));
      const padded = new Uint8Array((data.length + 3) & ~3);
      padded.set(data);
      parts.push(padded);
      off += padded.length;
    }
  }
  nl.setUint32(face.numGlyphs * 4, off);
  const newGlyf = new Uint8Array(off);
  let o = 0;
  for (const p of parts) {
    newGlyf.set(p, o);
    o += p.length;
  }
  const newHead = head.slice();
  new DataView(newHead.buffer).setInt16(50, 1);

  const tables = new Map<string, Uint8Array>();
  // PDF viewers look glyphs up by id, so the character map and glyph names aren't needed.
  for (const t of ["hhea", "hmtx", "maxp", "cvt ", "fpgm", "prep", "OS/2"]) {
    const v = face.tables.get(t);
    if (v) tables.set(t, v);
  }
  const post = face.tables.get("post");
  if (post && post.length >= 32) {
    const p = post.slice(0, 32);
    new DataView(p.buffer).setUint32(0, 0x00030000); // format 3: no glyph names
    tables.set("post", p);
  }
  tables.set("head", newHead);
  tables.set("loca", newLoca);
  tables.set("glyf", newGlyf);
  return buildSfnt(tables);
}

/* ------------------------------ Embedding ------------------------------- */

export type EmbeddedFont = {
  ref: PDFRef;
  /** Glyph id → text it draws (codes are glyph ids, 2 bytes) */
  codes: Map<number, string>;
  width: (gid: number) => number;
};

/**
 * Embeds `face` as a Type 0 font with Identity-H encoding, so codes are glyph
 * ids. Only glyphs for `chars` are kept (TrueType). Characters the font lacks
 * are left out of `codes`.
 */
export async function embedFace(doc: PDFDocument, face: FontFace, chars: Iterable<string>): Promise<EmbeddedFont | null> {
  const L = await pdfLib();
  const ctx = doc.context;
  const codes = new Map<number, string>();
  for (const ch of new Set(chars)) {
    const g = face.glyph(ch.codePointAt(0)!);
    if (g > 0) codes.set(g, ch);
  }
  if (!codes.size) return null;

  let fontFile: PDFRef;
  if (face.cff) {
    const stream = ctx.flateStream(face.file, { Subtype: "OpenType" });
    fontFile = ctx.register(stream);
  } else {
    const bytes = subsetTrueType(face, new Set(codes.keys()));
    if (!bytes) return null;
    fontFile = ctx.register(ctx.flateStream(bytes, { Length1: bytes.length }));
  }

  const tagName = `${String.fromCharCode(...Array.from({ length: 6 }, () => 65 + Math.floor(Math.random() * 26)))}+${face.psName.replace(/[^A-Za-z0-9-]/g, "") || "Font"}`;
  const os2 = face.tables.get("OS/2");
  const hhea = face.tables.get("hhea")!;
  const hv = new DataView(hhea.buffer, hhea.byteOffset);
  const scale = 1000 / face.unitsPerEm;
  const ascent = Math.round(hv.getInt16(4) * scale);
  const descent = Math.round(hv.getInt16(6) * scale);
  const capHeight = os2 && os2.length > 90 ? Math.round(new DataView(os2.buffer, os2.byteOffset).getInt16(88) * scale) : ascent;
  const descriptor = ctx.register(
    ctx.obj({
      Type: "FontDescriptor",
      FontName: tagName,
      Flags: 32,
      FontBBox: [-1000, descent - 200, 3000, ascent + 200],
      ItalicAngle: 0,
      Ascent: ascent,
      Descent: descent,
      CapHeight: capHeight,
      StemV: 80,
      [face.cff ? "FontFile3" : "FontFile2"]: fontFile,
    }),
  );
  const gids = [...codes.keys()].sort((a, b) => a - b);
  const W: (number | number[])[] = [];
  for (const g of gids) W.push(g, [Math.round(face.advance(g))]);
  const cidFont = ctx.register(
    ctx.obj({
      Type: "Font",
      Subtype: face.cff ? "CIDFontType0" : "CIDFontType2",
      BaseFont: tagName,
      CIDSystemInfo: { Registry: L.PDFString.of("Adobe"), Ordering: L.PDFString.of("Identity"), Supplement: 0 },
      FontDescriptor: descriptor,
      W,
      DW: 1000,
      ...(face.cff ? {} : { CIDToGIDMap: "Identity" }),
    }),
  );
  const hex = (n: number) => n.toString(16).padStart(4, "0");
  const utf16 = (s: string) =>
    [...s]
      .flatMap((c) => {
        const cp = c.codePointAt(0)!;
        if (cp < 0x10000) return [cp];
        const v = cp - 0x10000;
        return [0xd800 + (v >> 10), 0xdc00 + (v & 1023)];
      })
      .map(hex)
      .join("");
  const entries = gids.map((g) => `<${hex(g)}> <${utf16(codes.get(g)!)}>`);
  const blocks: string[] = [];
  for (let i = 0; i < entries.length; i += 100) {
    const chunk = entries.slice(i, i + 100);
    blocks.push(`${chunk.length} beginbfchar\n${chunk.join("\n")}\nendbfchar`);
  }
  const cmap = `/CIDInit /ProcSet findresource begin
12 dict begin
begincmap
/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def
/CMapName /Adobe-Identity-UCS def
/CMapType 2 def
1 begincodespacerange
<0000> <FFFF>
endcodespacerange
${blocks.join("\n")}
endcmap
CMapName currentdict /CMap defineresource pop
end
end`;
  const toUnicode = ctx.register(ctx.flateStream(new TextEncoder().encode(cmap)));
  const ref = ctx.register(
    ctx.obj({
      Type: "Font",
      Subtype: "Type0",
      BaseFont: tagName,
      Encoding: "Identity-H",
      DescendantFonts: [cidFont],
      ToUnicode: toUnicode,
    }),
  );
  return { ref, codes, width: (g) => face.advance(g) };
}

/* -------------------------- Fonts on this device ------------------------- */

export type LocalFontData = { postscriptName: string; fullName: string; family: string; style: string; blob: () => Promise<Blob> };

/** Whether this browser can read installed fonts (Chrome and Edge on desktop). */
export function canUseLocalFonts(): boolean {
  return typeof window !== "undefined" && "queryLocalFonts" in window;
}

/**
 * Installed fonts matching the given PDF font names. `queryLocalFonts` must be
 * called straight from a click (the browser asks for permission the first
 * time), so the caller passes its result in.
 */
export async function matchLocalFonts(names: string[], list: LocalFontData[]): Promise<Map<string, FontFace>> {
  const found = new Map<string, FontFace>();
  for (const name of names) {
    const hit = list.find((f) => sameFont(name, { psName: f.postscriptName, fullName: f.fullName }));
    if (!hit) continue;
    try {
      const bytes = new Uint8Array(await (await hit.blob()).arrayBuffer());
      const faces = readFontFile(bytes);
      const face = faces.find((f) => f.psName === hit.postscriptName) ?? faces.find((f) => sameFont(name, f)) ?? faces[0];
      if (face) found.set(name, face);
    } catch {
      /* unreadable font: skip */
    }
  }
  return found;
}
