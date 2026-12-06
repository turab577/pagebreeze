import type { ToolResult } from "@/lib/pdf/core";

export type Opts = Record<string, string | number | boolean>;
type Progress = (done: number, total: number) => void;

export type Field = {
  key: string;
  label: string;
  type: "select" | "segmented" | "image" | "number" | "text" | "password" | "checkbox" | "color" | "range";
  default: string | number | boolean;
  options?: { value: string; label: string }[];
  min?: number;
  max?: number;
  step?: number;
  placeholder?: string;
  help?: string;
  showIf?: (o: Opts) => boolean;
};

export type ToolConfig = {
  accept: string;
  acceptLabel: string;
  multiple: boolean;
  minFiles?: number;
  reorder?: boolean;
  fields: Field[];
  action: string;
  working: string;
  zipName: string;
  run: (files: File[], opts: Opts, onProgress: Progress) => Promise<ToolResult>;
};

const PDF = { accept: "application/pdf,.pdf", acceptLabel: "PDF files" };
const IMAGES = {
  accept: "image/*,.jpg,.jpeg,.png,.webp,.gif,.bmp",
  acceptLabel: "JPG, PNG, WebP, GIF or BMP images",
};

const organize = () => import("@/lib/pdf/organize");
const optimize = () => import("@/lib/pdf/optimize");
const convert = () => import("@/lib/pdf/convert");
const edit = () => import("@/lib/pdf/edit");
const exporter = () => import("@/lib/pdf/export");

const pagesField = (label = "Pages", def = "all", help = 'e.g. "1-3, 5" or "all"'): Field => ({
  key: "pages",
  label,
  type: "text",
  default: def,
  placeholder: "all",
  help,
});

const pageSize: Field = {
  key: "size",
  label: "Page size",
  type: "select",
  default: "a4",
  options: [
    { value: "a4", label: "A4 (210 × 297 mm)" },
    { value: "letter", label: "US Letter" },
  ],
};

/** Run once per file and merge the outputs. */
function perFile(fn: (f: File, o: Opts, p: Progress) => Promise<ToolResult>) {
  return async (files: File[], o: Opts, p: Progress): Promise<ToolResult> => {
    if (files.length === 1) return fn(files[0], o, p);
    const all: ToolResult = { files: [] };
    const notes: string[] = [];
    for (let i = 0; i < files.length; i++) {
      const r = await fn(files[i], o, () => {});
      all.files.push(...r.files);
      if (r.note) notes.push(`${files[i].name}: ${r.note}`);
      p(i + 1, files.length);
    }
    if (notes.length) all.note = notes.join(" ");
    return all;
  };
}

const imageToPdf: Omit<ToolConfig, "acceptLabel" | "accept"> = {
  multiple: true,
  reorder: true,
  action: "Convert to PDF",
  working: "Creating your PDF…",
  zipName: "images.zip",
  fields: [
    {
      key: "size",
      label: "Page size",
      type: "select",
      default: "a4",
      options: [
        { value: "a4", label: "A4" },
        { value: "letter", label: "US Letter" },
        { value: "fit", label: "Same as image" },
      ],
    },
    {
      key: "orientation",
      label: "Orientation",
      type: "select",
      default: "auto",
      options: [
        { value: "auto", label: "Automatic" },
        { value: "portrait", label: "Portrait" },
        { value: "landscape", label: "Landscape" },
      ],
      showIf: (o) => o.size !== "fit",
    },
    {
      key: "margin",
      label: "Margin",
      type: "select",
      default: "small",
      options: [
        { value: "none", label: "No margin" },
        { value: "small", label: "Small" },
        { value: "large", label: "Large" },
      ],
    },
  ],
  run: async (files, o) => (await convert()).imagesToPdf(files, o as never),
};

export const CONFIGS: Record<string, ToolConfig> = {
  "merge-pdf": {
    ...PDF,
    multiple: true,
    minFiles: 2,
    reorder: true,
    fields: [],
    action: "Merge PDFs",
    working: "Merging your PDFs…",
    zipName: "merged.zip",
    run: async (files) => (await organize()).mergePdfs(files),
  },
  "split-pdf": {
    ...PDF,
    multiple: false,
    action: "Split PDF",
    working: "Splitting…",
    zipName: "split-pages.zip",
    fields: [
      {
        key: "mode",
        label: "Split mode",
        type: "select",
        default: "all",
        options: [
          { value: "all", label: "Every page into its own PDF" },
          { value: "ranges", label: "Custom page ranges" },
          { value: "every", label: "Every N pages" },
        ],
      },
      {
        key: "ranges",
        label: "Ranges",
        type: "text",
        default: "1-2, 3-5",
        help: "Each range becomes its own PDF",
        showIf: (o) => o.mode === "ranges",
      },
      { key: "every", label: "Pages per file", type: "number", default: 2, min: 1, showIf: (o) => o.mode === "every" },
    ],
    run: async (files, o) => (await organize()).splitPdf(files[0], o as never),
  },
  "remove-pages": {
    ...PDF,
    multiple: false,
    action: "Remove pages",
    working: "Removing pages…",
    zipName: "pages.zip",
    fields: [pagesField("Pages to remove", "", 'e.g. "2, 5-7"')],
    run: async (files, o) => (await organize()).removePages(files[0], o as never),
  },
  "extract-pages": {
    ...PDF,
    multiple: false,
    action: "Extract pages",
    working: "Extracting pages…",
    zipName: "extracted-pages.zip",
    fields: [
      pagesField("Pages to extract", "", 'e.g. "1-3, 8"'),
      { key: "separate", label: "Save each page as a separate PDF", type: "checkbox", default: false },
    ],
    run: async (files, o) => (await organize()).extractPages(files[0], o as never),
  },
  "rotate-pdf": {
    ...PDF,
    multiple: true,
    action: "Rotate PDF",
    working: "Rotating…",
    zipName: "rotated.zip",
    fields: [
      {
        key: "angle",
        label: "Rotation",
        type: "select",
        default: "90",
        options: [
          { value: "90", label: "90° clockwise" },
          { value: "180", label: "180° (upside down)" },
          { value: "270", label: "90° counter-clockwise" },
        ],
      },
      pagesField("Pages to rotate"),
    ],
    run: perFile(async (f, o) => (await organize()).rotatePdf(f, o as never)),
  },
  "compress-pdf": {
    ...PDF,
    multiple: true,
    action: "Compress PDF",
    working: "Compressing…",
    zipName: "compressed.zip",
    fields: [
      {
        key: "level",
        label: "Compression level",
        type: "select",
        default: "recommended",
        options: [
          { value: "recommended", label: "Recommended – smaller images, good quality" },
          { value: "strong", label: "Strong – smaller images, lower quality" },
          { value: "lossless", label: "Lossless – no quality change" },
          { value: "extreme", label: "Image-only – smallest, text not selectable" },
        ],
        help: "All levels except Image-only keep text, links, bookmarks and form fields. Image-only turns every page into a picture.",
      },
    ],
    run: perFile(async (f, o, p) => (await optimize()).compressPdf(f, o as never, p)),
  },
  "grayscale-pdf": {
    ...PDF,
    multiple: true,
    action: "Convert to grayscale",
    working: "Removing color…",
    zipName: "grayscale.zip",
    fields: [
      {
        key: "quality",
        label: "Output quality",
        type: "select",
        default: "medium",
        options: [
          { value: "low", label: "Low (smallest)" },
          { value: "medium", label: "Medium" },
          { value: "high", label: "High (best for print)" },
        ],
      },
    ],
    run: perFile(async (f, o, p) => (await optimize()).grayscalePdf(f, o as never, p)),
  },
  "flatten-pdf": {
    ...PDF,
    multiple: true,
    action: "Flatten PDF",
    working: "Flattening…",
    zipName: "flattened.zip",
    fields: [],
    run: perFile(async (f) => (await optimize()).flattenPdf(f)),
  },
  "repair-pdf": {
    ...PDF,
    multiple: false,
    action: "Repair PDF",
    working: "Repairing…",
    zipName: "repaired.zip",
    fields: [],
    run: async (files, _o, p) => (await optimize()).repairPdf(files[0], null, p),
  },
  "resize-pdf": {
    ...PDF,
    multiple: true,
    action: "Resize PDF",
    working: "Resizing pages…",
    zipName: "resized.zip",
    fields: [
      {
        key: "size",
        label: "New page size",
        type: "select",
        default: "a4",
        options: [
          { value: "a4", label: "A4" },
          { value: "letter", label: "US Letter" },
          { value: "legal", label: "US Legal" },
          { value: "a3", label: "A3" },
          { value: "a5", label: "A5" },
        ],
      },
      {
        key: "orientation",
        label: "Orientation",
        type: "select",
        default: "auto",
        options: [
          { value: "auto", label: "Keep original" },
          { value: "portrait", label: "Portrait" },
          { value: "landscape", label: "Landscape" },
        ],
      },
    ],
    run: perFile(async (f, o) => (await optimize()).resizePdf(f, o as never)),
  },
  "crop-pdf": {
    ...PDF,
    multiple: true,
    action: "Crop PDF",
    working: "Cropping…",
    zipName: "cropped.zip",
    fields: [
      { key: "top", label: "Top (%)", type: "number", default: 5, min: 0, max: 45 },
      { key: "bottom", label: "Bottom (%)", type: "number", default: 5, min: 0, max: 45 },
      { key: "left", label: "Left (%)", type: "number", default: 5, min: 0, max: 45 },
      { key: "right", label: "Right (%)", type: "number", default: 5, min: 0, max: 45 },
    ],
    run: perFile(async (f, o) => (await optimize()).cropPdf(f, o as never)),
  },
  "word-to-pdf": {
    accept: ".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    acceptLabel: "Word documents (.docx)",
    multiple: true,
    action: "Convert to PDF",
    working: "Converting Word to PDF…",
    zipName: "converted.zip",
    fields: [pageSize],
    run: perFile(async (f, o) => (await convert()).wordToPdf(f, o as never)),
  },
  "jpg-to-pdf": { ...IMAGES, ...imageToPdf },
  "png-to-pdf": { ...IMAGES, ...imageToPdf, acceptLabel: "PNG, JPG, WebP or GIF images" },
  "excel-to-pdf": {
    accept: ".xlsx,.xls,.ods,.csv",
    acceptLabel: "Excel or CSV files (.xlsx, .xls, .ods, .csv)",
    multiple: true,
    action: "Convert to PDF",
    working: "Converting spreadsheet…",
    zipName: "converted.zip",
    fields: [
      {
        key: "orientation",
        label: "Orientation",
        type: "select",
        default: "landscape",
        options: [
          { value: "landscape", label: "Landscape (wide tables)" },
          { value: "portrait", label: "Portrait" },
        ],
      },
      { key: "gridlines", label: "Show grid lines", type: "checkbox", default: true },
    ],
    run: perFile(async (f, o) => (await convert()).excelToPdf(f, o as never)),
  },
  "txt-to-pdf": {
    accept: ".txt,.md,.csv,.json,.log,.xml,text/plain",
    acceptLabel: "Text files (.txt, .md, .csv, .json, .log)",
    multiple: true,
    action: "Convert to PDF",
    working: "Creating PDF…",
    zipName: "converted.zip",
    fields: [pageSize, { key: "fontSize", label: "Font size", type: "number", default: 11, min: 6, max: 32 }],
    run: async (files, o) => (await convert()).textToPdf(files, o as never),
  },
  "pdf-to-word": {
    ...PDF,
    multiple: true,
    action: "Convert to Word",
    working: "Converting to Word…",
    zipName: "word-documents.zip",
    fields: [],
    run: perFile(async (f, _o, p) => (await convert()).pdfToWord(f, null, p)),
  },
  "pdf-to-jpg": {
    ...PDF,
    multiple: false,
    action: "Convert to JPG",
    working: "Rendering pages…",
    zipName: "pdf-images.zip",
    fields: [
      {
        key: "quality",
        label: "Image quality",
        type: "select",
        default: "medium",
        options: [
          { value: "low", label: "Normal (72 DPI)" },
          { value: "medium", label: "High (144 DPI)" },
          { value: "high", label: "Very high (216 DPI)" },
        ],
      },
      pagesField(),
    ],
    run: async (files, o, p) => (await convert()).pdfToImages(files[0], { ...o, format: "jpg" } as never, p),
  },
  "pdf-to-png": {
    ...PDF,
    multiple: false,
    action: "Convert to PNG",
    working: "Rendering pages…",
    zipName: "pdf-images.zip",
    fields: [
      {
        key: "quality",
        label: "Image quality",
        type: "select",
        default: "medium",
        options: [
          { value: "low", label: "Normal (72 DPI)" },
          { value: "medium", label: "High (144 DPI)" },
          { value: "high", label: "Very high (216 DPI)" },
        ],
      },
      pagesField(),
    ],
    run: async (files, o, p) => (await convert()).pdfToImages(files[0], { ...o, format: "png" } as never, p),
  },
  "pdf-to-text": {
    ...PDF,
    multiple: false,
    action: "Extract text",
    working: "Extracting text…",
    zipName: "text.zip",
    fields: [],
    run: async (files, _o, p) => (await convert()).pdfToText(files[0], null, p),
  },
  "pdf-to-excel": {
    ...PDF,
    multiple: false,
    action: "Convert to Excel",
    working: "Detecting tables…",
    zipName: "excel.zip",
    fields: [{ key: "oneSheet", label: "Put all pages in a single sheet", type: "checkbox", default: false }],
    run: async (files, o, p) => (await convert()).pdfToExcel(files[0], o as never, p),
  },
  "pdf-to-powerpoint": {
    ...PDF,
    multiple: false,
    action: "Convert to PowerPoint",
    working: "Creating slides…",
    zipName: "slides.zip",
    fields: [],
    run: async (files, _o, p) => (await convert()).pdfToPowerpoint(files[0], null, p),
  },
  "pdf-to-html": {
    ...PDF,
    multiple: false,
    action: "Convert to HTML",
    working: "Reading the document structure…",
    zipName: "html.zip",
    fields: [
      { key: "styled", label: "Include simple, readable styling", type: "checkbox", default: true },
      { key: "pageBreaks", label: "Mark where each PDF page ends", type: "checkbox", default: false },
    ],
    run: async (files, o, p) => (await exporter()).pdfToHtml(files[0], o as never, p),
  },
  "pdf-to-markdown": {
    ...PDF,
    multiple: false,
    action: "Convert to Markdown",
    working: "Reading the document structure…",
    zipName: "markdown.zip",
    fields: [{ key: "pageBreaks", label: "Separate PDF pages with a horizontal rule (---)", type: "checkbox", default: false }],
    run: async (files, o, p) => (await exporter()).pdfToMarkdown(files[0], o as never, p),
  },
  "pdf-to-epub": {
    ...PDF,
    multiple: false,
    action: "Convert to EPUB",
    working: "Building your e-book…",
    zipName: "ebooks.zip",
    fields: [
      { key: "title", label: "Book title", type: "text", default: "", placeholder: "Taken from the PDF if empty" },
      { key: "author", label: "Author", type: "text", default: "", placeholder: "Optional" },
    ],
    run: async (files, o, p) => (await exporter()).pdfToEpub(files[0], o as never, p),
  },
  "pdf-to-csv": {
    ...PDF,
    multiple: false,
    action: "Convert to CSV",
    working: "Detecting tables…",
    zipName: "csv-pages.zip",
    fields: [
      {
        key: "delimiter",
        label: "Separator",
        type: "select",
        default: "comma",
        options: [
          { value: "comma", label: "Comma ( , )" },
          { value: "semicolon", label: "Semicolon ( ; ) for European Excel" },
          { value: "tab", label: "Tab (.tsv)" },
        ],
      },
      { key: "perPage", label: "One file per page", type: "checkbox", default: false },
    ],
    run: async (files, o, p) => (await exporter()).pdfToCsv(files[0], o as never, p),
  },
  "pdf-to-webp": {
    ...PDF,
    multiple: false,
    action: "Convert to WebP",
    working: "Rendering pages…",
    zipName: "pdf-webp-images.zip",
    fields: [
      {
        key: "quality",
        label: "Resolution",
        type: "select",
        default: "medium",
        options: [
          { value: "low", label: "Normal (72 DPI)" },
          { value: "medium", label: "High (144 DPI)" },
          { value: "high", label: "Very high (216 DPI)" },
        ],
      },
      {
        key: "compression",
        label: "Compression",
        type: "select",
        default: "balanced",
        options: [
          { value: "small", label: "Smallest files" },
          { value: "balanced", label: "Balanced" },
          { value: "lossless", label: "Best quality" },
        ],
      },
      pagesField(),
    ],
    run: async (files, o, p) => (await exporter()).pdfToWebp(files[0], o as never, p),
  },
  "add-watermark": {
    ...PDF,
    multiple: true,
    action: "Add watermark",
    working: "Adding watermark…",
    zipName: "watermarked.zip",
    fields: [
      {
        key: "kind",
        label: "Watermark type",
        type: "segmented",
        default: "text",
        options: [
          { value: "text", label: "Text" },
          { value: "image", label: "Image or logo" },
        ],
      },
      { key: "text", label: "Text", type: "text", default: "CONFIDENTIAL", showIf: (o) => o.kind !== "image" },
      { key: "size", label: "Font size (pt)", type: "number", default: 56, min: 8, max: 200, showIf: (o) => o.kind !== "image" },
      { key: "color", label: "Color", type: "color", default: "#64748b", showIf: (o) => o.kind !== "image" },
      {
        key: "image",
        label: "Image",
        type: "image",
        default: "",
        help: "PNG with a transparent background works best. JPG, WebP and SVG also work.",
        showIf: (o) => o.kind === "image",
      },
      { key: "scale", label: "Width (% of page)", type: "range", default: 40, min: 5, max: 100, step: 5, showIf: (o) => o.kind === "image" },
      { key: "opacity", label: "Opacity (%)", type: "range", default: 25, min: 5, max: 100, step: 5 },
      {
        key: "angle",
        label: "Rotation",
        type: "select",
        default: "45",
        options: [
          { value: "0", label: "None" },
          { value: "45", label: "Diagonal, rising (45°)" },
          { value: "-45", label: "Diagonal, falling (−45°)" },
          { value: "90", label: "Vertical (90°)" },
        ],
      },
      { key: "tile", label: "Repeat across the whole page", type: "checkbox", default: false },
      {
        key: "position",
        label: "Position",
        type: "select",
        default: "middle-center",
        options: [
          { value: "middle-center", label: "Centre" },
          { value: "top-left", label: "Top left" },
          { value: "top-center", label: "Top centre" },
          { value: "top-right", label: "Top right" },
          { value: "middle-left", label: "Middle left" },
          { value: "middle-right", label: "Middle right" },
          { value: "bottom-left", label: "Bottom left" },
          { value: "bottom-center", label: "Bottom centre" },
          { value: "bottom-right", label: "Bottom right" },
        ],
        showIf: (o) => !o.tile,
      },
      {
        key: "layer",
        label: "Layer",
        type: "select",
        default: "over",
        options: [
          { value: "over", label: "On top of the content" },
          { value: "behind", label: "Behind the content" },
        ],
        help: "“Behind” keeps text readable but can be hidden by pages with a solid white background (e.g. scans).",
      },
      pagesField(),
    ],
    run: perFile(async (f, o) => (await edit()).addWatermark(f, o as never)),
  },
  "add-page-numbers": {
    ...PDF,
    multiple: true,
    action: "Add page numbers",
    working: "Numbering pages…",
    zipName: "numbered.zip",
    fields: [
      {
        key: "position",
        label: "Position",
        type: "select",
        default: "bottom-center",
        options: [
          { value: "bottom-center", label: "Bottom center" },
          { value: "bottom-right", label: "Bottom right" },
          { value: "bottom-left", label: "Bottom left" },
          { value: "top-center", label: "Top center" },
          { value: "top-right", label: "Top right" },
          { value: "top-left", label: "Top left" },
        ],
      },
      {
        key: "format",
        label: "Format",
        type: "select",
        default: "{n}",
        options: [
          { value: "{n}", label: "1" },
          { value: "Page {n}", label: "Page 1" },
          { value: "Page {n} of {total}", label: "Page 1 of 10" },
          { value: "{n} / {total}", label: "1 / 10" },
          { value: "- {n} -", label: "- 1 -" },
        ],
      },
      { key: "start", label: "Start at number", type: "number", default: 1, min: 0 },
      { key: "size", label: "Font size", type: "number", default: 11, min: 6, max: 40 },
      { key: "color", label: "Color", type: "color", default: "#1f2937" },
      { key: "skipFirst", label: "Don't number the first page (cover)", type: "checkbox", default: false },
    ],
    run: perFile(async (f, o) => (await edit()).addPageNumbers(f, o as never)),
  },
  "edit-metadata": {
    ...PDF,
    multiple: false,
    action: "Save metadata",
    working: "Updating properties…",
    zipName: "metadata.zip",
    fields: [
      { key: "clear", label: "Remove all existing metadata first", type: "checkbox", default: false },
      { key: "title", label: "Title", type: "text", default: "", placeholder: "Leave empty to keep" },
      { key: "author", label: "Author", type: "text", default: "", placeholder: "Leave empty to keep" },
      { key: "subject", label: "Subject", type: "text", default: "", placeholder: "Leave empty to keep" },
      { key: "keywords", label: "Keywords", type: "text", default: "", placeholder: "comma, separated" },
      { key: "creator", label: "Creator app", type: "text", default: "", placeholder: "Leave empty to keep" },
    ],
    run: async (files, o) => (await edit()).editMetadata(files[0], o as never),
  },
  "ocr-pdf": {
    accept: "application/pdf,.pdf,image/*",
    acceptLabel: "Scanned PDFs or images (JPG, PNG, WebP)",
    multiple: true,
    action: "Extract text (OCR)",
    working: "Recognizing text… the first run downloads the language data",
    zipName: "ocr.zip",
    fields: [
      {
        key: "lang",
        label: "Document language",
        type: "select",
        default: "eng",
        options: [
          { value: "eng", label: "English" },
          { value: "spa", label: "Spanish" },
          { value: "fra", label: "French" },
          { value: "deu", label: "German" },
          { value: "por", label: "Portuguese" },
          { value: "ita", label: "Italian" },
          { value: "nld", label: "Dutch" },
          { value: "tur", label: "Turkish" },
          { value: "rus", label: "Russian" },
          { value: "ara", label: "Arabic" },
          { value: "hin", label: "Hindi" },
          { value: "urd", label: "Urdu" },
          { value: "ind", label: "Indonesian" },
          { value: "chi_sim", label: "Chinese (Simplified)" },
          { value: "jpn", label: "Japanese" },
          { value: "kor", label: "Korean" },
        ],
      },
    ],
    run: async (files, o, p) => (await edit()).ocr(files, o as never, p),
  },
  "protect-pdf": {
    ...PDF,
    multiple: false,
    action: "Protect PDF",
    working: "Encrypting…",
    zipName: "protected.zip",
    fields: [
      { key: "password", label: "Password", type: "password", default: "" },
      { key: "confirm", label: "Repeat password", type: "password", default: "" },
      { key: "allowPrint", label: "Allow printing", type: "checkbox", default: true },
      { key: "allowCopy", label: "Allow copying text", type: "checkbox", default: true },
      { key: "allowModify", label: "Allow editing", type: "checkbox", default: false },
    ],
    run: async (files, o) => (await edit()).protectPdf(files[0], o as never),
  },
  "unlock-pdf": {
    ...PDF,
    multiple: false,
    action: "Unlock PDF",
    working: "Removing password…",
    zipName: "unlocked.zip",
    fields: [
      {
        key: "password",
        label: "Current password",
        type: "password",
        default: "",
        help: "Leave empty if the PDF opens without a password but has restrictions.",
      },
    ],
    run: async (files, o) => (await edit()).unlockPdf(files[0], o as never),
  },
};
