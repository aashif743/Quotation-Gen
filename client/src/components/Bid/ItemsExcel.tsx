import React, { useRef, useState } from 'react';
import { AlertTriangle, Download, FileSpreadsheet, Loader2, Undo2, Upload, X } from 'lucide-react';
import { BidItem, lineTotal } from '../../services/bidsApi';
import { ItemsImport, downloadItemsTemplate, readItemsFile } from '../../utils/bidItemsExcel';
import { formatCurrency } from '../../utils/calculations';

type Mode = 'replace' | 'append';

/** "Download template" + "Import from Excel" buttons for the price schedule, with a preview before anything changes. */
const ItemsExcel: React.FC<{
  items: BidItem[]; currency: string; primary: string; fileBase: string;
  onImport: (items: BidItem[]) => void;
}> = ({ items, currency, primary, fileBase, onImport }) => {
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<'' | 'template' | 'read'>('');
  const [error, setError] = useState('');
  const [preview, setPreview] = useState<(ItemsImport & { fileName: string }) | null>(null);
  const [mode, setMode] = useState<Mode>('replace');
  const [undo, setUndo] = useState<BidItem[] | null>(null);

  const template = async () => {
    setBusy('template'); setError('');
    try {
      await downloadItemsTemplate({ items, currency, primary, fileName: `${fileBase || 'Bid'}_price_list.xlsx` });
    } catch {
      setError('The template could not be created. Please try again.');
    } finally { setBusy(''); }
  };

  const pick = async (file?: File | null) => {
    if (!file) return;
    setBusy('read'); setError('');
    try {
      const r = await readItemsFile(file);
      // Replace by default; adding to the end makes sense only when the list already has priced lines.
      setMode('replace');
      setPreview({ ...r, fileName: file.name });
    } catch (e: any) {
      setError(e?.message || 'This file could not be read.');
    } finally {
      setBusy('');
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const apply = () => {
    if (!preview) return;
    setUndo(items);
    const renumber = mode === 'append' && items.length > 0;
    const added = renumber
      ? preview.items.map((it, n) => (/^\d+$/.test(it.item_no) ? { ...it, item_no: String(items.length + n + 1) } : it))
      : preview.items;
    onImport(mode === 'append' ? [...items, ...added] : added);
    setPreview(null);
  };

  const total = preview ? preview.items.reduce((s, it) => s + lineTotal(it), 0) : 0;
  const btn = 'inline-flex items-center px-3 py-1.5 rounded-lg border border-gray-300 text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-50 whitespace-nowrap';

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={template} disabled={!!busy} className={btn}
          title={items.length ? 'Excel file with the current items, ready to fill in prices' : 'Empty Excel price list with a filled-in example'}>
          {busy === 'template' ? <Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> : <Download className="h-4 w-4 mr-1.5" />}
          {items.length ? 'Download as Excel' : 'Download Excel template'}
        </button>
        <button type="button" onClick={() => fileRef.current?.click()} disabled={!!busy}
          className="inline-flex items-center px-3 py-1.5 rounded-lg text-sm font-medium text-white disabled:opacity-50 whitespace-nowrap" style={{ backgroundColor: primary }}>
          {busy === 'read' ? <Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> : <Upload className="h-4 w-4 mr-1.5" />} Import from Excel
        </button>
        <input ref={fileRef} type="file" accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv" className="hidden"
          onChange={(e) => pick(e.target.files?.[0])} />
      </div>
      {error && (
        <div className="mt-3 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" /><span className="flex-1">{error}</span>
          <button onClick={() => setError('')} className="text-red-400 hover:text-red-600"><X className="h-4 w-4" /></button>
        </div>
      )}
      {undo && (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-800">
          <FileSpreadsheet className="h-4 w-4" /><span className="flex-1">Items imported from Excel.</span>
          <button onClick={() => { onImport(undo); setUndo(null); }} className="inline-flex items-center font-medium underline"><Undo2 className="h-4 w-4 mr-1" /> Undo import</button>
          <button onClick={() => setUndo(null)} className="text-green-500 hover:text-green-700"><X className="h-4 w-4" /></button>
        </div>
      )}

      {preview && (
        <div className="fixed inset-0 z-50 bg-gray-900/50 flex items-center justify-center p-4" onClick={() => setPreview(null)}>
          <div className="bg-white rounded-xl shadow-xl w-full max-w-4xl max-h-[90vh] flex flex-col" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-3 p-5 border-b border-gray-200">
              <div>
                <h3 className="text-lg font-semibold text-gray-900 flex items-center gap-2"><FileSpreadsheet className="h-5 w-5" style={{ color: primary }} /> Import price list</h3>
                <p className="text-sm text-gray-500 mt-0.5">{preview.fileName} · sheet “{preview.sheet}” · <b>{preview.items.length}</b> item{preview.items.length === 1 ? '' : 's'} found</p>
              </div>
              <button onClick={() => setPreview(null)} className="p-1 text-gray-400 hover:text-gray-600"><X className="h-5 w-5" /></button>
            </div>
            <div className="p-5 overflow-y-auto space-y-3">
              {(preview.noPrice > 0 || preview.skipped > 0 || preview.warnings.length > 0) && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800 space-y-0.5">
                  {preview.warnings.map((w) => <p key={w}>{w}</p>)}
                  {preview.noPrice > 0 && <p>{preview.noPrice} item{preview.noPrice === 1 ? ' has' : 's have'} no unit price yet — they are marked in red so you can fill them in.</p>}
                  {preview.skipped > 0 && <p>{preview.skipped} row{preview.skipped === 1 ? ' was' : 's were'} skipped (no description, or a total line).</p>}
                </div>
              )}
              <div className="overflow-x-auto border border-gray-200 rounded-lg">
                <table className="w-full text-sm min-w-[640px]">
                  <thead className="bg-gray-50 text-left text-xs text-gray-500">
                    <tr><th className="px-2 py-1.5">Item</th><th className="px-2 py-1.5">Description</th><th className="px-2 py-1.5 text-right">Qty</th><th className="px-2 py-1.5">Unit</th><th className="px-2 py-1.5 text-right">Unit price</th><th className="px-2 py-1.5 text-right">Total</th></tr>
                  </thead>
                  <tbody>
                    {preview.items.slice(0, 50).map((it, i) => (
                      <tr key={i} className="border-t border-gray-100 align-top">
                        <td className="px-2 py-1.5 text-gray-500">{it.lot ? <span className="block text-[10px] text-gray-400">{it.lot}</span> : null}{it.item_no}</td>
                        <td className="px-2 py-1.5"><span className="line-clamp-2">{it.description}</span>{it.origin ? <span className="text-xs text-gray-400">Origin: {it.origin}</span> : null}</td>
                        <td className="px-2 py-1.5 text-right tabular-nums">{it.quantity}</td>
                        <td className="px-2 py-1.5">{it.unit}</td>
                        <td className={`px-2 py-1.5 text-right tabular-nums ${it.unit_price ? '' : 'text-red-500'}`}>{it.unit_price ? it.unit_price.toLocaleString('en-US', { minimumFractionDigits: 2 }) : 'no price'}</td>
                        <td className="px-2 py-1.5 text-right tabular-nums">{lineTotal(it).toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {preview.items.length > 50 && <p className="px-2 py-1.5 text-xs text-gray-500 border-t border-gray-100">… and {preview.items.length - 50} more</p>}
              </div>
              <p className="text-sm text-right text-gray-700">Total of imported items: <b className="tabular-nums">{formatCurrency(total, currency)}</b></p>
              {items.length > 0 && (
                <div className="rounded-lg border border-gray-200 p-3 space-y-2">
                  <p className="text-sm font-medium text-gray-700">This bid already has {items.length} item{items.length === 1 ? '' : 's'}.</p>
                  {([['replace', 'Replace the current items with these'], ['append', 'Add these after the current items']] as const).map(([k, l]) => (
                    <label key={k} className="flex items-center gap-2 text-sm text-gray-700 cursor-pointer">
                      <input type="radio" name="import-mode" checked={mode === k} onChange={() => setMode(k)} /> {l}
                    </label>
                  ))}
                </div>
              )}
            </div>
            <div className="flex justify-end gap-2 p-4 border-t border-gray-200">
              <button onClick={() => setPreview(null)} className="px-4 py-2 rounded-lg border border-gray-300 text-sm text-gray-700 hover:bg-gray-50">Cancel</button>
              <button onClick={apply} className="px-4 py-2 rounded-lg text-sm font-medium text-white" style={{ backgroundColor: primary }}>
                Import {preview.items.length} item{preview.items.length === 1 ? '' : 's'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export default ItemsExcel;
