// Per-tool pre-checks: run when a file is added, before the user presses the button.

import { inspectPdf, isPdf } from "@/lib/pdf/inspect";

export type Notice = {
  /** info: worth knowing · warn: probably won't give the result you expect · block: nothing to do */
  tone: "info" | "warn" | "block";
  message: string;
  action?: { href: string; label: string };
};

type Check = (file: File) => Promise<Notice | null>;

/** Tools that read the PDF's text layer and therefore can't work on scans. */
const TEXT_TOOLS = new Set([
  "pdf-to-word",
  "pdf-to-text",
  "pdf-to-excel",
  "pdf-to-html",
  "pdf-to-markdown",
  "pdf-to-epub",
  "pdf-to-csv",
]);

/** Checks every PDF tool shares: unreadable files and password-protected files. */
const common =
  (slug: string): Check =>
  async (file) => {
    if (!isPdf(file)) return null;
    const info = await inspectPdf(file);
    if (!info.valid && slug !== "repair-pdf") {
      return {
        tone: "block",
        message: "This file can't be read as a PDF. It may be damaged or not really a PDF.",
        action: { href: "/repair-pdf", label: "Try Repair PDF" },
      };
    }
    if (info.needsPassword && slug !== "unlock-pdf" && slug !== "repair-pdf") {
      return {
        tone: "block",
        message:
          slug === "protect-pdf"
            ? "This PDF is already password-protected. To change its password, unlock it first and then protect it again."
            : "This PDF is password-protected. Unlock it first (you'll need the password), then come back to this tool.",
        action: { href: "/unlock-pdf", label: "Go to Unlock PDF" },
      };
    }
    return null;
  };

const SPECIFIC: Record<string, Check> = {
  "unlock-pdf": async (file) => {
    const info = await inspectPdf(file);
    if (!info.valid) return null;
    if (!info.encrypted) {
      return {
        tone: "block",
        message: "This PDF isn't password-protected or restricted, so there's nothing to unlock. You can use it as it is.",
      };
    }
    if (!info.needsPassword) {
      return {
        tone: "info",
        message:
          "This PDF opens without a password but has restrictions (for example on printing or copying). Leave the password empty and press Unlock to remove them.",
      };
    }
    return { tone: "info", message: "This PDF needs a password to open. Enter it below to save an unlocked copy." };
  },

  "protect-pdf": async (file) => {
    const info = await inspectPdf(file);
    if (info.encrypted && !info.needsPassword) {
      return {
        tone: "block",
        message: "This PDF already has permission restrictions. Remove them with Unlock PDF first, then add your password here.",
        action: { href: "/unlock-pdf", label: "Go to Unlock PDF" },
      };
    }
    return null;
  },

  "flatten-pdf": async (file) => {
    const info = await inspectPdf(file);
    if (info.valid && !info.encrypted && info.formFields === 0) {
      return {
        tone: "block",
        message: "This PDF has no fillable form fields, so there's nothing to flatten.",
      };
    }
    return info.formFields ? { tone: "info", message: `Found ${info.formFields} form field${info.formFields > 1 ? "s" : ""} to flatten.` } : null;
  },

  "repair-pdf": async (file) => {
    const info = await inspectPdf(file);
    if (info.valid && !info.needsPassword) {
      return {
        tone: "info",
        message:
          "This PDF opens without errors. Repair will still rebuild its structure, which can fix display problems in some apps, but it may not change anything you can see.",
      };
    }
    return null;
  },

  "ocr-pdf": async (file) => {
    if (!isPdf(file)) return null;
    const info = await inspectPdf(file);
    if (info.hasText) {
      return {
        tone: "warn",
        message:
          "This PDF already contains selectable text, so OCR probably isn't needed. PDF to Text or PDF to Word will be faster and more accurate. Use OCR only if some pages are scanned images.",
        action: { href: "/pdf-to-text", label: "Use PDF to Text" },
      };
    }
    return null;
  },

  "split-pdf": async (file) => {
    const info = await inspectPdf(file);
    return info.pages === 1 ? { tone: "block", message: "This PDF has only one page, so there's nothing to split." } : null;
  },

  "remove-pages": async (file) => {
    const info = await inspectPdf(file);
    return info.pages === 1
      ? { tone: "block", message: "This PDF has only one page. A PDF needs at least one page, so none can be removed." }
      : null;
  },

  "extract-pages": async (file) => {
    const info = await inspectPdf(file);
    return info.pages === 1
      ? { tone: "info", message: "This PDF has only one page, so extracting will give you the same page in a new file." }
      : null;
  },
};

const textCheck: Check = async (file) => {
  const info = await inspectPdf(file);
  if (info.hasText === false) {
    return {
      tone: info.textCheckComplete ? "block" : "warn",
      message: info.textCheckComplete
        ? "This PDF has no selectable text. It looks like a scan or a photo of a document, so there's no text to convert. Run it through OCR first to make the text readable."
        : `No selectable text was found on the first pages. If this is a scanned document, run it through OCR first.`,
      action: { href: "/ocr-pdf", label: "Go to OCR PDF" },
    };
  }
  return null;
};

/** Returns the most important notice for a file, or null if all is well. */
export async function checkFile(slug: string, file: File): Promise<Notice | null> {
  try {
    const base = await common(slug)(file);
    if (base) return base;
    if (!isPdf(file)) return null;
    if (TEXT_TOOLS.has(slug)) return await textCheck(file);
    return (await SPECIFIC[slug]?.(file)) ?? null;
  } catch {
    // A failed check must never stop someone from using a tool.
    return null;
  }
}
