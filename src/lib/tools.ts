// Central registry of every tool. Drives the homepage grid, tool pages,
// SEO metadata, sitemap and "related tools" links.

export type CategoryId =
  | "organize"
  | "optimize"
  | "convert-to"
  | "convert-from"
  | "edit"
  | "security";

export const SITE = {
  name: "PageBreeze",
  /** Person who builds and runs the site. Shown in the footer and on About. */
  author: "Abu Turab",
  url: process.env.NEXT_PUBLIC_SITE_URL ?? "https://pagebreeze.example.com",
  tagline: "Private, free PDF tools that run entirely in your browser.",
  description:
    "Free online PDF tools that work right in your browser. Merge, split, compress, convert Word to PDF, PDF to Word, JPG to PDF and more. Files are never uploaded. No login, no signup, no watermark.",
  /** Date the policy pages were last reviewed. Update when they change. */
  policiesUpdated: "December 6, 2026",
  /** Public contact address. Shown on About, Privacy, Terms and Security when set. */
  contactEmail: process.env.NEXT_PUBLIC_CONTACT_EMAIL ?? "",
};

export const CATEGORIES: { id: CategoryId; label: string; color: string }[] = [
  { id: "convert-from", label: "Convert from PDF", color: "violet" },
  { id: "convert-to", label: "Convert to PDF", color: "amber" },
  { id: "organize", label: "Organize PDF", color: "blue" },
  { id: "optimize", label: "Optimize PDF", color: "emerald" },
  { id: "edit", label: "Edit & Sign", color: "rose" },
  { id: "security", label: "PDF Security", color: "slate" },
];

export type Faq = { q: string; a: string };

export type Tool = {
  slug: string;
  name: string;
  /** Short verb phrase used in steps, e.g. "merge your PDFs" */
  action: string;
  category: CategoryId;
  icon: string;
  /** One-line description for cards */
  short: string;
  /** Meta description */
  description: string;
  /** Longer intro paragraph on the tool page */
  about: string;
  keywords: string[];
  faqs?: Faq[];
  popular?: boolean;
};

export const TOOLS: Tool[] = [
  // ---------------- Organize ----------------
  {
    slug: "merge-pdf",
    name: "Merge PDF",
    action: "combine multiple PDFs into one",
    category: "organize",
    icon: "Combine",
    short: "Combine several PDFs into one file in the order you want.",
    description:
      "Merge PDF files online for free. Combine multiple PDFs into one document in seconds. No login, no signup, no watermark. Works in your browser.",
    about:
      "Combine as many PDF files as you like into a single document. Drag to reorder files before merging. Everything happens inside your browser, so your documents never leave your device.",
    keywords: ["merge pdf", "combine pdf", "join pdf", "merge pdf free", "merge pdf without login"],
    popular: true,
  },
  {
    slug: "split-pdf",
    name: "Split PDF",
    action: "split a PDF into separate files",
    category: "organize",
    icon: "Scissors",
    short: "Split a PDF into single pages, custom ranges or equal parts.",
    description:
      "Split PDF online for free. Separate a PDF into single pages, page ranges or chunks of N pages. No login or signup required.",
    about:
      "Break one PDF into several smaller files. Split every page into its own PDF, choose custom page ranges like 1-3, 4-8, or cut the document into equal parts. Multiple files download as a ZIP.",
    keywords: ["split pdf", "separate pdf pages", "split pdf free", "pdf splitter online"],
    popular: true,
  },
  {
    slug: "remove-pages",
    name: "Remove PDF Pages",
    action: "delete pages from a PDF",
    category: "organize",
    icon: "FileMinus",
    short: "Delete unwanted pages from your PDF document.",
    description:
      "Delete pages from PDF online for free. Remove one or many pages from a PDF instantly. No login, no signup, no watermark.",
    about:
      "Type the page numbers you want to delete (for example 2, 5-7) and download a clean PDF without them. The rest of the document stays untouched.",
    keywords: ["remove pages from pdf", "delete pdf pages", "pdf page remover free"],
  },
  {
    slug: "extract-pages",
    name: "Extract PDF Pages",
    action: "extract pages from a PDF",
    category: "organize",
    icon: "FileOutput",
    short: "Pull selected pages out of a PDF into a new file.",
    description:
      "Extract pages from PDF online for free. Save selected pages as a new PDF. No login or signup required.",
    about:
      "Choose the pages you need and save them as a new PDF, or as one PDF per page. Handy for sending only the relevant part of a long document.",
    keywords: ["extract pages from pdf", "save pdf pages", "pdf page extractor free"],
  },
  {
    slug: "organize-pdf",
    name: "Organize PDF",
    action: "reorder, rotate and delete PDF pages",
    category: "organize",
    icon: "LayoutGrid",
    short: "Reorder, rotate and delete pages with visual thumbnails.",
    description:
      "Organize PDF pages online for free. Drag and drop to reorder, rotate or delete pages visually. No login, no signup.",
    about:
      "See every page as a thumbnail. Drag pages to reorder them, rotate pages individually, or remove the ones you don't need, then save your new PDF.",
    keywords: ["organize pdf", "reorder pdf pages", "rearrange pdf pages", "sort pdf pages"],
  },
  {
    slug: "rotate-pdf",
    name: "Rotate PDF",
    action: "rotate PDF pages",
    category: "organize",
    icon: "RotateCw",
    short: "Rotate all or selected pages by 90°, 180° or 270°.",
    description:
      "Rotate PDF online for free. Turn all pages or selected pages 90, 180 or 270 degrees and save permanently. No login needed.",
    about:
      "Fix sideways or upside-down scans. Rotate every page or only specific pages, then download the corrected PDF.",
    keywords: ["rotate pdf", "rotate pdf pages", "turn pdf", "rotate pdf free online"],
  },

  // ---------------- Optimize ----------------
  {
    slug: "compress-pdf",
    name: "Compress PDF",
    action: "reduce the size of your PDF",
    category: "optimize",
    icon: "Minimize2",
    short: "Reduce PDF file size for email and uploads.",
    description:
      "Compress PDF online for free. Reduce PDF file size without signup or login. Choose your compression level. No watermark.",
    about:
      "Shrink large PDFs so they are easier to email and upload. Photos and scans inside the PDF are re-encoded smaller while text, links, bookmarks and form fields stay exactly as they were. An image-only mode gives the smallest files when selectable text doesn't matter.",
    keywords: ["compress pdf", "reduce pdf size", "pdf compressor", "shrink pdf", "compress pdf to 100kb"],
    popular: true,
  },
  {
    slug: "grayscale-pdf",
    name: "Grayscale PDF",
    action: "convert a PDF to black and white",
    category: "optimize",
    icon: "Contrast",
    short: "Convert a color PDF to black & white for printing.",
    description:
      "Convert PDF to grayscale online for free. Turn color PDF into black and white to save ink. No login, no signup.",
    about:
      "Remove color from every page of your PDF. Great for saving printer ink or meeting submission requirements that ask for black and white documents.",
    keywords: ["grayscale pdf", "pdf to black and white", "convert pdf to grayscale"],
  },
  {
    slug: "flatten-pdf",
    name: "Flatten PDF",
    action: "flatten PDF forms",
    category: "optimize",
    icon: "Layers",
    short: "Make form fields permanent so they can't be edited.",
    description:
      "Flatten PDF online for free. Turn fillable form fields into regular content so they can no longer be changed. No login required.",
    about:
      "Lock in filled-out form values by flattening the form fields into the page content. The result looks the same but can no longer be edited.",
    keywords: ["flatten pdf", "flatten pdf form", "make pdf non editable"],
  },
  {
    slug: "repair-pdf",
    name: "Repair PDF",
    action: "repair a damaged PDF",
    category: "optimize",
    icon: "Wrench",
    short: "Try to recover a broken or corrupted PDF file.",
    description:
      "Repair PDF online for free. Fix corrupted or damaged PDF files that won't open. No login, no signup.",
    about:
      "Rebuild a damaged PDF's internal structure. If the file can't be rebuilt directly, we re-render each readable page into a fresh PDF.",
    keywords: ["repair pdf", "fix corrupted pdf", "recover pdf"],
  },
  {
    slug: "resize-pdf",
    name: "Resize PDF",
    action: "change PDF page size",
    category: "optimize",
    icon: "Scaling",
    short: "Change page size to A4, Letter, Legal and more.",
    description:
      "Resize PDF pages online for free. Convert any PDF to A4, Letter, Legal or A3 page size. No login or signup.",
    about:
      "Scale every page to a standard paper size. Content is resized proportionally and centered, so nothing gets cut off.",
    keywords: ["resize pdf", "change pdf page size", "pdf to a4", "scale pdf"],
  },
  {
    slug: "crop-pdf",
    name: "Crop PDF",
    action: "crop PDF margins",
    category: "optimize",
    icon: "Crop",
    short: "Trim margins from every page of your PDF.",
    description:
      "Crop PDF online for free. Trim white margins from PDF pages. No login, no signup, no watermark.",
    about:
      "Cut away margins from the top, bottom, left and right of each page. Set the amount as a percentage of the page size.",
    keywords: ["crop pdf", "trim pdf margins", "cut pdf pages"],
  },

  // ---------------- Convert to PDF ----------------
  {
    slug: "word-to-pdf",
    name: "Word to PDF",
    action: "convert Word documents to PDF",
    category: "convert-to",
    icon: "FileText",
    short: "Convert DOCX documents to PDF.",
    description:
      "Convert Word to PDF online for free. Turn DOCX files into PDF in seconds. No login, no signup, no email required.",
    about:
      "Turn .docx documents into PDF files. Headings, paragraphs, lists, tables and images are preserved. Conversion happens in your browser so private documents stay private.",
    keywords: ["word to pdf", "docx to pdf", "convert word to pdf free", "doc to pdf without login"],
    faqs: [
      {
        q: "Can I convert old .doc files?",
        a: "This tool supports .docx (Word 2007 and newer). Open an old .doc file in Word, Google Docs or LibreOffice and save it as .docx first.",
      },
    ],
    popular: true,
  },
  {
    slug: "jpg-to-pdf",
    name: "JPG to PDF",
    action: "convert JPG images to PDF",
    category: "convert-to",
    icon: "Image",
    short: "Turn JPG photos and scans into a PDF.",
    description:
      "Convert JPG to PDF online for free. Combine multiple images into one PDF. Choose page size and margins. No login required.",
    about:
      "Convert one or many JPG images into a single PDF. Reorder images, choose A4 or Letter pages, orientation and margins. Also works with PNG, WebP, GIF and BMP.",
    keywords: ["jpg to pdf", "image to pdf", "jpeg to pdf", "photo to pdf", "convert jpg to pdf free"],
    popular: true,
  },
  {
    slug: "png-to-pdf",
    name: "PNG to PDF",
    action: "convert PNG images to PDF",
    category: "convert-to",
    icon: "ImagePlus",
    short: "Convert PNG screenshots and images into a PDF.",
    description:
      "Convert PNG to PDF online for free. Merge PNG images into one PDF document. No signup, no login, no watermark.",
    about:
      "Turn PNG screenshots, diagrams and images into a PDF. Add as many images as you like and arrange them in the order you want.",
    keywords: ["png to pdf", "convert png to pdf", "screenshot to pdf", "images to pdf"],
  },
  {
    slug: "excel-to-pdf",
    name: "Excel to PDF",
    action: "convert Excel spreadsheets to PDF",
    category: "convert-to",
    icon: "Sheet",
    short: "Convert XLSX, XLS and CSV spreadsheets to PDF.",
    description:
      "Convert Excel to PDF online for free. Turn XLSX, XLS or CSV spreadsheets into PDF tables. No login or signup.",
    about:
      "Convert spreadsheets into clean, printable PDF tables. Each sheet starts on a new page. Supports .xlsx, .xls, .ods and .csv files.",
    keywords: ["excel to pdf", "xlsx to pdf", "csv to pdf", "spreadsheet to pdf"],
  },
  {
    slug: "txt-to-pdf",
    name: "Text to PDF",
    action: "convert text files to PDF",
    category: "convert-to",
    icon: "FileType",
    short: "Convert plain text (.txt) files into PDF.",
    description:
      "Convert TXT to PDF online for free. Turn plain text files into neatly formatted PDF documents. No login needed.",
    about:
      "Turn .txt, .md, .csv, .json or .log files into readable PDF documents with your chosen font size and page size.",
    keywords: ["txt to pdf", "text to pdf", "convert text file to pdf"],
  },

  // ---------------- Convert from PDF ----------------
  {
    slug: "pdf-to-word",
    name: "PDF to Word",
    action: "convert PDF to an editable Word document",
    category: "convert-from",
    icon: "FileType2",
    short: "Convert PDF into an editable DOCX document.",
    description:
      "Convert PDF to Word online for free. Turn PDF into editable DOCX documents. No login, no signup, no email, no watermark.",
    about:
      "Extract the text of your PDF into an editable Word (.docx) document, keeping paragraphs, font sizes and bold text where possible. For scanned PDFs, run OCR first.",
    keywords: ["pdf to word", "pdf to docx", "convert pdf to word free", "pdf to word without login"],
    faqs: [
      {
        q: "Will my scanned PDF convert?",
        a: "Scanned PDFs are pictures of text. Use our free OCR tool to extract the text first. Digital PDFs convert directly.",
      },
    ],
    popular: true,
  },
  {
    slug: "pdf-to-jpg",
    name: "PDF to JPG",
    action: "convert PDF pages to JPG images",
    category: "convert-from",
    icon: "FileImage",
    short: "Save each PDF page as a high-quality JPG image.",
    description:
      "Convert PDF to JPG online for free. Save every page as a high-quality JPG image. No login, no signup.",
    about:
      "Turn each page of your PDF into a JPG image at the quality you choose. Multiple pages download together as a ZIP file.",
    keywords: ["pdf to jpg", "pdf to image", "pdf to jpeg", "convert pdf to jpg free"],
    popular: true,
  },
  {
    slug: "pdf-to-png",
    name: "PDF to PNG",
    action: "convert PDF pages to PNG images",
    category: "convert-from",
    icon: "FileImage",
    short: "Save each PDF page as a crisp PNG image.",
    description:
      "Convert PDF to PNG online for free. Export PDF pages as lossless PNG images. No login or signup required.",
    about:
      "Export pages as lossless PNG images — perfect for presentations, documentation and websites.",
    keywords: ["pdf to png", "convert pdf to png", "pdf to image png"],
  },
  {
    slug: "pdf-to-text",
    name: "PDF to Text",
    action: "extract text from a PDF",
    category: "convert-from",
    icon: "TextSelect",
    short: "Extract all text from a PDF into a .txt file.",
    description:
      "Extract text from PDF online for free. Convert PDF to TXT and copy the text instantly. No login, no signup.",
    about:
      "Pull all the text out of a PDF. Copy it straight to your clipboard or download it as a .txt file.",
    keywords: ["pdf to text", "extract text from pdf", "pdf to txt", "copy text from pdf"],
  },
  {
    slug: "pdf-to-excel",
    name: "PDF to Excel",
    action: "convert PDF tables to Excel",
    category: "convert-from",
    icon: "Table",
    short: "Pull tables and data from PDF into an Excel sheet.",
    description:
      "Convert PDF to Excel online for free. Extract tables from PDF into XLSX spreadsheets. No login or signup.",
    about:
      "Detects columns in your PDF's text layout and places the data into Excel cells, one sheet per page. Works best with digital PDFs containing tables.",
    keywords: ["pdf to excel", "pdf to xlsx", "convert pdf table to excel", "pdf to spreadsheet"],
  },
  {
    slug: "pdf-to-powerpoint",
    name: "PDF to PowerPoint",
    action: "convert PDF to PowerPoint slides",
    category: "convert-from",
    icon: "Presentation",
    short: "Turn every PDF page into a PowerPoint slide.",
    description:
      "Convert PDF to PowerPoint online for free. Turn PDF pages into PPTX slides. No login, no signup, no watermark.",
    about:
      "Each page of your PDF becomes a high-resolution slide in a .pptx presentation, ready to present or add notes to.",
    keywords: ["pdf to ppt", "pdf to powerpoint", "pdf to pptx", "convert pdf to slides"],
  },
  {
    slug: "pdf-to-html",
    name: "PDF to HTML",
    action: "convert a PDF to an HTML web page",
    category: "convert-from",
    icon: "FileCode",
    short: "Turn a PDF into a clean, readable HTML page.",
    description:
      "Convert PDF to HTML online for free. Turn PDF documents into clean, responsive HTML with headings and paragraphs. No login, no upload.",
    about:
      "Creates a single HTML file from your PDF's text, with headings, paragraphs and bold text detected automatically. The result is clean, semantic markup that reads well on phones and is easy to paste into a website or CMS. Images and exact layout are not carried over.",
    keywords: ["pdf to html", "convert pdf to html", "pdf to web page", "pdf to html free"],
    faqs: [
      {
        q: "Does the HTML keep the exact layout of the PDF?",
        a: "No. It keeps the content and structure (headings, paragraphs, bold) as flowing text, which is what you usually want on the web. For an exact visual copy, use PDF to PNG instead.",
      },
    ],
  },
  {
    slug: "pdf-to-markdown",
    name: "PDF to Markdown",
    action: "convert a PDF to Markdown",
    category: "convert-from",
    icon: "Hash",
    short: "Extract text with headings as a Markdown (.md) file.",
    description:
      "Convert PDF to Markdown online for free. Extract text with headings and bold formatting into a .md file for notes, docs, wikis or AI tools. No login.",
    about:
      "Converts your PDF's text into Markdown, detecting headings and bold text. Useful for Obsidian or Notion notes, GitHub documentation, wikis, and for giving a document to AI chat tools in a format they read well.",
    keywords: ["pdf to markdown", "pdf to md", "convert pdf to markdown", "pdf to markdown for ai"],
  },
  {
    slug: "pdf-to-epub",
    name: "PDF to EPUB",
    action: "convert a PDF to an EPUB e-book",
    category: "convert-from",
    icon: "BookOpen",
    short: "Make a reflowable e-book for Kindle, Kobo or Apple Books.",
    description:
      "Convert PDF to EPUB online for free. Turn PDFs into reflowable e-books for Kobo, Apple Books, Google Play Books and Kindle. No login, no upload.",
    about:
      "PDFs have fixed pages, which are hard to read on a small screen. This tool extracts the text into an EPUB e-book that reflows to fit any screen, with chapters created from the document's main headings. Works best with text-heavy documents such as reports, papers and books.",
    keywords: ["pdf to epub", "convert pdf to epub", "pdf to ebook", "pdf to kindle"],
    faqs: [
      {
        q: "Can I read the EPUB on a Kindle?",
        a: "Yes. Send the EPUB file to your Kindle with Amazon's Send to Kindle service (app, website or email), which accepts EPUB files.",
      },
    ],
  },
  {
    slug: "pdf-to-csv",
    name: "PDF to CSV",
    action: "convert PDF tables to CSV",
    category: "convert-from",
    icon: "FileSpreadsheet",
    short: "Export tables and columns from a PDF to a CSV file.",
    description:
      "Convert PDF to CSV online for free. Extract tables from PDF into CSV for Excel, Google Sheets or databases. Comma, semicolon or tab separated. No login.",
    about:
      "Detects the columns in your PDF's text layout and writes them as CSV rows. Choose comma, semicolon (common in European versions of Excel) or tab separators, and export one combined file or one file per page.",
    keywords: ["pdf to csv", "convert pdf to csv", "pdf table to csv", "extract table from pdf"],
  },
  {
    slug: "pdf-to-webp",
    name: "PDF to WebP",
    action: "convert PDF pages to WebP images",
    category: "convert-from",
    icon: "FileImage",
    short: "Save PDF pages as small, sharp WebP images for the web.",
    description:
      "Convert PDF to WebP online for free. Export PDF pages as lightweight WebP images for websites. No login, no upload.",
    about:
      "WebP images are typically 25–35% smaller than JPG at the same quality, which makes pages load faster on websites. Choose the resolution and compression, and download all pages together as a ZIP file.",
    keywords: ["pdf to webp", "convert pdf to webp", "pdf to image webp"],
  },

  // ---------------- Edit ----------------
  {
    slug: "edit-pdf",
    name: "Edit PDF",
    action: "edit the text in a PDF",
    category: "edit",
    icon: "PenLine",
    short: "Change the existing text in a PDF, add text, images and signatures, or hide content.",
    description:
      "Edit PDF text online for free. Click any line to change or delete the existing text, add new text, images and signatures. No login, no signup, no watermark.",
    about:
      "Click any paragraph in your PDF to change it: fix a typo, update a price or a date, rewrite a sentence or delete it. Longer text wraps onto the next line at the paragraph's width, like in a word processor. The original text is removed from the file, not just covered, and your new text is written in its place in the document's own font, size and colour. If the PDF only carries some letters of that font, you can add the full font from your computer. You can also add new text, images and your signature, or hide private details with a box that permanently removes what's underneath. Works with PDFs that contain real text; scanned pages need OCR first.",
    keywords: ["edit pdf", "edit pdf text", "pdf editor free", "change text in pdf", "add text to pdf", "edit pdf without login"],
    popular: true,
  },
  {
    slug: "sign-pdf",
    name: "Sign PDF",
    action: "sign a PDF",
    category: "edit",
    icon: "Signature",
    short: "Draw, type or upload your signature and place it.",
    description:
      "Sign PDF online for free. Draw, type or upload your signature and add it to any PDF. No login, no signup, no email.",
    about:
      "Create your signature by drawing it, typing your name or uploading an image, then drag it into place on any page. Your signature is never uploaded anywhere.",
    keywords: ["sign pdf", "esign pdf free", "add signature to pdf", "sign pdf online free without login"],
    popular: true,
  },
  {
    slug: "add-watermark",
    name: "Add Watermark",
    action: "add a watermark to a PDF",
    category: "edit",
    icon: "Stamp",
    short: "Stamp text like DRAFT, or your logo, onto PDF pages.",
    description:
      "Add a text or image watermark to PDF online for free. Stamp DRAFT, CONFIDENTIAL or your company logo with your choice of position, size, opacity and angle. No login needed.",
    about:
      "Label or brand documents with a text or image watermark. Use a word such as DRAFT or CONFIDENTIAL, or upload your logo. Choose the position, size, opacity and rotation, tile it across the page, and place it in front of or behind the page content.",
    keywords: ["add watermark to pdf", "watermark pdf", "pdf watermark free", "image watermark pdf", "add logo to pdf"],
    faqs: [
      {
        q: "Can I use my logo or an image as a watermark?",
        a: "Yes. Switch the watermark type to “Image or logo” and choose a PNG, JPG, WebP or SVG file. A PNG with a transparent background gives the cleanest result.",
      },
      {
        q: "Can the watermark be removed later?",
        a: "A watermark is added as normal page content. It can't be removed with a single click in a PDF reader, but anyone with PDF editing software can edit it. For stronger protection, combine it with Protect PDF.",
      },
    ],
  },
  {
    slug: "add-page-numbers",
    name: "Add Page Numbers",
    action: "add page numbers to a PDF",
    category: "edit",
    icon: "ListOrdered",
    short: "Number your PDF pages with custom position and style.",
    description:
      "Add page numbers to PDF online for free. Choose position, format and starting number. No login, no signup.",
    about:
      "Insert page numbers in any corner or centered at the top or bottom. Use formats like \"1\", \"Page 1\" or \"Page 1 of 10\".",
    keywords: ["add page numbers to pdf", "number pdf pages", "pdf page numbering"],
  },
  {
    slug: "edit-metadata",
    name: "Edit PDF Metadata",
    action: "edit PDF metadata",
    category: "edit",
    icon: "Tags",
    short: "Change or remove title, author, subject and keywords.",
    description:
      "Edit PDF metadata online for free. Change title, author, subject and keywords, or strip all metadata. No login required.",
    about:
      "Update the document properties stored inside your PDF, or wipe them for privacy before sharing.",
    keywords: ["edit pdf metadata", "change pdf title", "remove pdf metadata", "pdf properties editor"],
  },
  {
    slug: "ocr-pdf",
    name: "OCR PDF & Image to Text",
    action: "extract text from scanned PDFs and images",
    category: "edit",
    icon: "ScanText",
    short: "Recognize text in scanned PDFs and photos.",
    description:
      "Free OCR online. Extract text from scanned PDFs and images (JPG, PNG) in 10+ languages. No login, no signup, no limits.",
    about:
      "Optical character recognition (OCR) reads the text in scans, photos and screenshots. Choose the document language for the best accuracy. Recognition runs in your browser.",
    keywords: ["ocr pdf", "image to text", "ocr online free", "scanned pdf to text", "jpg to text"],
  },

  // ---------------- Security ----------------
  {
    slug: "protect-pdf",
    name: "Protect PDF",
    action: "password protect a PDF",
    category: "security",
    icon: "Lock",
    short: "Encrypt your PDF with a password (AES-256).",
    description:
      "Password protect PDF online for free. Encrypt PDF with strong AES-256 encryption. No login, no signup. Files never leave your device.",
    about:
      "Add a password so only people you share it with can open your PDF. You can also restrict printing, copying and editing.",
    keywords: ["protect pdf", "password protect pdf", "encrypt pdf", "lock pdf"],
  },
  {
    slug: "unlock-pdf",
    name: "Unlock PDF",
    action: "remove a password from a PDF",
    category: "security",
    icon: "LockOpen",
    short: "Remove the password from a PDF you can open.",
    description:
      "Unlock PDF online for free. Remove password protection from PDF files you own. No login, no signup.",
    about:
      "Enter the password once and save an unlocked copy, so you don't have to type it every time. You must know the password: this tool does not crack passwords.",
    keywords: ["unlock pdf", "remove pdf password", "decrypt pdf"],
  },
];

export function getTool(slug: string) {
  return TOOLS.find((t) => t.slug === slug);
}

export function relatedTools(tool: Tool, count = 6) {
  const same = TOOLS.filter((t) => t.category === tool.category && t.slug !== tool.slug);
  const popular = TOOLS.filter((t) => t.popular && t.slug !== tool.slug && t.category !== tool.category);
  return [...same, ...popular].slice(0, count);
}

export function toolFaqs(tool: Tool): Faq[] {
  return [
    {
      q: `Is ${tool.name} really free?`,
      a: `Yes. ${tool.name} on ${SITE.name} is free, with no trial, no paid tier and no watermark added to your files.`,
    },
    {
      q: "Do I need to sign up or log in?",
      a: "No. There is no account, no login, no email and no signup. Just open the tool and use it.",
    },
    {
      q: "Are my files safe?",
      a: "Your files are processed locally in your browser and are never uploaded to any server. When you close the tab, the copies held in memory are discarded. You can confirm this yourself in your browser's developer tools: the Network tab never shows your document being sent.",
    },
    {
      q: "Is there a file size or usage limit?",
      a: "There are no daily or per-file limits set by us. Because processing happens on your device, very large files (hundreds of megabytes) are limited by your device's memory and may be slow on older phones.",
    },
    ...(tool.faqs ?? []),
    {
      q: `Can I ${tool.action} on my phone?`,
      a: `Yes. ${SITE.name} works in any modern browser on Android, iPhone, Windows, Mac and Linux. Nothing to install.`,
    },
  ];
}
