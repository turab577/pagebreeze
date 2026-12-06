"use client";

import { useMemo, useState } from "react";
import { Search, X } from "lucide-react";
import { CATEGORIES, TOOLS, type CategoryId } from "@/lib/tools";
import { ToolCard } from "./ToolCard";

const GRID = "grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4";

export function ToolGrid() {
  const [query, setQuery] = useState("");
  const [cat, setCat] = useState<CategoryId | "all">("all");
  const q = query.trim().toLowerCase();

  const matches = useMemo(
    () => (q ? TOOLS.filter((t) => [t.name, t.short, ...t.keywords].join(" ").toLowerCase().includes(q)) : []),
    [q],
  );

  const tab = (active: boolean) =>
    `shrink-0 rounded-md px-3 py-1.5 text-sm font-medium transition focus-ring ${
      active ? "bg-white text-ink shadow-sm ring-1 ring-slate-200" : "text-slate-600 hover:text-ink"
    }`;

  const shown = cat === "all" ? CATEGORIES : CATEGORIES.filter((c) => c.id === cat);

  return (
    <div>
      <div className="mb-8 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="-mx-4 overflow-x-auto px-4 lg:mx-0 lg:px-0">
          <div className="inline-flex gap-1 rounded-lg bg-slate-100 p-1" role="tablist" aria-label="Filter tools by category">
            <button role="tab" aria-selected={cat === "all"} className={tab(cat === "all" && !q)} onClick={() => { setCat("all"); setQuery(""); }}>
              All tools <span className="ml-1 text-slate-400">{TOOLS.length}</span>
            </button>
            {CATEGORIES.map((c) => (
              <button key={c.id} role="tab" aria-selected={cat === c.id} className={tab(cat === c.id && !q)} onClick={() => { setCat(c.id); setQuery(""); }}>
                {c.label}
              </button>
            ))}
          </div>
        </div>
        <label className="relative block w-full lg:w-72">
          <span className="sr-only">Search tools</span>
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search tools"
            className="input py-2 pr-9 pl-9 [&::-webkit-search-cancel-button]:hidden"
          />
          {query && (
            <button type="button" onClick={() => setQuery("")} className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-ink" aria-label="Clear search">
              <X className="h-4 w-4" />
            </button>
          )}
        </label>
      </div>

      {q ? (
        matches.length ? (
          <div className={GRID}>
            {matches.map((t) => (
              <ToolCard key={t.slug} tool={t} />
            ))}
          </div>
        ) : (
          <div className="rounded-xl border border-dashed border-slate-300 py-14 text-center">
            <p className="font-medium text-ink">No tool matches “{query}”</p>
            <p className="mt-1 text-sm text-slate-500">Try a shorter word, like “word”, “image” or “compress”.</p>
          </div>
        )
      ) : (
        <div className="space-y-12">
          {shown.map((c) => (
            <section key={c.id} aria-labelledby={`cat-${c.id}`}>
              {cat === "all" && (
                <h3 id={`cat-${c.id}`} className="mb-4 text-sm font-semibold text-slate-900">
                  {c.label}
                </h3>
              )}
              <div className={GRID}>
                {TOOLS.filter((t) => t.category === c.id).map((t) => (
                  <ToolCard key={t.slug} tool={t} />
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
