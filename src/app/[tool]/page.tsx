import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronRight, Lock } from "lucide-react";
import { ToolClient } from "@/components/tool/ToolClient";
import { ToolIcon } from "@/components/ToolIcon";
import { Faq } from "@/components/Faq";
import { JsonLd } from "@/components/JsonLd";
import { CATEGORIES, getTool, relatedTools, SITE, TOOLS, toolFaqs } from "@/lib/tools";

export const dynamicParams = false;

export function generateStaticParams() {
  return TOOLS.map((t) => ({ tool: t.slug }));
}

export async function generateMetadata({ params }: PageProps<"/[tool]">): Promise<Metadata> {
  const { tool: slug } = await params;
  const tool = getTool(slug);
  if (!tool) return {};
  const title = `${tool.name} Free Online – No Login, No Signup`;
  return {
    title,
    description: tool.description,
    keywords: [...tool.keywords, `${tool.name.toLowerCase()} free`, `${tool.name.toLowerCase()} without login`, `${tool.name.toLowerCase()} no signup`],
    alternates: { canonical: `/${tool.slug}` },
    openGraph: { title: `${title} | ${SITE.name}`, description: tool.description, url: `/${tool.slug}`, type: "website" },
  };
}

export default async function ToolPage({ params }: PageProps<"/[tool]">) {
  const { tool: slug } = await params;
  const tool = getTool(slug);
  if (!tool) notFound();
  const faqs = toolFaqs(tool);
  const category = CATEGORIES.find((c) => c.id === tool.category)!;

  return (
    <>
      <JsonLd
        data={[
          {
            "@context": "https://schema.org",
            "@type": "WebApplication",
            name: `${tool.name} – ${SITE.name}`,
            url: `${SITE.url}/${tool.slug}`,
            description: tool.description,
            applicationCategory: "UtilitiesApplication",
            operatingSystem: "Any",
            browserRequirements: "Requires JavaScript",
            offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
          },
          {
            "@context": "https://schema.org",
            "@type": "HowTo",
            name: `How to ${tool.action}`,
            step: [
              { "@type": "HowToStep", name: "Select your file", text: `Open ${tool.name} and select or drop your file.` },
              { "@type": "HowToStep", name: "Choose options", text: "Adjust the options to suit your needs." },
              { "@type": "HowToStep", name: "Download", text: "Click the button and download your new file instantly." },
            ],
          },
          {
            "@context": "https://schema.org",
            "@type": "FAQPage",
            mainEntity: faqs.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
          },
          {
            "@context": "https://schema.org",
            "@type": "BreadcrumbList",
            itemListElement: [
              { "@type": "ListItem", position: 1, name: "Home", item: SITE.url },
              { "@type": "ListItem", position: 2, name: tool.name, item: `${SITE.url}/${tool.slug}` },
            ],
          },
        ]}
      />

      <section className="border-b border-slate-200 bg-subtle">
        <div className="mx-auto max-w-6xl px-4 pt-6 pb-10 sm:px-6">
          <nav className="mb-8 flex items-center gap-1 text-sm text-slate-500" aria-label="Breadcrumb">
            <Link href="/" className="hover:text-ink hover:underline">Home</Link>
            <ChevronRight className="h-3.5 w-3.5" />
            <Link href="/#tools" className="hover:text-ink hover:underline">{category.label}</Link>
            <ChevronRight className="h-3.5 w-3.5" />
            <span className="text-slate-700">{tool.name}</span>
          </nav>
          <div className="mb-8 flex items-start gap-4">
            <ToolIcon name={tool.icon} category={tool.category} size="lg" />
            <div>
              <h1 className="font-display text-3xl text-ink sm:text-4xl">{tool.name}</h1>
              <p className="mt-2 max-w-2xl text-lg text-slate-600">{tool.short}</p>
            </div>
          </div>
          <ToolClient slug={tool.slug} />
          <p className="mt-4 flex items-center gap-2 text-sm text-slate-500">
            <Lock className="h-3.5 w-3.5 text-accent-600" />
            Your file is processed in this browser tab and is not uploaded.{" "}
            <Link href="/security" className="text-slate-700 underline underline-offset-2 hover:text-ink">How this works</Link>
          </p>
        </div>
      </section>

      <div className="mx-auto grid max-w-6xl gap-12 px-4 py-14 sm:px-6 lg:grid-cols-[1fr_18rem]">
        <section className="min-w-0">
          <h2 className="font-display text-2xl text-ink">How to {tool.action}</h2>
          <p className="mt-3 leading-7 text-slate-700">{tool.about}</p>
          <ol className="mt-5 list-decimal space-y-2 pl-5 leading-7 text-slate-700 marker:text-slate-400">
            <li>Drag your file onto the box above, or click it to choose a file.</li>
            <li>Change the options if you need to. The defaults suit most documents.</li>
            <li>Press the button. The result is saved straight to your downloads.</li>
          </ol>

          <h2 className="font-display mt-14 mb-5 text-2xl text-ink">Questions about {tool.name}</h2>
          <Faq items={faqs} />
        </section>

        <aside>
          <h2 className="border-b border-slate-200 pb-2 text-sm font-semibold text-ink">Related tools</h2>
          <ul className="mt-1">
            {relatedTools(tool).map((t) => (
              <li key={t.slug}>
                <Link href={`/${t.slug}`} className="group flex items-start gap-3 py-2.5 focus-ring">
                  <ToolIcon name={t.icon} category={t.category} size="sm" />
                  <span>
                    <span className="block text-sm font-medium text-ink group-hover:text-brand-700 group-hover:underline">{t.name}</span>
                    <span className="block text-xs leading-snug text-slate-500">{t.short}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </aside>
      </div>
    </>
  );
}
