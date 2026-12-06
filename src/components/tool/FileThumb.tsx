"use client";

import { useEffect, useRef, useState } from "react";
import { FileText } from "lucide-react";

/** Small preview: first page of a PDF, or the image itself. */
export function FileThumb({ file, className = "h-16 w-12" }: { file: File; className?: string }) {
  const [src, setSrc] = useState<string | null>(null);
  const cancelled = useRef(false);

  useEffect(() => {
    cancelled.current = false;
    let url: string | null = null;
    (async () => {
      if (file.type.startsWith("image/")) {
        url = URL.createObjectURL(file);
        setSrc(url);
        return;
      }
      if (file.type === "application/pdf" || /\.pdf$/i.test(file.name)) {
        try {
          const { openPdfjs, renderPageToCanvas } = await import("@/lib/pdf/core");
          const doc = await openPdfjs(file);
          const canvas = await renderPageToCanvas(doc, 1, 0.35);
          if (!cancelled.current) setSrc(canvas.toDataURL("image/jpeg", 0.7));
          await doc.loadingTask.destroy();
        } catch {
          /* encrypted or broken: keep the icon */
        }
      }
    })();
    return () => {
      cancelled.current = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [file]);

  return (
    <div className={`flex shrink-0 items-center justify-center overflow-hidden rounded-md border border-slate-200 bg-slate-50 ${className}`}>
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" className="h-full w-full object-contain" />
      ) : (
        <FileText className="h-5 w-5 text-slate-400" />
      )}
    </div>
  );
}
