"use client";

import { useEffect, useState } from "react";
import { ArrowDownUp, RotateCcw, RotateCw, Trash2, Undo2 } from "lucide-react";
import type { ToolResult } from "@/lib/pdf/core";
import { Dropzone } from "./Dropzone";
import { ErrorBox, friendlyError } from "./GenericTool";
import { ProgressBar, ResultPanel } from "./ResultPanel";

type PageItem = { key: string; index: number; rotate: number; thumb: string | null };

export default function OrganizeTool() {
  const [file, setFile] = useState<File | null>(null);
  const [pages, setPages] = useState<PageItem[]>([]);
  const [original, setOriginal] = useState<PageItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ToolResult | null>(null);
  const [drag, setDrag] = useState<number | null>(null);

  useEffect(() => {
    if (!file) return;
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError(null);
      try {
        const { openPdfjs, renderPageToCanvas } = await import("@/lib/pdf/core");
        const doc = await openPdfjs(file);
        const initial: PageItem[] = Array.from({ length: doc.numPages }, (_, i) => ({
          key: `p${i}`,
          index: i,
          rotate: 0,
          thumb: null,
        }));
        setPages(initial);
        setOriginal(initial);
        setLoading(false);
        for (let i = 0; i < doc.numPages && !cancelled; i++) {
          const canvas = await renderPageToCanvas(doc, i + 1, 0.4);
          const thumb = canvas.toDataURL("image/jpeg", 0.75);
          canvas.width = canvas.height = 0;
          const update = (list: PageItem[]) => list.map((p) => (p.index === i ? { ...p, thumb } : p));
          setPages(update);
          setOriginal(update);
        }
        await doc.loadingTask.destroy();
      } catch (e) {
        setError(friendlyError(e));
        setFile(null);
        setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [file]);

  const move = (from: number, to: number) =>
    setPages((prev) => {
      const next = [...prev];
      const [it] = next.splice(from, 1);
      next.splice(to, 0, it);
      return next;
    });

  const rotate = (key: string, delta: number) =>
    setPages((prev) => prev.map((p) => (p.key === key ? { ...p, rotate: (p.rotate + delta + 360) % 360 } : p)));

  const save = async () => {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const { organizePdf } = await import("@/lib/pdf/organize");
      setResult(await organizePdf(file, pages.map((p) => ({ index: p.index, rotate: p.rotate }))));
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
        zipName="organized.zip"
        currentSlug="organize-pdf"
        onReset={() => {
          setResult(null);
          setFile(null);
          setPages([]);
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
  if (loading) return <ProgressBar value={null} label="Loading pages…" />;

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-6">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-600">
          <span className="font-semibold text-ink">{pages.length} pages</span> · drag to reorder, hover a page to rotate or delete
        </p>
        <div className="flex flex-wrap gap-2">
          <button className="btn-secondary py-2 text-sm" onClick={() => setPages((p) => [...p].reverse())}>
            <ArrowDownUp className="h-4 w-4" /> Reverse
          </button>
          <button className="btn-secondary py-2 text-sm" onClick={() => setPages(original)}>
            <Undo2 className="h-4 w-4" /> Reset
          </button>
          <button className="btn-primary py-2 text-sm" disabled={!pages.length} onClick={save}>
            Save PDF
          </button>
        </div>
      </div>
      {error && <ErrorBox message={error} />}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
        {pages.map((p, i) => (
          <div
            key={p.key}
            draggable
            onDragStart={() => setDrag(i)}
            onDragOver={(e) => {
              e.preventDefault();
              if (drag !== null && drag !== i) {
                move(drag, i);
                setDrag(i);
              }
            }}
            onDragEnd={() => setDrag(null)}
            className={`group relative cursor-grab rounded-xl border bg-slate-50 p-2 transition active:cursor-grabbing ${
              drag === i ? "border-brand-500 ring-2 ring-brand-200" : "border-slate-200 hover:border-brand-300"
            }`}
          >
            <div className="flex aspect-[3/4] items-center justify-center overflow-hidden">
              {p.thumb ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={p.thumb}
                  alt={`Page ${p.index + 1}`}
                  className="max-h-full max-w-full shadow-sm transition-transform"
                  style={{ transform: `rotate(${p.rotate}deg)` }}
                  draggable={false}
                />
              ) : (
                <div className="h-full w-full animate-pulse rounded bg-slate-200" />
              )}
            </div>
            <p className="mt-1.5 text-center text-xs font-medium text-slate-500">{p.index + 1}</p>
            <div className="absolute top-3 right-3 flex gap-1 opacity-100 transition sm:opacity-0 sm:group-hover:opacity-100">
              <button onClick={() => rotate(p.key, -90)} className="rounded-lg bg-white p-1.5 shadow ring-1 ring-slate-200 hover:text-brand-700" aria-label="Rotate left">
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
              <button onClick={() => rotate(p.key, 90)} className="rounded-lg bg-white p-1.5 shadow ring-1 ring-slate-200 hover:text-brand-700" aria-label="Rotate right">
                <RotateCw className="h-3.5 w-3.5" />
              </button>
              <button
                onClick={() => setPages((prev) => prev.filter((x) => x.key !== p.key))}
                className="rounded-lg bg-white p-1.5 shadow ring-1 ring-slate-200 hover:text-red-600"
                aria-label="Delete page"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
