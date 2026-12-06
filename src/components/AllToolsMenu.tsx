"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { ArrowRight, ChevronDown } from "lucide-react";
import { CATEGORIES, TOOLS } from "@/lib/tools";
import { ToolIcon } from "./ToolIcon";

const CLOSE_DELAY = 180;

export function AllToolsMenu() {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const panelId = useId();
  const pathname = usePathname();

  const cancelClose = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  const scheduleClose = () => {
    cancelClose();
    timer.current = setTimeout(() => setOpen(false), CLOSE_DELAY);
  };

  // Close after navigating (e.g. browser back/forward while open).
  const [lastPath, setLastPath] = useState(pathname);
  if (pathname !== lastPath) {
    setLastPath(pathname);
    setOpen(false);
  }

  // Close on outside click and on Escape.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        root.current?.querySelector<HTMLButtonElement>("button[aria-haspopup]")?.focus();
      }
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  useEffect(() => cancelClose, []);

  return (
    <div
      ref={root}
      className="relative"
      onPointerEnter={(e) => {
        if (e.pointerType !== "mouse") return;
        cancelClose();
        setOpen(true);
      }}
      onPointerLeave={(e) => {
        if (e.pointerType === "mouse") scheduleClose();
      }}
    >
      <button
        type="button"
        aria-haspopup="true"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((o) => !o)}
        className={`flex items-center gap-1 rounded-md px-3 py-2 text-sm font-medium transition-colors focus-ring ${
          open ? "bg-slate-100 text-ink" : "text-slate-600 hover:bg-slate-100 hover:text-ink"
        }`}
      >
        All tools <ChevronDown className={`h-4 w-4 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>

      <div
        id={panelId}
        hidden={!open}
        className="absolute top-full right-0 z-50 pt-2"
      >
        <div className="w-[820px] max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl shadow-slate-900/10">
          <div className="max-h-[calc(100vh-7rem)] overflow-y-auto px-5 pt-4 pb-2">
            <div className="columns-3 gap-6">
              {CATEGORIES.map((c) => (
                <section key={c.id} className="mb-4 break-inside-avoid">
                  <h3 className="mb-1 px-2 text-xs font-semibold tracking-wide text-slate-500 uppercase">{c.label}</h3>
                  <ul>
                    {TOOLS.filter((t) => t.category === c.id).map((t) => (
                      <li key={t.slug}>
                        <Link
                          href={`/${t.slug}`}
                          title={t.short}
                          onClick={() => setOpen(false)}
                          className={`flex items-center gap-2.5 rounded-md px-2 py-1.5 text-sm transition-colors focus-ring ${
                            pathname === `/${t.slug}` ? "bg-slate-100 font-medium text-ink" : "text-slate-700 hover:bg-slate-50 hover:text-ink"
                          }`}
                        >
                          <ToolIcon name={t.icon} category={t.category} size="sm" />
                          {t.name}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          </div>
          <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50/60 px-5 py-2.5 text-xs text-slate-500">
            <span>{TOOLS.length} tools · all free, all processed on your device</span>
            <Link href="/#tools" onClick={() => setOpen(false)} className="inline-flex items-center gap-1 font-medium text-brand-700 hover:underline">
              Browse with descriptions <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
