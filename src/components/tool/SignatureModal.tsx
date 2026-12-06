"use client";

import { useEffect, useRef, useState } from "react";
import { Caveat, Dancing_Script, Great_Vibes } from "next/font/google";
import { Eraser, X } from "lucide-react";

const dancing = Dancing_Script({ subsets: ["latin"], weight: "600" });
const vibes = Great_Vibes({ subsets: ["latin"], weight: "400" });
const caveat = Caveat({ subsets: ["latin"], weight: "600" });
const FONTS = [dancing, vibes, caveat];
const INKS = ["#111827", "#1d4ed8", "#0b8474"];

/** Crop transparent edges so the signature box hugs the ink. */
function trimCanvas(src: HTMLCanvasElement) {
  const ctx = src.getContext("2d")!;
  const { width, height } = src;
  const data = ctx.getImageData(0, 0, width, height).data;
  let top = height, left = width, right = 0, bottom = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] > 10) {
        if (x < left) left = x;
        if (x > right) right = x;
        if (y < top) top = y;
        if (y > bottom) bottom = y;
      }
    }
  }
  if (right < left) return null;
  const pad = 6;
  left = Math.max(0, left - pad);
  top = Math.max(0, top - pad);
  const w = Math.min(width, right + pad) - left;
  const h = Math.min(height, bottom + pad) - top;
  const out = document.createElement("canvas");
  out.width = w;
  out.height = h;
  out.getContext("2d")!.drawImage(src, left, top, w, h, 0, 0, w, h);
  return out;
}

export type SignatureImage = { src: string; ratio: number };

export function SignatureModal({ onClose, onDone }: { onClose: () => void; onDone: (s: SignatureImage) => void }) {
  const [tab, setTab] = useState<"draw" | "type" | "upload">("draw");
  const [ink, setInk] = useState(INKS[0]);
  const [name, setName] = useState("");
  const [font, setFont] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const last = useRef<{ x: number; y: number } | null>(null);
  const hasInk = useRef(false);

  useEffect(() => {
    const c = canvas.current;
    if (!c || tab !== "draw") return;
    const dpr = window.devicePixelRatio || 1;
    const rect = c.getBoundingClientRect();
    c.width = rect.width * dpr;
    c.height = rect.height * dpr;
    const ctx = c.getContext("2d")!;
    ctx.scale(dpr, dpr);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    hasInk.current = false;
  }, [tab]);

  const point = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const finish = (c: HTMLCanvasElement) => {
    const t = trimCanvas(c);
    if (!t) {
      setError("Please create a signature first.");
      return;
    }
    onDone({ src: t.toDataURL("image/png"), ratio: t.width / t.height });
  };

  const create = async () => {
    setError(null);
    if (tab === "draw") {
      if (!hasInk.current || !canvas.current) return setError("Draw your signature in the box first.");
      return finish(canvas.current);
    }
    if (tab === "type") {
      if (!name.trim()) return setError("Type your name first.");
      const family = FONTS[font].style.fontFamily;
      await document.fonts.load(`120px ${family}`);
      const c = document.createElement("canvas");
      const ctx = c.getContext("2d")!;
      ctx.font = `120px ${family}`;
      c.width = Math.ceil(ctx.measureText(name).width + 60);
      c.height = 200;
      ctx.font = `120px ${family}`;
      ctx.fillStyle = ink;
      ctx.textBaseline = "middle";
      ctx.fillText(name, 30, 100);
      return finish(c);
    }
  };

  const upload = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    try {
      const bmp = await createImageBitmap(file);
      const c = document.createElement("canvas");
      c.width = bmp.width;
      c.height = bmp.height;
      const ctx = c.getContext("2d")!;
      ctx.drawImage(bmp, 0, 0);
      // Make near-white background transparent so it sits nicely on the page.
      const img = ctx.getImageData(0, 0, c.width, c.height);
      for (let i = 0; i < img.data.length; i += 4) {
        const d = img.data;
        if (d[i] > 235 && d[i + 1] > 235 && d[i + 2] > 235) d[i + 3] = 0;
      }
      ctx.putImageData(img, 0, 0);
      finish(c);
    } catch {
      setError("Could not read that image.");
    }
  };

  const tabBtn = (id: typeof tab, label: string) => (
    <button
      onClick={() => setTab(id)}
      className={`flex-1 rounded-lg py-2 text-sm font-semibold transition ${tab === id ? "bg-white text-brand-700 shadow-sm" : "text-slate-500 hover:text-ink"}`}
    >
      {label}
    </button>
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" role="dialog" aria-modal="true">
      <div className="w-full max-w-xl rounded-xl bg-white p-6 shadow-2xl">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-semibold">Create your signature</h2>
          <button onClick={onClose} className="rounded-lg p-2 hover:bg-slate-100" aria-label="Close">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="mb-4 flex gap-1 rounded-xl bg-slate-100 p-1">
          {tabBtn("draw", "Draw")}
          {tabBtn("type", "Type")}
          {tabBtn("upload", "Upload")}
        </div>

        {tab !== "upload" && (
          <div className="mb-3 flex items-center gap-2">
            <span className="text-sm text-slate-500">Ink:</span>
            {INKS.map((c) => (
              <button
                key={c}
                onClick={() => setInk(c)}
                className={`h-7 w-7 rounded-full ring-2 ring-offset-2 ${ink === c ? "ring-brand-500" : "ring-transparent"}`}
                style={{ background: c }}
                aria-label={`Ink color ${c}`}
              />
            ))}
          </div>
        )}

        {tab === "draw" && (
          <div className="relative">
            <canvas
              ref={canvas}
              className="h-48 w-full touch-none rounded-lg border-2 border-dashed border-slate-200 bg-slate-50"
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                drawing.current = true;
                last.current = point(e);
              }}
              onPointerMove={(e) => {
                if (!drawing.current || !last.current) return;
                const ctx = e.currentTarget.getContext("2d")!;
                const p = point(e);
                ctx.strokeStyle = ink;
                ctx.lineWidth = 2.6;
                ctx.beginPath();
                ctx.moveTo(last.current.x, last.current.y);
                ctx.lineTo(p.x, p.y);
                ctx.stroke();
                last.current = p;
                hasInk.current = true;
              }}
              onPointerUp={() => {
                drawing.current = false;
                last.current = null;
              }}
            />
            <button
              onClick={() => {
                const c = canvas.current!;
                c.getContext("2d")!.clearRect(0, 0, c.width, c.height);
                hasInk.current = false;
              }}
              className="absolute top-2 right-2 flex items-center gap-1 rounded-lg bg-white px-2 py-1 text-xs font-medium text-slate-600 shadow ring-1 ring-slate-200"
            >
              <Eraser className="h-3.5 w-3.5" /> Clear
            </button>
            <p className="mt-2 text-center text-xs text-slate-400">Sign above with your mouse, finger or stylus</p>
          </div>
        )}

        {tab === "type" && (
          <div className="space-y-3">
            <input className="input text-base" placeholder="Your full name" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
            <div className="grid gap-2">
              {FONTS.map((f, i) => (
                <button
                  key={i}
                  onClick={() => setFont(i)}
                  className={`truncate rounded-xl border px-4 py-2 text-left text-3xl ${f.className} ${font === i ? "border-brand-500 bg-brand-50" : "border-slate-200"}`}
                  style={{ color: ink }}
                >
                  {name || "Your Name"}
                </button>
              ))}
            </div>
          </div>
        )}

        {tab === "upload" && (
          <label className="flex h-48 cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed border-slate-200 bg-slate-50 text-sm text-slate-500 hover:border-brand-400">
            <span className="font-semibold text-brand-700">Choose an image of your signature</span>
            <span className="mt-1">PNG or JPG. White backgrounds are removed automatically.</span>
            <input type="file" accept="image/*" hidden onChange={(e) => upload(e.target.files?.[0])} />
          </label>
        )}

        {error && <p className="mt-3 text-sm text-red-600">{error}</p>}
        {tab !== "upload" && (
          <button className="btn-primary mt-5 w-full" onClick={create}>
            Use this signature
          </button>
        )}
      </div>
    </div>
  );
}
