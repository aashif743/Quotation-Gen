/**
 * Excel template + import for a bid's price schedule (items list).
 * exceljs is loaded only when one of these runs, so it stays out of the main bundle.
 */
import { BidItem } from '../services/bidsApi';

type ExcelNS = typeof import('exceljs');
const loadExcel = async (): Promise<ExcelNS> => {
  const m: any = await import('exceljs/dist/exceljs.min.js');
  return (m.default || m) as ExcelNS;
};

const COLUMNS = [
  { key: 'item_no', header: 'Item No', width: 9 },
  { key: 'lot', header: 'Lot (optional)', width: 14 },
  { key: 'description', header: 'Description', width: 60 },
  { key: 'origin', header: 'Country of origin', width: 18 },
  { key: 'quantity', header: 'Quantity', width: 11 },
  { key: 'unit', header: 'Unit', width: 11 },
  { key: 'unit_price', header: 'Unit price', width: 16 },
  { key: 'total', header: 'Total (not imported)', width: 18 },
] as const;

const EXAMPLES: Partial<BidItem>[] = [
  { item_no: '1', lot: 'Lot 1', description: 'Desktop computer, Intel Core i5, 8GB RAM, 512GB SSD, 21.5" monitor, keyboard and mouse', origin: 'China', quantity: 10, unit: 'Each', unit_price: 950000 },
  { item_no: '2', lot: 'Lot 1', description: 'Laser printer, A4, monochrome, 30 pages per minute, network ready', origin: 'Japan', quantity: 2, unit: 'Each', unit_price: 1200000 },
  { item_no: '3', lot: 'Lot 2', description: 'UPS 1500VA line-interactive with AVR', origin: 'India', quantity: 10, unit: 'Each', unit_price: 320000 },
  { item_no: '4', lot: 'Lot 2', description: 'Installation, configuration and user training', origin: '', quantity: 1, unit: 'Lot', unit_price: 500000 },
];

const fillSheet = (ws: any, rows: Partial<BidItem>[], primaryArgb: string, currency: string) => {
  ws.columns = COLUMNS.map((c) => ({ key: c.key, width: c.width }));
  const head = ws.getRow(1);
  COLUMNS.forEach((c, i) => {
    const cell = head.getCell(i + 1);
    cell.value = c.key === 'unit_price' && currency ? `Unit price (${currency})` : c.header;
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: primaryArgb } };
    cell.alignment = { vertical: 'middle', wrapText: true };
  });
  head.height = 22;
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  rows.forEach((it, n) => {
    const r = n + 2;
    const row = ws.getRow(r);
    row.getCell(1).value = it.item_no ?? '';
    row.getCell(2).value = it.lot ?? '';
    row.getCell(3).value = it.description ?? '';
    row.getCell(4).value = it.origin ?? '';
    row.getCell(5).value = it.quantity ?? null;
    row.getCell(6).value = it.unit ?? '';
    row.getCell(7).value = it.unit_price ?? null;
    row.getCell(8).value = { formula: `IF(OR(E${r}="",G${r}=""),"",E${r}*G${r})` };
    row.getCell(3).alignment = { wrapText: true, vertical: 'top' };
  });
  // Number formats + a formula for empty lines too, so totals work as they type.
  const last = Math.max(rows.length + 1, 201);
  for (let r = 2; r <= last; r++) {
    const row = ws.getRow(r);
    row.getCell(5).numFmt = '#,##0.##';
    row.getCell(7).numFmt = '#,##0.00';
    row.getCell(8).numFmt = '#,##0.00';
    if (r > rows.length + 1) row.getCell(8).value = { formula: `IF(OR(E${r}="",G${r}=""),"",E${r}*G${r})` };
    row.getCell(8).font = { color: { argb: 'FF6B7280' } };
    row.getCell(5).dataValidation = { type: 'decimal', operator: 'greaterThanOrEqual', formulae: [0], allowBlank: true, showErrorMessage: true, error: 'Enter a number' };
    row.getCell(7).dataValidation = { type: 'decimal', operator: 'greaterThanOrEqual', formulae: [0], allowBlank: true, showErrorMessage: true, error: 'Enter a number, without the currency' };
  }
};

/** Builds and downloads the template. With current items, the Items sheet is pre-filled with them. */
export async function downloadItemsTemplate(opts: { items: BidItem[]; currency: string; primary: string; fileName: string }) {
  const ExcelJS = await loadExcel();
  const wb = new ExcelJS.Workbook();
  wb.creator = 'QuoteFlow';
  const argb = 'FF' + (/^#[0-9a-f]{6}$/i.test(opts.primary) ? opts.primary.slice(1).toUpperCase() : '1F2937');

  const items = wb.addWorksheet('Items');
  fillSheet(items, opts.items, argb, opts.currency);

  const ex = wb.addWorksheet('Example');
  fillSheet(ex, EXAMPLES, argb, opts.currency);

  const help = wb.addWorksheet('How to fill');
  help.getColumn(1).width = 110;
  [
    ['How to fill this price list', true],
    ['1. Type your items on the "Items" sheet, one item per row, starting from row 2. Do not change the headings in row 1.', false],
    ['2. Description is required. Rows without a description are skipped.', false],
    ['3. Quantity and Unit price must be numbers only — no currency, e.g. 950000 not "MWK 950,000".', false],
    ['4. Lot is optional. Use it only if the tender has lots; items with the same lot are grouped together on the forms.', false],
    ['5. The Total column is worked out for you and is not imported.', false],
    ['6. See the "Example" sheet for a filled-in sample. The Example sheet is never imported.', false],
    ['7. Save the file, then in the bid open the Prices tab and click "Import from Excel".', false],
    ['', false],
    ['Tip: you can also copy rows from the tender\'s own bill of quantities into the Items sheet, as long as the columns are in the same order.', false],
  ].forEach(([t, bold], i) => {
    const c = help.getCell(i + 1, 1);
    c.value = t as string;
    c.font = bold ? { bold: true, size: 14 } : { size: 11 };
    c.alignment = { wrapText: true };
  });

  const buf = await wb.xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = opts.fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/* --------------------------------- Import --------------------------------- */

export interface ItemsImport { items: BidItem[]; skipped: number; noPrice: number; sheet: string; warnings: string[] }

const MAX_ROWS = 3000;

/** Plain value of an exceljs cell value (formula results, rich text, hyperlinks, dates). */
const plain = (v: any): any => {
  if (v == null) return null;
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'object') {
    if ('result' in v) return plain(v.result);
    if (Array.isArray(v.richText)) return v.richText.map((p: any) => p.text).join('');
    if ('text' in v) return plain(v.text);
    if ('error' in v) return null;
    return null;
  }
  return v;
};
const text = (v: any) => {
  const p = plain(v);
  return p == null ? '' : String(p).replace(/\s+\n/g, '\n').trim();
};
/** "MWK 1,250,000.50" → 1250000.5; blank / non-numeric → null. */
export const toNumber = (v: any): number | null => {
  const p = plain(v);
  if (p == null || p === '') return null;
  if (typeof p === 'number') return Number.isFinite(p) ? p : null;
  let s = String(p).trim();
  const neg = /^\(.*\)$/.test(s) || /^-/.test(s.replace(/^[^\d-]+/, ''));
  s = s.replace(/[^\d.,]/g, '');
  if (!s) return null;
  // "1.250.000,50" (comma decimal) vs "1,250,000.50"
  if (/,\d{1,2}$/.test(s) && /\./.test(s)) s = s.replace(/\./g, '').replace(',', '.');
  else s = s.replace(/,/g, '');
  const n = Number(s);
  return Number.isFinite(n) ? (neg ? -n : n) : null;
};

type Key = 'item_no' | 'lot' | 'description' | 'origin' | 'quantity' | 'unit' | 'unit_price' | 'total';
const norm = (s: string) => s.toLowerCase().replace(/[^a-z]/g, '');
const headerKey = (h: string): Key | null => {
  const n = norm(h);
  if (!n) return null;
  if (/^total|amount|extended|linetotal/.test(n)) return 'total';
  if (/unitprice|unitcost|rate|priceperunit|unitrate|^price|^cost/.test(n)) return 'unit_price';
  if (/^(qty|quantity|quantities|qnty|no?ofunits|numberofunits)/.test(n)) return 'quantity';
  if (/^(unit|units|uom|unitofmeasure|unitofmeasurement|measure)$/.test(n)) return 'unit';
  if (/origin|country|madein/.test(n)) return 'origin';
  if (/^lot/.test(n)) return 'lot';
  if (/^(item|itemno|itemnumber|no|sn|sno|slno|serial|serialno|number|ref|line|lineno|itemref)$/.test(n)) return 'item_no';
  if (/descr|particular|itemname|goods|specification|details|^product/.test(n)) return 'description';
  return null;
};

/** Finds the heading row in the first 25 rows: the one that names a description column and a quantity or price column. */
const findHeader = (ws: any): { row: number; map: Map<number, Key> } | null => {
  const lastRow = Math.min(ws.rowCount || 0, 25);
  for (let r = 1; r <= lastRow; r++) {
    const map = new Map<number, Key>();
    const seen = new Set<Key>();
    ws.getRow(r).eachCell({ includeEmpty: false }, (cell: any, col: number) => {
      const k = headerKey(text(cell.value));
      if (k && !seen.has(k)) { map.set(col, k); seen.add(k); }
    });
    if (seen.has('description') && (seen.has('quantity') || seen.has('unit_price'))) return { row: r, map };
  }
  return null;
};

/** Reads an .xlsx (or .csv) price list into bid items. Throws a user-facing message when the file can't be used. */
export async function readItemsFile(file: File): Promise<ItemsImport> {
  if (file.size > 10 * 1024 * 1024) throw new Error('This file is larger than 10 MB. Keep only the price list in it and try again.');
  const name = file.name.toLowerCase();
  if (name.endsWith('.xls')) throw new Error('This is an old-format Excel file (.xls). Open it in Excel and use "Save As" → "Excel Workbook (.xlsx)", then import that file.');
  if (!name.endsWith('.xlsx') && !name.endsWith('.csv')) throw new Error('Choose an Excel file (.xlsx) or a CSV file.');

  const ExcelJS = await loadExcel();
  const wb = new ExcelJS.Workbook();
  let ws: any;
  try {
    if (name.endsWith('.csv')) {
      ws = wb.addWorksheet('CSV');
      parseCsv(await file.text()).forEach((cells) => ws.addRow(cells));
    } else {
      await wb.xlsx.load(await file.arrayBuffer());
      const sheets = wb.worksheets.filter((s: any) => s.state !== 'hidden' && s.state !== 'veryHidden');
      ws = sheets.find((s: any) => s.name.trim().toLowerCase() === 'items')
        || sheets.find((s: any) => !/^(example|how to fill)$/i.test(s.name.trim()) && findHeader(s))
        || sheets[0];
    }
  } catch {
    throw new Error('This file could not be opened. Make sure it is an Excel (.xlsx) file that is not password protected.');
  }
  if (!ws) throw new Error('This file has no sheets.');

  const header = findHeader(ws);
  if (!header) {
    throw new Error('Could not find the column headings. The first row should have headings such as "Item No", "Description", "Quantity", "Unit" and "Unit price". Download the template to see the layout.');
  }

  const items: BidItem[] = [];
  const warnings: string[] = [];
  let skipped = 0;
  let noPrice = 0;
  const cols = Array.from(header.map.entries());
  const keys = new Set(header.map.values());
  if (!keys.has('unit_price')) warnings.push('No "Unit price" column was found, so prices are left empty.');
  if (!keys.has('quantity')) warnings.push('No "Quantity" column was found, so every quantity is set to 1.');

  for (let r = header.row + 1; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const get = (k: Key) => { const c = cols.find(([, key]) => key === k); return c ? row.getCell(c[0]).value : null; };
    const description = text(get('description'));
    const anything = cols.some(([c]) => text(row.getCell(c).value) !== '');
    if (!anything) continue;
    // A grand-total or sub-total line at the bottom of a BOQ is not an item.
    if (!description || /^(sub[\s-]?total|grand total|total|vat|levy)\b/i.test(description)) { skipped++; continue; }
    if (items.length >= MAX_ROWS) { warnings.push(`Only the first ${MAX_ROWS} items were imported.`); break; }
    const qty = toNumber(get('quantity'));
    let price = toNumber(get('unit_price'));
    if (price != null && price < 0) price = null;
    if (price == null || !(price > 0)) noPrice++;
    items.push({
      item_no: text(get('item_no')) || String(items.length + 1),
      lot: text(get('lot')) || undefined,
      description: description.slice(0, 4000),
      origin: text(get('origin')).slice(0, 120),
      quantity: qty != null && qty >= 0 ? Math.round(qty * 1000) / 1000 : 1,
      unit: text(get('unit')).slice(0, 40) || 'Each',
      unit_price: price != null ? Math.round(price * 100) / 100 : null,
    });
  }
  if (!items.length) throw new Error('No items were found under the headings. Type each item on its own row, starting just below the headings.');
  return { items, skipped, noPrice, sheet: ws.name, warnings };
}

/** Minimal CSV parser (quotes, commas, semicolons, new lines in quotes). */
export function parseCsv(src: string): string[][] {
  const s = src.replace(/^﻿/, '');
  const firstLine = s.split(/\r?\n/, 1)[0] || '';
  const sep = (firstLine.match(/;/g) || []).length > (firstLine.match(/,/g) || []).length ? ';' : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let q = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (q) {
      if (ch === '"' && s[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') q = false; else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === sep) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && s[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows;
}
