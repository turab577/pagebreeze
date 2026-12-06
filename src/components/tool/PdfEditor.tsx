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
  Trash2,
  Type,
} from "lucide-react";
import type { ToolResult } from "@/lib/pdf/core";
import type { EditItem } from "@/lib/pdf/edit";
import { Dropzone } from "./Dropzone";
import { ErrorBox, friendlyError } from "./GenericTool";
import { ProgressBar, ResultPanel } from "./ResultPanel";
import { SignatureModal, type SignatureImage } from "./SignatureModal";

type Item = EditItem & { ratio?: number };
type PageSize = { W: number; H: number };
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
    dragState.current = { id: it.id, kind, sx: e.clientX, sy: e.clientY, ox: it.x, oy: it.y, ow: it.w, oh: it.h };
  };

  const add = (partial: Omit<Item, "id" | "page">) => {
    const id = `i${uid++}`;
    setItems((prev) => [...prev, { ...partial, id, page: pageIdx }]);
    setSelected(id);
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

  const save = async () => {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const { applyEdits } = await import("@/lib/pdf/edit");
      setResult(await applyEdits(file, items, mode === "sign" ? "signed" : "edited"));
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
            <Square className="h-4 w-4" /> White-out
          </button>
        </div>

        {/* Page */}
        <div ref={wrap} className="flex justify-center overflow-hidden rounded-xl bg-slate-100 p-2 sm:p-4">
          <div className="relative shadow-md ring-1 ring-slate-200" style={{ width: displayWidth || undefined }}>
            <canvas ref={canvas} className="block bg-white" />
            <div ref={overlay} className="absolute inset-0" onPointerDown={() => setSelected(null)}>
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
        {sel ? (
          <>
            <p className="font-semibold capitalize">{sel.type === "rect" ? "White-out box" : sel.type === "image" ? "Image / signature" : "Text"}</p>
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
                <p className="text-xs text-slate-400">Standard PDF fonts support Latin characters only.</p>
              </>
            )}
            {sel.type === "rect" && (
              <label className="block text-sm">
                <span className="mb-1 block text-slate-600">Fill color</span>
                <input type="color" className="h-10 w-full rounded-lg border border-slate-200 p-1" value={sel.color} onChange={(e) => update(sel.id, { color: e.target.value })} />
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
                  <li>Add text, images, signatures or white-out boxes.</li>
                  <li>Drag items to position them. Select one to change it.</li>
                  <li>Use the arrows to move between pages.</li>
                  <li>Click <strong>Save PDF</strong>.</li>
                </>
              )}
            </ol>
          </div>
        )}
        <div className="border-t border-slate-100 pt-4">
          {error && <ErrorBox message={error} />}
          <button className="btn-primary w-full py-3" disabled={!items.length || busy} onClick={save}>
            {busy && <Loader2 className="h-5 w-5 animate-spin" />} Save PDF
          </button>
          <p className="mt-2 text-center text-xs text-slate-400">{items.length} item(s) added</p>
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
