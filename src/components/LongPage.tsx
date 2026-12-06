import type { ReactNode } from "react";

export function LongPage({
  title,
  intro,
  updated,
  toc,
  children,
}: {
  title: string;
  intro?: ReactNode;
  updated?: string;
  toc?: { id: string; label: string }[];
  children: ReactNode;
}) {
  return (
    <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6 lg:py-20">
      <header className="max-w-3xl border-b border-slate-200 pb-8">
        <h1 className="font-display text-4xl text-ink sm:text-5xl">{title}</h1>
        {intro && <p className="mt-4 text-lg leading-relaxed text-slate-600">{intro}</p>}
        {updated && <p className="mt-4 text-sm text-slate-500">Last updated {updated}</p>}
      </header>
      <div className="mt-4 grid gap-12 lg:grid-cols-[1fr_14rem]">
        <article className="prose-simple max-w-3xl">{children}</article>
        {toc && toc.length > 0 && (
          <nav aria-label="On this page" className="hidden lg:block">
            <div className="sticky top-24 mt-12">
              <p className="mb-3 text-sm font-semibold text-ink">On this page</p>
              <ul className="space-y-2 border-l border-slate-200 text-sm">
                {toc.map((t) => (
                  <li key={t.id}>
                    <a href={`#${t.id}`} className="-ml-px block border-l border-transparent pl-4 text-slate-600 hover:border-slate-400 hover:text-ink">
                      {t.label}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          </nav>
        )}
      </div>
    </div>
  );
}
