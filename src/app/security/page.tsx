import type { Metadata } from "next";
import Link from "next/link";
import { LongPage } from "@/components/LongPage";
import { SITE } from "@/lib/tools";
import { socialMeta } from "@/lib/seo";

const title = "Security: How Your Files Stay Private";
const description = `How ${SITE.name} processes PDFs in your browser without uploading them, what does and doesn't touch the network, and how to verify it yourself.`;

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: "/security" },
  ...socialMeta(`${title} | ${SITE.name}`, description, "/security"),
};

const TOC = [
  { id: "short-version", label: "The short version" },
  { id: "what-happens", label: "What happens to a file" },
  { id: "network", label: "What does use the network" },
  { id: "verify", label: "Check it yourself" },
  { id: "passwords", label: "Passwords and encryption" },
  { id: "limits", label: "What we can't protect against" },
];

export default function Page() {
  return (
    <LongPage
      title="How your files stay private"
      intro={`${SITE.name} is built so that your documents never leave your device. This page explains how that works, where its limits are, and how you can check it without taking our word for it.`}
      updated={SITE.policiesUpdated}
      toc={TOC}
    >
      <h2 id="short-version">The short version</h2>
      <ul>
        <li>Every tool runs inside your web browser. There is no upload step.</li>
        <li>We don&apos;t operate a server that receives, stores or processes documents. We couldn&apos;t look at your files if we wanted to.</li>
        <li>No account is needed, so we hold no personal data about you.</li>
      </ul>

      <h2 id="what-happens">What happens to a file</h2>
      <p>When you open a tool page, your browser downloads the page and the code for that tool, just like any website. When you pick a file:</p>
      <ol>
        <li>Your browser reads the file from your disk into the memory of that tab, using the standard File API.</li>
        <li>Open-source libraries running in the tab do the work: <strong>pdf-lib</strong> to edit PDF structure, <strong>Mozilla PDF.js</strong> to render pages, <strong>Mammoth</strong> and <strong>docx</strong> for Word files, <strong>SheetJS</strong> for spreadsheets, <strong>PptxGenJS</strong> for slides and <strong>Tesseract.js</strong> for OCR.</li>
        <li>The result is created in memory and handed to your browser as a download.</li>
      </ol>
      <p>When you close or reload the tab, the browser discards everything held in it. Your files and their results are never written to cookies, local storage or any other browser storage. The one exception is not your data: the OCR tool saves its downloaded language file in your browser&apos;s storage so it doesn&apos;t have to download it again next time. You can remove it by clearing this site&apos;s data in your browser settings.</p>

      <h2 id="network">What does use the network</h2>
      <p>To be precise about it, these are the only things your browser fetches:</p>
      <ul>
        <li><strong>The website itself</strong>: pages, styles, fonts and scripts, served as static files by our hosting provider.</li>
        <li><strong>Tool code</strong>: larger libraries are fetched from the same site the first time a tool needs them, so pages load quickly.</li>
        <li><strong>OCR engine and language data</strong>: the OCR tool downloads the Tesseract engine and a language file (for example English) from the public jsDelivr CDN the first time you use it. Only those files are requested. Your document is not sent.</li>
      </ul>
      <p>None of these requests contain your documents, their contents or their file names.</p>

      <h2 id="verify">Check it yourself</h2>
      <p>You don&apos;t have to trust this page. Two ways to check, using tools built into every desktop browser:</p>
      <h3>Watch the network traffic</h3>
      <ol>
        <li>Open a tool, for example <Link href="/merge-pdf">Merge PDF</Link>.</li>
        <li>Open your browser&apos;s developer tools (<code>F12</code>, or <code>Cmd+Option+I</code> on a Mac) and choose the <strong>Network</strong> tab.</li>
        <li>Process a file. You&apos;ll see script files being loaded, but no request that uploads your document. Uploads appear as large <code>POST</code> or <code>PUT</code> requests, and there are none.</li>
      </ol>
      <h3>Go offline</h3>
      <ol>
        <li>Use a tool once, so its code has been downloaded. (For OCR this includes the language data.)</li>
        <li>Disconnect from the internet (turn off Wi-Fi, or tick <strong>Offline</strong> in the Network tab).</li>
        <li>Process another file with the same tool. It still works, because nothing needs to be sent anywhere.</li>
      </ol>

      <h2 id="passwords">Passwords and encryption</h2>
      <p>
        <Link href="/protect-pdf">Protect PDF</Link> encrypts your document with AES-256, the standard used by current
        PDF readers. The password you type is used in your browser to encrypt the file and is never transmitted or
        stored. The protection is only as strong as the password, so choose a long one.
      </p>
      <p>
        <Link href="/unlock-pdf">Unlock PDF</Link> needs the correct password. It removes protection from files you can
        already open. It does not guess or crack passwords.
      </p>

      <h2 id="limits">What we can&apos;t protect against</h2>
      <p>Processing locally removes the biggest risk, a copy of your file on someone else&apos;s server. It doesn&apos;t make your device itself secure. In particular:</p>
      <ul>
        <li><strong>Browser extensions</strong> with permission to read every page can see what this site sees. Use a private window with extensions disabled for very sensitive documents.</li>
        <li><strong>Shared computers</strong>: downloaded results go to your normal downloads folder. Delete them when you&apos;re done.</li>
        <li><strong>Malware</strong> on your device can read your files regardless of which website you use.</li>
      </ul>
      {SITE.contactEmail && (
        <p>
          Found a security problem? Please tell us at{" "}
          <a href={`mailto:${SITE.contactEmail}`}>{SITE.contactEmail}</a>.
        </p>
      )}
    </LongPage>
  );
}
