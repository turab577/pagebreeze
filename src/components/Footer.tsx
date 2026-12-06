import Link from "next/link";
import { CATEGORIES, SITE, TOOLS } from "@/lib/tools";
import { Logo } from "./Logo";

export function Footer() {
  return (
    <footer className="mt-24 bg-ink text-slate-300">
      <div className="mx-auto max-w-7xl px-4 py-14 sm:px-6">
        <div className="grid gap-10 md:grid-cols-4 lg:grid-cols-7">
          <div className="md:col-span-4 lg:col-span-1">
            <Logo light />
            <p className="mt-4 text-sm leading-relaxed text-slate-400">{SITE.tagline}</p>
          </div>
          {CATEGORIES.map((c) => (
            <div key={c.id}>
              <p className="mb-3 text-sm font-semibold text-white">{c.label}</p>
              <ul className="space-y-2 text-sm">
                {TOOLS.filter((t) => t.category === c.id).map((t) => (
                  <li key={t.slug}>
                    <Link href={`/${t.slug}`} className="text-slate-400 hover:text-white">
                      {t.name}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <div className="mt-12 flex flex-col items-center justify-between gap-4 border-t border-white/10 pt-6 text-sm text-slate-400 sm:flex-row">
          <p>
            © {new Date().getFullYear()} {SITE.name} by{" "}
            <Link href="/about" className="text-slate-300 hover:text-white">{SITE.author}</Link>. Documents are processed on
            your device and never uploaded.
          </p>
          <nav className="flex gap-6" aria-label="Legal">
            <Link href="/about" className="hover:text-white">About</Link>
            <Link href="/security" className="hover:text-white">Security</Link>
            <Link href="/privacy" className="hover:text-white">Privacy</Link>
            <Link href="/terms" className="hover:text-white">Terms</Link>
          </nav>
        </div>
      </div>
    </footer>
  );
}
