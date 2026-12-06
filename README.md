# PageBreeze — Free PDF Tools (No Login, No Signup)

31 free PDF tools built with Next.js 16. **Everything runs in the browser** — files are never uploaded, there is no backend, no database, no accounts and no paid APIs. The site is exported as plain static files, so hosting is free.

## Tools

| Category | Tools |
| --- | --- |
| Organize | Merge, Split, Remove pages, Extract pages, Organize (visual), Rotate |
| Optimize | Compress, Grayscale, Flatten, Repair, Resize, Crop |
| Convert to PDF | Word → PDF, JPG → PDF, PNG → PDF, Excel → PDF, Text → PDF |
| Convert from PDF | PDF → Word, JPG, PNG, Text, Excel, PowerPoint |
| Edit & Sign | Edit PDF, Sign PDF, Watermark, Page numbers, Metadata, OCR |
| Security | Protect (AES-256), Unlock |

## Development

```bash
npm install
npm run dev        # http://localhost:3000
npm run build      # static site in ./out
```

## Deploy (free)

`npm run build` creates the `out/` folder. Upload it to any free static host:

- **Cloudflare Pages** — build command `npm run build`, output dir `out`
- **Vercel / Netlify** — auto-detected; output dir `out`
- **GitHub Pages** — publish the `out/` folder

Set your domain for canonical URLs, sitemap and Open Graph tags:

```bash
NEXT_PUBLIC_SITE_URL=https://yourdomain.com npm run build
```

## How it is put together

- `src/lib/tools.ts` — tool registry: names, SEO titles/descriptions, keywords, FAQs. Add a tool here first.
- `src/lib/pdf/*` — processing (pdf-lib fork with encryption, PDF.js, mammoth, docx, pdfmake, SheetJS, PptxGenJS, Tesseract.js). Libraries load lazily per tool.
- `src/components/tool/configs.ts` — each tool's accepted files, options and which processor runs.
- `src/components/tool/` — upload UI, result panel, visual organizer, PDF editor / signature pad.
- `src/app/[tool]/page.tsx` — one statically generated, SEO-optimized page per tool (JSON-LD: WebApplication, HowTo, FAQPage, Breadcrumb).

## Known limits (client-side processing)

- Word → PDF supports `.docx` only (not legacy `.doc`); complex layouts are simplified.
- PDF → Word / Excel extract text and table structure; scanned PDFs need the OCR tool first.
- Compress "Recommended/Strong/Extreme" rasterizes pages (text no longer selectable); "Lossless" keeps text.
- Edit/Sign/Watermark text uses standard PDF fonts (Latin characters only).
- OCR downloads language data from the jsDelivr CDN on first use.
