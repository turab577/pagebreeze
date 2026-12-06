// Editing the text that is already in a PDF.
//
// A page's text is drawn by "show text" operators (Tj, TJ, ', ") inside its
// content stream. To edit a line we:
//   1. interpret the content stream to find every show-text operator, where it
//      starts on the page, its font, size and colour, and how far it moves the
//      text cursor;
//   2. group pdf.js's text items into lines, and attach to each line the
//      operators that draw it;
//   3. on save, cut exactly those operators out of the content stream (so the
//      old text is really gone, not covered) and write the new text in their
//      place with the document's own font, same size, colour and position.
//      Letters missing from the PDF's (subset) copy of the font come from the
//      full font when the user supplies it (installed font or font file, see
//      fontembed.ts); only otherwise is the closest standard font used.
// Removed operators are replaced by an empty TJ that moves the text cursor by
// the same amount, so any text drawn after them stays where it was.

import type { PDFDict, PDFDocument, PDFFont, PDFObject, PDFPage } from "@cantoo/pdf-lib";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { measureTextImage, needsUnicodeFont, pdfLib, renderTextImage, winAnsiSafe } from "./core";
import { wrapText } from "./wrap";
import { baseEncodingText, glyphNameToText, parseToUnicode, readTrueType } from "./fontmap";
import { embedFace, type EmbeddedFont, type FontFace } from "./fontembed";

type Lib = Awaited<ReturnType<typeof pdfLib>>;
type Matrix = [number, number, number, number, number, number];

const mul = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[1] * n[2],
  m[0] * n[1] + m[1] * n[3],
  m[2] * n[0] + m[3] * n[2],
  m[2] * n[1] + m[3] * n[3],
  m[4] * n[0] + m[5] * n[2] + n[4],
  m[4] * n[1] + m[5] * n[3] + n[5],
];
const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

/* ------------------------------ Tokenizer ------------------------------- */

type Val =
  | { t: "num"; v: number }
  | { t: "str"; v: Uint8Array }
  | { t: "name"; v: string }
  | { t: "arr"; v: Val[] }
  | { t: "dict" }
  | { t: "other" };

export type Op = { op: string; args: Val[]; start: number; end: number };

const WS = new Set([0, 9, 10, 12, 13, 32]);
const DELIM = new Set([40, 41, 60, 62, 91, 93, 123, 125, 47, 37]);

/** Splits a content stream into operators with their operands and byte ranges. */
export function parseContent(b: Uint8Array): Op[] {
  const ops: Op[] = [];
  let i = 0;
  const n = b.length;
  let args: Val[] = [];
  let argStart = -1;
  const stack: Val[][] = [];

  const skipWs = () => {
    while (i < n) {
      if (WS.has(b[i])) i++;
      else if (b[i] === 37) {
        while (i < n && b[i] !== 10 && b[i] !== 13) i++;
      } else break;
    }
  };
  const push = (v: Val, start: number) => {
    if (stack.length) stack[stack.length - 1].push(v);
    else {
      if (argStart < 0) argStart = start;
      args.push(v);
    }
  };
  const literal = (): Uint8Array => {
    i++; // (
    const out: number[] = [];
    let depth = 1;
    while (i < n) {
      const c = b[i++];
      if (c === 92) {
        const e = b[i++];
        if (e === 110) out.push(10);
        else if (e === 114) out.push(13);
        else if (e === 116) out.push(9);
        else if (e === 98) out.push(8);
        else if (e === 102) out.push(12);
        else if (e === 13) {
          if (b[i] === 10) i++;
        } else if (e === 10) {
          /* line continuation */
        } else if (e >= 48 && e <= 55) {
          let v = e - 48;
          for (let k = 0; k < 2 && b[i] >= 48 && b[i] <= 55; k++) v = v * 8 + (b[i++] - 48);
          out.push(v & 255);
        } else out.push(e);
      } else if (c === 40) {
        depth++;
        out.push(c);
      } else if (c === 41) {
        if (--depth === 0) break;
        out.push(c);
      } else out.push(c);
    }
    return Uint8Array.from(out);
  };
  const hex = (): Uint8Array => {
    i++; // <
    const digits: number[] = [];
    while (i < n && b[i] !== 62) {
      const c = b[i++];
      const v = c >= 48 && c <= 57 ? c - 48 : c >= 65 && c <= 70 ? c - 55 : c >= 97 && c <= 102 ? c - 87 : -1;
      if (v >= 0) digits.push(v);
    }
    i++; // >
    if (digits.length % 2) digits.push(0);
    const out = new Uint8Array(digits.length / 2);
    for (let k = 0; k < out.length; k++) out[k] = digits[2 * k] * 16 + digits[2 * k + 1];
    return out;
  };
  const word = () => {
    const s = i;
    while (i < n && !WS.has(b[i]) && !DELIM.has(b[i])) i++;
    return String.fromCharCode(...b.subarray(s, i));
  };

  while (i < n) {
    skipWs();
    if (i >= n) break;
    const start = i;
    const c = b[i];
    if (c === 40) push({ t: "str", v: literal() }, start);
    else if (c === 60 && b[i + 1] === 60) {
      // Dictionary operand (marked-content properties): skip to the matching >>.
      let depth = 0;
      while (i < n) {
        if (b[i] === 60 && b[i + 1] === 60) {
          depth++;
          i += 2;
        } else if (b[i] === 62 && b[i + 1] === 62) {
          depth--;
          i += 2;
          if (!depth) break;
        } else if (b[i] === 40) literal();
        else i++;
      }
      push({ t: "dict" }, start);
    } else if (c === 60) push({ t: "str", v: hex() }, start);
    else if (c === 91) {
      i++;
      stack.push([]);
      if (stack.length === 1 && argStart < 0) argStart = start;
    } else if (c === 93) {
      i++;
      const arr = stack.pop() ?? [];
      push({ t: "arr", v: arr }, start);
    } else if (c === 47) {
      i++;
      push({ t: "name", v: word() }, start);
    } else if (c === 41 || c === 62 || c === 123 || c === 125) {
      i++; // stray delimiter
    } else {
      const w = word();
      if (!w) {
        i++;
        continue;
      }
      if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(w)) push({ t: "num", v: parseFloat(w) }, start);
      else if (w === "true" || w === "false" || w === "null") push({ t: "other" }, start);
      else if (stack.length) push({ t: "other" }, start);
      else {
        ops.push({ op: w, args, start: argStart < 0 ? start : argStart, end: i });
        args = [];
        argStart = -1;
        if (w === "BI") {
          // Inline image: skip its binary data up to "EI".
          while (i < n) {
            if (b[i] === 73 && b[i + 1] === 68 && WS.has(b[i + 2])) {
              i += 3;
              break;
            }
            i++;
          }
          while (i < n) {
            if (WS.has(b[i]) && b[i + 1] === 69 && b[i + 2] === 73 && (i + 3 >= n || WS.has(b[i + 3]) || DELIM.has(b[i + 3]))) {
              i += 3;
              break;
            }
            i++;
          }
          ops.push({ op: "EI", args: [], start, end: i });
        }
      }
    }
  }
  return ops;
}

/* ----------------------------- Font widths ------------------------------ */

type FontInfo = {
  bytes: 1 | 2;
  /** Glyph width in 1/1000 text space units, or null when unknown. */
  width: (code: number) => number | null;
  baseFont: string;
  serif: boolean;
  mono: boolean;
  italic: boolean;
  bold: boolean;
  /** Same key = same typeface and style (several pieces of one font share it) */
  key: string;
  /** Codes whose glyph is in the file's copy of the font, with the text each draws. */
  codes: Map<number, string>;
  /** Codes that draw known text but might not have a glyph (allowed once seen in use). */
  maybe: Map<number, string>;
  /** Codes this font was actually drawn with on the page: they surely have glyphs. */
  used: Set<number>;
};

function fontInfo(L: Lib, dict: PDFDict | undefined): FontInfo | null {
  if (!dict) return null;
  const N = (s: string) => L.PDFName.of(s);
  const num = (o: PDFObject | undefined) => (o instanceof L.PDFNumber ? o.asNumber() : undefined);
  const base = dict.lookup(N("BaseFont"));
  const rawBase = base instanceof L.PDFName ? base.decodeText() : "";
  const baseFont = rawBase.replace(/^[A-Z]{6}\+/, "");
  const subtype = dict.lookup(N("Subtype"));
  let descriptor = dict.lookup(N("FontDescriptor"));
  let info: Pick<FontInfo, "bytes" | "width">;
  let cid: PDFDict | undefined;

  if (subtype === N("Type0")) {
    const enc = dict.lookup(N("Encoding"));
    const encName = enc instanceof L.PDFName ? enc.decodeText() : "";
    // Identity and the predefined CJK CMaps used by most PDFs use 2-byte codes.
    if (!/^(Identity-[HV]|Uni.*-UCS2-[HV]|Uni.*-UTF16-[HV])$/.test(encName)) return null;
    const kids = dict.lookup(N("DescendantFonts"));
    const kid = kids instanceof L.PDFArray ? kids.lookup(0) : undefined;
    if (!(kid instanceof L.PDFDict)) return null;
    cid = kid;
    descriptor = kid.lookup(N("FontDescriptor"));
    const dw = num(kid.lookup(N("DW"))) ?? 1000;
    const widths = new Map<number, number>();
    const w = kid.lookup(N("W"));
    if (w instanceof L.PDFArray) {
      const a = w.asArray().map((_, k) => w.lookup(k));
      for (let k = 0; k < a.length; ) {
        const first = num(a[k]);
        const next = a[k + 1];
        if (first === undefined) break;
        if (next instanceof L.PDFArray) {
          next.asArray().forEach((_, j) => widths.set(first + j, num(next.lookup(j)) ?? dw));
          k += 2;
        } else {
          const last = num(next);
          const width = num(a[k + 2]);
          if (last === undefined || width === undefined) break;
          for (let c = first; c <= last && c - first < 65536; c++) widths.set(c, width);
          k += 3;
        }
      }
    }
    // With Identity encoding the code is the CID.
    info = { bytes: 2, width: (c) => widths.get(c) ?? dw };
  } else if (subtype === N("Type3")) {
    // Widths are in glyph space; FontMatrix maps them to text space (usually 1/1000).
    const fm = dict.lookup(N("FontMatrix"));
    const scaleX = fm instanceof L.PDFArray ? num(fm.lookup(0)) : undefined;
    const widths = dict.lookup(N("Widths"));
    if (!scaleX || !(widths instanceof L.PDFArray)) return null;
    const first = num(dict.lookup(N("FirstChar"))) ?? 0;
    const ws = widths.asArray().map((_, k) => num(widths.lookup(k)) ?? 0);
    info = { bytes: 1, width: (c) => (ws[c - first] ?? 0) * scaleX * 1000 };
  } else {
    const first = num(dict.lookup(N("FirstChar"))) ?? 0;
    const widths = dict.lookup(N("Widths"));
    const missing = descriptor instanceof L.PDFDict ? num(descriptor.lookup(N("MissingWidth"))) ?? 0 : 0;
    if (widths instanceof L.PDFArray) {
      const ws = widths.asArray().map((_, k) => num(widths.lookup(k)) ?? missing);
      info = { bytes: 1, width: (c) => ws[c - first] ?? missing };
    } else {
      // The 14 standard fonts don't store widths in the file; pdf-lib ships their metrics.
      const std = standardFontName(baseFont);
      if (!std) return null;
      const metrics = L.StandardFontEmbedder.for(std as never);
      const cp1252 = new TextDecoder("windows-1252");
      const cache = new Map<number, number | null>();
      info = {
        bytes: 1,
        width: (c) => {
          if (!cache.has(c)) {
            try {
              cache.set(c, metrics.widthOfTextAtSize(cp1252.decode(Uint8Array.of(c)), 1000));
            } catch {
              cache.set(c, null);
            }
          }
          return cache.get(c)!;
        },
      };
    }
  }

  const flags = descriptor instanceof L.PDFDict ? num(descriptor.lookup(N("Flags"))) ?? 0 : 0;
  const weight = descriptor instanceof L.PDFDict ? num(descriptor.lookup(N("FontWeight"))) ?? 0 : 0;
  const descName = descriptor instanceof L.PDFDict ? descriptor.lookup(N("FontName")) : undefined;
  const rawDesc = descName instanceof L.PDFName ? descName.decodeText() : "";
  // Type 3 fonts have no BaseFont; Chrome names their pieces in the descriptor,
  // where the subset prefix tells the weights apart.
  const isType3 = subtype === N("Type3");
  let name = baseFont || rawDesc.replace(/^[A-Z]{6}\+/, "");
  // Chrome names every weight of a variable font "-Regular"; use the real weight.
  if (isType3 && weight >= 600 && /Regular$/.test(name)) name = name.replace(/Regular$/, weight >= 700 ? "Bold" : "SemiBold");
  const key = isType3 ? (rawDesc ? `${rawDesc}|${weight}` : "") : `${baseFont}|${flags & 0x40040}|${weight}`;
  const { codes, maybe } = fontCodes(L, dict, subtype === N("Type0") ? "Type0" : subtype instanceof L.PDFName ? subtype.decodeText() : "", {
    descriptor: descriptor instanceof L.PDFDict ? descriptor : undefined,
    cid,
    subset: /^[A-Z]{6}\+/.test(rawBase),
    symbolic: !!(flags & 4) && !(flags & 32),
    baseFont,
    width: info.width,
  });
  return {
    ...info,
    baseFont: name,
    key,
    mono: !!(flags & 1) || /courier|mono|consol|menlo/i.test(name),
    serif: (!!(flags & 2) || /times|serif|georgia|garamond|cambria|book|minion|palatino/i.test(name)) && !/sans/i.test(name),
    italic: !!(flags & 64) || /italic|oblique/i.test(name),
    bold: !!(flags & 0x40000) || weight >= 600 || (!isType3 && /bold|black|heavy|semibold|demi/i.test(name)),
    codes,
    maybe,
    used: new Set(),
  };
}

/**
 * Which codes of a font can be drawn, and what text each one draws. A code is
 * only offered when we are confident the glyph exists in the file's copy of
 * the font (subset fonts keep just the letters the document used).
 */
function fontCodes(
  L: Lib,
  dict: PDFDict,
  subtype: string,
  o: {
    descriptor?: PDFDict;
    cid?: PDFDict;
    subset: boolean;
    symbolic: boolean;
    baseFont: string;
    width: (c: number) => number | null;
  },
): { codes: Map<number, string>; maybe: Map<number, string> } {
  const N = (s: string) => L.PDFName.of(s);
  const codes = new Map<number, string>();
  const maybe = new Map<number, string>();
  const streamBytes = (s: PDFObject | undefined) => {
    if (!(s instanceof L.PDFRawStream)) return null;
    try {
      return L.decodePDFRawStream(s).decode();
    } catch {
      return null;
    }
  };

  let toUni: Map<number, string> | null = null;
  const tu = streamBytes(dict.lookup(N("ToUnicode")));
  if (tu) toUni = parseToUnicode(new TextDecoder("latin1").decode(tu));

  // Simple fonts: base encoding plus Differences.
  let baseEnc = "";
  const diffs = new Map<number, string>();
  const enc = dict.lookup(N("Encoding"));
  if (enc instanceof L.PDFName) baseEnc = enc.decodeText();
  else if (enc instanceof L.PDFDict) {
    const be = enc.lookup(N("BaseEncoding"));
    if (be instanceof L.PDFName) baseEnc = be.decodeText();
    const d = enc.lookup(N("Differences"));
    if (d instanceof L.PDFArray) {
      let c = 0;
      for (let k = 0; k < d.size(); k++) {
        const v = d.lookup(k);
        if (v instanceof L.PDFNumber) c = v.asNumber();
        else if (v instanceof L.PDFName) diffs.set(c++, v.decodeText());
      }
    }
  }
  const symbolFont = /^(Symbol|ZapfDingbats)/i.test(o.baseFont);
  if (!baseEnc && !o.symbolic && !symbolFont && subtype !== "Type3") {
    baseEnc = subtype === "TrueType" ? "WinAnsiEncoding" : "StandardEncoding";
  }

  const candidates = new Map<number, string>();
  if (subtype === "Type0") {
    toUni?.forEach((t, c) => candidates.set(c, t));
  } else {
    for (let c = 0; c < 256; c++) {
      const t =
        toUni?.get(c) ??
        (diffs.has(c) ? glyphNameToText(diffs.get(c)!) : baseEnc && !symbolFont ? baseEncodingText(baseEnc, c) : undefined);
      if (t) candidates.set(c, t);
    }
  }
  const realText = (t: string) => t.length > 0 && !/[\u0000-\u001f�]/.test(t);

  const file =
    o.descriptor &&
    (["FontFile", "FontFile2", "FontFile3"] as const).map((k) => [k, o.descriptor!.lookup(N(k))] as const).find(([, v]) => v);

  // Type 3: a code draws something only if its glyph procedure exists.
  if (subtype === "Type3") {
    const procs = dict.lookup(N("CharProcs"));
    for (const [c, t] of candidates) {
      const name = diffs.get(c);
      if (name && procs instanceof L.PDFDict && procs.has(N(name)) && realText(t)) codes.set(c, t);
    }
    return { codes, maybe };
  }

  // Not embedded: the viewer supplies the whole font. Embedded in full: every glyph is there.
  if (!file || !o.subset) {
    for (const [c, t] of candidates) if (realText(t) && ((o.width(c) ?? 1) > 0 || /^\s$/.test(t))) codes.set(c, t);
    return { codes, maybe };
  }

  // Subset TrueType: check the glyph really has an outline.
  if (file[0] === "FontFile2") {
    const bytes = streamBytes(file[1]);
    const tt = bytes && readTrueType(bytes);
    if (tt) {
      let cidToGid: ((c: number) => number) | null = null;
      if (subtype === "Type0") {
        const map = o.cid?.lookup(N("CIDToGIDMap"));
        const mb = streamBytes(map);
        cidToGid = mb ? (c) => (c * 2 + 1 < mb.length ? (mb[c * 2] << 8) | mb[c * 2 + 1] : 0) : (c) => c;
      }
      for (const [c, t] of candidates) {
        if (!realText(t)) continue;
        let gid: number | undefined;
        if (cidToGid) gid = cidToGid(c);
        else if (tt.hasCmap(3, 0)) gid = tt.lookup(3, 0, 0xf000 + c) ?? tt.lookup(3, 0, c);
        else if (tt.hasCmap(3, 1)) gid = tt.lookup(3, 1, t.codePointAt(0)!);
        else if (tt.hasCmap(1, 0)) gid = tt.lookup(1, 0, c);
        if (gid === undefined || gid <= 0 || gid >= tt.numGlyphs) continue;
        if (tt.hasOutline(gid) || /^\s$/.test(t)) codes.set(c, t);
      }
      return { codes, maybe };
    }
  }

  // Subset Type 1 / CFF: ToUnicode entries and Differences list the glyphs kept.
  for (const [c, t] of candidates) {
    if (!realText(t)) continue;
    const listed = toUni?.has(c) || diffs.has(c);
    const w = o.width(c);
    if (listed && (w === null || w > 0 || /^\s$/.test(t))) codes.set(c, t);
    else maybe.set(c, t);
  }
  return { codes, maybe };
}

/** Character → code for the font, preferring codes the page already uses. */
function encoder(font: FontInfo): Map<string, number> {
  const out = new Map<string, number>();
  const add = (c: number, t: string, force: boolean) => {
    const ch = t.normalize("NFC");
    if ([...ch].length !== 1) return;
    if (force || !out.has(ch)) out.set(ch, c);
  };
  for (const [c, t] of font.codes) add(c, t, false);
  for (const c of font.used) {
    const t = font.codes.get(c) ?? font.maybe.get(c);
    if (t) add(c, t, true);
  }
  return out;
}

/** Characters this font can draw from the file's own copy. */
export function fontCharset(font: FontInfo | null): string {
  return font ? [...encoder(font).keys()].join("") : "";
}

/** Maps a BaseFont to one of the 12 standard Latin fonts (including common aliases like Arial). */
function standardFontName(base: string): string | null {
  const b = base.replace(/[\s,-]/g, "").toLowerCase();
  const bold = /bold|black|heavy/.test(b);
  const italic = /italic|oblique/.test(b);
  const pick = (names: [string, string, string, string]) => names[(bold ? 1 : 0) + (italic ? 2 : 0)];
  if (/^(helvetica|arial)/.test(b)) return pick(["Helvetica", "Helvetica-Bold", "Helvetica-Oblique", "Helvetica-BoldOblique"]);
  if (/^times/.test(b)) return pick(["Times-Roman", "Times-Bold", "Times-Italic", "Times-BoldItalic"]);
  if (/^courier/.test(b)) return pick(["Courier", "Courier-Bold", "Courier-Oblique", "Courier-BoldOblique"]);
  return null;
}

/* ----------------------------- Interpreter ------------------------------ */

/** One show-text operator: where it starts (PDF user space) and how to remove it. */
export type ShowOp = {
  start: number;
  end: number;
  x: number;
  y: number;
  /** x where it ends, or null if the font's widths are unknown */
  endX: number | null;
  horizontal: boolean;
  size: number;
  color: [number, number, number];
  font: FontInfo | null;
  /** Bytes that replace the operator: same cursor movement, nothing drawn. */
  replacement: string;
  /** Text state when the operator runs, to write new text the same way. */
  fontName: string;
  Tfs: number;
  Th: number;
  Tc: number;
  Tw: number;
  /** Cursor movement in unscaled text space, or null if unknown */
  advance: number | null;
  /** Operators that must precede the replacement (for ' and ") */
  prefix: string;
  /** Content-stream source that sets the current fill colour (to restore it) */
  fillSrc: string;
  /** Text matrix × CTM where the operator starts: text space → page space */
  tm: Matrix;
};

type State = {
  ctm: Matrix;
  fill: [number, number, number];
  fillSpace: string;
  fillSrc: string;
  csSrc: string;
  Tc: number;
  Tw: number;
  Th: number;
  TL: number;
  Trise: number;
  Tfs: number;
  font: string;
};

const fmt = (v: number) => (Math.abs(v) < 1e-6 ? "0" : String(Math.round(v * 1000) / 1000));

/** The page's content streams joined into one buffer, decoded. */
export function pageContent(L: Lib, page: PDFPage): Uint8Array | null {
  const contents = page.node.Contents();
  if (!contents) return new Uint8Array();
  const streams = contents instanceof L.PDFArray ? contents.asArray().map((r) => page.doc.context.lookup(r)) : [contents];
  const parts: Uint8Array[] = [];
  for (const s of streams) {
    if (!(s instanceof L.PDFRawStream)) return null;
    try {
      parts.push(L.decodePDFRawStream(s).decode());
    } catch {
      return null; // a filter we can't decode
    }
  }
  const total = parts.reduce((a, p) => a + p.length + 1, 0);
  const out = new Uint8Array(total);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
    out[o++] = 10; // streams are concatenated with whitespace between them
  }
  return out;
}

export async function analyzePage(doc: PDFDocument, pageIndex: number): Promise<{ content: Uint8Array; shows: ShowOp[] } | null> {
  const L = await pdfLib();
  const N = (s: string) => L.PDFName.of(s);
  const page = doc.getPage(pageIndex);
  const content = pageContent(L, page);
  if (!content) return null;
  const resources = page.node.Resources();
  const fonts = resources?.lookup(N("Font"));
  const fontCache = new Map<string, FontInfo | null>();
  const getFont = (name: string) => {
    if (!fontCache.has(name)) {
      const d = fonts instanceof L.PDFDict ? fonts.lookup(N(name)) : undefined;
      fontCache.set(name, d instanceof L.PDFDict ? fontInfo(L, d) : null);
    }
    return fontCache.get(name)!;
  };

  let gs: State = { ctm: IDENTITY, fill: [0, 0, 0], fillSpace: "DeviceGray", fillSrc: "0 g", csSrc: "", Tc: 0, Tw: 0, Th: 1, TL: 0, Trise: 0, Tfs: 0, font: "" };
  const saved: State[] = [];
  let Tm: Matrix = IDENTITY;
  let Tlm: Matrix = IDENTITY;
  const shows: ShowOp[] = [];
  const nums = (args: Val[]) => args.map((a) => (a.t === "num" ? a.v : NaN));
  const cmyk = (c: number, m: number, y: number, k: number): [number, number, number] => [
    (1 - c) * (1 - k),
    (1 - m) * (1 - k),
    (1 - y) * (1 - k),
  ];

  /** Draws (virtually) a string or TJ array: records the operator, advances Tm. */
  const show = (o: Op, parts: Val[], prefix: string) => {
    const font = getFont(gs.font);
    const trm = mul(mul([1, 0, 0, 1, 0, gs.Trise], Tm), gs.ctm);
    const scale = Math.hypot(trm[0], trm[1]);
    const horizontal = Math.abs(trm[1]) < 1e-3 * scale && Math.abs(trm[2]) < 1e-3 * Math.hypot(trm[2], trm[3]) + 1e-9 && trm[0] > 0;
    // Total horizontal displacement in unscaled text space.
    let advance: number | null = 0;
    for (const p of parts) {
      if (p.t === "num") {
        advance! -= (p.v / 1000) * gs.Tfs * gs.Th;
      } else if (p.t === "str") {
        if (!font) {
          advance = null;
          break;
        }
        const bytes = p.v;
        for (let k = 0; k + font.bytes - 1 < bytes.length; k += font.bytes) {
          const code = font.bytes === 2 ? (bytes[k] << 8) | bytes[k + 1] : bytes[k];
          font.used.add(code);
          const w = font.width(code);
          if (w === null) {
            advance = null;
            break;
          }
          const spacing = gs.Tc + (font.bytes === 1 && code === 32 ? gs.Tw : 0);
          advance! += ((w / 1000) * gs.Tfs + spacing) * gs.Th;
        }
        if (advance === null) break;
      }
    }
    const replacement =
      advance !== null && gs.Tfs * gs.Th
        ? `${prefix}[${fmt((-advance * 1000) / (gs.Tfs * gs.Th))}] TJ`
        : prefix.trim(); // unknown width: drop it; later text on the same line may shift
    const endPt = advance !== null ? mul([1, 0, 0, 1, advance, gs.Trise], mul(Tm, gs.ctm)) : null;
    shows.push({
      start: o.start,
      end: o.end,
      x: trm[4],
      y: trm[5],
      endX: endPt ? endPt[4] : null,
      horizontal,
      size: Math.abs(gs.Tfs) * scale,
      color: gs.fill,
      font,
      replacement: replacement ? ` ${replacement} ` : " ",
      fontName: gs.font,
      Tfs: gs.Tfs,
      Th: gs.Th,
      Tc: gs.Tc,
      Tw: gs.Tw,
      advance,
      prefix,
      fillSrc: gs.fillSrc,
      tm: mul(Tm, gs.ctm),
    });
    if (advance !== null) Tm = mul([1, 0, 0, 1, advance, 0], Tm);
  };

  const dec = new TextDecoder("latin1");
  const src = (o: Op) => dec.decode(content.subarray(o.start, o.end));
  for (const o of parseContent(content)) {
    const a = o.args;
    if (o.op === "g" || o.op === "rg" || o.op === "k") gs.fillSrc = src(o);
    else if (o.op === "cs") gs.csSrc = gs.fillSrc = src(o);
    else if (o.op === "sc" || o.op === "scn") gs.fillSrc = `${gs.csSrc} ${src(o)}`;
    switch (o.op) {
      case "q":
        saved.push({ ...gs });
        break;
      case "Q":
        gs = saved.pop() ?? gs;
        break;
      case "cm": {
        const m = nums(a);
        if (m.length === 6 && m.every(Number.isFinite)) gs.ctm = mul(m as Matrix, gs.ctm);
        break;
      }
      case "g":
        gs.fill = [a[0]?.t === "num" ? a[0].v : 0, a[0]?.t === "num" ? a[0].v : 0, a[0]?.t === "num" ? a[0].v : 0];
        gs.fillSpace = "DeviceGray";
        break;
      case "rg": {
        const m = nums(a);
        if (m.length === 3) gs.fill = [m[0], m[1], m[2]];
        gs.fillSpace = "DeviceRGB";
        break;
      }
      case "k": {
        const m = nums(a);
        if (m.length === 4) gs.fill = cmyk(m[0], m[1], m[2], m[3]);
        gs.fillSpace = "DeviceCMYK";
        break;
      }
      case "cs":
        gs.fillSpace = a[0]?.t === "name" ? a[0].v : "";
        gs.fill = [0, 0, 0];
        break;
      case "sc":
      case "scn": {
        const m = nums(a).filter(Number.isFinite);
        if (m.length === 1) gs.fill = [m[0], m[0], m[0]];
        else if (m.length === 3) gs.fill = [m[0], m[1], m[2]];
        else if (m.length === 4) gs.fill = cmyk(m[0], m[1], m[2], m[3]);
        break;
      }
      case "BT":
        Tm = Tlm = IDENTITY;
        break;
      case "Tc":
        if (a[0]?.t === "num") gs.Tc = a[0].v;
        break;
      case "Tw":
        if (a[0]?.t === "num") gs.Tw = a[0].v;
        break;
      case "Tz":
        if (a[0]?.t === "num") gs.Th = a[0].v / 100;
        break;
      case "TL":
        if (a[0]?.t === "num") gs.TL = a[0].v;
        break;
      case "Ts":
        if (a[0]?.t === "num") gs.Trise = a[0].v;
        break;
      case "Tf":
        if (a[0]?.t === "name") gs.font = a[0].v;
        if (a[1]?.t === "num") gs.Tfs = a[1].v;
        break;
      case "Td":
      case "TD": {
        const m = nums(a);
        if (m.length === 2 && m.every(Number.isFinite)) {
          if (o.op === "TD") gs.TL = -m[1];
          Tlm = mul([1, 0, 0, 1, m[0], m[1]], Tlm);
          Tm = Tlm;
        }
        break;
      }
      case "Tm": {
        const m = nums(a);
        if (m.length === 6 && m.every(Number.isFinite)) Tm = Tlm = m as Matrix;
        break;
      }
      case "T*":
        Tlm = mul([1, 0, 0, 1, 0, -gs.TL], Tlm);
        Tm = Tlm;
        break;
      case "Tj":
        if (a[0]?.t === "str") show(o, [a[0]], "");
        break;
      case "TJ":
        if (a[0]?.t === "arr") show(o, a[0].v, "");
        break;
      case "'":
        Tlm = mul([1, 0, 0, 1, 0, -gs.TL], Tlm);
        Tm = Tlm;
        if (a[0]?.t === "str") show(o, [a[0]], "T* ");
        break;
      case '"': {
        if (a[0]?.t === "num") gs.Tw = a[0].v;
        if (a[1]?.t === "num") gs.Tc = a[1].v;
        Tlm = mul([1, 0, 0, 1, 0, -gs.TL], Tlm);
        Tm = Tlm;
        if (a[2]?.t === "str") show(o, [a[2]], `${fmt(gs.Tw)} Tw ${fmt(gs.Tc)} Tc T* `);
        break;
      }
    }
  }
  return { content, shows };
}

/* ------------------------------- Lines ---------------------------------- */

/** A line of existing text. Coordinates are PDF user space. */
export type TextLine = {
  id: string;
  page: number;
  text: string;
  x0: number;
  x1: number;
  baseline: number;
  size: number;
  color: string;
  bold: boolean;
  italic: boolean;
  family: "sans" | "serif" | "mono";
  /** The line's font as named in the file (e.g. "Calibri-Bold") */
  fontName: string;
  /** Characters that can be written with the line's own font, from the file */
  charset: string;
  /** Box on the displayed page as fractions (0-1), for the editor overlay */
  box: { x: number; y: number; w: number; h: number };
};

/**
 * A paragraph: consecutive lines in the same style that the user edits as one
 * piece of text. Edited text is re-wrapped to the paragraph's width.
 */
export type TextBlock = TextLine & {
  lines: TextLine[];
  /** Right edge where text wraps (PDF user space) */
  frameRight: number;
  /** Distance between baselines */
  leading: number;
  /** Where lines after the first start (the first may be indented) */
  contX: number;
  /** Lines (except the last of each paragraph) are stretched to the full width */
  justified: boolean;
  /** Advance width of each character the font has, in em, for wrapping previews */
  widths: Record<string, number>;
  /** Display geometry as fractions of the page: wrap width and line step */
  frame: { w: number; step: number };
};

const toHex = (c: [number, number, number]) =>
  `#${c.map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, "0")).join("")}`;

/** The operator whose font the line is mostly written in. */
function mainOp(ops: ShowOp[]): ShowOp {
  const len = (o: ShowOp) => (o.font ? (o.endX ?? o.x) - o.x + 1e-3 : -1);
  return ops.reduce((best, o) => (len(o) > len(best) ? o : best), ops[0]);
}

/**
 * Fonts a line's new text may be written with: its main font first, then
 * other copies of the same font (Chrome and some tools split one font into
 * several pieces, each holding a few letters).
 */
function lineFonts(shows: ShowOp[], ops: ShowOp[]): ShowOp[] {
  const main = mainOp(ops);
  if (!main.font) return [];
  const out: ShowOp[] = [main];
  const seen = new Set<FontInfo>([main.font]);
  const add = (o: ShowOp) => {
    if (o.font && !seen.has(o.font) && o.font.key && o.font.key === main.font!.key && o.font.bytes === main.font!.bytes) {
      seen.add(o.font);
      out.push(o);
    }
  };
  ops.forEach(add);
  shows.forEach(add);
  return out;
}

/** Characters the line's font(s) can draw from the file's own copy. */
function lineCharset(fonts: ShowOp[]): string {
  return [...new Set(fonts.flatMap((o) => [...fontCharset(o.font)]))].join("");
}

/** The operators that draw a line, or null if they also draw text outside it. */
function opsForLine(shows: ShowOp[], line: { x0: number; x1: number; baseline: number; size: number }) {
  const tol = Math.max(1, line.size * 0.35);
  const mine = shows.filter(
    (s) => s.horizontal && Math.abs(s.y - line.baseline) < tol && s.x >= line.x0 - tol && s.x <= line.x1 - 0.1,
  );
  if (!mine.length) return null;
  // An operator that runs past the end of the line would take other text with it.
  if (mine.some((s) => s.endX !== null && s.endX > line.x1 + line.size)) return null;
  return mine;
}

/** The operators of every line of a block, or null if any line can't be found. */
function opsForBlock(shows: ShowOp[], block: TextBlock) {
  const all: ShowOp[] = [];
  for (const l of block.lines) {
    const ops = opsForLine(shows, l);
    if (!ops) return null;
    all.push(...ops);
  }
  return all;
}

/**
 * Lines of existing text on a page that can be edited. Lines drawn in ways we
 * can't safely rewrite (inside form objects, rotated, unknown encodings
 * mixed with other text) are left out.
 */
export async function editableLines(pdf: PDFDocumentProxy, doc: PDFDocument, pageIndex: number): Promise<TextLine[]> {
  return (await pageText(pdf, doc, pageIndex)).lines;
}

async function pageText(pdf: PDFDocumentProxy, doc: PDFDocument, pageIndex: number) {
  const analysis = await analyzePage(doc, pageIndex);
  const page = await pdf.getPage(pageIndex + 1);
  const viewport = page.getViewport({ scale: 1 });
  const lines: TextLine[] = [];
  if (!analysis) return { lines, analysis, viewport };
  const tc = await page.getTextContent();
  type Item = { str: string; x: number; y: number; w: number; size: number };
  const items: Item[] = [];
  for (const raw of tc.items) {
    if (!("str" in raw)) continue;
    // Characters the font can't map come through as NUL; they aren't real text.
    const str = raw.str.replace(/\u0000/g, "");
    if (!str.trim()) continue;
    const [a, b, c, d, e, f] = raw.transform as number[];
    if (Math.abs(b) > 1e-3 * Math.abs(a) || Math.abs(c) > 1e-3 * Math.abs(d) || a <= 0) continue; // horizontal only
    items.push({ str, x: e, y: f, w: raw.width, size: Math.abs(d) || raw.height || 10 });
  }
  items.sort((p, q) => q.y - p.y || p.x - q.x);

  // Group items on the same baseline that are close together (not separate columns).
  const groups: Item[][] = [];
  for (const it of items) {
    const g = groups.find((grp) => {
      const last = grp[grp.length - 1];
      return Math.abs(last.y - it.y) < Math.max(1, it.size * 0.3) && it.x - (last.x + last.w) < it.size * 1.5 && it.x >= last.x;
    });
    if (g) g.push(it);
    else groups.push([it]);
  }

  for (const g of groups) {
    const x0 = Math.min(...g.map((i) => i.x));
    const x1 = Math.max(...g.map((i) => i.x + i.w));
    const baseline = g[0].y;
    const size = Math.max(...g.map((i) => i.size));
    const ops = opsForLine(analysis.shows, { x0, x1, baseline, size });
    if (!ops) continue;
    let text = "";
    let end = -Infinity;
    for (const i of g) {
      if (text && i.x - end > i.size * 0.15 && !text.endsWith(" ") && !i.str.startsWith(" ")) text += " ";
      text += i.str;
      end = i.x + i.w;
    }
    const font = mainOp(ops).font;
    const [vx0, vy0] = viewport.convertToViewportPoint(x0, baseline - size * 0.25) as number[];
    const [vx1, vy1] = viewport.convertToViewportPoint(x1, baseline + size * 0.9) as number[];
    lines.push({
      id: `${pageIndex}:${Math.round(baseline * 10)}:${Math.round(x0 * 10)}`,
      page: pageIndex,
      text: text.trim(),
      x0,
      x1,
      baseline,
      size: Math.round(size * 10) / 10,
      color: toHex(ops[0].color),
      bold: !!font?.bold,
      italic: !!font?.italic,
      family: font?.mono ? "mono" : font?.serif ? "serif" : "sans",
      fontName: font?.baseFont ?? "",
      charset: lineCharset(lineFonts(analysis.shows, ops)),
      box: {
        x: Math.min(vx0, vx1) / viewport.width,
        y: Math.min(vy0, vy1) / viewport.height,
        w: Math.abs(vx1 - vx0) / viewport.width,
        h: Math.abs(vy1 - vy0) / viewport.height,
      },
    });
  }
  page.cleanup();
  return { lines, analysis, viewport };
}

/**
 * Paragraphs of editable text on a page. Consecutive lines with the same font,
 * size and colour, evenly spaced and in the same column, form one paragraph.
 */
export async function editableBlocks(pdf: PDFDocumentProxy, doc: PDFDocument, pageIndex: number): Promise<TextBlock[]> {
  const { lines, analysis, viewport } = await pageText(pdf, doc, pageIndex);
  if (!analysis || !lines.length) return [];
  const sorted = [...lines].sort((a, b) => b.baseline - a.baseline || a.x0 - b.x0);
  const groups: TextLine[][] = [];
  for (const l of sorted) {
    const g = [...groups].reverse().find((grp) => {
      const last = grp[grp.length - 1];
      if (last.fontName !== l.fontName || Math.abs(last.size - l.size) > 0.6 || last.color !== l.color || last.bold !== l.bold) return false;
      const gap = last.baseline - l.baseline;
      if (gap < last.size * 0.9 || gap > last.size * 2) return false;
      if (l.x0 >= last.x1 || last.x0 >= l.x1) return false; // different columns
      // Another line in between (e.g. a different style) ends the paragraph.
      const between = sorted.some(
        (o) => o.baseline < last.baseline - 0.5 && o.baseline > l.baseline + 0.5 && o.x0 < l.x1 && l.x0 < o.x1,
      );
      if (between) return false;
      if (grp.length >= 2) {
        const lead = grp[grp.length - 2].baseline - last.baseline;
        if (Math.abs(gap - lead) > l.size * 0.15) return false;
        if (Math.abs(l.x0 - last.x0) > 1.5) return false;
      } else if (Math.abs(l.x0 - last.x0) > l.size * 3) return false;
      return true;
    });
    if (g) g.push(l);
    else groups.push([l]);
  }

  const leftMargin = Math.min(...lines.map((l) => l.x0));
  const blocks: TextBlock[] = [];
  for (const g of groups) {
    const first = g[0];
    const maxX1 = Math.max(...g.map((l) => l.x1));
    // Text wraps at the right edge of its column (the widest line starting at
    // the same place), or the page margin for a lone line.
    const column = lines.filter((o) => !g.includes(o) && Math.abs(o.x0 - first.x0) < first.size * 1.5);
    let frameRight =
      g.length >= 2 || column.length
        ? Math.max(maxX1 + 0.5, ...column.map((o) => o.x1))
        : Math.max(maxX1, viewport.viewBox[2] - leftMargin);
    frameRight = Math.min(frameRight, viewport.viewBox[2] - 4);
    if (frameRight < maxX1) frameRight = maxX1;
    const leading = g.length >= 2 ? (first.baseline - g[g.length - 1].baseline) / (g.length - 1) : first.size * 1.2;
    const contX = g.length >= 2 ? g[1].x0 : first.x0;

    // Join the lines back into text. A line that ends well before the right
    // edge (with room for the next word) was a deliberate line break.
    let text = "";
    g.forEach((l, i) => {
      if (i === 0) {
        text = l.text;
        return;
      }
      const prev = g[i - 1];
      const avg = (prev.x1 - prev.x0) / Math.max(1, prev.text.length);
      const nextWord = l.text.split(" ")[0];
      // When unsure, keep the original break: a line ending without punctuation
      // followed by one starting with a capital is usually a separate item.
      const hard =
        prev.x1 + (nextWord.length + 1) * avg < frameRight - 1 || (/[\p{L}\p{N}]$/u.test(prev.text) && /^\p{Lu}/u.test(l.text));
      text += hard ? "\n" : prev.text.endsWith("-") ? "" : " ";
      text += l.text;
    });
    const justified =
      g.length >= 3 &&
      !text.includes("\n") &&
      g.slice(0, -1).filter((l) => Math.abs(l.x1 - frameRight) < 2).length >= Math.ceil((g.length - 1) * 0.8);

    const ops = opsForLine(analysis.shows, first);
    const font = ops ? mainOp(ops).font : null;
    const widths: Record<string, number> = {};
    if (font) {
      for (const [ch, code] of encoder(font)) {
        const w = font.width(code);
        if (w !== null) widths[ch] = w / 1000;
      }
    }
    const [bx0, by0] = viewport.convertToViewportPoint(first.x0, first.baseline) as number[];
    const [bx1, by1] = viewport.convertToViewportPoint(frameRight, first.baseline - leading) as number[];
    const boxes = g.map((l) => l.box);
    const top = Math.min(...boxes.map((b) => b.y));
    const left = Math.min(...boxes.map((b) => b.x));
    blocks.push({
      ...first,
      text,
      x1: maxX1,
      lines: g,
      frameRight,
      leading,
      contX,
      justified,
      widths,
      frame: { w: Math.abs(bx1 - bx0) / viewport.width, step: Math.abs(by1 - by0) / viewport.height },
      box: {
        x: left,
        y: top,
        w: Math.max(...boxes.map((b) => b.x + b.w)) - left,
        h: Math.max(...boxes.map((b) => b.y + b.h)) - top,
      },
    });
  }
  return blocks;
}

/* -------------------------------- Save ---------------------------------- */

export type TextEdit = {
  line: TextBlock;
  text: string;
  size: number;
  color: string;
  bold: boolean;
};

const STANDARD: Record<string, string[]> = {
  // regular, bold, italic, bold italic
  sans: ["Helvetica", "Helvetica-Bold", "Helvetica-Oblique", "Helvetica-BoldOblique"],
  serif: ["Times-Roman", "Times-Bold", "Times-Italic", "Times-BoldItalic"],
  mono: ["Courier", "Courier-Bold", "Courier-Oblique", "Courier-BoldOblique"],
};

/** Characters of `text` the line's own font can't draw (spaces are always fine). */
export function missingChars(line: TextLine, text: string): string[] {
  const have = new Set([...line.charset]);
  return [...new Set([...text.normalize("NFC")])].filter((c) => !/\s/.test(c) && !have.has(c));
}

const NEEDS_SHAPING = /[֐-ࣿऀ-෿฀-໿က-႟ក-៿יִ-﷿ﹰ-﻿]/;

type TextState = { Tfs: number; Tc: number; Tw: number; Th: number };
type Encoded = { body: string; advance: number; font: string; size: number };

/**
 * TJ operators (with font switches) that draw `text` in the given fonts, and
 * how far they move the cursor in text space. Null when a character isn't in
 * any of the fonts. `spaceExtra` widens each space (for justified lines).
 */
function encodeRuns(
  fonts: ShowOp[],
  text: string,
  st: TextState,
  start: { font: string; size: number },
  spaceExtra = 0,
): Encoded | null {
  if (!fonts.length || NEEDS_SHAPING.test(text)) return null;
  const { Tfs, Tc, Tw, Th } = st;
  const maps = fonts.map((o) => encoder(o.font!));
  const main = fonts[0].font!;
  const mainSpace = maps[0].get(" ");
  let spaceW = main.bytes === 1 ? main.width(32) || 0 : 0;
  if (!spaceW) {
    const any = [...maps[0].values()].map((c) => main.width(c) ?? 0).filter((w) => w > 0);
    spaceW = main.mono && any.length ? any[0] : main.serif ? 250 : 278;
  }
  const extra = (spaceExtra * 1000) / (Tfs * Th);

  type Run = { font: number; hex: string; adj?: number };
  const runs: Run[] = [];
  const adjust = (n: number) => {
    const last = runs[runs.length - 1];
    if (last) last.adj = (last.adj ?? 0) + n;
    else runs.push({ font: 0, hex: "", adj: n });
  };
  let advance = 0;
  for (const ch of text.normalize("NFC")) {
    const want = ch === " " ? " " : ch;
    let k = maps.findIndex((m) => m.has(want));
    if (k < 0 && /\s/.test(ch)) {
      // No space glyph: move the cursor by a space's width instead.
      const adj = spaceW + ((Tc + Tw) * 1000) / Tfs;
      adjust(-adj - extra);
      advance += (adj / 1000) * Tfs * Th + spaceExtra;
      continue;
    }
    if (k < 0) return null;
    if (want === " " && mainSpace !== undefined) k = 0;
    const font = fonts[k].font!;
    const c = maps[k].get(want)!;
    const w = font.width(c);
    if (w === null) return null;
    const hex = c.toString(16).padStart(font.bytes * 2, "0");
    const last = runs[runs.length - 1];
    if (last && last.font === k && last.adj === undefined) last.hex += hex;
    else runs.push({ font: k, hex });
    advance += ((w / 1000) * Tfs + Tc + (font.bytes === 1 && c === 32 ? Tw : 0)) * Th;
    if (want === " " && extra) {
      adjust(-extra);
      advance += spaceExtra;
    }
  }

  let body = "";
  let current = start.font;
  let currentSize = start.size;
  let pending: string[] = [];
  const flush = () => {
    if (pending.length) body += `[${pending.join(" ")}] TJ `;
    pending = [];
  };
  for (const r of runs) {
    const name = fonts[r.font].fontName;
    if (r.hex && (name !== current || Math.abs(Tfs - currentSize) > 1e-6)) {
      flush();
      body += `/${name} ${fmt(Tfs)} Tf `;
      current = name;
      currentSize = Tfs;
    }
    if (r.hex) pending.push(`<${r.hex}>`);
    if (r.adj !== undefined) pending.push(fmt(r.adj));
  }
  flush();
  return { body, advance, font: current, size: currentSize };
}

/**
 * Writes `text` in place of `left` (a line's first operator) with the line's
 * own font(s), then moves the cursor exactly as `left` did so everything after
 * stays put.
 */
function sameFontShow(left: ShowOp, fonts: ShowOp[], text: string, size: number, fill: string | null): string | null {
  if (left.advance === null || !left.Th || !left.Tfs || !left.size) return null;
  const Tfs = (size * left.Tfs) / left.size;
  const enc = encodeRuns(fonts, text, { Tfs, Tc: left.Tc, Tw: left.Tw, Th: left.Th }, { font: left.fontName, size: left.Tfs });
  if (!enc) return null;
  let out = left.prefix;
  if (fill) out += `${fill} `;
  out += enc.body;
  if (enc.font !== left.fontName || Math.abs(enc.size - left.Tfs) > 1e-6) out += `/${left.fontName} ${fmt(left.Tfs)} Tf `;
  if (fill) out += `${left.fillSrc} `;
  const back = ((enc.advance - left.advance) * 1000) / (left.Tfs * left.Th);
  if (Math.abs(back) > 1e-4) out += `[${fmt(back)}] TJ`;
  return ` ${out.trim()} `;
}

/** Splits text into lines that fit `width` (points); null when the fonts can't write it. */
function layout(text: string, width: number, measure: (s: string) => number | null) {
  if (measure(text.replace(/\n/g, " ")) === null) return null;
  const out: { text: string; last: boolean }[] = [];
  for (const para of text.split("\n")) {
    const wrapped = wrapText(para, width, (s) => measure(s) ?? Infinity);
    wrapped.forEach((t, i) => out.push({ text: t, last: i === wrapped.length - 1 }));
  }
  return out;
}

/**
 * A new text object (appended to the page) that writes a whole paragraph in
 * the original font, starting where the paragraph started.
 */
function paragraphShow(
  left: ShowOp,
  fonts: ShowOp[],
  block: TextBlock,
  text: string,
  size: number,
  fill: string | null,
): string | null {
  const m = left.tm;
  if (!left.Th || !(left.Tfs > 0) || !left.size || Math.abs(m[1]) > 1e-6 || Math.abs(m[2]) > 1e-6 || !m[0] || !m[3]) return null;
  const s = left.size / left.Tfs; // page points per text-space unit
  const Tfs = size / s;
  const st: TextState = { Tfs, Tc: left.Tc, Tw: 0, Th: left.Th };
  const start = { font: fonts[0].fontName, size: Tfs };
  const measure = (t: string) => {
    const e = encodeRuns(fonts, t, st, start);
    return e ? e.advance * s : null;
  };
  const x0 = left.x;
  const lines = layout(text, block.frameRight - x0, measure);
  if (!lines) return null;
  const leading = block.leading * (size / block.size);

  let out = `q BT ${fill ?? left.fillSrc} ${fmt(left.Tc)} Tc 0 Tw ${fmt(left.Th * 100)} Tz 0 Ts ${m.map((v) => String(Math.round(v * 1e5) / 1e5)).join(" ")} Tm /${start.font} ${fmt(Tfs)} Tf\n`;
  let cur = { font: start.font, size: Tfs };
  lines.forEach((ln, i) => {
    if (i === 1) out += `${fmt((block.contX - x0) / m[0])} ${fmt(-leading / m[3])} Td\n`;
    else if (i > 1) out += `0 ${fmt(-leading / m[3])} Td\n`;
    if (!ln.text) return;
    let extra = 0;
    const spaces = (ln.text.match(/ /g) ?? []).length;
    if (block.justified && !ln.last && spaces) {
      const lineWidth = (i === 0 ? block.frameRight - x0 : block.frameRight - block.contX) - 0.5;
      extra = Math.max(0, (lineWidth - (measure(ln.text) ?? lineWidth)) / s / spaces);
      if (extra * s > size) extra = 0; // nearly empty line: don't stretch
    }
    const enc = encodeRuns(fonts, ln.text, st, cur, extra);
    if (!enc) return;
    out += `${enc.body}\n`;
    cur = { font: enc.font, size: enc.size };
  });
  return `${out}ET Q\n`;
}

export type TextEditResult = {
  /** Paragraphs that couldn't be changed (their text moved or the page changed since opening) */
  failed: number;
  /** Paragraphs written with the document's own font */
  exact: number;
  /** Paragraphs written with a substitute font, and why */
  substituted: { text: string; font: string; missing: string[] }[];
};

/**
 * Removes the original text of each edited paragraph from its page's content
 * stream and writes the new text in its place, wrapped to the paragraph's
 * width. When every character exists in the file's copy of the font (or a full
 * copy was supplied), the text is written with that font at the same size,
 * colour and line spacing. Otherwise the closest standard font is used.
 */
export async function applyTextEdits(
  doc: PDFDocument,
  edits: TextEdit[],
  /** Full copies of fonts (from this device or chosen by the user), by the PDF's font name */
  faces: Map<string, FontFace> = new Map(),
): Promise<TextEditResult> {
  const L = await pdfLib();
  const byPage = new Map<number, TextEdit[]>();
  for (const e of edits) byPage.set(e.line.page, [...(byPage.get(e.line.page) ?? []), e]);
  const fonts = new Map<string, PDFFont>();
  const font = async (name: string) => {
    if (!fonts.has(name)) fonts.set(name, await doc.embedFont(name));
    return fonts.get(name)!;
  };
  const result: TextEditResult = { failed: 0, exact: 0, substituted: [] };

  // Embed each full font once, with the letters every edit in that font needs.
  const embedded = new Map<string, EmbeddedFont | null>();
  const resNames = new Map<string, string>();
  const fullFont = async (name: string) => {
    if (!embedded.has(name)) {
      const face = faces.get(name);
      const chars = edits.filter((e) => e.line.fontName === name).flatMap((e) => [...e.text.normalize("NFC")]);
      embedded.set(name, face ? await embedFace(doc, face, chars) : null);
    }
    return embedded.get(name)!;
  };

  for (const [pageIndex, pageEdits] of byPage) {
    const analysis = await analyzePage(doc, pageIndex);
    if (!analysis) {
      result.failed += pageEdits.length;
      continue;
    }
    const remove = new Map<number, string>();
    const append: string[] = [];
    const draw: TextEdit[] = [];
    for (const e of pageEdits) {
      const block = e.line;
      const ops = opsForBlock(analysis.shows, block);
      if (!ops) {
        result.failed++;
        continue;
      }
      ops.forEach((o) => remove.set(o.start, o.replacement));
      const text = e.text.replace(/\s+$/g, "");
      if (!text) continue; // emptied: the paragraph is simply deleted

      const firstOps = opsForLine(analysis.shows, block.lines[0]) ?? ops;
      const left = firstOps.reduce((a, o) => (o.x < a.x ? o : a), firstOps[0]);
      const sameStyle = e.bold === block.bold;
      // Keep the exact original size unless the user changed it.
      const size = Math.abs(e.size - block.size) < 0.05 ? mainOp(firstOps).size : e.size;
      const recolor = e.color.toLowerCase() === block.color.toLowerCase() ? null : rgbOp(e.color);
      const own = lineFonts(analysis.shows, firstOps);

      /** Writes the paragraph with these fonts: in place if it's still one line, else as a new text block. */
      const write = (fontList: ShowOp[]) => {
        if (!fontList.length) return false;
        const oneLine = block.lines.length === 1 && !text.includes("\n");
        if (oneLine && left.advance !== null && left.Tfs) {
          const s = left.size / left.Tfs;
          const enc = encodeRuns(fontList, text, { Tfs: size / s, Tc: left.Tc, Tw: left.Tw, Th: left.Th }, { font: "", size: 0 });
          if (enc && enc.advance * s <= block.frameRight - left.x) {
            const w = sameFontShow(left, fontList, text, size, recolor);
            if (w) {
              remove.set(left.start, w);
              return true;
            }
          }
        }
        const p = paragraphShow(left, fontList, block, text, size, recolor);
        if (!p) return false;
        append.push(p);
        return true;
      };

      let done = sameStyle && write(own);
      if (!done && sameStyle && own.length && faces.has(block.fontName)) {
        // Some letters aren't in the PDF's copy of the font: add them from the full font.
        const full = await fullFont(block.fontName);
        if (full) {
          const key = `${pageIndex}|${block.fontName}`;
          if (!resNames.has(key)) {
            const tagName = block.fontName.replace(/[^A-Za-z0-9]/g, "") || "F";
            resNames.set(key, doc.getPage(pageIndex).node.newFontDictionary(tagName, full.ref).decodeText());
          }
          const info: FontInfo = { ...own[0].font!, bytes: 2, width: full.width, codes: full.codes, maybe: new Map(), used: new Set() };
          // The full font goes first so the text is one run (cleaner copy and paste).
          done = write([{ ...own[0], font: info, fontName: resNames.get(key)! }, ...own]);
        }
      }
      if (done) result.exact++;
      else {
        draw.push(e);
        result.substituted.push({ text, font: block.fontName, missing: sameStyle ? missingChars(block, text) : [] });
      }
    }
    if (!remove.size && !append.length) continue;

    // Rebuild the content stream with the operators replaced.
    const enc = new TextEncoder();
    const parts: Uint8Array[] = [enc.encode("q\n")];
    let pos = 0;
    for (const [start, replacement] of [...remove.entries()].sort((p, q) => p[0] - q[0])) {
      const op = analysis.shows.find((o) => o.start === start)!;
      parts.push(analysis.content.subarray(pos, op.start), enc.encode(replacement));
      pos = op.end;
    }
    parts.push(analysis.content.subarray(pos), enc.encode("\nQ\n"), enc.encode(append.join("")));
    const total = parts.reduce((a, p) => a + p.length, 0);
    const bytes = new Uint8Array(total);
    let off = 0;
    for (const p of parts) {
      bytes.set(p, off);
      off += p.length;
    }
    const page = doc.getPage(pageIndex);
    // An array, as pdf-lib expects once a page has been touched (drawing appends to it).
    page.node.set(L.PDFName.of("Contents"), doc.context.obj([doc.context.register(doc.context.flateStream(bytes))]));

    // Paragraphs the original font can't write: the closest standard font, wrapped the same way.
    for (const e of draw) {
      const block = e.line;
      const text = e.text.replace(/\s+$/g, "");
      const c = e.color.replace("#", "");
      const rgb = [0, 2, 4].map((k) => parseInt(c.slice(k, k + 2), 16) / 255) as [number, number, number];
      const leading = block.leading * (e.size / block.size);
      const unicode = needsUnicodeFont(text);
      const variants = STANDARD[block.family] ?? STANDARD.sans;
      const std = unicode ? null : await font(variants[(e.bold ? 1 : 0) + (block.italic ? 2 : 0)]);
      const measure = (s: string) =>
        std ? std.widthOfTextAtSize(winAnsiSafe(s), e.size) : measureTextImage(s, { size: e.size, bold: e.bold });
      const lines = layout(text, block.frameRight - block.x0, measure) ?? [{ text, last: true }];
      for (const [i, ln] of lines.entries()) {
        if (!ln.text) continue;
        const x = i === 0 ? block.x0 : block.contX;
        const y = block.baseline - i * leading;
        if (std) {
          page.drawText(winAnsiSafe(ln.text), { x, y, size: e.size, font: std, color: L.rgb(...rgb) });
        } else {
          const ti = await renderTextImage(ln.text, { size: e.size, bold: e.bold, color: e.color });
          const img = await doc.embedPng(ti.png);
          page.drawImage(img, { x, y: y - ti.baseline, width: ti.width, height: ti.height });
        }
      }
    }
  }
  return result;
}

const rgbOp = (hex: string) => {
  const c = hex.replace("#", "");
  return [0, 2, 4].map((k) => fmt(parseInt(c.slice(k, k + 2), 16) / 255)).join(" ") + " rg";
};
