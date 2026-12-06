import Link from "next/link";
import { TOOLS } from "@/lib/tools";
import { Logo } from "./Logo";
import { AllToolsMenu } from "./AllToolsMenu";
import { MobileMenu } from "./MobileMenu";

const QUICK = ["merge-pdf", "compress-pdf", "pdf-to-word", "word-to-pdf", "edit-pdf"];

export function Header() {
  return (
    <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/95 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
        <Logo />
        <nav className="hidden items-center gap-0.5 lg:flex" aria-label="Main">
          {QUICK.map((slug) => {
            const t = TOOLS.find((x) => x.slug === slug)!;
            return (
              <Link key={slug} href={`/${slug}`} className="rounded-md px-3 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 hover:text-ink focus-ring">
                {t.name}
              </Link>
            );
          })}
          <AllToolsMenu />
          <span className="mx-2 h-5 w-px bg-slate-200" aria-hidden />
          <Link href="/security" className="rounded-md px-3 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 hover:text-ink focus-ring">
            Security
          </Link>
        </nav>
        <MobileMenu />
      </div>
    </header>
  );
}
