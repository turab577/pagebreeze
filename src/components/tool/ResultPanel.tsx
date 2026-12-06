"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Check, Copy, Download, FileArchive, RotateCcw, CheckCircle2 } from "lucide-react";
import type { OutputFile, ToolResult } from "@/lib/pdf/core";
import { formatBytes, zipFiles } from "@/lib/pdf/core";
import { TOOLS } from "@/lib/tools";

function save(file: OutputFile) {
  const url = URL.createObjectURL(file.blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

const NEXT_STEPS = ["compress-pdf", "merge-pdf", "protect-pdf", "sign-pdf", "add-page-numbers"];

export function ResultPanel({
  result,
  zipName,
  onReset,
  currentSlug,
}: {
  result: ToolResult;
  zipName: string;
  onReset: () => void;
  currentSlug: string;
}) {
  const [copied, setCopied] = useState(false);
  const [zipping, setZipping] = useState(false);
  const many = result.files.length > 1;

  // Single output: start the download right away.
  const autoSaved = useRef<ToolResult | null>(null);
  useEffect(() => {
    if (autoSaved.current === result) return;
    autoSaved.current = result;
    if (result.files.length === 1 && !result.text) save(result.files[0]);
  }, [result]);

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
      <div className="flex flex-col items-center text-center">
        <CheckCircle2 className="h-10 w-10 text-accent-600" strokeWidth={1.5} />
        <h2 className="mt-3 text-xl font-semibold">Your {many ? "files are" : "file is"} ready</h2>
        {result.note && <p className="mt-2 max-w-lg text-slate-600">{result.note}</p>}
      </div>

      <div className="mt-6 flex flex-wrap justify-center gap-3">
        {many ? (
          <button
            className="btn-primary"
            disabled={zipping}
            onClick={async () => {
              setZipping(true);
              try {
                save(await zipFiles(result.files, zipName));
              } finally {
                setZipping(false);
              }
            }}
          >
            <FileArchive className="h-5 w-5" /> {zipping ? "Preparing ZIP…" : `Download all (${result.files.length}) as ZIP`}
          </button>
        ) : (
          <button className="btn-primary" onClick={() => save(result.files[0])}>
            <Download className="h-5 w-5" /> Download {result.files[0].name.split(".").pop()?.toUpperCase()}
          </button>
        )}
        <button className="btn-secondary" onClick={onReset}>
          <RotateCcw className="h-4 w-4" /> Start over
        </button>
      </div>

      {many && (
        <ul className="mx-auto mt-6 max-h-72 max-w-xl divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200">
          {result.files.map((f, i) => (
            <li key={i} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
              <span className="truncate">{f.name}</span>
              <span className="flex shrink-0 items-center gap-3">
                <span className="text-slate-400">{formatBytes(f.blob.size)}</span>
                <button onClick={() => save(f)} className="rounded-lg p-1.5 text-brand-700 hover:bg-brand-50" aria-label={`Download ${f.name}`}>
                  <Download className="h-4 w-4" />
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}

      {result.text !== undefined && (
        <div className="mt-6">
          <div className="mb-2 flex items-center justify-between">
            <p className="text-sm font-semibold text-slate-700">Extracted text</p>
            <button
              className="btn-secondary py-1.5 text-sm"
              onClick={async () => {
                await navigator.clipboard.writeText(result.text ?? "");
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              }}
            >
              {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />} {copied ? "Copied" : "Copy text"}
            </button>
          </div>
          <textarea readOnly value={result.text} className="input h-72 font-mono text-xs leading-relaxed" />
        </div>
      )}

      <div className="mt-8 border-t border-slate-100 pt-6">
        <p className="mb-3 text-center text-sm font-semibold text-slate-500">Continue with</p>
        <div className="flex flex-wrap justify-center gap-2">
          {NEXT_STEPS.filter((s) => s !== currentSlug).slice(0, 4).map((slug) => {
            const t = TOOLS.find((x) => x.slug === slug)!;
            return (
              <Link key={slug} href={`/${slug}`} className="rounded-full bg-slate-100 px-4 py-1.5 text-sm font-medium text-slate-700 hover:bg-brand-50 hover:text-brand-700">
                {t.name}
              </Link>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export function ProgressBar({ value, label }: { value: number | null; label: string }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-10 text-center">
      <div className="mx-auto h-12 w-12 animate-spin rounded-full border-4 border-brand-100 border-t-brand-600" />
      <p className="mt-5 font-semibold">{label}</p>
      <div className="mx-auto mt-4 h-2 max-w-sm overflow-hidden rounded-full bg-slate-100">
        <div
          className={`h-full rounded-full bg-brand-500 transition-all ${value === null ? "w-1/3 animate-pulse" : ""}`}
          style={value === null ? undefined : { width: `${Math.round(value * 100)}%` }}
        />
      </div>
      <p className="mt-3 text-xs text-slate-400">Working on your device — nothing is uploaded.</p>
    </div>
  );
}
