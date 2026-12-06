// Working out which characters a font inside a PDF can draw, and with which
// byte codes. Used to write edited text with the document's own font.

/** Parses a ToUnicode CMap: character code → the text it stands for. */
export function parseToUnicode(cmap: string): Map<number, string> {
  const out = new Map<number, string>();
  const hexToText = (h: string) => {
    const units: number[] = [];
    for (let i = 0; i + 4 <= h.length; i += 4) units.push(parseInt(h.slice(i, i + 4), 16));
    if (h.length % 4 === 2) units.push(parseInt(h.slice(-2), 16)); // 1-byte destination (non-standard but seen)
    return String.fromCharCode(...units);
  };
  for (const block of cmap.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
    for (const m of block[1].matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]*)>/g)) {
      out.set(parseInt(m[1], 16), hexToText(m[2]));
    }
  }
  for (const block of cmap.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
    const body = block[1];
    const re = /<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*(?:<([0-9a-fA-F]*)>|\[([^\]]*)\])/g;
    for (const m of body.matchAll(re)) {
      const lo = parseInt(m[1], 16);
      const hi = parseInt(m[2], 16);
      if (hi < lo || hi - lo > 65535) continue;
      if (m[3] !== undefined) {
        // Consecutive codes map to consecutive text (last UTF-16 unit increments).
        const base = hexToText(m[3]);
        for (let c = lo; c <= hi; c++) {
          const last = base.charCodeAt(base.length - 1) + (c - lo);
          out.set(c, base.slice(0, -1) + String.fromCharCode(last));
        }
      } else {
        const dests = [...(m[4] ?? "").matchAll(/<([0-9a-fA-F]*)>/g)].map((d) => hexToText(d[1]));
        dests.forEach((d, k) => {
          if (lo + k <= hi) out.set(lo + k, d);
        });
      }
    }
  }
  return out;
}

/* ------------------------- Glyph names → text -------------------------- */

const NAMED: Record<string, string> = {
  space: " ", exclam: "!", quotedbl: '"', numbersign: "#", dollar: "$", percent: "%", ampersand: "&",
  quotesingle: "'", quoteright: "’", quoteleft: "‘", parenleft: "(", parenright: ")", asterisk: "*",
  plus: "+", comma: ",", hyphen: "-", minus: "−", period: ".", slash: "/", colon: ":", semicolon: ";",
  less: "<", equal: "=", greater: ">", question: "?", at: "@", bracketleft: "[", backslash: "\\",
  bracketright: "]", asciicircum: "^", underscore: "_", grave: "`", braceleft: "{", bar: "|", braceright: "}",
  asciitilde: "~", zero: "0", one: "1", two: "2", three: "3", four: "4", five: "5", six: "6", seven: "7",
  eight: "8", nine: "9", quotedblleft: "“", quotedblright: "”", quotesinglbase: "‚",
  quotedblbase: "„", endash: "–", emdash: "—", bullet: "•", ellipsis: "…",
  Euro: "€", sterling: "£", yen: "¥", cent: "¢", copyright: "©", registered: "®",
  trademark: "™", degree: "°", section: "§", paragraph: "¶", periodcentered: "·",
  multiply: "×", divide: "÷", plusminus: "±", germandbls: "ß", ae: "æ", AE: "Æ",
  oe: "œ", OE: "Œ", oslash: "ø", Oslash: "Ø", dotlessi: "ı", fi: "ﬁ", fl: "ﬂ",
  ff: "ﬀ", ffi: "ﬃ", ffl: "ﬄ", exclamdown: "¡", questiondown: "¿", guillemotleft: "«",
  guillemotright: "»", nbspace: " ", dagger: "†", daggerdbl: "‡", perthousand: "‰",
  onehalf: "½", onequarter: "¼", threequarters: "¾", mu: "µ", florin: "ƒ",
};
const ACCENTS: Record<string, string> = {
  acute: "́", grave: "̀", circumflex: "̂", dieresis: "̈", tilde: "̃",
  ring: "̊", cedilla: "̧", caron: "̌", macron: "̄", breve: "̆", ogonek: "̨",
  dotaccent: "̇", hungarumlaut: "̋",
};

/** Text for an Adobe glyph name ("A", "eacute", "uni00E9", "one"), or undefined. */
export function glyphNameToText(name: string): string | undefined {
  const n = name.replace(/\..*$/, ""); // "a.sc" → "a"
  if (/^[A-Za-z]$/.test(n)) return n;
  if (NAMED[n]) return NAMED[n];
  let m = n.match(/^uni([0-9A-Fa-f]{4})+$/);
  if (m) return n.slice(3).match(/.{4}/g)!.map((h) => String.fromCharCode(parseInt(h, 16))).join("");
  m = n.match(/^u([0-9A-Fa-f]{4,6})$/);
  if (m) return String.fromCodePoint(parseInt(m[1], 16));
  for (const [accent, mark] of Object.entries(ACCENTS)) {
    if (n.length === accent.length + 1 && n.endsWith(accent)) return (n[0] + mark).normalize("NFC");
  }
  return undefined;
}

/* --------------------------- Base encodings ---------------------------- */

const decoders: Record<string, TextDecoder | null> = {};
function decoderFor(label: string) {
  if (!(label in decoders)) {
    try {
      decoders[label] = new TextDecoder(label);
    } catch {
      decoders[label] = null;
    }
  }
  return decoders[label];
}

/** Text for a single-byte code in a named base encoding. */
export function baseEncodingText(encoding: string, code: number): string | undefined {
  if (code < 32) return undefined;
  if (encoding === "MacRomanEncoding") return decoderFor("macintosh")?.decode(Uint8Array.of(code));
  if (encoding === "StandardEncoding" && code < 127) {
    if (code === 39) return "’";
    if (code === 96) return "‘";
    return String.fromCharCode(code);
  }
  if (encoding === "StandardEncoding") return undefined;
  // WinAnsi (and the usual default for TrueType fonts)
  const t = decoderFor("windows-1252")?.decode(Uint8Array.of(code));
  return t && t !== "�" ? t : undefined;
}

/* --------------------------- TrueType glyphs --------------------------- */

/**
 * Minimal reader for an embedded TrueType font: maps character codes to glyph
 * ids (cmap) and tells whether a glyph actually has an outline (loca). Subset
 * fonts keep only the glyphs the document used, so this is how we know a
 * letter can really be drawn.
 */
export type TrueTypeFont = {
  numGlyphs: number;
  hasOutline: (gid: number) => boolean;
  /** Glyph for a code through the given cmap (platform, encoding), or undefined. */
  lookup: (platform: number, encoding: number, code: number) => number | undefined;
  hasCmap: (platform: number, encoding: number) => boolean;
};

export function readTrueType(b: Uint8Array): TrueTypeFont | null {
  try {
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    const u16 = (o: number) => dv.getUint16(o);
    const u32 = (o: number) => dv.getUint32(o);
    const tables = new Map<string, { off: number; len: number }>();
    const numTables = u16(4);
    for (let t = 0; t < numTables; t++) {
      const rec = 12 + t * 16;
      const tag = String.fromCharCode(b[rec], b[rec + 1], b[rec + 2], b[rec + 3]);
      tables.set(tag, { off: u32(rec + 8), len: u32(rec + 12) });
    }
    const head = tables.get("head");
    const maxp = tables.get("maxp");
    const loca = tables.get("loca");
    if (!head || !maxp) return null;
    const numGlyphs = u16(maxp.off + 4);
    const longLoca = u16(head.off + 50) === 1;
    const offset = (g: number) => (longLoca ? u32(loca!.off + g * 4) : u16(loca!.off + g * 2) * 2);
    const hasOutline = (gid: number) => {
      if (gid <= 0 || gid >= numGlyphs) return false;
      if (!loca || !tables.has("glyf")) return true; // CFF-flavoured: can't tell, assume yes
      return offset(gid + 1) > offset(gid);
    };

    const subtables = new Map<string, number>();
    const cmap = tables.get("cmap");
    if (cmap) {
      const n = u16(cmap.off + 2);
      for (let k = 0; k < n; k++) {
        const rec = cmap.off + 4 + k * 8;
        subtables.set(`${u16(rec)}/${u16(rec + 2)}`, cmap.off + u32(rec + 4));
      }
    }
    const lookupIn = (st: number, code: number): number | undefined => {
      const format = u16(st);
      if (format === 0) return code < 256 ? b[st + 6 + code] || undefined : undefined;
      if (format === 6) {
        const first = u16(st + 6);
        const count = u16(st + 8);
        return code >= first && code < first + count ? u16(st + 10 + (code - first) * 2) || undefined : undefined;
      }
      if (format === 4) {
        const segX2 = u16(st + 6);
        const ends = st + 14;
        const starts = ends + segX2 + 2;
        const deltas = starts + segX2;
        const ranges = deltas + segX2;
        for (let s = 0; s < segX2; s += 2) {
          if (code > u16(ends + s)) continue;
          const start = u16(starts + s);
          if (code < start) return undefined;
          const delta = dv.getInt16(deltas + s);
          const ro = u16(ranges + s);
          if (!ro) return (code + delta) & 0xffff || undefined;
          const g = u16(ranges + s + ro + (code - start) * 2);
          return g ? (g + delta) & 0xffff : undefined;
        }
        return undefined;
      }
      if (format === 12) {
        const groups = u32(st + 12);
        for (let k = 0; k < groups; k++) {
          const g = st + 16 + k * 12;
          const lo = u32(g);
          const hi = u32(g + 4);
          if (code >= lo && code <= hi) return u32(g + 8) + (code - lo) || undefined;
        }
        return undefined;
      }
      return undefined;
    };
    return {
      numGlyphs,
      hasOutline,
      hasCmap: (p, e) => subtables.has(`${p}/${e}`),
      lookup: (p, e, code) => {
        const st = subtables.get(`${p}/${e}`);
        return st === undefined ? undefined : lookupIn(st, code);
      },
    };
  } catch {
    return null;
  }
}
