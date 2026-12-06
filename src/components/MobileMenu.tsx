"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { Menu, Search, ShieldCheck, X } from "lucide-react";
import { CATEGORIES, TOOLS } from "@/lib/tools";
import { LogoMark } from "./Logo";
import { ToolIcon } from "./ToolIcon";

const subscribe = () => () => {};

export function MobileMenu() {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const pathname = usePathname();
  // Portals need document.body, which only exists after hydration.
  const mounted = useSyncExternalStore(subscribe, () => true, () => false);

  // Close after navigating.
  const [lastPath, setLastPath] = useState(pathname);
  if (pathname !== lastPath) {
    setLastPath(pathname);
    setOpen(false);
  }

  // Lock page scroll while open; close on Escape.
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const q = query.trim().toLowerCase();
  const matches = useMemo(
    () => (q ? TOOLS.filter((t) => [t.name, t.short, ...t.keywords].join(" ").toLowerCase().includes(q)) : []),
    [q],
  );

  const close = () => {
    setOpen(false);
    setQuery("");
  };

  const row = (t: (typeof TOOLS)[number]) => (
    <li key={t.slug}>
      <Link
        href={`/${t.slug}`}
        onClick={close}
        className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-[15px] ${
          pathname === `/${t.slug}` ? "bg-slate-100 font-medium text-ink" : "text-slate-700 active:bg-slate-100"
        }`}
      >
        <ToolIcon name={t.icon} category={t.category} size="sm" />
        {t.name}
      </Link>
    </li>
  );

  const panel = (
    <div className="fixed inset-0 z-[100] flex flex-col bg-white lg:hidden" role="dialog" aria-modal="true" aria-label="All PDF tools">
      <div className="flex h-16 shrink-0 items-center justify-between border-b border-slate-200 px-4">
        <span className="flex items-center gap-2.5 font-semibold text-ink">
          <LogoMark className="h-7 w-7" /> All PDF tools
        </span>
        <button onClick={close} className="rounded-lg p-2 text-slate-700 hover:bg-slate-100 focus-ring" aria-label="Close menu">
          <X className="h-6 w-6" />
        </button>
      </div>

      <div className="shrink-0 border-b border-slate-100 px-4 py-3">
        <label className="relative block">
          <span className="sr-only">Search tools</span>
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search tools"
            className="input py-2.5 pl-9 text-base"
          />
        </label>
      </div>

      <nav className="flex-1 overflow-y-auto overscroll-contain px-2 pt-2 pb-8">
        {q ? (
          matches.length ? (
            <ul>{matches.map(row)}</ul>
          ) : (
            <p className="px-3 py-8 text-center text-slate-500">No tool matches “{query}”.</p>
          )
        ) : (
          <>
            {CATEGORIES.map((c) => (
              <section key={c.id} className="mb-3">
                <h2 className="px-3 pt-3 pb-1 text-xs font-semibold tracking-wide text-slate-500 uppercase">{c.label}</h2>
                <ul>{TOOLS.filter((t) => t.category === c.id).map(row)}</ul>
              </section>
            ))}
            <div className="mx-3 mt-4 border-t border-slate-200 pt-4">
              <Link href="/security" onClick={close} className="flex items-center gap-2 py-2 text-[15px] font-medium text-brand-700">
                <ShieldCheck className="h-4 w-4" /> How your files stay private
              </Link>
              <div className="mt-2 flex gap-5 text-sm text-slate-500">
                <Link href="/about" onClick={close}>About</Link>
                <Link href="/privacy" onClick={close}>Privacy</Link>
                <Link href="/terms" onClick={close}>Terms</Link>
              </div>
            </div>
          </>
        )}
      </nav>
    </div>
  );

  return (
    <div className="lg:hidden">
      <button
        onClick={() => setOpen(true)}
        className="rounded-lg p-2 text-slate-700 hover:bg-slate-100 focus-ring"
        aria-label="Open menu"
        aria-expanded={open}
      >
        <Menu className="h-6 w-6" />
      </button>
      {/* Rendered into <body>: the header's backdrop blur would otherwise trap this fixed panel inside it. */}
      {open && mounted && createPortal(panel, document.body)}
    </div>
  );
}
