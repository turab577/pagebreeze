"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, GripVertical, Loader2, Trash2, AlertCircle, ImagePlus, X, Info, AlertTriangle, Ban, ArrowRight } from "lucide-react";
import type { ToolResult } from "@/lib/pdf/core";
import { formatBytes } from "@/lib/pdf/core";
import { CONFIGS, type Field, type Opts } from "./configs";
import { checkFile, type Notice } from "./checks";
import { Dropzone } from "./Dropzone";
import { FileThumb } from "./FileThumb";
import { ProgressBar, ResultPanel } from "./ResultPanel";

type Entry = { id: string; file: File };
let uid = 0;

export function friendlyError(e: unknown) {
  const err = e as Error;
  if (err?.name === "UserError") return err.message;
  console.error(e);
  return "Something went wrong while processing this file. Please check that it is valid and try again.";
}

function matchesAccept(file: File, accept: string) {
  const rules = accept.split(",").map((r) => r.trim().toLowerCase());
  const name = file.name.toLowerCase();
  const type = file.type.toLowerCase();
  return rules.some((r) =>
    r.startsWith(".") ? name.endsWith(r) : r.endsWith("/*") ? type.startsWith(r.slice(0, -1)) : type === r,
  );
}

export function GenericTool({ slug }: { slug: string }) {
  const config = CONFIGS[slug];
  const [entries, setEntries] = useState<Entry[]>([]);
  const [opts, setOpts] = useState<Opts>(() =>
    Object.fromEntries(config.fields.map((f) => [f.key, f.default])),
  );
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ToolResult | null>(null);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  // Pre-check result per file id: undefined = still checking, null = fine.
  const [notices, setNotices] = useState<Record<string, Notice | null>>({});

  useEffect(() => {
    let alive = true;
    for (const e of entries) {
      if (e.id in notices) continue;
      checkFile(slug, e.file).then((n) => {
        if (alive) setNotices((prev) => ({ ...prev, [e.id]: n }));
      });
    }
    return () => {
      alive = false;
    };
  }, [entries, notices, slug]);

  const visibleFields = useMemo(() => config.fields.filter((f) => !f.showIf || f.showIf(opts)), [config, opts]);

  const addFiles = (files: File[]) => {
    const ok = files.filter((f) => matchesAccept(f, config.accept));
    if (ok.length < files.length) setError(`Some files were skipped. This tool accepts ${config.acceptLabel}.`);
    else setError(null);
    const mapped = ok.map((file) => ({ id: `f${uid++}`, file }));
    setEntries((prev) => (config.multiple ? [...prev, ...mapped] : mapped.slice(0, 1)));
  };

  const move = (from: number, to: number) => {
    setEntries((prev) => {
      if (to < 0 || to >= prev.length) return prev;
      const next = [...prev];
      const [it] = next.splice(from, 1);
      next.splice(to, 0, it);
      return next;
    });
  };

  const run = async () => {
    setBusy(true);
    setError(null);
    setProgress(null);
    try {
      const r = await config.run(
        entries.map((e) => e.file),
        opts,
        (done, total) => setProgress(done / total),
      );
      setResult(r);
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  };

  const reset = () => {
    setEntries([]);
    setResult(null);
    setError(null);
  };

  if (result) {
    return <ResultPanel result={result} zipName={config.zipName} onReset={reset} currentSlug={slug} />;
  }
  if (busy) return <ProgressBar value={progress} label={config.working} />;

  if (!entries.length) {
    return (
      <div>
        <Dropzone accept={config.accept} multiple={config.multiple} label={config.acceptLabel} onFiles={addFiles} />
        {error && <ErrorBox message={error} />}
      </div>
    );
  }

  const minFiles = config.minFiles ?? 1;
  const fileNotices = entries
    .map((e) => ({ entry: e, notice: notices[e.id] }))
    .filter((x): x is { entry: Entry; notice: Notice } => !!x.notice);
  const blocked = fileNotices.filter((x) => x.notice.tone === "block");
  const checking = entries.some((e) => !(e.id in notices));
  const canRun = entries.length >= minFiles && blocked.length === 0;

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
      <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-6">
        <div className="mb-4 flex items-center justify-between">
          <p className="font-semibold">
            {entries.length} file{entries.length > 1 ? "s" : ""} selected
          </p>
          {config.reorder && entries.length > 1 && (
            <p className="text-xs text-slate-500">Drag or use arrows to set the order</p>
          )}
        </div>
        <ul className="space-y-2">
          {entries.map((e, i) => (
            <li
              key={e.id}
              draggable={config.reorder}
              onDragStart={() => setDragIndex(i)}
              onDragOver={(ev) => {
                ev.preventDefault();
                if (dragIndex !== null && dragIndex !== i) {
                  move(dragIndex, i);
                  setDragIndex(i);
                }
              }}
              onDragEnd={() => setDragIndex(null)}
              className={`flex items-center gap-3 rounded-xl border p-2.5 transition ${
                dragIndex === i ? "border-brand-400 bg-brand-50" : "border-slate-200 bg-white"
              }`}
            >
              {config.reorder && <GripVertical className="h-4 w-4 shrink-0 cursor-grab text-slate-300" />}
              <FileThumb file={e.file} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{e.file.name}</p>
                <p className="text-xs text-slate-500">
                  {formatBytes(e.file.size)}
                  {notices[e.id]?.tone === "block" && <span className="ml-2 font-medium text-amber-700">· Can&apos;t be processed</span>}
                </p>
              </div>
              {config.reorder && (
                <div className="flex flex-col">
                  <button onClick={() => move(i, i - 1)} disabled={i === 0} className="rounded p-1 text-slate-400 hover:text-brand-700 disabled:opacity-30" aria-label="Move up">
                    <ArrowUp className="h-4 w-4" />
                  </button>
                  <button onClick={() => move(i, i + 1)} disabled={i === entries.length - 1} className="rounded p-1 text-slate-400 hover:text-brand-700 disabled:opacity-30" aria-label="Move down">
                    <ArrowDown className="h-4 w-4" />
                  </button>
                </div>
              )}
              <button
                onClick={() => setEntries((prev) => prev.filter((x) => x.id !== e.id))}
                className="rounded-lg p-2 text-slate-400 hover:bg-red-50 hover:text-red-600"
                aria-label={`Remove ${e.file.name}`}
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </li>
          ))}
        </ul>
        <div className="mt-4">
          {config.multiple ? (
            <Dropzone accept={config.accept} multiple label={config.acceptLabel} onFiles={addFiles} compact />
          ) : (
            <button className="btn-secondary w-full" onClick={reset}>
              Choose a different file
            </button>
          )}
        </div>
      </div>

      <aside className="h-fit rounded-xl border border-slate-200 bg-white p-5 sm:p-6 lg:sticky lg:top-24">
        {visibleFields.length > 0 && (
          <div className="mb-6 space-y-4">
            <p className="font-semibold">Options</p>
            {visibleFields.map((f) => (
              <FieldInput key={f.key} field={f} value={opts[f.key]} onChange={(v) => setOpts((o) => ({ ...o, [f.key]: v }))} />
            ))}
          </div>
        )}
        {fileNotices.map(({ entry, notice }) => (
          <NoticeBox key={entry.id} notice={notice} fileName={entries.length > 1 ? entry.file.name : undefined} />
        ))}
        {error && <ErrorBox message={error} />}
        <button className="btn-primary mt-2 w-full py-3" disabled={!canRun || busy} onClick={run}>
          {busy && <Loader2 className="h-5 w-5 animate-spin" />}
          {config.action}
        </button>
        {checking && (
          <p className="mt-2 flex items-center justify-center gap-1.5 text-xs text-slate-500">
            <Loader2 className="h-3 w-3 animate-spin" /> Checking your file…
          </p>
        )}
        {blocked.length > 0 && (
          <p className="mt-2 text-center text-xs text-slate-500">
            {entries.length > 1 ? "Remove the file marked above to continue." : "Choose a different file to continue."}
          </p>
        )}
        {entries.length < minFiles && <p className="mt-2 text-center text-xs text-slate-500">Add at least {minFiles} files.</p>}
      </aside>
    </div>
  );
}

const NOTICE_STYLES = {
  info: { box: "border-brand-200 bg-brand-50 text-brand-900", icon: Info, iconClass: "text-brand-600" },
  warn: { box: "border-amber-200 bg-amber-50 text-amber-900", icon: AlertTriangle, iconClass: "text-amber-600" },
  block: { box: "border-amber-300 bg-amber-50 text-amber-950", icon: Ban, iconClass: "text-amber-700" },
} as const;

export function NoticeBox({ notice, fileName }: { notice: Notice; fileName?: string }) {
  const st = NOTICE_STYLES[notice.tone];
  const Icon = st.icon;
  return (
    <div className={`mb-4 flex gap-2.5 rounded-lg border p-3 text-sm leading-relaxed ${st.box}`} role={notice.tone === "info" ? "status" : "alert"}>
      <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${st.iconClass}`} />
      <div>
        {fileName && <p className="mb-0.5 font-semibold break-all">{fileName}</p>}
        <p>{notice.message}</p>
        {notice.action && (
          <Link href={notice.action.href} className="mt-1.5 inline-flex items-center gap-1 font-semibold underline underline-offset-2 hover:no-underline">
            {notice.action.label} <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        )}
      </div>
    </div>
  );
}

export function ErrorBox({ message }: { message: string }) {
  return (
    <div className="my-4 flex gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700" role="alert">
      <AlertCircle className="h-5 w-5 shrink-0" />
      <span>{message}</span>
    </div>
  );
}

function FieldInput({
  field: f,
  value,
  onChange,
}: {
  field: Field;
  value: string | number | boolean;
  onChange: (v: string | number | boolean) => void;
}) {
  const id = `opt-${f.key}`;
  if (f.type === "segmented") {
    return (
      <fieldset>
        <legend className="mb-1.5 text-sm font-medium text-slate-700">{f.label}</legend>
        <div className="grid grid-flow-col gap-1 rounded-lg bg-slate-100 p-1" role="radiogroup">
          {f.options!.map((o) => {
            const active = String(value) === o.value;
            return (
              <button
                key={o.value}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => onChange(o.value)}
                className={`rounded-md px-3 py-1.5 text-sm font-medium transition focus-ring ${
                  active ? "bg-white text-ink shadow-sm ring-1 ring-slate-200" : "text-slate-600 hover:text-ink"
                }`}
              >
                {o.label}
              </button>
            );
          })}
        </div>
      </fieldset>
    );
  }
  if (f.type === "image") {
    return <ImageField id={id} label={f.label} help={f.help} value={String(value)} onChange={onChange} />;
  }
  if (f.type === "checkbox") {
    return (
      <label htmlFor={id} className="flex cursor-pointer items-start gap-2.5 text-sm text-slate-700">
        <input
          id={id}
          type="checkbox"
          checked={!!value}
          onChange={(e) => onChange(e.target.checked)}
          className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-brand-600"
        />
        {f.label}
      </label>
    );
  }
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 flex justify-between text-sm font-medium text-slate-700">
        {f.label}
        {f.type === "range" && <span className="text-slate-500">{String(value)}</span>}
      </label>
      {f.type === "select" ? (
        <select id={id} className="input" value={String(value)} onChange={(e) => onChange(e.target.value)}>
          {f.options!.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      ) : f.type === "color" ? (
        <input id={id} type="color" className="h-10 w-full cursor-pointer rounded-lg border border-slate-200 bg-white p-1" value={String(value)} onChange={(e) => onChange(e.target.value)} />
      ) : f.type === "range" ? (
        <input id={id} type="range" className="w-full accent-brand-600" min={f.min} max={f.max} step={f.step} value={Number(value)} onChange={(e) => onChange(Number(e.target.value))} />
      ) : (
        <input
          id={id}
          type={f.type}
          className="input"
          value={String(value)}
          min={f.min}
          max={f.max}
          placeholder={f.placeholder}
          autoComplete={f.type === "password" ? "new-password" : "off"}
          onChange={(e) => onChange(f.type === "number" ? Number(e.target.value) : e.target.value)}
        />
      )}
      {f.help && <p className="mt-1 text-xs text-slate-500">{f.help}</p>}
    </div>
  );
}

/** Reads an image file and returns a PNG (or JPEG) data URL that pdf-lib can embed. */
async function imageToDataUrl(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    await img.decode();
    const isSvg = file.type === "image/svg+xml" || file.name.toLowerCase().endsWith(".svg");
    let w = img.naturalWidth || 1200;
    let h = img.naturalHeight || 1200;
    // Render SVGs large so they stay sharp; cap very large bitmaps to keep the PDF small.
    const target = isSvg ? 2000 : Math.min(2400, Math.max(w, h));
    const k = target / Math.max(w, h);
    w = Math.round(w * k);
    h = Math.round(h * k);
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    canvas.getContext("2d")!.drawImage(img, 0, 0, w, h);
    return file.type === "image/jpeg" ? canvas.toDataURL("image/jpeg", 0.92) : canvas.toDataURL("image/png");
  } finally {
    URL.revokeObjectURL(url);
  }
}

function ImageField({
  id,
  label,
  help,
  value,
  onChange,
}: {
  id: string;
  label: string;
  help?: string;
  value: string;
  onChange: (v: string) => void;
}) {
  const [err, setErr] = useState<string | null>(null);
  const [name, setName] = useState("");
  const pick = async (file?: File) => {
    if (!file) return;
    setErr(null);
    try {
      onChange(await imageToDataUrl(file));
      setName(file.name);
    } catch {
      setErr("That image couldn't be read. Try a PNG or JPG file.");
    }
  };
  return (
    <div>
      <p className="mb-1.5 text-sm font-medium text-slate-700">{label}</p>
      {value ? (
        <div className="flex items-center gap-3 rounded-lg border border-slate-200 p-2">
          <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-md bg-[conic-gradient(#f1f5f9_25%,#fff_0_50%,#f1f5f9_0_75%,#fff_0)] bg-[length:12px_12px] ring-1 ring-slate-200">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={value} alt="Watermark preview" className="max-h-12 max-w-12 object-contain" />
          </span>
          <span className="min-w-0 flex-1 truncate text-sm text-slate-700">{name || "Selected image"}</span>
          <label htmlFor={id} className="cursor-pointer rounded-md px-2 py-1 text-sm font-medium text-brand-700 hover:bg-brand-50">
            Change
          </label>
          <button type="button" onClick={() => { onChange(""); setName(""); }} className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label="Remove image">
            <X className="h-4 w-4" />
          </button>
        </div>
      ) : (
        <label
          htmlFor={id}
          className="flex cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed border-slate-300 px-4 py-5 text-center text-sm text-slate-600 transition hover:border-brand-400 hover:bg-slate-50"
        >
          <ImagePlus className="h-5 w-5 text-slate-400" strokeWidth={1.6} />
          <span className="font-medium text-ink">Choose an image</span>
        </label>
      )}
      <input
        id={id}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/svg+xml,image/gif,.png,.jpg,.jpeg,.webp,.svg,.gif"
        className="sr-only"
        onChange={(e) => {
          pick(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      {err && <p className="mt-1 text-xs text-red-600">{err}</p>}
      {help && !err && <p className="mt-1 text-xs text-slate-500">{help}</p>}
    </div>
  );
}
