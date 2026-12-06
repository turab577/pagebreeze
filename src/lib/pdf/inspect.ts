// Quick, read-only inspection of a PDF, run as soon as the user picks a file so a
// tool can say up front when there's nothing to do (or when another tool is needed).

import { pdfjs, pdfLib, readBytes } from "./core";

export type PdfInfo = {
  /** The file could be parsed as a PDF. */
  valid: boolean;
  /** Has an encryption dictionary (a password and/or permission restrictions). */
  encrypted: boolean;
  /** A password is required just to open it. */
  needsPassword: boolean;
  pages: number;
  /** Selectable text was found on the pages sampled (null = couldn't check). */
  hasText: boolean | null;
  /** All pages were sampled for text, so `hasText === false` is definitive. */
  textCheckComplete: boolean;
  formFields: number;
};

const TEXT_SAMPLE_PAGES = 20;
const cache = new WeakMap<File, Promise<PdfInfo>>();

export function isPdf(file: File) {
  return file.type === "application/pdf" || /\.pdf$/i.test(file.name);
}

export function inspectPdf(file: File): Promise<PdfInfo> {
  let p = cache.get(file);
  if (!p) {
    p = run(file);
    cache.set(file, p);
  }
  return p;
}

async function run(file: File): Promise<PdfInfo> {
  const info: PdfInfo = {
    valid: false,
    encrypted: false,
    needsPassword: false,
    pages: 0,
    hasText: null,
    textCheckComplete: false,
    formFields: 0,
  };
  const bytes = await readBytes(file);

  // pdf-lib: encryption flag and form fields.
  try {
    const { PDFDocument } = await pdfLib();
    const doc = await PDFDocument.load(bytes.slice(), { ignoreEncryption: true, throwOnInvalidObject: false, updateMetadata: false });
    info.valid = true;
    info.encrypted = doc.isEncrypted;
    info.pages = doc.getPageCount();
    if (!doc.isEncrypted) {
      try {
        info.formFields = doc.getForm().getFields().length;
      } catch {
        /* malformed form: treat as none */
      }
    }
  } catch {
    /* fall through to pdf.js, which is more forgiving */
  }

  // pdf.js: does it need a password to open, and does it have a text layer?
  try {
    const lib = await pdfjs();
    const doc = await lib.getDocument({ data: bytes.slice() }).promise;
    info.valid = true;
    info.pages = doc.numPages;
    const sample = Math.min(doc.numPages, TEXT_SAMPLE_PAGES);
    info.hasText = false;
    for (let n = 1; n <= sample; n++) {
      const page = await doc.getPage(n);
      const content = await page.getTextContent();
      page.cleanup();
      const chars = content.items.reduce((sum, it) => sum + ("str" in it ? it.str.trim().length : 0), 0);
      if (chars > 20) {
        info.hasText = true;
        break;
      }
    }
    info.textCheckComplete = info.hasText === true || sample === doc.numPages;
    await doc.loadingTask.destroy();
  } catch (e) {
    if ((e as Error).name === "PasswordException") {
      info.valid = true;
      info.needsPassword = true;
      info.encrypted = true;
    }
  }
  return info;
}
