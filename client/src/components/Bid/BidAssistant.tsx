import React, { useEffect, useRef, useState } from 'react';
import {
  Sparkles, Send, Loader2, Copy, Check, Trash2, FileDown, AlertCircle, PenLine, History, Trophy, RefreshCw, X, MessageCircleQuestion, CheckCircle2,
} from 'lucide-react';
import {
  Bid, BidData, PastWriteup, Writeup, WriteupKind, WRITEUP_KINDS, askTender, downloadWriteupDocx, getPastWriteups, writeForBid,
} from '../../services/bidsApi';
import { AiStatus, aiUnavailableText, getAiStatus } from '../../services/aiApi';
import { CheckResult } from '../../utils/bidChecker';
import { card, input, label } from './BidTabs';

type Update = (fn: (d: BidData) => BidData) => void;
const nowIso = () => new Date().toISOString();
const errText = (e: any, fallback: string) => e?.response?.data?.error || fallback;
const newId = () => `w${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/** The assistant's plain text: "## " headings, "- " bullets, paragraphs. */
export const AssistantText: React.FC<{ text: string }> = ({ text }) => {
  const out: React.ReactNode[] = [];
  let bullets: string[] = [];
  const flush = () => {
    if (bullets.length) out.push(<ul key={`u${out.length}`} className="list-disc pl-5 space-y-1 my-2">{bullets.map((b, i) => <li key={i}>{b}</li>)}</ul>);
    bullets = [];
  };
  String(text || '').split('\n').forEach((raw) => {
    const line = raw.trim().replace(/\*\*/g, '');
    if (!line) { flush(); return; }
    const h = line.match(/^#{1,3}\s+(.*)$/);
    const b = line.match(/^[-•*]\s+(.*)$/);
    if (b) { bullets.push(b[1]); return; }
    flush();
    out.push(h ? <p key={`h${out.length}`} className="font-semibold text-gray-900 mt-3 mb-1">{h[1]}</p> : <p key={`p${out.length}`} className="my-1.5">{line}</p>);
  });
  flush();
  return <div className="text-sm text-gray-800 leading-relaxed">{out}</div>;
};

const CopyButton: React.FC<{ text: string; className?: string }> = ({ text, className = '' }) => {
  const [done, setDone] = useState(false);
  return (
    <button type="button" onClick={async () => { try { await navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 1500); } catch { /* ignore */ } }}
      className={`inline-flex items-center text-xs text-gray-500 hover:text-gray-800 ${className}`}>
      {done ? <Check className="h-3.5 w-3.5 mr-1 text-emerald-600" /> : <Copy className="h-3.5 w-3.5 mr-1" />} {done ? 'Copied' : 'Copy'}
    </button>
  );
};

function useAi() {
  const [ai, setAi] = useState<AiStatus | null>(null);
  useEffect(() => { getAiStatus().then(setAi).catch(() => setAi(null)); }, []);
  return ai;
}

/* --------------------------------- Ask tab -------------------------------- */

const SUGGESTED = [
  'What could get our bid rejected?',
  'Which documents must we submit, and which are mandatory?',
  'How will the bids be evaluated?',
  'Is a bid security required? How much and in what form?',
  'What are the delivery, payment and warranty terms?',
  'Are there any unusual requirements we might miss?',
];

export const AskTab: React.FC<{ bid: Bid; data: BidData; update: Update; primary: string; canEdit: boolean; userName?: string }> = ({ bid, data, update, primary, canEdit, userName }) => {
  const ai = useAi();
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [pending, setPending] = useState('');
  const endRef = useRef<HTMLDivElement>(null);
  const qa = data.qa || [];
  const ready = !!ai?.available && canEdit;

  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }, [qa.length, pending]);

  const ask = async (question: string) => {
    const text = question.trim();
    if (!text || busy) return;
    setBusy(true);
    setError('');
    setPending(text);
    setQ('');
    try {
      const a = await askTender(bid.id, text, qa.slice(-6).map((x) => ({ q: x.q, a: x.a })));
      update((d) => ({ ...d, qa: [...(d.qa || []), { q: text, a, at: nowIso(), by: userName }].slice(-40) }));
    } catch (e) {
      setError(errText(e, 'Could not answer the question.'));
      setQ(text);
    } finally {
      setBusy(false);
      setPending('');
    }
  };

  return (
    <div className="space-y-4">
      <div className={card}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-gray-900 flex items-center gap-2"><MessageCircleQuestion className="h-5 w-5" style={{ color: primary }} /> Ask the tender</h3>
            <p className="text-sm text-gray-500 mt-0.5">
              Ask anything about this tender. The answer comes from the tender document{bid.source_file_url ? '' : ' (none uploaded — the bid details are used)'}, your bid and your Bid Profile, with the clause it comes from.
            </p>
          </div>
          {qa.length > 0 && canEdit && (
            <button type="button" onClick={() => { if (window.confirm('Clear all questions and answers for this bid?')) update((d) => ({ ...d, qa: [] })); }}
              className="text-xs text-gray-500 hover:text-red-600 inline-flex items-center"><Trash2 className="h-3.5 w-3.5 mr-1" /> Clear</button>
          )}
        </div>
        {ai && !ai.available && <p className="mt-3 text-sm px-3 py-2 rounded-lg bg-gray-50 text-gray-600">{aiUnavailableText(ai, false)}</p>}
      </div>

      {(qa.length > 0 || pending) && (
        <div className="space-y-3">
          {qa.map((x, i) => (
            <div key={i} className="space-y-2">
              <div className="flex justify-end">
                <div className="max-w-[85%] rounded-2xl rounded-br-sm px-4 py-2 text-sm text-white whitespace-pre-wrap" style={{ backgroundColor: primary }}>{x.q}</div>
              </div>
              <div className="max-w-[92%] rounded-2xl rounded-bl-sm border border-gray-200 bg-white px-4 py-3">
                <AssistantText text={x.a} />
                <div className="mt-2 flex items-center gap-3 text-[11px] text-gray-400">
                  <span>{x.by ? `${x.by} · ` : ''}{new Date(x.at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
                  <CopyButton text={x.a} />
                </div>
              </div>
            </div>
          ))}
          {pending && (
            <div className="space-y-2">
              <div className="flex justify-end"><div className="max-w-[85%] rounded-2xl rounded-br-sm px-4 py-2 text-sm text-white" style={{ backgroundColor: primary }}>{pending}</div></div>
              <div className="inline-flex items-center gap-2 rounded-2xl border border-gray-200 bg-white px-4 py-3 text-sm text-gray-500">
                <Loader2 className="h-4 w-4 animate-spin" /> Reading the tender…
              </div>
            </div>
          )}
          <div ref={endRef} />
        </div>
      )}

      {error && <div className="px-4 py-3 rounded-lg text-sm flex items-center gap-2 bg-red-50 text-red-700"><AlertCircle size={16} /> {error}</div>}

      <div className={card}>
        {qa.length === 0 && !pending && (
          <div className="mb-3 flex flex-wrap gap-2">
            {SUGGESTED.map((s) => (
              <button key={s} type="button" disabled={!ready || busy} onClick={() => ask(s)}
                className="text-xs px-3 py-1.5 rounded-full border border-gray-300 text-gray-700 hover:bg-gray-50 disabled:opacity-50">{s}</button>
            ))}
          </div>
        )}
        <div className="flex items-end gap-2">
          <textarea value={q} onChange={(e) => setQ(e.target.value)} rows={2} disabled={!ready || busy}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ask(q); } }}
            placeholder={ready ? 'e.g. Do we need a manufacturer’s authorisation for every item?' : 'AI is not available'}
            className={`${input} resize-none`} />
          <button type="button" onClick={() => ask(q)} disabled={!ready || busy || !q.trim()}
            className="inline-flex items-center px-4 py-2.5 rounded-lg text-sm font-medium text-white disabled:opacity-50" style={{ backgroundColor: primary }}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
          </button>
        </div>
        <p className="text-[11px] text-gray-400 mt-2">Press Enter to ask, Shift+Enter for a new line. Always check important answers against the tender document.</p>
      </div>
    </div>
  );
};

/* ------------------------------ Write-ups tab ----------------------------- */

const WriteupCard: React.FC<{
  bid: Bid; w: Writeup; canEdit: boolean; aiReady: boolean; primary: string;
  onChange: (patch: Partial<Writeup>) => void; onDelete: () => void;
}> = ({ bid, w, canEdit, aiReady, primary, onChange, onDelete }) => {
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [redo, setRedo] = useState(false);
  const [instructions, setInstructions] = useState('');
  const words = w.text.trim() ? w.text.trim().split(/\s+/).length : 0;

  const rewrite = async () => {
    setBusy('ai');
    setError('');
    try {
      const r = await writeForBid(bid.id, w.kind, [instructions, w.kind === 'custom' ? `Write: ${w.title}` : ''].filter(Boolean).join('\n'));
      onChange({ text: r.text, updated_at: nowIso() });
      setRedo(false);
      setInstructions('');
    } catch (e) {
      setError(errText(e, 'Could not write this.'));
    } finally {
      setBusy('');
    }
  };
  const word = async () => {
    setBusy('word');
    setError('');
    try {
      await downloadWriteupDocx(bid.id, w.title, w.text, `${bid.bid_number}_${w.title}.docx`.replace(/[^A-Za-z0-9_.-]+/g, '_'));
    } catch (e) {
      setError('Could not make the Word file.');
    } finally {
      setBusy('');
    }
  };

  return (
    <div className={card}>
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <input value={w.title} disabled={!canEdit} onChange={(e) => onChange({ title: e.target.value })} className={`${input} font-semibold flex-1 min-w-[200px]`} />
        <label className="inline-flex items-center gap-1.5 text-sm text-gray-700 whitespace-nowrap" title="Add this after the forms in the bid pack PDF">
          <input type="checkbox" checked={w.in_pack} disabled={!canEdit} onChange={(e) => onChange({ in_pack: e.target.checked })} className="h-4 w-4 rounded" /> In bid pack
        </label>
      </div>
      <textarea value={w.text} disabled={!canEdit || busy === 'ai'} onChange={(e) => onChange({ text: e.target.value, updated_at: nowIso() })} rows={16}
        className={`${input} leading-relaxed font-[inherit]`} placeholder="Write here, or use “Write with AI”." />
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <span className="text-xs text-gray-400 mr-auto">{words} words{w.updated_at ? ` · edited ${new Date(w.updated_at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}` : ''}</span>
        <CopyButton text={w.text} />
        <button type="button" onClick={word} disabled={!w.text.trim() || !!busy} className="inline-flex items-center text-xs text-gray-500 hover:text-gray-800 disabled:opacity-50">
          {busy === 'word' ? <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" /> : <FileDown className="h-3.5 w-3.5 mr-1" />} Word
        </button>
        {canEdit && aiReady && (
          <button type="button" onClick={() => setRedo((x) => !x)} disabled={!!busy} className="inline-flex items-center text-xs text-gray-500 hover:text-gray-800 disabled:opacity-50">
            <RefreshCw className="h-3.5 w-3.5 mr-1" /> {w.text.trim() ? 'Rewrite with AI' : 'Write with AI'}
          </button>
        )}
        {canEdit && <button type="button" onClick={() => { if (window.confirm(`Remove “${w.title}”?`)) onDelete(); }} className="inline-flex items-center text-xs text-gray-500 hover:text-red-600"><Trash2 className="h-3.5 w-3.5 mr-1" /> Remove</button>}
      </div>
      {redo && (
        <div className="mt-3 rounded-lg border border-gray-200 bg-gray-50 p-3">
          <label className={label}>Anything the AI should do differently? (optional)</label>
          <textarea value={instructions} onChange={(e) => setInstructions(e.target.value)} rows={2} className={input} placeholder="e.g. Keep it to one page. Mention our workshop in Blantyre and 3 trained technicians." />
          <div className="mt-2 flex items-center gap-2">
            <button type="button" onClick={rewrite} disabled={!!busy} className="inline-flex items-center px-3 py-1.5 rounded-lg text-sm font-medium text-white disabled:opacity-50" style={{ backgroundColor: primary }}>
              {busy === 'ai' ? <Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> : <Sparkles className="h-4 w-4 mr-1.5" />} {w.text.trim() ? 'Rewrite (replaces the text)' : 'Write'}
            </button>
            <button type="button" onClick={() => setRedo(false)} className="text-sm text-gray-500">Cancel</button>
          </div>
        </div>
      )}
      {busy === 'ai' && <p className="mt-2 text-sm text-gray-500 flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" /> Writing… this usually takes under a minute.</p>}
      {error && <p className="mt-2 text-sm text-red-600 flex items-center gap-1.5"><AlertCircle className="h-4 w-4" /> {error}</p>}
      {w.kind === 'clarification_letter' && (
        <p className="mt-2 text-xs text-gray-500">Send this to the procuring entity well before the deadline{bid.data.tender?.clarification_contact ? ` (${bid.data.tender.clarification_contact})` : ''} — download it as Word, or copy it into Letters to print it on your letterhead.</p>
      )}
    </div>
  );
};

const ReuseModal: React.FC<{ bidId: number; kind: WriteupKind; title: string; onPick: (p: PastWriteup) => void; onClose: () => void }> = ({ bidId, kind, title, onPick, onClose }) => {
  const [list, setList] = useState<PastWriteup[] | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  useEffect(() => { getPastWriteups(bidId, kind === 'custom' ? undefined : kind).then(setList).catch(() => setList([])); }, [bidId, kind]);
  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-xl shadow-xl w-full max-w-2xl max-h-[85vh] flex flex-col" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-200">
          <h3 className="font-semibold text-gray-900">Reuse a {title} from an earlier bid</h3>
          <button onClick={onClose} className="p-1 rounded hover:bg-gray-100"><X className="h-5 w-5 text-gray-500" /></button>
        </div>
        <div className="p-5 overflow-y-auto space-y-2">
          {list === null && <div className="flex justify-center py-8 text-gray-400"><Loader2 className="animate-spin" /></div>}
          {list && !list.length && <p className="text-sm text-gray-500">Nothing yet. Once you have written a {title.toLowerCase()} for a bid, you can reuse it here.</p>}
          {list && list.map((p, i) => (
            <div key={i} className="rounded-lg border border-gray-200">
              <button type="button" onClick={() => setOpen(open === i ? null : i)} className="w-full text-left px-4 py-3 flex items-center gap-2">
                <span className="flex-1 min-w-0">
                  <span className="block text-sm font-medium text-gray-900 truncate">{p.title} — {p.bid_title || p.bid_number}</span>
                  <span className="block text-xs text-gray-500">{p.bid_number}{p.updated_at ? ` · ${new Date(p.updated_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}` : ''}</span>
                </span>
                {p.won && <span className="inline-flex items-center text-xs px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700"><Trophy className="h-3 w-3 mr-1" /> Won</span>}
              </button>
              {open === i && (
                <div className="px-4 pb-3">
                  <div className="max-h-60 overflow-y-auto rounded bg-gray-50 p-3"><AssistantText text={p.text} /></div>
                  <button type="button" onClick={() => onPick(p)} className="mt-2 inline-flex items-center px-3 py-1.5 rounded-lg text-sm font-medium border border-gray-300 hover:bg-gray-50">Use this</button>
                  <span className="ml-2 text-xs text-gray-500">Check names, dates and items — they belong to the other tender.</span>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

export const WriteupsTab: React.FC<{ bid: Bid; data: BidData; update: Update; primary: string; canEdit: boolean; userName?: string }> = ({ bid, data, update, primary, canEdit, userName }) => {
  const ai = useAi();
  const [picked, setPicked] = useState<WriteupKind | null>(null);
  const [instructions, setInstructions] = useState('');
  const [customTitle, setCustomTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [reuse, setReuse] = useState(false);
  const writeups = data.writeups || [];
  const def = WRITEUP_KINDS.find((k) => k.kind === picked);
  const aiReady = !!ai?.available;

  const add = (w: Omit<Writeup, 'id'>) => update((d) => ({ ...d, writeups: [...(d.writeups || []), { ...w, id: newId() }] }));
  const change = (id: string, patch: Partial<Writeup>) => update((d) => ({ ...d, writeups: (d.writeups || []).map((x) => (x.id === id ? { ...x, ...patch } : x)) }));
  const titleFor = () => (picked === 'custom' ? customTitle.trim() || 'Write-up' : def?.title || 'Write-up');

  const write = async () => {
    if (!picked) return;
    if (picked === 'custom' && !instructions.trim() && !customTitle.trim()) { setError('Describe what to write.'); return; }
    setBusy(true);
    setError('');
    try {
      const r = await writeForBid(bid.id, picked, [picked === 'custom' && customTitle.trim() ? `Write: ${customTitle.trim()}` : '', instructions].filter(Boolean).join('\n'));
      add({ kind: picked, title: titleFor(), text: r.text, in_pack: !!def?.pack, updated_at: nowIso(), by: userName });
      setPicked(null);
      setInstructions('');
      setCustomTitle('');
    } catch (e) {
      setError(errText(e, 'Could not write this.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      {canEdit && (
        <div className={card}>
          <h3 className="text-base font-semibold text-gray-900 flex items-center gap-2"><PenLine className="h-5 w-5" style={{ color: primary }} /> Write-ups</h3>
          <p className="text-sm text-gray-500 mt-0.5 mb-4">
            The long parts of a bid. The AI writes them from this tender, your items and specifications and your Bid Profile — and reuses what you wrote for earlier bids (won bids first). Edit, then add to the bid pack or download as Word.
          </p>
          {ai && !aiReady && <p className="mb-3 text-sm px-3 py-2 rounded-lg bg-gray-50 text-gray-600">{aiUnavailableText(ai, false)} You can still write them yourself or reuse earlier ones.</p>}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {WRITEUP_KINDS.map((k) => {
              const have = writeups.some((w) => w.kind === k.kind && k.kind !== 'custom');
              const on = picked === k.kind;
              return (
                <button key={k.kind} type="button" onClick={() => { setPicked(on ? null : k.kind); setError(''); }}
                  className={`text-left rounded-lg border px-3 py-2.5 ${on ? 'border-gray-500 bg-gray-50' : 'border-gray-200 hover:bg-gray-50'}`}>
                  <span className="flex items-center gap-1.5 text-sm font-medium text-gray-900">{k.title}{have && <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />}</span>
                  <span className="block text-xs text-gray-500 mt-0.5">{k.hint}</span>
                </button>
              );
            })}
          </div>
          {picked && (
            <div className="mt-4 rounded-lg border border-gray-200 bg-gray-50 p-4">
              {picked === 'custom' && (
                <div className="mb-3"><label className={label}>Title</label><input value={customTitle} onChange={(e) => setCustomTitle(e.target.value)} className={input} placeholder="e.g. Training Plan" /></div>
              )}
              <label className={label}>{picked === 'custom' ? 'What should it say?' : 'Anything to include? (optional)'}</label>
              <textarea value={instructions} onChange={(e) => setInstructions(e.target.value)} rows={2} className={input}
                placeholder={picked === 'custom' ? 'e.g. A training plan for the hospital staff who will use the equipment.' : 'e.g. Maximum 2 pages. We deliver from our Lilongwe warehouse with our own trucks.'} />
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button type="button" onClick={write} disabled={!aiReady || busy} className="inline-flex items-center px-3 py-2 rounded-lg text-sm font-medium text-white disabled:opacity-50" style={{ backgroundColor: primary }}>
                  {busy ? <Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> : <Sparkles className="h-4 w-4 mr-1.5" />} Write with AI
                </button>
                <button type="button" onClick={() => setReuse(true)} disabled={busy} className="inline-flex items-center px-3 py-2 rounded-lg text-sm font-medium border border-gray-300 bg-white hover:bg-gray-50">
                  <History className="h-4 w-4 mr-1.5" /> Reuse from an earlier bid
                </button>
                <button type="button" onClick={() => { add({ kind: picked, title: titleFor(), text: '', in_pack: !!def?.pack, updated_at: nowIso(), by: userName }); setPicked(null); }} disabled={busy}
                  className="text-sm text-gray-600 underline">Write it myself</button>
              </div>
              {busy && <p className="mt-2 text-sm text-gray-500 flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" /> Writing… this usually takes under a minute.</p>}
              {error && <p className="mt-2 text-sm text-red-600 flex items-center gap-1.5"><AlertCircle className="h-4 w-4" /> {error}</p>}
            </div>
          )}
        </div>
      )}

      {reuse && picked && (
        <ReuseModal bidId={bid.id} kind={picked} title={def?.title || 'write-up'} onClose={() => setReuse(false)}
          onPick={(p) => {
            add({ kind: picked, title: picked === 'custom' ? p.title : titleFor(), text: p.text, in_pack: !!def?.pack, updated_at: nowIso(), by: userName });
            setReuse(false);
            setPicked(null);
          }} />
      )}

      {writeups.map((w) => (
        <WriteupCard key={w.id} bid={bid} w={w} canEdit={canEdit} aiReady={aiReady} primary={primary}
          onChange={(patch) => change(w.id, patch)}
          onDelete={() => update((d) => ({ ...d, writeups: (d.writeups || []).filter((x) => x.id !== w.id) }))} />
      ))}
      {!writeups.length && !canEdit && <p className="text-sm text-gray-500">No write-ups for this bid.</p>}
    </div>
  );
};

/* ------------------------------- Step guide ------------------------------- */

export type StepTab = 'overview' | 'checklist' | 'prices' | 'technical' | 'writeups' | 'check';

/** "What to do next": the bid's steps in order, each ticked when done. */
export const BidSteps: React.FC<{ data: BidData; kind: string; checks: CheckResult[]; current: string; primary: string; onGo: (tab: StepTab) => void }> = ({ data, kind, checks, current, primary, onGo }) => {
  const errs = (tab: string) => checks.some((c) => c.tab === tab && c.level === 'error');
  const t = data.tender || {};
  const hasTech = kind === 'tender' || (data.specs || []).length > 0;
  const steps: { tab: StepTab; label: string; done: boolean; optional?: boolean }[] = [
    { tab: 'overview', label: 'Tender details', done: !!(t.title && t.deadline) && !errs('overview') },
    { tab: 'checklist', label: 'Documents', done: (data.checklist || []).length > 0 && !errs('checklist') },
    { tab: 'prices', label: 'Prices', done: (data.items || []).length > 0 && !errs('prices') },
    ...(hasTech ? [{ tab: 'technical' as StepTab, label: 'Technical', done: (data.specs || []).length > 0 && !errs('technical') }] : []),
    { tab: 'writeups', label: 'Write-ups', done: (data.writeups || []).some((w) => w.text.trim()), optional: true },
    { tab: 'check', label: 'Check & download', done: !checks.some((c) => c.level === 'error') },
  ];
  const next = steps.find((s) => !s.done && !s.optional);
  return (
    <div className="mb-4 flex items-stretch gap-1.5 overflow-x-auto pb-1">
      {steps.map((s, i) => {
        const isNext = next?.tab === s.tab;
        const on = current === s.tab;
        return (
          <button key={s.tab} type="button" onClick={() => onGo(s.tab)}
            className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-left whitespace-nowrap ${on ? 'border-gray-400 bg-white shadow-sm' : 'border-gray-200 bg-white/60 hover:bg-white'}`}>
            <span className={`flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full text-xs font-semibold ${s.done ? 'bg-emerald-100 text-emerald-700' : 'text-white'}`}
              style={s.done ? undefined : { backgroundColor: isNext ? primary : '#9ca3af' }}>
              {s.done ? <Check className="h-3.5 w-3.5" /> : i + 1}
            </span>
            <span className="leading-tight">
              <span className="block text-sm font-medium text-gray-800">{s.label}</span>
              <span className="block text-[11px] text-gray-500">{s.done ? 'Done' : isNext ? 'Next step' : s.optional ? 'Optional' : 'To do'}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
};
