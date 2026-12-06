import type { Metadata } from "next";
import Link from "next/link";
import { LongPage } from "@/components/LongPage";
import { SITE } from "@/lib/tools";
import { socialMeta } from "@/lib/seo";

const title = "Privacy Policy";
const description = `${SITE.name} privacy policy. Documents are processed in your browser and never uploaded. No accounts, no tracking cookies.`;

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: "/privacy" },
  ...socialMeta(`${title} | ${SITE.name}`, description, "/privacy"),
};

const TOC = [
  { id: "documents", label: "Your documents" },
  { id: "personal-data", label: "Personal data" },
  { id: "logs", label: "Server logs" },
  { id: "third-parties", label: "Third parties" },
  { id: "cookies", label: "Cookies and storage" },
  { id: "children", label: "Children" },
  { id: "changes", label: "Changes" },
];

export default function Page() {
  return (
    <LongPage
      title="Privacy policy"
      intro="This policy is short because we collect very little. Your documents are processed on your device and we never receive them."
      updated={SITE.policiesUpdated}
      toc={TOC}
    >
      <h2 id="documents">Your documents</h2>
      <p>
        Files you open with {SITE.name} are processed entirely inside your web browser. They are not uploaded to,
        stored on or viewed by us or anyone else. The same applies to anything you type into a tool, such as text
        for a watermark, a signature you draw, or a password for <Link href="/protect-pdf">Protect PDF</Link> or{" "}
        <Link href="/unlock-pdf">Unlock PDF</Link>. The <Link href="/security">security page</Link> explains how this
        works and how to verify it.
      </p>

      <h2 id="personal-data">Personal data</h2>
      <p>
        There are no accounts, sign-up forms or newsletters, so we don&apos;t collect names, email addresses,
        passwords or payment details.
      </p>

      <h2 id="logs">Server logs</h2>
      <p>
        The site is served as static files by a hosting provider. Like every web server, the host may record standard
        request information: IP address, the page requested, browser type and time. These logs are used to keep the
        service running and protect it from abuse. They never contain your documents or their contents.
      </p>

      <h2 id="third-parties">Third parties</h2>
      <p>
        The OCR tool downloads the open-source Tesseract engine and language data from the public jsDelivr CDN the
        first time you use it. That request reveals your IP address to jsDelivr, as any web request does, but does not
        include your document. No other third-party services are used.
      </p>

      <h2 id="cookies">Cookies and storage</h2>
      <p>
        {SITE.name} does not set cookies and does not use local storage to track you. We don&apos;t run advertising
        or analytics scripts. If we ever add privacy-friendly, cookie-free statistics, this page will say so before it
        happens.
      </p>
      <p>
        The only thing stored in your browser is the OCR tool&apos;s language file, saved after its first download so
        it isn&apos;t downloaded again. It contains no information about you or your documents, and clearing this
        site&apos;s data in your browser removes it.
      </p>

      <h2 id="children">Children</h2>
      <p>The service is not directed at children and collects no personal data from anyone.</p>

      <h2 id="changes">Changes to this policy</h2>
      <p>
        If this policy changes, the new version will be published here with a new &ldquo;last updated&rdquo; date.
        {SITE.contactEmail && (
          <>
            {" "}Questions about privacy can be sent to <a href={`mailto:${SITE.contactEmail}`}>{SITE.contactEmail}</a>.
          </>
        )}
      </p>
    </LongPage>
  );
}
