import Link from "next/link";
import { ToolGrid } from "@/components/ToolGrid";
import { Faq } from "@/components/Faq";
import { JsonLd } from "@/components/JsonLd";
import { SITE, TOOLS } from "@/lib/tools";

const FROM_PDF = TOOLS.filter((t) => t.category === "convert-from");
const TO_PDF = TOOLS.filter((t) => t.category === "convert-to");

const HOME_FAQ = [
  {
    q: "Are these PDF tools really free?",
    a: `Yes. Every tool on ${SITE.name} is free to use. There is no premium plan, no trial, no credit card and no watermark on your documents. Because the work happens on your device, running the site costs us very little.`,
  },
  {
    q: "Do I need to create an account or log in?",
    a: "No. There is no login, no signup and no email required. Just open the tool you need and start working.",
  },
  {
    q: "Are my files uploaded to a server?",
    a: "No. All processing happens locally in your web browser. Your files never leave your device. You can check this yourself in your browser's developer tools (Network tab): no request ever carries your document.",
  },
  {
    q: "How is this different from other online PDF sites?",
    a: "Most online PDF services upload your file to their servers and process it there. We don't have that step at all, so there is no copy of your document on anyone else's computer, and nothing to delete afterwards.",
  },
  {
    q: "Which tools are available?",
    a: `${SITE.name} offers ${TOOLS.length} tools. You can convert PDFs to Word, Excel, PowerPoint, JPG, PNG, WebP, HTML, Markdown, EPUB, CSV and plain text, and convert Word, Excel, images and text files to PDF. There are also tools to merge, split, compress, edit, sign, watermark, protect and unlock PDFs, and OCR for scanned documents.`,
  },
  {
    q: "Does it work on mobile?",
    a: "Yes. The site works in any modern browser on Android, iPhone, iPad, Windows, Mac, Linux and Chromebook.",
  },
];

export default function Home() {
  return (
    <>
      <JsonLd
        data={[
          {
            "@context": "https://schema.org",
            "@type": "WebSite",
            name: SITE.name,
            url: SITE.url,
            description: SITE.description,
          },
          {
            "@context": "https://schema.org",
            "@type": "WebApplication",
            name: SITE.name,
            url: SITE.url,
            author: { "@type": "Person", name: SITE.author },
            creator: { "@type": "Person", name: SITE.author },
            applicationCategory: "UtilitiesApplication",
            operatingSystem: "Any",
            offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
          },
          {
            "@context": "https://schema.org",
            "@type": "FAQPage",
            mainEntity: HOME_FAQ.map((f) => ({
              "@type": "Question",
              name: f.q,
              acceptedAnswer: { "@type": "Answer", text: f.a },
            })),
          },
        ]}
      />

      <section className="bg-subtle border-b border-brand-100">
        <div className="mx-auto max-w-7xl px-4 pt-14 pb-12 sm:px-6 lg:pt-16">
          <h1 className="font-display max-w-3xl text-4xl leading-[1.1] text-ink sm:text-5xl">
            PDF tools that run on your computer, not on our servers.
          </h1>
          <p className="mt-5 max-w-2xl text-lg leading-relaxed text-slate-600">
            {TOOLS.length} tools for converting, merging, splitting, compressing and signing PDFs. Free to use, no
            account, and your documents are never uploaded anywhere.
          </p>
          <div className="mt-8 max-w-4xl space-y-3">
            {[
              { label: "Convert PDF to", tools: FROM_PDF, strip: /^PDF to /, cat: "convert-from" as const },
              { label: "Convert to PDF from", tools: TO_PDF, strip: / to PDF$/, cat: "convert-to" as const },
            ].map((row) => (
              <div key={row.label} className="flex flex-wrap items-center gap-2">
                <span className="w-40 shrink-0 text-sm font-medium text-slate-700">{row.label}</span>
                {row.tools.map((t) => (
                  <Link
                    key={t.slug}
                    href={`/${t.slug}`}
                    className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-sm text-slate-700 shadow-[0_1px_1px_rgb(15_23_42/0.03)] transition hover:border-slate-300 hover:bg-slate-50 hover:text-ink focus-ring"
                  >
                    {t.name.replace(row.strip, "")}
                  </Link>
                ))}
              </div>
            ))}
          </div>
          <p className="mt-8 text-sm text-slate-500">
            Not sure what that means in practice?{" "}
            <Link href="/security" className="font-medium text-brand-700 underline decoration-brand-300 underline-offset-2 hover:decoration-brand-700">
              Here&apos;s exactly how it works
            </Link>
            .
          </p>
        </div>
      </section>

      <section id="tools" className="scroll-mt-16 border-b border-slate-200">
        <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:py-14">
          <h2 className="font-display mb-6 text-3xl text-ink">Choose a tool</h2>
          <ToolGrid />
        </div>
      </section>

      <section>
        <div className="mx-auto grid max-w-7xl gap-10 px-4 py-16 sm:px-6 lg:grid-cols-[1fr_1.4fr] lg:gap-16">
          <div>
            <h2 className="font-display text-3xl text-ink">Why there&apos;s no upload</h2>
            <p className="mt-4 leading-7 text-slate-600">
              Most PDF websites send your file to a server, process it there, and promise to delete it later. We
              decided not to have that server. When you use a tool here, your browser downloads the processing code
              and runs it locally. The file goes from your disk, through your browser&apos;s memory, to your
              downloads folder.
            </p>
            <p className="mt-4 leading-7 text-slate-600">
              That matters for contracts, payslips, medical letters, ID scans, anything you&apos;d rather not hand
              to a stranger.
            </p>
          </div>
          <dl className="divide-y divide-slate-200 border-y border-slate-200">
            {[
              ["Where is my file processed?", "In the browser tab you have open. Nothing is sent over the network."],
              ["What happens when I close the tab?", "The copies in memory are discarded by the browser. We never had one."],
              ["Do I need an account?", "No. There is no signup, no email address and no password."],
              ["Will my document have a watermark?", "No. The output contains only what you put in it."],
              ["What does it run on?", "Well-known open-source libraries: pdf-lib, Mozilla's PDF.js, Mammoth, docx, pdfmake, SheetJS, PptxGenJS, JSZip and Tesseract.js."],
            ].map(([q, a]) => (
              <div key={q} className="grid gap-1 py-4 sm:grid-cols-[14rem_1fr] sm:gap-6">
                <dt className="font-medium text-ink">{q}</dt>
                <dd className="text-slate-600">{a}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      <section className="border-t border-slate-200">
        <div className="mx-auto grid max-w-7xl gap-10 px-4 py-16 sm:px-6 lg:grid-cols-[1fr_1.4fr] lg:gap-16">
          <h2 className="font-display text-3xl text-ink">Questions</h2>
          <Faq items={HOME_FAQ} />
        </div>
      </section>
    </>
  );
}
