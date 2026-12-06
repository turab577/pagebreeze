import type { Metadata } from "next";
import Link from "next/link";
import { LongPage } from "@/components/LongPage";
import { SITE, TOOLS } from "@/lib/tools";
import { socialMeta } from "@/lib/seo";

const title = "About";
const description = `${SITE.name} is a set of free PDF tools that run in your browser. No account, no uploads, no watermarks.`;

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: "/about" },
  ...socialMeta(`${title} | ${SITE.name}`, description, "/about"),
};

export default function Page() {
  return (
    <LongPage
      title={`About ${SITE.name}`}
      intro="A small set of PDF tools built on one idea: you shouldn't have to hand your documents to a stranger's server to merge two files."
    >
      <p>
        {SITE.name} is built and run by <strong>{SITE.author}</strong>.
      </p>
      <h2>Why it exists</h2>
      <p>
        Everyday PDF jobs like combining scans, shrinking a file to fit an email limit or signing a form usually mean
        uploading the document to a website, creating an account, or both. That&apos;s an odd trade for a contract,
        a bank statement or a passport scan.
      </p>
      <p>
        Modern browsers are powerful enough to do this work themselves. {SITE.name} puts {TOOLS.length} common PDF
        tasks in one place and runs them entirely on your device. The details are on our{" "}
        <Link href="/security">security page</Link>.
      </p>

      <h2>How it&apos;s paid for</h2>
      <p>
        Because the processing happens on your computer, the site is just a collection of static files. Hosting it
        costs very little, which is why the tools can be free without selling data, adding watermarks or limiting
        how often you use them.
      </p>

      <h2>What it&apos;s built on</h2>
      <p>{SITE.name} wouldn&apos;t be possible without these open-source projects, and we&apos;re grateful to their maintainers:</p>
      <ul>
        <li><strong>pdf-lib</strong>: creating and modifying PDF documents</li>
        <li><strong>PDF.js</strong> by Mozilla: rendering PDF pages</li>
        <li><strong>Mammoth</strong> and <strong>docx</strong>: reading and writing Word documents</li>
        <li><strong>pdfmake</strong>: laying out text documents as PDF</li>
        <li><strong>SheetJS</strong>: reading and writing spreadsheets</li>
        <li><strong>PptxGenJS</strong>: creating PowerPoint files</li>
        <li><strong>Tesseract.js</strong>: optical character recognition (OCR)</li>
        <li><strong>JSZip</strong>: packaging multiple results into one download</li>
      </ul>

      <h2>Honest limitations</h2>
      <ul>
        <li>Word to PDF supports <code>.docx</code> files. Complex layouts are simplified.</li>
        <li>PDF to Word and PDF to Excel recover text and table structure, not exact visual layout. Scanned PDFs need the <Link href="/ocr-pdf">OCR tool</Link> first.</li>
        <li>Compression shrinks the images inside a PDF and keeps its text. Only the Image-only level turns pages into pictures, so their text can no longer be selected.</li>
        <li>Very large files are limited by your device&apos;s memory and can be slow on older phones.</li>
      </ul>
      {SITE.contactEmail && (
        <>
          <h2>Contact</h2>
          <p>
            Questions, bug reports or a tool you&apos;d like to see: <a href={`mailto:${SITE.contactEmail}`}>{SITE.contactEmail}</a>.
          </p>
        </>
      )}
    </LongPage>
  );
}
