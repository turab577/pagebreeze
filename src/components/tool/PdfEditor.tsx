"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Copy,
  ImagePlus,
  Loader2,
  Signature,
  Square,
  RotateCcw,
  TextCursorInput,
  Trash2,
  Type,
} from "lucide-react";
import type { ToolResult } from "@/lib/pdf/core";
import type { EditItem } from "@/lib/pdf/edit";
import type { TextBlock } from "@/lib/pdf/textedit";
import { wrapText } from "@/lib/pdf/wrap";
import type { FontFace, LocalFontData } from "@/lib/pdf/fontembed";
import type { PDFDocument } from "@cantoo/pdf-lib";
import { Dropzone } from "./Dropzone";
import { ErrorBox, friendlyError } from "./GenericTool";
import { ProgressBar, ResultPanel } from "./ResultPanel";
import { SignatureModal, type SignatureImage } from "./SignatureModal";

type Item = EditItem & { ratio?: number };
/** Changes to a line of the PDF's own text. Empty text deletes the line. */
type LineEdit = { text: string; size: number; color: string; bold: boolean };
type PageSize = { W: number; H: number };

/** Letters of `text` the PDF's own copy of the line's font doesn't have. */
const missingIn = (l: TextBlock, text: string) =>
  [...new Set([...text.normalize("NFC")])].filter((c) => !/\s/.test(c) && !l.charset.includes(c));

/**
 * The paragraph's text broken into lines as it will be saved: wrapped at the
 * paragraph's width using the font's own letter widths.
 */
const previewLines = (b: TextBlock, text: string, size: number) => {
  const known = Object.values(b.widths);
  const avg = known.length ? known.reduce((a, w) => a + w, 0) / known.length : 0.5;
  const measure = (s: string) => [...s].reduce((a, ch) => a + (b.widths[ch] ?? (ch === " " ? 0.27 : avg)), 0) * size;
  return wrapText(text.replace(/\s+$/, ""), b.frameRight - b.x0, measure);
};

/** A CSS font family for a PDF font name, e.g. "Arial-BoldMT" → "Arial". */
const cssFamily = (name: string) =>
  name
    .replace(/^[A-Z]{6}\+/, "")
    .split(/[-,]/)[0]
    .replace(/(PSMT|MT|PS)$/, "")
    .replace(/([a-z])([A-Z])/g, "$1 $2");

/** A readable font name, e.g. "Arial-BoldMT" → "Arial Bold". */
const fontLabel = (name: string) =>
  name
    .replace(/^[A-Z]{6}\+/, "")
    .replace(/(PSMT|MT|PS)$/, "")
    .replace(/[-,_]+/g, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .trim();
let uid = 0;

export default function PdfEditor({ mode }: { mode: "edit" | "sign" }) {
  const [file, setFile] = useState<File | null>(null);
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [sizes, setSizes] = useState<PageSize[]>([]);
  const [pageIdx, setPageIdx] = useState(0);
  const [items, setItems] = useState<Item[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [showSig, setShowSig] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ToolResult | null>(null);
  const [displayWidth, setDisplayWidth] = useState(0);
  // Boxes really remove what's under them unless the user opts out.
  const [redact, setRedact] = useState(true);
  // Editing the PDF's own text (Edit mode only).
  const [libDoc, setLibDoc] = useState<PDFDocument | null>(null);
  const [lines, setLines] = useState<Record<number, TextBlock[]>>({});
  const [lineEdits, setLineEdits] = useState<Record<string, LineEdit>>({});
  const [activeLine, setActiveLine] = useState<string | null>(null);
  // Full copies of the document's fonts, from this computer or a chosen file.
  const [faces, setFaces] = useState<Record<string, FontFace>>({});
  const [fontNote, setFontNote] = useState<string | null>(null);
  const fontInput = useRef<HTMLInputElement>(null);

  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const overlay = useRef<HTMLDivElement>(null);
  const dragState = useRef<{ id: string; kind: "move" | "resize"; sx: number; sy: number; ox: number; oy: number; ow: number; oh: number } | null>(null);

  // Load the document
  useEffect(() => {
    if (!file) return;
    let d: PDFDocumentProxy | null = null;
    (async () => {
      try {
        const { openPdfjs } = await import("@/lib/pdf/core");
        d = await openPdfjs(file);
        const s: PageSize[] = [];
        for (let i = 1; i <= d.numPages; i++) {
          const vp = (await d.getPage(i)).getViewport({ scale: 1 });
          s.push({ W: vp.width, H: vp.height });
        }
        setSizes(s);
        setDoc(d);
        setPageIdx(0);
        setLines({});
        setLineEdits({});
        setActiveLine(null);
        if (mode === "edit") {
          // A second, structural view of the file, used to find which text can be edited.
          import("@/lib/pdf/core")
            .then(({ loadPdf }) => loadPdf(file))
            .then(setLibDoc)
            .catch(() => setLibDoc(null));
        }
        if (mode === "sign") setShowSig(true);
      } catch (e) {
        setError(friendlyError(e));
        setFile(null);
      }
    })();
    return () => {
      d?.loadingTask.destroy();
    };
  }, [file, mode]);

  // Track available width
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setDisplayWidth(Math.min(el.clientWidth, 900)));
    ro.observe(el);
    return () => ro.disconnect();
  }, [doc]);

  const size = sizes[pageIdx];
  const scale = size && displayWidth ? displayWidth / size.W : 0;

  // Render the current page
  useEffect(() => {
    if (!doc || !scale || !canvas.current) return;
    let cancelled = false;
    let task: { cancel: () => void } | null = null;
    (async () => {
      const page = await doc.getPage(pageIdx + 1);
      if (cancelled) return;
      const dpr = window.devicePixelRatio || 1;
      const vp = page.getViewport({ scale: scale * dpr });
      const c = canvas.current!;
      c.width = vp.width;
      c.height = vp.height;
      c.style.width = `${vp.width / dpr}px`;
      c.style.height = `${vp.height / dpr}px`;
      const t = page.render({ canvas: c, canvasContext: c.getContext("2d")!, viewport: vp });
      task = t;
      await t.promise.catch(() => {});
    })();
    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [doc, pageIdx, scale]);

  // Find the editable lines of text on the current page (once per page).
  useEffect(() => {
    if (mode !== "edit" || !doc || !libDoc || lines[pageIdx]) return;
    let cancelled = false;
    (async () => {
      const { editableBlocks } = await import("@/lib/pdf/textedit");
      const found = await editableBlocks(doc, libDoc, pageIdx).catch(() => [] as TextBlock[]);
      if (!cancelled) setLines((prev) => ({ ...prev, [pageIdx]: found }));
    })();
    return () => {
      cancelled = true;
    };
  }, [mode, doc, libDoc, pageIdx, lines]);

  const update = useCallback((id: string, patch: Partial<Item>) => {
    setItems((prev) => prev.map((it) => (it.id === id ? { ...it, ...patch } : it)));
  }, []);

  // Pointer drag / resize
  useEffect(() => {
    const move = (e: PointerEvent) => {
      const s = dragState.current;
      const ov = overlay.current;
      if (!s || !ov) return;
      const dx = (e.clientX - s.sx) / ov.clientWidth;
      const dy = (e.clientY - s.sy) / ov.clientHeight;
      if (s.kind === "move") {
        update(s.id, { x: Math.min(0.98, Math.max(-0.05, s.ox + dx)), y: Math.min(0.98, Math.max(-0.02, s.oy + dy)) });
      } else {
        setItems((prev) =>
          prev.map((it) => {
            if (it.id !== s.id) return it;
            const w = Math.max(0.02, s.ow + dx);
            if (it.ratio && size) return { ...it, w, h: (w * size.W) / size.H / it.ratio };
            return { ...it, w, h: Math.max(0.01, s.oh + dy) };
          }),
        );
      }
    };
    const up = () => (dragState.current = null);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
  }, [update, size]);

  const startDrag = (e: React.PointerEvent, it: Item, kind: "move" | "resize") => {
    e.stopPropagation();
    e.preventDefault();
    setSelected(it.id);
    setActiveLine(null);
    dragState.current = { id: it.id, kind, sx: e.clientX, sy: e.clientY, ox: it.x, oy: it.y, ow: it.w, oh: it.h };
  };

  const add = (partial: Omit<Item, "id" | "page">) => {
    const id = `i${uid++}`;
    setItems((prev) => [...prev, { ...partial, id, page: pageIdx }]);
    setSelected(id);
    setActiveLine(null);
  };

  const addText = (text = "Your text") => add({ type: "text", x: 0.1, y: 0.1, w: 0.3, h: 0.03, text, size: 16, color: "#111827", bold: false });

  const addImage = (img: SignatureImage, widthFrac: number) => {
    if (!size) return;
    const w = widthFrac;
    const h = (w * size.W) / size.H / img.ratio;
    add({ type: "image", x: 0.5 - w / 2, y: 0.7 - h / 2, w, h, src: img.src, ratio: img.ratio });
  };

  const onImageFile = async (f: File | undefined) => {
    if (!f) return;
    try {
      const bmp = await createImageBitmap(f);
      const c = document.createElement("canvas");
      const maxSide = 1600;
      const s = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
      c.width = Math.round(bmp.width * s);
      c.height = Math.round(bmp.height * s);
      c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
      const src = f.type === "image/jpeg" ? c.toDataURL("image/jpeg", 0.9) : c.toDataURL("image/png");
      addImage({ src, ratio: c.width / c.height }, 0.4);
    } catch {
      setError("Could not read that image.");
    }
  };

  const sel = items.find((i) => i.id === selected) ?? null;
  const allLines = Object.values(lines).flat();
  const activeTextBlock = allLines.find((l) => l.id === activeLine) ?? null;
  const editFor = (l: TextBlock): LineEdit => lineEdits[l.id] ?? { text: l.text, size: l.size, color: l.color, bold: l.bold };
  const setLineEdit = (l: TextBlock, patch: Partial<LineEdit>) =>
    setLineEdits((prev) => ({ ...prev, [l.id]: { ...editFor(l), ...patch } }));
  const isChanged = (l: TextBlock) => {
    const e = lineEdits[l.id];
    return !!e && (e.text !== l.text || e.size !== l.size || e.color !== l.color || e.bold !== l.bold);
  };
  const changedLines = allLines.filter(isChanged);

  /** How an edited line will be written: in the document's font, or a stand-in. */
  const fontStatus = (l: TextBlock) => {
    const e = editFor(l);
    if (e.bold !== l.bold) return { kind: "bold" as const, missing: [] };
    const missing = missingIn(l, e.text);
    if (!missing.length) return { kind: "same" as const, missing };
    const face = faces[l.fontName];
    const notInFace = face ? missing.filter((c) => !face.glyph(c.codePointAt(0)!)) : missing;
    if (face && !notInFace.length) return { kind: "full" as const, missing };
    return { kind: "missing" as const, missing: notInFace };
  };
  /** Whether an edited paragraph grows into the text below it. */
  const overflowFor = (b: TextBlock) => {
    const e = editFor(b);
    const rows = previewLines(b, e.text, e.size).length;
    if (rows <= b.lines.length) return null;
    const bottom = b.baseline - (rows - 1) * b.leading * (e.size / b.size) - e.size * 0.3;
    const lastBaseline = b.lines[b.lines.length - 1].baseline;
    const hits = (lines[b.page] ?? []).some(
      (o) => o.id !== b.id && o.baseline < lastBaseline - 0.5 && o.baseline + o.size * 0.8 > bottom && o.x0 < b.frameRight && o.x1 > b.x0,
    );
    return { rows, was: b.lines.length, hits };
  };
  const canLocalFonts = typeof window !== "undefined" && "queryLocalFonts" in window;

  const loadLocalFonts = async () => {
    setFontNote(null);
    try {
      // Called straight from the click: the browser asks for permission here.
      const list = await (window as unknown as { queryLocalFonts: () => Promise<LocalFontData[]> }).queryLocalFonts();
      const { matchLocalFonts } = await import("@/lib/pdf/fontembed");
      const names = [...new Set(allLines.map((l) => l.fontName).filter((n) => n && !faces[n]))];
      const found = await matchLocalFonts(names, list);
      if (found.size) setFaces((prev) => ({ ...prev, ...Object.fromEntries(found) }));
      const wanted = activeTextBlock?.fontName;
      setFontNote(
        wanted && !found.has(wanted) && !faces[wanted]
          ? `${fontLabel(wanted)} isn't installed on this computer. You can choose the font file instead.`
          : found.size
            ? `Found ${found.size} of the document's fonts on this computer.`
            : "None of the document's fonts are installed on this computer.",
      );
    } catch {
      setFontNote("The browser didn't allow access to installed fonts. You can choose the font file instead.");
    }
  };

  const chooseFontFile = async (f: File | undefined, line: TextBlock) => {
    if (!f) return;
    setFontNote(null);
    try {
      const { readFontFile, sameFont } = await import("@/lib/pdf/fontembed");
      const list = readFontFile(new Uint8Array(await f.arrayBuffer()));
      if (!list.length) throw new Error();
      const face = list.find((x) => sameFont(line.fontName, x)) ?? list[0];
      setFaces((prev) => ({ ...prev, [line.fontName]: face }));
      if (!sameFont(line.fontName, face)) {
        setFontNote(`Using ${face.fullName || face.psName} for this text. The document names its font ${line.fontName}.`);
      }
    } catch {
      setFontNote("That file couldn't be read as a font. Choose a .ttf, .otf or .ttc file.");
    }
  };

  const save = async () => {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const { applyEdits } = await import("@/lib/pdf/edit");
      const textEdits = changedLines.map((line) => ({ line, ...lineEdits[line.id] }));
      setResult(
        await applyEdits(file, items, mode === "sign" ? "signed" : "edited", { redact, textEdits, faces: new Map(Object.entries(faces)) }),
      );
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  };

  if (result) {
    return (
      <ResultPanel
        result={result}
        zipName="edited.zip"
        currentSlug={mode === "sign" ? "sign-pdf" : "edit-pdf"}
        onReset={() => {
          setResult(null);
          setFile(null);
          setDoc(null);
          setItems([]);
          setLibDoc(null);
          setLines({});
          setLineEdits({});
          setActiveLine(null);
        }}
      />
    );
  }
  if (busy) return <ProgressBar value={null} label="Saving your PDF…" />;
  if (!file) {
    return (
      <div>
        <Dropzone accept="application/pdf,.pdf" multiple={false} label="PDF files" onFiles={(f) => setFile(f[0])} />
        {error && <ErrorBox message={error} />}
      </div>
    );
  }
  if (!doc) return <ProgressBar value={null} label="Opening PDF…" />;

  const toolBtn = "flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:border-brand-300 hover:text-brand-700";
  const pageItems = items.filter((i) => i.page === pageIdx);

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_300px]">
      <div className="min-w-0 rounded-xl border border-slate-200 bg-white p-3 sm:p-5">
        {/* Toolbar */}
        <div className="mb-4 flex flex-wrap gap-2">
          <button className={toolBtn} onClick={() => setShowSig(true)}>
            <Signature className="h-4 w-4" /> Signature
          </button>
          <button className={toolBtn} onClick={() => addText()}>
            <Type className="h-4 w-4" /> Text
          </button>
          <button className={toolBtn} onClick={() => addText(new Date().toLocaleDateString())}>
            <CalendarDays className="h-4 w-4" /> Date
          </button>
          <label className={`${toolBtn} cursor-pointer`}>
            <ImagePlus className="h-4 w-4" /> Image
            <input type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => { onImageFile(e.target.files?.[0]); e.target.value = ""; }} />
          </label>
          <button className={toolBtn} onClick={() => add({ type: "rect", x: 0.3, y: 0.3, w: 0.25, h: 0.05, color: "#ffffff" })}>
            <Square className="h-4 w-4" /> Hide content
          </button>
        </div>

        {/* Page */}
        <div ref={wrap} className="flex justify-center overflow-hidden rounded-xl bg-slate-100 p-2 sm:p-4">
          <div className="relative shadow-md ring-1 ring-slate-200" style={{ width: displayWidth || undefined }}>
            <canvas ref={canvas} className="block bg-white" />
            <div
              ref={overlay}
              className="absolute inset-0"
              onPointerDown={() => {
                setSelected(null);
                setActiveLine(null);
              }}
            >
              {mode === "edit" &&
                (lines[pageIdx] ?? []).map((l) => {
                  const e = editFor(l);
                  const changed = isChanged(l);
                  const active = l.id === activeLine;
                  const generic = l.family === "serif" ? "Times New Roman, Times, serif" : l.family === "mono" ? "Courier New, Courier, monospace" : "Helvetica, Arial, sans-serif";
                  const font = l.fontName ? `"${cssFamily(l.fontName)}", ${generic}` : generic;
                  const H = (size?.H ?? 0) * scale;
                  const lineBox = l.lines[0].box.h * H; // height of one line's box, px
                  const step = l.frame.step * H * (e.size / l.size); // baseline to baseline, px
                  const text: React.CSSProperties = {
                    fontSize: e.size * scale,
                    color: e.color,
                    fontWeight: e.bold ? 700 : 400,
                    fontStyle: l.italic ? "italic" : "normal",
                    fontFamily: font,
                  };
                  const wrapped = changed || active ? previewLines(l, e.text, e.size) : [];
                  const rows = Math.max(1, wrapped.length);
                  const frame: React.CSSProperties = {
                    left: `${l.box.x * 100}%`,
                    top: `${l.box.y * 100}%`,
                    width: `${Math.max(l.box.w, l.frame.w) * 100}%`,
                  };
                  if (active) {
                    return (
                      <textarea
                        key={l.id}
                        autoFocus
                        aria-label="Edit text"
                        value={e.text}
                        spellCheck={false}
                        onPointerDown={(ev) => ev.stopPropagation()}
                        onChange={(ev) => setLineEdit(l, { text: ev.target.value })}
                        onKeyDown={(ev) => {
                          if (ev.key === "Escape" || (ev.key === "Enter" && (ev.metaKey || ev.ctrlKey))) setActiveLine(null);
                        }}
                        style={{
                          ...frame,
                          ...text,
                          height: Math.max(l.box.h * H, (rows - 1) * step + lineBox) + 2,
                          lineHeight: `${step}px`,
                          paddingTop: Math.max(0, (lineBox - step) / 2),
                        }}
                        className="absolute z-10 resize-none overflow-hidden whitespace-pre-wrap break-words rounded-sm bg-white p-0 outline-2 outline-offset-1 outline-brand-500"
                      />
                    );
                  }
                  return (
                    <div
                      key={l.id}
                      title="Click to edit this text"
                      onPointerDown={(ev) => {
                        ev.stopPropagation();
                        setSelected(null);
                        setActiveLine(l.id);
                      }}
                      style={{
                        ...frame,
                        width: `${(changed ? Math.max(l.box.w, l.frame.w) : l.box.w) * 100}%`,
                        height: changed ? Math.max(l.box.h * H, (rows - 1) * step + lineBox) : `${l.box.h * 100}%`,
                        ...text,
                      }}
                      className={`absolute cursor-text rounded-sm ${changed ? "bg-white outline-1 outline-brand-300 outline-dashed" : "hover:bg-brand-500/10 hover:outline hover:outline-1 hover:outline-brand-400"}`}
                    >
                      {changed &&
                        wrapped.map((t, i) => (
                          <div
                            key={i}
                            className="absolute left-0 whitespace-pre"
                            style={{ top: i * step, height: lineBox, lineHeight: `${lineBox}px`, left: i ? `${((l.contX - l.x0) / (l.frameRight - l.x0)) * 100}%` : 0 }}
                          >
                            {t || "\u00a0"}
                          </div>
                        ))}
                    </div>
                  );
                })}
              {pageItems.map((it) => {
                const isSel = it.id === selected;
                const style: React.CSSProperties = {
                  left: `${it.x * 100}%`,
                  top: `${it.y * 100}%`,
                };
                if (it.type !== "text") {
                  style.width = `${it.w * 100}%`;
                  style.height = `${it.h * 100}%`;
                }
                return (
                  <div
                    key={it.id}
                    style={style}
                    onPointerDown={(e) => startDrag(e, it, "move")}
                    className={`absolute cursor-move touch-none select-none ${isSel ? "outline-2 outline-offset-2 outline-brand-500 outline-dashed" : "hover:outline hover:outline-1 hover:outline-brand-300"}`}
                  >
                    {it.type === "text" && (
                      <div
                        style={{
                          fontSize: (it.size ?? 16) * scale,
                          color: it.color,
                          fontWeight: it.bold ? 700 : 400,
                          fontFamily: "Helvetica, Arial, sans-serif",
                          lineHeight: 1.2,
                          whiteSpace: "pre",
                        }}
                      >
                        {it.text || " "}
                      </div>
                    )}
                    {it.type === "image" && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={it.src} alt="" draggable={false} className="h-full w-full" />
                    )}
                    {it.type === "rect" && <div className="h-full w-full" style={{ background: it.color, boxShadow: "0 0 0 1px rgb(0 0 0 / 0.08)" }} />}
                    {isSel && it.type !== "text" && (
                      <span
                        onPointerDown={(e) => startDrag(e, it, "resize")}
                        className="absolute -right-2 -bottom-2 h-4 w-4 cursor-nwse-resize rounded-full border-2 border-white bg-brand-600 shadow"
                      />
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {mode === "edit" && libDoc && lines[pageIdx] && !lines[pageIdx].length && (
          <p className="mt-3 text-center text-xs text-slate-500">
            No editable text found on this page. If it&apos;s a scanned page, run it through OCR first; you can still add text on top.
          </p>
        )}

        {/* Pager */}
        <div className="mt-4 flex items-center justify-center gap-3">
          <button className="btn-secondary px-3 py-2" disabled={pageIdx === 0} onClick={() => setPageIdx((p) => p - 1)} aria-label="Previous page">
            <ChevronLeft className="h-4 w-4" />
          </button>
          <span className="text-sm text-slate-600">
            Page <strong>{pageIdx + 1}</strong> of {sizes.length}
          </span>
          <button className="btn-secondary px-3 py-2" disabled={pageIdx >= sizes.length - 1} onClick={() => setPageIdx((p) => p + 1)} aria-label="Next page">
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Sidebar */}
      <aside className="h-fit space-y-4 rounded-xl border border-slate-200 bg-white p-5 lg:sticky lg:top-24">
        {!sel && activeTextBlock ? (
          <>
            <p className="font-semibold">Edit text</p>
            <textarea
              className="input h-32"
              value={editFor(activeTextBlock).text}
              onChange={(e) => setLineEdit(activeTextBlock, { text: e.target.value })}
            />
            <p className="-mt-2 text-xs text-slate-500">
              Text wraps to the next line at the paragraph&apos;s width. Press Enter to start a new line.
            </p>
            {(() => {
              const o = overflowFor(activeTextBlock);
              return o?.hits ? (
                <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">
                  This paragraph now takes {o.rows} lines instead of {o.was} and runs into the text below it. Shorten it or
                  make the size smaller.
                </p>
              ) : null;
            })()}
            <div className="grid grid-cols-2 gap-3">
              <label className="text-sm">
                <span className="mb-1 block text-slate-600">Size</span>
                <input
                  type="number"
                  min={4}
                  max={120}
                  step={0.5}
                  className="input"
                  value={editFor(activeTextBlock).size}
                  onChange={(e) => setLineEdit(activeTextBlock, { size: Number(e.target.value) || activeTextBlock.size })}
                />
              </label>
              <label className="text-sm">
                <span className="mb-1 block text-slate-600">Color</span>
                <input
                  type="color"
                  className="h-[38px] w-full rounded-lg border border-slate-200 p-1"
                  value={editFor(activeTextBlock).color}
                  onChange={(e) => setLineEdit(activeTextBlock, { color: e.target.value })}
                />
              </label>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="accent-brand-600"
                checked={editFor(activeTextBlock).bold}
                onChange={(e) => setLineEdit(activeTextBlock, { bold: e.target.checked })}
              />{" "}
              Bold
            </label>
            {(() => {
              const st = fontStatus(activeTextBlock);
              const name = activeTextBlock.fontName ? fontLabel(activeTextBlock.fontName) : "the original font";
              if (st.kind === "same" || st.kind === "full") {
                return (
                  <p className="rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
                    Written in the document&apos;s own font ({name}), same size and position.
                    {st.kind === "full" && " Letters it was missing come from the full font."}
                  </p>
                );
              }
              if (st.kind === "bold") {
                return (
                  <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
                    Changing bold switches this line to a similar standard font. Untick it to keep {name}.
                  </p>
                );
              }
              return (
                <div className="space-y-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">
                  <p>
                    The PDF only contains the letters it used. Its copy of <b>{name}</b> has no{" "}
                    {st.missing.slice(0, 12).map((c) => `“${c}”`).join(" ")}
                    {st.missing.length > 12 ? " …" : ""}. To write them in the same font, add the full font:
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {canLocalFonts && (
                      <button className="btn-secondary bg-white px-2.5 py-1.5 text-xs" onClick={loadLocalFonts}>
                        Use font from this computer
                      </button>
                    )}
                    <button className="btn-secondary bg-white px-2.5 py-1.5 text-xs" onClick={() => fontInput.current?.click()}>
                      Choose font file…
                    </button>
                    <input
                      ref={fontInput}
                      type="file"
                      accept=".ttf,.otf,.ttc,font/ttf,font/otf,font/collection"
                      className="hidden"
                      onChange={(e) => {
                        void chooseFontFile(e.target.files?.[0], activeTextBlock);
                        e.target.value = "";
                      }}
                    />
                  </div>
                  <p className="text-amber-800">Otherwise a similar standard font is used for this paragraph.</p>
                </div>
              );
            })()}
            {fontNote && <p className="text-xs text-slate-600">{fontNote}</p>}
            <div className="flex flex-wrap gap-2">
              <button
                className="btn-secondary py-2 text-sm"
                onClick={() =>
                  setLineEdits((prev) => {
                    const next = { ...prev };
                    delete next[activeTextBlock.id];
                    return next;
                  })
                }
              >
                <RotateCcw className="h-4 w-4" /> Undo changes
              </button>
              <button
                className="btn-secondary py-2 text-sm hover:border-red-300 hover:text-red-600"
                onClick={() => setLineEdit(activeTextBlock, { text: "" })}
              >
                <Trash2 className="h-4 w-4" /> Delete text
              </button>
            </div>
          </>
        ) : sel ? (
          <>
            <p className="font-semibold capitalize">{sel.type === "rect" ? "Hide-content box" : sel.type === "image" ? "Image / signature" : "Text"}</p>
            {sel.type === "text" && (
              <>
                <textarea className="input h-24" value={sel.text} autoFocus onChange={(e) => update(sel.id, { text: e.target.value })} />
                <div className="grid grid-cols-2 gap-3">
                  <label className="text-sm">
                    <span className="mb-1 block text-slate-600">Size</span>
                    <input type="number" min={6} max={120} className="input" value={sel.size} onChange={(e) => update(sel.id, { size: Number(e.target.value) || 12 })} />
                  </label>
                  <label className="text-sm">
                    <span className="mb-1 block text-slate-600">Color</span>
                    <input type="color" className="h-[38px] w-full rounded-lg border border-slate-200 p-1" value={sel.color} onChange={(e) => update(sel.id, { color: e.target.value })} />
                  </label>
                </div>
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" className="accent-brand-600" checked={!!sel.bold} onChange={(e) => update(sel.id, { bold: e.target.checked })} /> Bold
                </label>
                <p className="text-xs text-slate-400">Text in Arabic, Urdu, Hindi, Chinese and other scripts is added as an image.</p>
              </>
            )}
            {sel.type === "rect" && (
              <label className="block text-sm">
                <span className="mb-1 block text-slate-600">Fill color</span>
                <input type="color" className="h-10 w-full rounded-lg border border-slate-200 p-1" value={sel.color} onChange={(e) => update(sel.id, { color: e.target.value })} />
                <span className="mt-1 block text-xs text-slate-500">White matches most pages. Black is the usual look for redacted documents.</span>
              </label>
            )}
            {sel.type !== "text" && <p className="text-xs text-slate-500">Drag the round handle to resize.</p>}
            <div className="flex flex-wrap gap-2">
              {sel.type === "image" && sizes.length > 1 && (
                <button
                  className="btn-secondary py-2 text-sm"
                  onClick={() =>
                    setItems((prev) => [
                      ...prev,
                      ...sizes.map((_, p) => p).filter((p) => p !== sel.page).map((p) => ({ ...sel, id: `i${uid++}`, page: p })),
                    ])
                  }
                >
                  <Copy className="h-4 w-4" /> Add to all pages
                </button>
              )}
              <button
                className="btn-secondary py-2 text-sm hover:border-red-300 hover:text-red-600"
                onClick={() => {
                  setItems((prev) => prev.filter((i) => i.id !== sel.id));
                  setSelected(null);
                }}
              >
                <Trash2 className="h-4 w-4" /> Delete
              </button>
            </div>
          </>
        ) : (
          <div className="text-sm text-slate-600">
            <p className="mb-2 font-semibold text-ink">{mode === "sign" ? "Sign your document" : "Edit your PDF"}</p>
            <ol className="list-decimal space-y-1 pl-5">
              {mode === "sign" ? (
                <>
                  <li>Click <strong>Signature</strong> to draw, type or upload it.</li>
                  <li>Drag it into place and resize with the handle.</li>
                  <li>Add a date or initials if needed.</li>
                  <li>Click <strong>Save PDF</strong>.</li>
                </>
              ) : (
                <>
                  <li>
                    <TextCursorInput className="mr-1 inline h-4 w-4 align-text-bottom" />
                    Click any text on the page to change it.
                  </li>
                  <li>Add text, images or signatures, or hide content with a box.</li>
                  <li>Drag items to position them. Select one to change it.</li>
                  <li>Use the arrows to move between pages.</li>
                  <li>Click <strong>Save PDF</strong>.</li>
                </>
              )}
            </ol>
          </div>
        )}
        <div className="border-t border-slate-100 pt-4">
          {items.some((i) => i.type === "rect") && (
            <div className="mb-4 rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
              <label className="flex items-start gap-2 text-sm text-ink">
                <input type="checkbox" className="mt-0.5 accent-brand-600" checked={redact} onChange={(e) => setRedact(e.target.checked)} />
                <span>Permanently remove what&apos;s under the boxes</span>
              </label>
              <p className="mt-1.5 pl-6">
                {redact
                  ? "Recommended for private details. Pages with a box are saved as images, so their text can no longer be selected."
                  : "Boxes only cover content. The text underneath stays in the file and can still be copied or searched."}
              </p>
            </div>
          )}
          {error && <ErrorBox message={error} />}
          <button className="btn-primary w-full py-3" disabled={(!items.length && !changedLines.length) || busy} onClick={save}>
            {busy && <Loader2 className="h-5 w-5 animate-spin" />} Save PDF
          </button>
          <p className="mt-2 text-center text-xs text-slate-400">
            {changedLines.length ? `${changedLines.length} paragraph(s) changed · ` : ""}
            {items.length} item(s) added
          </p>
        </div>
      </aside>

      {showSig && (
        <SignatureModal
          onClose={() => setShowSig(false)}
          onDone={(s) => {
            setShowSig(false);
            addImage(s, 0.28);
          }}
        />
      )}
    </div>
  );
}
