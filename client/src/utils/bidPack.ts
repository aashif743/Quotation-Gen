import html2canvas from 'html2canvas';
import { BlendMode, PDFDocument, PDFFont, PDFImage, PDFPage, StandardFonts, degrees, rgb } from 'pdf-lib';
import { buildElementPdf, PdfSliceLayout } from './pdfGenerator';
import { BidDocument } from '../services/bidsApi';

/**
 * Build the complete bid pack as one professional PDF:
 *   - every page of the forms and write-ups carries the company's letterhead
 *     (its own document design: header at the top, footer at the bottom) and
 *     "Page X of Y";
 *   - a contents page after the cover page, with page numbers;
 *   - each attached document after an "ANNEX n" divider (on letterhead); the
 *     documents themselves are copied as they are (photos placed on A4);
 *   - the company stamp on the pages the user chose — over the signature where
 *     the page has one, otherwise at the bottom right.
 */

const A4: [number, number] = [595.28, 841.89];
const PT_PER_MM = A4[0] / 210;
const GAP_TOP = 6; // pt between the header and the content
const NUMBER_STRIP = 16; // pt above the footer for "Page X of Y"
const STAMP_W = 96; // pt (≈ 34 mm)

export interface PackSection {
  /** 'cover_page', a form key, or 'writeup:<id>'. */
  key: string;
  title: string;
  element: HTMLElement;
}

export interface PackLetterhead {
  header: HTMLElement;
  footer: HTMLElement;
  primary: string;
  /** Coloured bar down the left edge (Corporate design). */
  sideBar?: string | null;
  /** The design uses a serif font (e.g. Elegant): contents and annex pages match it. */
  serif?: boolean;
}

async function fetchBytes(url: string): Promise<ArrayBuffer> {
  const res = await fetch(url, { credentials: 'include' });
  if (!res.ok) throw new Error(`Could not fetch ${url}`);
  return res.arrayBuffer();
}

/** Any image the browser can show → JPEG or PNG bytes (pdf-lib embeds those only). */
async function imageTo(bytes: ArrayBuffer, type: string, out: 'image/jpeg' | 'image/png'): Promise<Uint8Array> {
  if (type === out) return new Uint8Array(bytes);
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = reject;
      i.src = url;
    });
    const c = document.createElement('canvas');
    c.width = img.naturalWidth;
    c.height = img.naturalHeight;
    const ctx = c.getContext('2d')!;
    if (out === 'image/jpeg') { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); }
    ctx.drawImage(img, 0, 0);
    const blob = await new Promise<Blob | null>((r) => c.toBlob(r, out, 0.9));
    return new Uint8Array(await blob!.arrayBuffer());
  } finally {
    URL.revokeObjectURL(url);
  }
}

const hexRgb = (c: string) => {
  const h = (c || '#1f3b5c').replace('#', '');
  const n = (i: number) => (parseInt(h.slice(i, i + 2), 16) || 0) / 255;
  return rgb(n(0), n(2), n(4));
};

/** A DOM element → PNG bytes and its size. */
async function capture(el: HTMLElement): Promise<{ png: Uint8Array; w: number; h: number }> {
  const canvas = await html2canvas(el, { scale: 2, useCORS: true, allowTaint: true, backgroundColor: '#ffffff', scrollX: 0, scrollY: 0 });
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/png'));
  return { png: new Uint8Array(await blob!.arrayBuffer()), w: canvas.width, h: canvas.height };
}

/** Draw the stamp centred on (cx, cy), slightly turned like a real stamp. */
function drawStamp(page: PDFPage, img: PDFImage, cx: number, cy: number, width = STAMP_W) {
  const w = width;
  const h = (img.height / img.width) * w;
  const a = (-6 * Math.PI) / 180;
  // pdf-lib turns an image about its bottom-left corner: offset so the centre lands on (cx, cy).
  const vx = (w / 2) * Math.cos(a) - (h / 2) * Math.sin(a);
  const vy = (w / 2) * Math.sin(a) + (h / 2) * Math.cos(a);
  page.drawImage(img, { x: cx - vx, y: cy - vy, width: w, height: h, rotate: degrees(-6), opacity: 0.92, blendMode: BlendMode.Multiply });
}

const wrapText = (text: string, font: PDFFont, size: number, max: number) => {
  const out: string[] = [];
  let cur = '';
  for (const word of text.split(/\s+/)) {
    const next = cur ? `${cur} ${word}` : word;
    if (font.widthOfTextAtSize(next, size) > max && cur) { out.push(cur); cur = word; } else cur = next;
  }
  if (cur) out.push(cur);
  return out;
};

/** pdf-lib's standard fonts only know WinAnsi characters. */
const safe = (s: string) => String(s || '').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/…/g, '...').replace(/[^\x20-\x7E\xA0-\xFF]/g, '');

export async function buildBidPack(opts: {
  sections: PackSection[];
  letterhead: PackLetterhead | null;
  attachments: BidDocument[];
  companyName: string;
  /** Shown left of the page number, e.g. "CM-BID-0004 · MOH/2026/031". */
  footerText?: string;
  /** Contents page after the cover page (when there is a cover page). */
  contents?: boolean;
  /** Company stamp and which sections get it ('annexes' = the attached documents); size 1 = about 34 mm. */
  stamp?: { url: string; all: boolean; sections: string[]; size?: number } | null;
  /** Letterhead on every page, only the first page of each document, or none (pre-printed paper — the space is kept). */
  letterheadOn?: 'all' | 'first' | 'none';
  /** "Page X of Y" (default on). */
  pageNumbers?: boolean;
  onProgress?: (text: string) => void;
}): Promise<{ bytes: Uint8Array; problems: string[] }> {
  const pack = await PDFDocument.create();
  const problems: string[] = [];
  const serif = !!opts.letterhead?.serif;
  const bold = await pack.embedFont(serif ? StandardFonts.TimesRomanBold : StandardFonts.HelveticaBold);
  const regular = await pack.embedFont(serif ? StandardFonts.TimesRoman : StandardFonts.Helvetica);
  const primary = hexRgb(opts.letterhead?.primary || '#1f3b5c');
  const grey = rgb(0.42, 0.45, 0.5);
  const [W, H] = A4;

  /* Letterhead images, once. */
  opts.onProgress?.('Preparing the letterhead…');
  let header: { img: PDFImage; h: number } | null = null;
  let footer: { img: PDFImage; h: number } | null = null;
  if (opts.letterhead) {
    try {
      const hc = await capture(opts.letterhead.header);
      const fc = await capture(opts.letterhead.footer);
      // Keep enough room for content however tall a letterhead design is.
      header = { img: await pack.embedPng(hc.png), h: Math.min(50 * PT_PER_MM, (W * hc.h) / hc.w) };
      footer = { img: await pack.embedPng(fc.png), h: Math.min(25 * PT_PER_MM, (W * fc.h) / fc.w) };
    } catch {
      problems.push('The letterhead could not be added; the pages are plain.');
    }
  }
  const headerH = header ? header.h : 36;
  const footerH = footer ? footer.h : 18;
  const contentTop = H - headerH - GAP_TOP; // y of the content's top edge
  const contentBottom = footerH + NUMBER_STRIP;
  const contentH = contentTop - contentBottom;

  const lhMode = opts.letterheadOn || 'all';
  const stampW = STAMP_W * (opts.stamp?.size || 1);
  /** Draw the letterhead around a page (header, footer, side bar) — `first`: the first page of a document. */
  const dressPage = (page: PDFPage, first = true) => {
    if (lhMode === 'none' || (lhMode === 'first' && !first)) return;
    if (header) page.drawImage(header.img, { x: 0, y: H - header.h, width: W, height: header.h });
    if (footer) page.drawImage(footer.img, { x: 0, y: 0, width: W, height: footer.h });
    if (opts.letterhead?.sideBar) page.drawRectangle({ x: 0, y: 0, width: 6, height: H, color: hexRgb(opts.letterhead.sideBar) });
  };

  /* Stamp. */
  let stampImg: PDFImage | null = null;
  if (opts.stamp?.url) {
    try {
      const bytes = await fetchBytes(opts.stamp.url);
      const sig = new Uint8Array(bytes.slice(0, 4));
      const isPng = sig[0] === 0x89 && sig[1] === 0x50;
      const isJpg = sig[0] === 0xff && sig[1] === 0xd8;
      stampImg = isPng ? await pack.embedPng(bytes) : isJpg ? await pack.embedJpg(bytes) : await pack.embedPng(await imageTo(bytes, 'image/webp', 'image/png'));
    } catch {
      problems.push('The stamp could not be added.');
    }
  }
  const stamped = (key: string) => !!stampImg && !!opts.stamp && (opts.stamp.all || opts.stamp.sections.includes(key));

  /* Pages we number at the end, and where each section starts (for the contents page). */
  const numbered: PDFPage[] = [];
  const starts: { title: string; page: PDFPage }[] = [];

  /* Sections (cover page, forms, write-ups). */
  const pageHeightMm = contentH / PT_PER_MM;
  for (let i = 0; i < opts.sections.length; i++) {
    const s = opts.sections[i];
    opts.onProgress?.(`Preparing ${s.title} (${i + 1} of ${opts.sections.length})…`);
    const layout: PdfSliceLayout = { scale: 1, pxPerMm: 1, pages: [] };
    const pdf = await buildElementPdf(s.element, { pageHeightMm, marginMm: 5, layout, fitOnePage: s.key === 'cover_page' });
    const anchors = layout.anchors || [];
    const doc = await PDFDocument.load(pdf.output('arraybuffer'));
    const embedded = await pack.embedPages(doc.getPages());
    embedded.forEach((ep, n) => {
      const page = pack.addPage(A4);
      page.drawPage(ep, { x: 0, y: contentBottom, width: W, height: contentH });
      dressPage(page, n === 0);
      numbered.push(page);
      if (n === 0) starts.push({ title: s.title, page });
      if (!stamped(s.key)) return;
      // Over a signature on this page, if there is one; else bottom right.
      const slice = layout.pages[n];
      const toPt = (canvasPx: number) => (canvasPx / layout.pxPerMm) * PT_PER_MM;
      const here = slice ? anchors.filter((a) => {
        const y = a.y * layout.scale;
        return y >= slice.from && y < slice.to;
      }) : [];
      if (here.length) {
        here.forEach((a) => {
          const k = layout.fit?.k ?? 1; // shrunk to fit one page
          const yIn = toPt(slice.top + (a.y + a.h / 2) * layout.scale - slice.from) * k; // from the content top
          const xPt = ((a.x + Math.min(a.w, 220) * 0.62) / a.cssWidth) * W * k + (layout.fit ? layout.fit.xMm * PT_PER_MM : 0);
          drawStamp(page, stampImg!, xPt, contentTop - yIn, stampW);
        });
      } else {
        drawStamp(page, stampImg!, W - 60 - stampW / 2, contentBottom + 10 + stampW / 2, stampW);
      }
    });
  }

  /* Annexes. */
  for (let i = 0; i < opts.attachments.length; i++) {
    const a = opts.attachments[i];
    opts.onProgress?.(`Adding ${a.title}…`);
    const divider = pack.addPage(A4);
    dressPage(divider);
    numbered.push(divider);
    starts.push({ title: `Annex ${i + 1}: ${a.title}`, page: divider });
    const mid = contentBottom + contentH / 2;
    const centre = (text: string, y: number, size: number, font: PDFFont, color = primary) => {
      const tw = font.widthOfTextAtSize(text, size);
      divider.drawText(text, { x: Math.max(50, (W - tw) / 2), y, size, font, color });
    };
    centre(`ANNEX ${i + 1}`, mid + 40, 34, bold);
    divider.drawRectangle({ x: W / 2 - 28, y: mid + 26, width: 56, height: 3, color: primary });
    wrapText(safe(a.title).toUpperCase(), bold, 16, W - 140).slice(0, 3).forEach((l, n) => centre(l, mid - 6 - n * 22, 16, bold, rgb(0.07, 0.09, 0.15)));
    try {
      const bytes = await fetchBytes(a.file_url);
      const type = a.mime || (/\.pdf$/i.test(a.file_url) ? 'application/pdf' : 'image/jpeg');
      const added: PDFPage[] = [];
      if (type === 'application/pdf') {
        const src = await PDFDocument.load(bytes, { ignoreEncryption: true });
        const pages = await pack.copyPages(src, src.getPageIndices());
        pages.forEach((p) => added.push(pack.addPage(p)));
      } else {
        const jpg = await pack.embedJpg(await imageTo(bytes, type, 'image/jpeg'));
        const page = pack.addPage(A4);
        const margin = 28;
        const scale = Math.min((W - margin * 2) / jpg.width, (H - margin * 2) / jpg.height);
        page.drawImage(jpg, { x: (W - jpg.width * scale) / 2, y: (H - jpg.height * scale) / 2, width: jpg.width * scale, height: jpg.height * scale });
        added.push(page);
      }
      if (stamped('annexes')) {
        added.forEach((p) => {
          const { width } = p.getSize();
          drawStamp(p, stampImg!, width - 40 - stampW * 0.4, 40 + stampW * 0.4, stampW * 0.8);
        });
      }
    } catch {
      problems.push(`${a.title} could not be added — attach it by hand.`);
    }
  }

  /* Contents page, after the cover page. */
  const hasCover = opts.sections[0]?.key === 'cover_page';
  let contentsPage: PDFPage | null = null;
  if (opts.contents !== false && hasCover && starts.length > 2) {
    contentsPage = pack.insertPage(1, A4);
    dressPage(contentsPage);
    numbered.splice(1, 0, contentsPage);
  }
  const allPages = pack.getPages();
  const pageNo = (p: PDFPage) => allPages.indexOf(p) + 1;
  if (contentsPage) {
    const cp = contentsPage;
    let y = contentTop - 40;
    cp.drawText('CONTENTS', { x: 60, y, size: 20, font: bold, color: primary });
    cp.drawRectangle({ x: 60, y: y - 10, width: 50, height: 3, color: primary });
    y -= 44;
    starts.slice(1).forEach(({ title, page }) => {
      if (y < contentBottom + 20) return;
      const num = String(pageNo(page));
      const label = wrapText(safe(title), regular, 11.5, W - 190)[0] || '';
      const lw = regular.widthOfTextAtSize(label, 11.5);
      const nw = bold.widthOfTextAtSize(num, 11.5);
      cp.drawText(label, { x: 60, y, size: 11.5, font: regular, color: rgb(0.12, 0.16, 0.22) });
      // Dotted leader to the page number.
      for (let x = 60 + lw + 8; x < W - 60 - nw - 8; x += 5) cp.drawText('.', { x, y, size: 11.5, font: regular, color: rgb(0.7, 0.72, 0.76) });
      cp.drawText(num, { x: W - 60 - nw, y, size: 11.5, font: bold, color: primary });
      y -= 22;
    });
  }

  /* "Page X of Y" on every letterhead page. */
  const total = allPages.length;
  if (opts.pageNumbers !== false) numbered.forEach((p) => {
    const y = footerH + 5;
    const right = `Page ${pageNo(p)} of ${total}`;
    const rw = regular.widthOfTextAtSize(right, 8);
    p.drawText(right, { x: W - 60 - rw, y, size: 8, font: regular, color: grey });
    if (opts.footerText) p.drawText(safe(opts.footerText), { x: 60, y, size: 8, font: regular, color: grey });
  });

  pack.setTitle(`Bid documents — ${safe(opts.companyName)}`);
  pack.setAuthor(safe(opts.companyName));
  pack.setProducer('QuoteFlow');
  return { bytes: await pack.save(), problems };
}

export function downloadPdf(bytes: Uint8Array, filename: string) {
  const blob = new Blob([bytes], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Show the PDF in a tab opened beforehand (opened on the click, so pop-up blockers allow it). */
export function showPdf(bytes: Uint8Array, win: Window | null) {
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
  if (win) win.location.href = url; else window.open(url, '_blank');
  setTimeout(() => URL.revokeObjectURL(url), 120_000);
}
