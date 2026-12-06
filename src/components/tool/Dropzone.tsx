"use client";

import { useRef, useState } from "react";
import { UploadCloud } from "lucide-react";

export function Dropzone({
  accept,
  multiple,
  label,
  onFiles,
  compact = false,
}: {
  accept: string;
  multiple: boolean;
  label: string;
  onFiles: (files: File[]) => void;
  compact?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);

  const handle = (list: FileList | null) => {
    if (!list?.length) return;
    const files = Array.from(list);
    onFiles(multiple ? files : files.slice(0, 1));
  };

  if (compact) {
    return (
      <>
        <button type="button" className="btn-secondary w-full" onClick={() => input.current?.click()}>
          <UploadCloud className="h-4 w-4" /> Add more files
        </button>
        <input ref={input} type="file" hidden accept={accept} multiple={multiple} onChange={(e) => { handle(e.target.files); e.target.value = ""; }} />
      </>
    );
  }

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        handle(e.dataTransfer.files);
      }}
      onClick={() => input.current?.click()}
      onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && input.current?.click()}
      role="button"
      tabIndex={0}
      className={`group flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-12 text-center transition focus-ring sm:py-16 ${
        over ? "border-brand-500 bg-brand-50" : "border-slate-300 bg-white hover:border-brand-400"
      }`}
    >
      <UploadCloud className="h-9 w-9 text-slate-400 transition group-hover:text-brand-600" strokeWidth={1.5} />
      <p className="mt-4 text-base font-semibold text-ink">
        {multiple ? "Select files" : "Select a file"} <span className="font-normal text-slate-500">or drop {multiple ? "them" : "it"} here</span>
      </p>
      <p className="mt-1 text-sm text-slate-500">{label}</p>
      <input
        ref={input}
        type="file"
        hidden
        accept={accept}
        multiple={multiple}
        onChange={(e) => {
          handle(e.target.files);
          e.target.value = "";
        }}
      />
    </div>
  );
}
