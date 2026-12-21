import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, Check, Loader2, PenLine, Pencil, Plus, Trash2, X } from 'lucide-react';
import { CompanySignature, addSignature, deleteSignature, getSignatures, updateSignature } from '../../services/bidsApi';
import { card } from './BidTabs';

const inputCls = 'w-full px-3 py-1.5 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500';

/**
 * The company's saved signatures. Bid managers add as many as they need
 * (directors, managers…); each bid then chooses which one signs it.
 */
const SignaturesCard: React.FC<{ companyId: number; canManage: boolean; primary: string; onChange?: (list: CompanySignature[]) => void }> = ({
  companyId, canManage, primary, onChange,
}) => {
  const [list, setList] = useState<CompanySignature[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ name: '', title: '' });
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<{ id: number; name: string; title: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const preview = React.useMemo(() => (file ? URL.createObjectURL(file) : ''), [file]);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  const publish = (l: CompanySignature[]) => { setList(l); onChange?.(l); };
  useEffect(() => {
    setLoading(true);
    getSignatures(companyId).then(publish).catch(() => setError('Could not load the signatures.')).finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId]);

  const pick = (f?: File | null) => {
    if (!f) return;
    if (!/^image\/(png|jpeg|webp)$/.test(f.type)) { setError('Use a PNG or JPEG image of the signature.'); return; }
    if (f.size > 5 * 1024 * 1024) { setError('The image is too large (5 MB at most).'); return; }
    setError('');
    setFile(f);
  };
  const save = async () => {
    if (!file || !form.name.trim()) { setError('Add the signature image and the name of the person who signs.'); return; }
    setBusy(true);
    setError('');
    try {
      const s = await addSignature(companyId, file, form.name.trim(), form.title.trim());
      publish([...list, s].sort((a, b) => a.name.localeCompare(b.name)));
      setAdding(false); setFile(null); setForm({ name: '', title: '' });
    } catch (e: any) { setError(e?.response?.data?.error || 'Could not save the signature.'); } finally { setBusy(false); }
  };
  const saveEdit = async () => {
    if (!editing || !editing.name.trim()) return;
    setBusy(true);
    try {
      const s = await updateSignature(editing.id, { name: editing.name.trim(), title: editing.title.trim() });
      publish(list.map((x) => (x.id === s.id ? s : x)));
      setEditing(null);
    } catch (e: any) { setError(e?.response?.data?.error || 'Could not save.'); } finally { setBusy(false); }
  };
  const remove = async (s: CompanySignature) => {
    if (!window.confirm(`Remove ${s.name}'s signature? Bids that use it will go back to the default signatory. It can be restored from the Recycle Bin.`)) return;
    setBusy(true);
    try { await deleteSignature(s.id); publish(list.filter((x) => x.id !== s.id)); } catch (e: any) { setError(e?.response?.data?.error || 'Could not remove it.'); } finally { setBusy(false); }
  };

  return (
    <div className={card}>
      <div className="flex flex-wrap items-start justify-between gap-3 mb-3">
        <div>
          <h2 className="text-lg font-semibold flex items-center gap-2"><PenLine className="h-5 w-5 text-gray-500" /> Saved signatures</h2>
          <p className="text-sm text-gray-500">Add the signature of everyone who may sign bids. Each bid chooses who signs it.</p>
        </div>
        {canManage && !adding && (
          <button type="button" onClick={() => setAdding(true)} className="inline-flex items-center px-3 py-1.5 rounded-lg text-white text-sm font-medium" style={{ backgroundColor: primary }}>
            <Plus className="h-4 w-4 mr-1" /> Add signature
          </button>
        )}
      </div>

      {adding && (
        <div className="border border-gray-200 rounded-lg p-4 mb-4 bg-gray-50">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Signature image</label>
              <button type="button" onClick={() => fileRef.current?.click()} className="w-full h-16 rounded-lg border border-dashed border-gray-300 flex items-center justify-center overflow-hidden" style={{ background: '#fff' }}>
                {file ? <img src={preview} alt="" className="max-h-14 max-w-full object-contain" /> : <span className="text-sm text-gray-500">Choose image…</span>}
              </button>
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Name as printed</label>
              <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={inputCls} placeholder="e.g. John Banda" />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Position</label>
              <input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} className={inputCls} placeholder="e.g. Managing Director" />
            </div>
          </div>
          <p className="text-xs text-gray-400 mt-2">Best: a PNG with a clear background, or a dark-ink signature scanned on white paper.</p>
          <div className="flex gap-2 mt-3">
            <button type="button" onClick={save} disabled={busy} className="inline-flex items-center px-3 py-1.5 rounded-lg text-white text-sm font-medium disabled:opacity-50" style={{ backgroundColor: primary }}>
              {busy ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <Check className="h-4 w-4 mr-1" />} Save signature
            </button>
            <button type="button" onClick={() => { setAdding(false); setFile(null); setError(''); }} className="px-3 py-1.5 rounded-lg border border-gray-300 text-sm text-gray-700">Cancel</button>
          </div>
          <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} />
        </div>
      )}

      {error && <p className="text-sm text-red-600 mb-3 flex items-center gap-1"><AlertCircle className="h-4 w-4" /> {error}</p>}
      {loading ? (
        <div className="py-6 flex justify-center text-gray-400"><Loader2 className="h-5 w-5 animate-spin" /></div>
      ) : list.length === 0 ? (
        <p className="text-sm text-gray-500 py-4 text-center border-2 border-dashed border-gray-200 rounded-lg">No saved signatures yet{canManage ? ' — add one above.' : '.'}</p>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {list.map((s) => (
            <div key={s.id} className="border border-gray-200 rounded-lg p-3 flex gap-3 items-center">
              <div className="h-14 w-24 flex-shrink-0 rounded border border-gray-100 flex items-center justify-center overflow-hidden" style={{ background: '#fff' }}>
                <img src={s.image_url} alt={`Signature of ${s.name}`} className="max-h-12 max-w-full object-contain" />
              </div>
              {editing?.id === s.id ? (
                <div className="flex-1 min-w-0 space-y-1.5">
                  <input value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} className={inputCls} />
                  <input value={editing.title} onChange={(e) => setEditing({ ...editing, title: e.target.value })} className={inputCls} placeholder="Position" />
                  <div className="flex gap-2">
                    <button type="button" onClick={saveEdit} disabled={busy} className="text-sm text-green-700 inline-flex items-center"><Check className="h-4 w-4 mr-0.5" /> Save</button>
                    <button type="button" onClick={() => setEditing(null)} className="text-sm text-gray-500 inline-flex items-center"><X className="h-4 w-4 mr-0.5" /> Cancel</button>
                  </div>
                </div>
              ) : (
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-gray-900 truncate">{s.name}</p>
                  <p className="text-xs text-gray-500 truncate">{s.title || '—'}</p>
                  {canManage && (
                    <div className="flex gap-3 mt-1">
                      <button type="button" onClick={() => setEditing({ id: s.id, name: s.name, title: s.title || '' })} className="text-xs text-gray-500 hover:text-gray-800 inline-flex items-center"><Pencil className="h-3 w-3 mr-0.5" /> Edit</button>
                      <button type="button" onClick={() => remove(s)} disabled={busy} className="text-xs text-gray-500 hover:text-red-600 inline-flex items-center"><Trash2 className="h-3 w-3 mr-0.5" /> Remove</button>
                    </div>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default SignaturesCard;
