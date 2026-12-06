// Tools that build a new PDF from copied pages (merge, split, extract, remove,
// organize, unlock, repair) use pdf-lib's copyPages, which copies only the
// pages. These helpers carry the document-level parts across too: title and
// author, bookmarks pointing at copied pages, and form fields on copied pages.

import type { PDFArray, PDFDict, PDFDocument, PDFObject, PDFPage, PDFRef } from "@cantoo/pdf-lib";
import { pdfLib } from "./core";

type Lib = Awaited<ReturnType<typeof pdfLib>>;

/** Title, author, subject, keywords, creator, creation date and language. */
export function copyInfo(src: PDFDocument, out: PDFDocument) {
  const get = <T,>(f: () => T | undefined) => {
    try {
      return f();
    } catch {
      return undefined;
    }
  };
  const title = get(() => src.getTitle());
  const author = get(() => src.getAuthor());
  const subject = get(() => src.getSubject());
  const keywords = get(() => src.getKeywords());
  const creator = get(() => src.getCreator());
  const created = get(() => src.getCreationDate());
  const lang = get(() => src.getLanguage());
  if (title) out.setTitle(title);
  if (author) out.setAuthor(author);
  if (subject) out.setSubject(subject);
  if (keywords) out.setKeywords([keywords]);
  if (creator) out.setCreator(creator);
  if (created) out.setCreationDate(created);
  if (lang) out.setLanguage(lang);
}

/** Looks a key up in a PDF name tree (used for named destinations). */
function nameTreeGet(L: Lib, node: PDFDict | undefined, key: string, depth = 0): PDFObject | undefined {
  if (!node || depth > 32) return undefined;
  const names = node.lookup(L.PDFName.of("Names"));
  if (names instanceof L.PDFArray) {
    for (let i = 0; i + 1 < names.size(); i += 2) {
      const k = names.lookup(i);
      if ((k instanceof L.PDFString || k instanceof L.PDFHexString) && k.decodeText() === key) return names.lookup(i + 1);
    }
  }
  const kids = node.lookup(L.PDFName.of("Kids"));
  if (kids instanceof L.PDFArray) {
    for (let i = 0; i < kids.size(); i++) {
      const kid = kids.lookup(i);
      if (!(kid instanceof L.PDFDict)) continue;
      const limits = kid.lookup(L.PDFName.of("Limits"));
      if (limits instanceof L.PDFArray && limits.size() === 2) {
        const lo = limits.lookup(0);
        const hi = limits.lookup(1);
        if ((lo instanceof L.PDFString || lo instanceof L.PDFHexString) && (hi instanceof L.PDFString || hi instanceof L.PDFHexString)) {
          if (key < lo.decodeText() || key > hi.decodeText()) continue;
        }
      }
      const found = nameTreeGet(L, kid, key, depth + 1);
      if (found) return found;
    }
  }
  return undefined;
}

/** The explicit destination array ([page /XYZ ...]) an outline item points to. */
function outlineDest(L: Lib, src: PDFDocument, item: PDFDict): PDFArray | undefined {
  const N = (n: string) => L.PDFName.of(n);
  let d = item.lookup(N("Dest"));
  if (!d) {
    const a = item.lookup(N("A"));
    if (a instanceof L.PDFDict && a.lookup(N("S")) === N("GoTo")) d = a.lookup(N("D"));
  }
  if (d instanceof L.PDFName) {
    const dests = src.catalog.lookup(N("Dests"));
    d = dests instanceof L.PDFDict ? dests.lookup(d) : undefined;
  } else if (d instanceof L.PDFString || d instanceof L.PDFHexString) {
    const names = src.catalog.lookup(N("Names"));
    const tree = names instanceof L.PDFDict ? names.lookup(N("Dests")) : undefined;
    d = nameTreeGet(L, tree instanceof L.PDFDict ? tree : undefined, d.decodeText());
  }
  if (d instanceof L.PDFDict) d = d.lookup(N("D"));
  return d instanceof L.PDFArray ? d : undefined;
}

type OutlineNode = { title: PDFObject; dest: PDFObject[] | null; kids: OutlineNode[] };

/** Source bookmarks that lead to copied pages, re-pointed at the new pages. */
function collectOutline(L: Lib, src: PDFDocument, pageMap: Map<string, PDFRef>): OutlineNode[] {
  const N = (n: string) => L.PDFName.of(n);
  const root = src.catalog.lookup(N("Outlines"));
  if (!(root instanceof L.PDFDict)) return [];
  const seen = new Set<PDFDict>();
  const walk = (first: PDFObject | undefined, depth: number): OutlineNode[] => {
    const nodes: OutlineNode[] = [];
    let item = first instanceof L.PDFDict ? first : undefined;
    while (item && !seen.has(item) && depth < 64 && seen.size < 20000) {
      seen.add(item);
      const title = item.lookup(N("Title"));
      const destArr = outlineDest(L, src, item);
      const target = destArr?.get(0);
      const newPage = target instanceof L.PDFRef ? pageMap.get(target.toString()) : undefined;
      const kids = walk(item.lookup(N("First")), depth + 1);
      if ((newPage || kids.length) && title) {
        const dest = newPage && destArr ? [newPage, ...destArr.asArray().slice(1)] : null;
        // A parent whose own page is gone still groups its surviving children.
        nodes.push({ title, dest: dest ?? kids[0].dest, kids });
      }
      const next = item.lookup(N("Next"));
      item = next instanceof L.PDFDict ? next : undefined;
    }
    return nodes;
  };
  return walk(root.lookup(N("First")), 0);
}

function writeOutline(L: Lib, out: PDFDocument, nodes: OutlineNode[]) {
  if (!nodes.length) return;
  const N = (n: string) => L.PDFName.of(n);
  const ctx = out.context;
  const rootRef = ctx.nextRef();
  const build = (list: OutlineNode[], parent: PDFRef): PDFRef[] => {
    const refs = list.map(() => ctx.nextRef());
    list.forEach((node, i) => {
      const dict = ctx.obj({}) as PDFDict;
      dict.set(N("Title"), node.title);
      dict.set(N("Parent"), parent);
      if (i > 0) dict.set(N("Prev"), refs[i - 1]);
      if (i < refs.length - 1) dict.set(N("Next"), refs[i + 1]);
      if (node.dest) dict.set(N("Dest"), ctx.obj(node.dest));
      if (node.kids.length) {
        const kidRefs = build(node.kids, refs[i]);
        dict.set(N("First"), kidRefs[0]);
        dict.set(N("Last"), kidRefs[kidRefs.length - 1]);
        dict.set(N("Count"), L.PDFNumber.of(-node.kids.length)); // collapsed
      }
      ctx.assign(refs[i], dict);
    });
    return refs;
  };
  const top = build(nodes, rootRef);
  ctx.assign(rootRef, ctx.obj({ Type: "Outlines", First: top[0], Last: top[top.length - 1], Count: top.length }));
  out.catalog.set(N("Outlines"), rootRef);
}

/**
 * Registers form fields whose widgets sit on the given (already copied) pages
 * in the output's AcroForm, so they stay fillable. `suffix` renames fields
 * that clash with ones already there (when merging two copies of a form).
 */
function carryFields(L: Lib, src: PDFDocument, out: PDFDocument, pages: PDFPage[], suffix: string) {
  const N = (n: string) => L.PDFName.of(n);
  const srcForm = src.catalog.lookup(N("AcroForm"));
  if (!(srcForm instanceof L.PDFDict)) return;
  const ctx = out.context;

  const onPages = new Set<string>();
  const roots: PDFRef[] = [];
  const rootSet = new Set<string>();
  for (const page of pages) {
    const annots = page.node.lookup(N("Annots"));
    if (!(annots instanceof L.PDFArray)) continue;
    for (const a of annots.asArray()) {
      if (!(a instanceof L.PDFRef)) continue;
      const w = ctx.lookup(a);
      if (!(w instanceof L.PDFDict) || w.lookup(N("Subtype")) !== N("Widget")) continue;
      onPages.add(a.toString());
      let ref: PDFRef = a;
      for (let depth = 0; depth < 32; depth++) {
        const parent = (ctx.lookup(ref) as PDFDict).get(N("Parent"));
        if (!(parent instanceof L.PDFRef) || !(ctx.lookup(parent) instanceof L.PDFDict)) break;
        ref = parent;
      }
      if (!rootSet.has(ref.toString())) {
        rootSet.add(ref.toString());
        roots.push(ref);
      }
    }
  }
  if (!roots.length) return;

  // Drop widgets that belong to pages that weren't copied.
  const prune = (ref: PDFRef, depth: number): boolean => {
    if (onPages.has(ref.toString())) return true;
    const dict = ctx.lookup(ref);
    if (!(dict instanceof L.PDFDict) || depth > 32) return false;
    const kids = dict.lookup(N("Kids"));
    if (!(kids instanceof L.PDFArray)) return false;
    const keep = kids.asArray().filter((k) => k instanceof L.PDFRef && prune(k, depth + 1));
    dict.set(N("Kids"), ctx.obj(keep));
    return keep.length > 0;
  };
  const kept = roots.filter((r) => prune(r, 0));

  let form = out.catalog.lookup(N("AcroForm"));
  if (!(form instanceof L.PDFDict)) {
    form = ctx.obj({ Fields: [] }) as PDFDict;
    const copier = L.PDFObjectCopier.for(src.context, ctx);
    for (const key of ["DA", "DR", "Q", "NeedAppearances"]) {
      const v = srcForm.get(N(key));
      if (v) (form as PDFDict).set(N(key), copier.copy(v));
    }
    out.catalog.set(N("AcroForm"), ctx.register(form));
  }
  let fields = (form as PDFDict).lookup(N("Fields"));
  if (!(fields instanceof L.PDFArray)) {
    fields = ctx.obj([]) as PDFArray;
    (form as PDFDict).set(N("Fields"), fields);
  }
  const fieldArr = fields as PDFArray;
  const nameOf = (r: PDFObject) => {
    const t = (ctx.lookup(r as PDFRef) as PDFDict | undefined)?.lookup(N("T"));
    return t instanceof L.PDFString || t instanceof L.PDFHexString ? t.decodeText() : undefined;
  };
  const taken = new Set(fieldArr.asArray().map(nameOf).filter(Boolean));
  for (const r of kept) {
    const name = nameOf(r);
    if (name && taken.has(name) && suffix) {
      (ctx.lookup(r) as PDFDict).set(N("T"), L.PDFHexString.fromText(`${name}${suffix}`));
    }
    if (name) taken.add(name);
    fieldArr.push(r);
  }
}

/**
 * pdf-lib's copyPages also copies pages that annotations refer to (a widget's
 * /P, a link's destination) as hidden duplicate page objects outside the page
 * tree. Internal links then point at a page nobody sees. This re-points them
 * at the real copied page (matched by its content stream), and drops links
 * whose target page wasn't copied at all.
 */
function relinkPages(L: Lib, out: PDFDocument) {
  const N = (n: string) => L.PDFName.of(n);
  const ctx = out.context;
  const pages = out.getPages();
  const signature = (d: PDFDict) => `${d.get(N("Contents"))?.toString() ?? ""}|${d.get(N("Resources"))?.toString() ?? ""}`;
  const bySignature = new Map<string, PDFRef>();
  const inTree = new Set<string>();
  for (const p of pages) {
    inTree.add(p.ref.toString());
    const sig = signature(p.node);
    if (!bySignature.has(sig)) bySignature.set(sig, p.ref);
  }
  // Returns the real page for a reference, null if it's a page that wasn't copied.
  const resolve = (ref: PDFObject | undefined): PDFRef | null | undefined => {
    if (!(ref instanceof L.PDFRef) || inTree.has(ref.toString())) return undefined; // fine as it is
    const target = ctx.lookup(ref);
    if (!(target instanceof L.PDFDict) || target.lookup(N("Type")) !== N("Page")) return undefined;
    return bySignature.get(signature(target)) ?? null;
  };
  const fixDest = (holder: PDFDict, key: string): boolean => {
    const dest = holder.lookup(N(key));
    if (!(dest instanceof L.PDFArray) || !dest.size()) return true;
    const r = resolve(dest.get(0));
    if (r === null) return false;
    if (r) dest.set(0, r);
    return true;
  };
  for (const page of pages) {
    const annots = page.node.lookup(N("Annots"));
    if (!(annots instanceof L.PDFArray)) continue;
    const keep: PDFObject[] = [];
    for (const a of annots.asArray()) {
      const dict = a instanceof L.PDFRef ? ctx.lookup(a) : a;
      if (!(dict instanceof L.PDFDict)) {
        keep.push(a);
        continue;
      }
      if (dict.get(N("P")) && !(dict.get(N("P")) instanceof L.PDFRef && inTree.has(dict.get(N("P"))!.toString()))) {
        dict.set(N("P"), page.ref);
      }
      let ok = fixDest(dict, "Dest");
      const action = dict.lookup(N("A"));
      if (ok && action instanceof L.PDFDict && action.lookup(N("S")) === N("GoTo")) ok = fixDest(action, "D");
      if (ok) keep.push(a);
    }
    if (keep.length !== annots.size()) page.node.set(N("Annots"), ctx.obj(keep));
  }
}

/** Fix links to duplicate pages, then delete everything left unreferenced. */
export function cleanUpCopy(L: Lib, doc: PDFDocument) {
  try {
    relinkPages(L, doc);
  } catch {
    /* links are optional */
  }
  dropUnreachable(L, doc);
}

/**
 * Delete objects nothing points to any more, such as parts of pages that
 * weren't copied. Without this a "removed" page could stay inside the file.
 */
export function dropUnreachable(L: Lib, doc: PDFDocument) {
  const ctx = doc.context;
  const reach = new Set<string>();
  const stack: PDFObject[] = [];
  const t = ctx.trailerInfo;
  for (const v of [t.Root, t.Info, t.Encrypt]) if (v) stack.push(v);
  while (stack.length) {
    const o = stack.pop()!;
    if (o instanceof L.PDFRef) {
      const key = o.toString();
      if (reach.has(key)) continue;
      reach.add(key);
      const target = ctx.lookup(o);
      if (target) stack.push(target);
    } else if (o instanceof L.PDFDict) {
      for (const [, v] of o.entries()) stack.push(v);
    } else if (o instanceof L.PDFArray) {
      stack.push(...o.asArray());
    } else if (o instanceof L.PDFStream) {
      stack.push(o.dict);
    }
  }
  for (const [ref] of ctx.enumerateIndirectObjects()) if (!reach.has(ref.toString())) ctx.delete(ref);
}

/**
 * Carry bookmarks and form fields from `src` for pages copied into `out`.
 * `indexes[i]` is the source index of `pages[i]`. Never throws: a broken
 * outline or form in the source just isn't carried.
 */
export async function carryStructure(
  src: PDFDocument,
  out: PDFDocument,
  indexes: number[],
  pages: PDFPage[],
  opts: { info?: boolean; fieldSuffix?: string } = {},
) {
  const L = await pdfLib();
  if (opts.info) {
    try {
      copyInfo(src, out);
    } catch {
      /* metadata is optional */
    }
  }
  try {
    const srcPages = src.getPages();
    const pageMap = new Map<string, PDFRef>();
    indexes.forEach((idx, i) => {
      const key = srcPages[idx]?.ref.toString();
      if (key && !pageMap.has(key)) pageMap.set(key, pages[i].ref);
    });
    const outline = collectOutline(L, src, pageMap);
    if (outline.length) {
      // Merging: append this file's bookmarks after the ones already there.
      const existing = out.catalog.lookup(L.PDFName.of("Outlines"));
      if (existing instanceof L.PDFDict) {
        appendOutline(L, out, existing, outline);
      } else {
        writeOutline(L, out, outline);
      }
    }
  } catch {
    /* bookmarks are optional */
  }
  try {
    carryFields(L, src, out, pages, opts.fieldSuffix ?? "");
  } catch {
    /* form fields are optional */
  }
}

function appendOutline(L: Lib, out: PDFDocument, root: PDFDict, nodes: OutlineNode[]) {
  const N = (n: string) => L.PDFName.of(n);
  // Build the new items as a temporary outline, then splice them after the last top-level item.
  const tmp = out.catalog.get(N("Outlines"));
  out.catalog.delete(N("Outlines"));
  writeOutline(L, out, nodes);
  const added = out.catalog.lookup(N("Outlines")) as PDFDict;
  const addedRef = out.catalog.get(N("Outlines")) as PDFRef;
  out.catalog.set(N("Outlines"), tmp!);
  const first = added.get(N("First")) as PDFRef;
  const last = added.get(N("Last")) as PDFRef;
  const prevLast = root.get(N("Last"));
  for (let ref: PDFObject | undefined = first; ref instanceof L.PDFRef; ) {
    const item = out.context.lookup(ref) as PDFDict;
    item.set(N("Parent"), tmp as PDFRef);
    ref = item.get(N("Next"));
  }
  if (prevLast instanceof L.PDFRef) {
    (out.context.lookup(prevLast) as PDFDict).set(N("Next"), first);
    (out.context.lookup(first) as PDFDict).set(N("Prev"), prevLast);
  } else {
    root.set(N("First"), first);
  }
  root.set(N("Last"), last);
  const num = (o: PDFObject | undefined) => (o instanceof L.PDFNumber ? o.asNumber() : 0);
  const count = num(root.lookup(N("Count")));
  const addedCount = num(added.lookup(N("Count")));
  root.set(N("Count"), L.PDFNumber.of(Math.abs(count) + addedCount));
  out.context.delete(addedRef);
}

/**
 * After pages were replaced in place (redaction), make sure nothing still
 * points at the old page objects, so they and everything on them leave the
 * file: references are moved to the replacement page, form fields whose
 * widgets sat on an old page are removed (their look is already in the new
 * page image), and unreferenced objects are deleted.
 */
export function forgetReplacedPages(L: Lib, doc: PDFDocument, replaced: { old: PDFRef; oldAnnots: PDFRef[]; now: PDFRef }[]) {
  const N = (n: string) => L.PDFName.of(n);
  const ctx = doc.context;
  const gone = new Set(replaced.flatMap((r) => r.oldAnnots.map((a) => a.toString())));
  const form = doc.catalog.lookup(N("AcroForm"));
  if (form instanceof L.PDFDict && gone.size) {
    const keepField = (ref: PDFObject, depth: number): boolean => {
      if (!(ref instanceof L.PDFRef)) return true;
      if (gone.has(ref.toString())) return false;
      const dict = ctx.lookup(ref);
      const kids = dict instanceof L.PDFDict ? dict.lookup(N("Kids")) : undefined;
      if (!(kids instanceof L.PDFArray) || depth > 32) return true;
      const keep = kids.asArray().filter((k) => keepField(k, depth + 1));
      (dict as PDFDict).set(N("Kids"), ctx.obj(keep));
      return keep.length > 0;
    };
    const fields = form.lookup(N("Fields"));
    if (fields instanceof L.PDFArray) form.set(N("Fields"), ctx.obj(fields.asArray().filter((f) => keepField(f, 0))));
  }
  const swap = new Map(replaced.map((r) => [r.old.toString(), r.now]));
  const oldKeys = new Set(swap.keys());
  const visit = (o: PDFObject | undefined, depth: number) => {
    if (!o || depth > 64) return;
    if (o instanceof L.PDFDict) {
      for (const [k, v] of o.entries()) {
        if (v instanceof L.PDFRef && swap.has(v.toString())) o.set(k, swap.get(v.toString())!);
        else visit(v, depth + 1);
      }
    } else if (o instanceof L.PDFArray) {
      o.asArray().forEach((v, i) => {
        if (v instanceof L.PDFRef && swap.has(v.toString())) o.set(i, swap.get(v.toString())!);
        else visit(v, depth + 1);
      });
    } else if (o instanceof L.PDFStream) {
      visit(o.dict, depth + 1);
    }
  };
  for (const [ref, obj] of ctx.enumerateIndirectObjects()) {
    if (oldKeys.has(ref.toString()) || gone.has(ref.toString())) continue;
    visit(obj, 0);
  }
  dropUnreachable(L, doc);
}
