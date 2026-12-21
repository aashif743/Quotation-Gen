import React from 'react';
import { RotateCcw, Save } from 'lucide-react';
import { BID_FONTS, BID_SIZES, BidDesign, resolveDesign } from '../../services/bidsApi';

/**
 * Text and layout options for a bid's documents. Changes apply to this bid;
 * "Save as company default" makes them the starting point for every bid.
 */
const DesignControls: React.FC<{
  value?: BidDesign | null;
  companyDefault?: BidDesign | null;
  canEdit: boolean;
  canSaveDefault: boolean;
  onChange: (d: BidDesign | undefined) => void;
  onSaveDefault: (d: BidDesign) => Promise<void>;
  primary: string;
}> = ({ value, companyDefault, canEdit, canSaveDefault, onChange, onSaveDefault, primary }) => {
  const d = resolveDesign(value, companyDefault);
  const [saving, setSaving] = React.useState<'' | 'saving' | 'saved' | 'error'>('');
  const set = (patch: Partial<BidDesign>) => onChange({ ...(value || {}), ...patch });
  const sel = 'w-full border border-gray-300 rounded-lg px-2.5 py-1.5 text-sm bg-white disabled:opacity-60';
  const lbl = 'block text-xs font-medium text-gray-600 mb-1';
  const seg = <T extends string>(k: keyof BidDesign, opts: [T, string][]) => (
    <div className="flex rounded-lg border border-gray-300 overflow-hidden text-sm">
      {opts.map(([v, l]) => (
        <button key={v} type="button" disabled={!canEdit} onClick={() => set({ [k]: v } as Partial<BidDesign>)}
          className={`flex-1 px-2 py-1.5 ${d[k] === v ? 'text-white' : 'text-gray-700 hover:bg-gray-50'} disabled:opacity-60`}
          style={d[k] === v ? { backgroundColor: primary } : undefined}>{l}</button>
      ))}
    </div>
  );

  return (
    <div>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div>
          <label className={lbl}>Font</label>
          <select value={d.font} disabled={!canEdit} onChange={(e) => set({ font: e.target.value })} className={sel}>
            {BID_FONTS.map((f) => <option key={f.key} value={f.key} style={f.css ? { fontFamily: f.css } : undefined}>{f.label}</option>)}
          </select>
        </div>
        <div>
          <label className={lbl}>Text size</label>
          <select value={d.size} disabled={!canEdit} onChange={(e) => set({ size: Number(e.target.value) })} className={sel}>
            {BID_SIZES.map((s) => <option key={s} value={s}>{s} pt{s === 11 ? ' (standard)' : ''}</option>)}
          </select>
        </div>
        <div>
          <label className={lbl}>Line spacing</label>
          {seg('spacing', [['compact', 'Tight'], ['normal', 'Normal'], ['relaxed', 'Wide']])}
        </div>
        <div>
          <label className={lbl}>Page margins</label>
          {seg('margins', [['narrow', 'Narrow'], ['normal', 'Normal'], ['wide', 'Wide']])}
        </div>
        <div>
          <label className={lbl}>Colours</label>
          {seg('colors', [['company', 'Company'], ['mono', 'Black & white']])}
        </div>
        <div>
          <label className={lbl}>Letterhead</label>
          <select value={d.letterhead} disabled={!canEdit} onChange={(e) => set({ letterhead: e.target.value as BidDesign['letterhead'] })} className={sel}>
            <option value="all">On every page</option>
            <option value="first">First page of each document</option>
            <option value="none">None (pre-printed paper)</option>
          </select>
        </div>
        <div>
          <label className={lbl}>Signature size</label>
          {seg('signature_size', [['small', 'S'], ['medium', 'M'], ['large', 'L']])}
        </div>
        <div>
          <label className={lbl}>Stamp size</label>
          {seg('stamp_size', [['small', 'S'], ['medium', 'M'], ['large', 'L']])}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 mt-3">
        <label className="flex items-center gap-2 text-sm text-gray-700">
          <input type="checkbox" checked={d.page_numbers} disabled={!canEdit} onChange={(e) => set({ page_numbers: e.target.checked })} className="h-4 w-4 rounded" />
          Page numbers
        </label>
        {value && Object.keys(value).length > 0 && canEdit && (
          <button type="button" onClick={() => onChange(undefined)} className="inline-flex items-center text-sm text-gray-500 hover:text-gray-800">
            <RotateCcw className="h-3.5 w-3.5 mr-1" /> Use the company default
          </button>
        )}
        {canSaveDefault && (
          <button type="button" disabled={saving === 'saving'}
            onClick={async () => {
              setSaving('saving');
              try { await onSaveDefault(d); setSaving('saved'); } catch { setSaving('error'); }
            }}
            className="inline-flex items-center text-sm text-gray-500 hover:text-gray-800 disabled:opacity-50">
            <Save className="h-3.5 w-3.5 mr-1" />
            {saving === 'saved' ? 'Saved as the company default' : saving === 'error' ? 'Could not save — try again' : 'Save as company default'}
          </button>
        )}
      </div>
    </div>
  );
};

export default DesignControls;
