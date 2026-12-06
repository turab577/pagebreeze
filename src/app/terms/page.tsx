import type { Metadata } from "next";
import Link from "next/link";
import { LongPage } from "@/components/LongPage";
import { SITE } from "@/lib/tools";
import { socialMeta } from "@/lib/seo";

const title = "Terms of Use";
const description = `Terms of use for ${SITE.name} free online PDF tools.`;

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: "/terms" },
  ...socialMeta(`${title} | ${SITE.name}`, description, "/terms"),
};

export default function Page() {
  return (
    <LongPage
      title="Terms of use"
      intro={`By using ${SITE.name} you agree to these terms. They are written to be read, not skimmed past.`}
      updated={SITE.policiesUpdated}
    >
      <h2>The service</h2>
      <p>
        {SITE.name} provides free tools for working with PDF and related files. The tools run in your browser. We
        may add, change or remove tools at any time.
      </p>

      <h2>Acceptable use</h2>
      <ul>
        <li>Only process documents you have the right to use, copy and modify.</li>
        <li>
          <Link href="/unlock-pdf">Unlock PDF</Link> requires the document&apos;s password and must only be used on
          files you own or are authorised to access.
        </li>
        <li>Don&apos;t use the tools to forge signatures or to alter documents in order to deceive anyone.</li>
        <li>Don&apos;t attempt to disrupt the website or the infrastructure it runs on.</li>
      </ul>

      <h2>Your files and your results</h2>
      <p>
        You keep all rights to your documents. Because processing happens on your device, we never receive your files
        and claim no rights over them or over the files you create.
      </p>
      <p>
        Conversion and compression can change how a document looks, and some features (such as PDF to Word) recover
        content rather than reproducing exact layout. Check the result before relying on it, and keep a copy of your
        original file.
      </p>

      <h2>No warranty</h2>
      <p>
        The service is provided free of charge and &ldquo;as is&rdquo;, without warranties of any kind, express or
        implied, including fitness for a particular purpose. We do our best to make the tools accurate and reliable,
        but we can&apos;t guarantee they are free of errors.
      </p>

      <h2>Limitation of liability</h2>
      <p>
        To the extent permitted by law, we are not liable for any loss of data, profits or other damage arising from
        the use of, or inability to use, the service.
      </p>

      <h2>Open-source software</h2>
      <p>
        The tools rely on third-party open-source libraries, each distributed under its own licence. See the{" "}
        <Link href="/about">About page</Link> for the list.
      </p>

      <h2>Changes</h2>
      <p>
        We may update these terms. The current version is always on this page, with its date at the top.
        {SITE.contactEmail && (
          <>
            {" "}Questions: <a href={`mailto:${SITE.contactEmail}`}>{SITE.contactEmail}</a>.
          </>
        )}
      </p>
    </LongPage>
  );
}
