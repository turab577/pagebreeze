import Link from "next/link";
import { ArrowRight } from "lucide-react";
import type { Tool } from "@/lib/tools";
import { ToolIcon } from "./ToolIcon";

export function ToolCard({ tool }: { tool: Tool }) {
  return (
    <Link
      href={`/${tool.slug}`}
      className="group relative flex h-full flex-col rounded-xl border border-slate-200 bg-white p-5 shadow-[0_1px_2px_rgb(15_23_42/0.04)] transition hover:-translate-y-px hover:border-slate-300 hover:shadow-[0_6px_20px_-6px_rgb(15_23_42/0.15)] focus-ring"
    >
      <div className="flex items-start justify-between">
        <ToolIcon name={tool.icon} category={tool.category} />
        {tool.popular && (
          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">Popular</span>
        )}
      </div>
      <h3 className="mt-4 font-semibold text-ink">{tool.name}</h3>
      <p className="mt-1 flex-1 text-sm leading-relaxed text-slate-600">{tool.short}</p>
      <span className="mt-4 inline-flex items-center gap-1 text-sm font-medium text-brand-700 opacity-0 transition group-hover:opacity-100 group-focus-visible:opacity-100">
        Open tool <ArrowRight className="h-3.5 w-3.5 transition group-hover:translate-x-0.5" />
      </span>
    </Link>
  );
}
