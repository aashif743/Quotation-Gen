import React, { useRef, useState } from 'react';
import { Loader2, Stamp, Trash2, Upload, AlertCircle } from 'lucide-react';
import { removeStamp, uploadStamp } from '../../services/bidsApi';
import { card } from './BidTabs';

/**
 * The company stamp printed on bid documents. Bid managers upload, replace or
 * remove it; others see it. `onChange` gets the new URL (or null).
 */
const StampCard: React.FC<{
  companyId: number;
  stampUrl?: string | null;
  canManage: boolean;
  onChange: (url: string | null) => void;
  compact?: boolean;
}> = ({ companyId, stampUrl, canManage, onChange, compact }) => {
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const pick = async (file?: File | null) => {
    if (!file) return;
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) { setError('Use a PNG or JPEG image of the stamp.'); return; }
    if (file.size > 5 * 1024 * 1024) { setError('The image is too large (5 MB at most).'); return; }
    setBusy(true);
    setError('');
    try { onChange(await uploadStamp(companyId, file)); } catch (e: any) { setError(e?.response?.data?.error || 'Could not upload the stamp.'); } finally { setBusy(false); }
  };
  const remove = async () => {
    if (!window.confirm('Stop printing this stamp on bid documents?')) return;
    setBusy(true);
    try { await removeStamp(companyId); onChange(null); } catch (e: any) { setError(e?.response?.data?.error || 'Could not remove the stamp.'); } finally { setBusy(false); }
  };

  return (
    <div className={compact ? '' : card}>
      {!compact && (
        <>
          <h3 className="text-base font-semibold text-gray-900 flex items-center gap-2"><Stamp className="h-5 w-5 text-gray-500" /> Company stamp</h3>
          <p className="text-sm text-gray-500 mt-0.5 mb-3">Printed on bid documents, over the signature. Each bid chooses which pages get it.</p>
        </>
      )}
      <div className="flex items-center gap-4">
        <div className="h-24 w-24 flex-shrink-0 rounded-lg border border-dashed border-gray-300 flex items-center justify-center overflow-hidden" style={{ background: '#fff' }}>
          {stampUrl ? <img src={stampUrl} alt="Company stamp" className="max-h-20 max-w-20 object-contain" style={{ mixBlendMode: 'multiply' }} /> : <Stamp className="h-8 w-8 text-gray-300" />}
        </div>
        <div className="text-sm">
          {!stampUrl && <p className="text-gray-600 mb-2">{canManage ? 'No stamp yet.' : 'No stamp yet — ask an admin or the bid manager to add it in Bid Profile.'}</p>}
          {canManage && (
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={() => fileRef.current?.click()} disabled={busy}
                className="inline-flex items-center px-3 py-1.5 rounded-lg border border-gray-300 bg-white text-gray-700 hover:bg-gray-50 disabled:opacity-50">
                {busy ? <Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> : <Upload className="h-4 w-4 mr-1.5" />} {stampUrl ? 'Replace' : 'Upload stamp'}
              </button>
              {stampUrl && <button type="button" onClick={remove} disabled={busy} className="inline-flex items-center text-gray-500 hover:text-red-600"><Trash2 className="h-4 w-4 mr-1" /> Remove</button>}
            </div>
          )}
          {canManage && <p className="text-xs text-gray-400 mt-2">Best: a PNG with a clear background, or a clear scan of the stamp on white paper (white is made see-through).</p>}
          {error && <p className="text-xs text-red-600 mt-2 flex items-center gap-1"><AlertCircle className="h-3.5 w-3.5" /> {error}</p>}
        </div>
      </div>
      <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} />
    </div>
  );
};

export default StampCard;
