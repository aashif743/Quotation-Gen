const fs = require('fs');
const path = require('path');
const { runAi, AiError } = require('./ai');
const { docxToText } = require('./docxText');
const { buildFacts, factsForAi, totalsOf } = require('./bidFacts');
const { UPLOADS_ROOT } = require('../config/paths');

// The bid assistant: answers questions about a tender and writes the long
// parts of a bid (method statement, technical proposal, company profile,
// clarification letter …) from the tender, the bid and the Bid Profile.
//
// Ask and Write send the same system prompt and the tender document first,
// marked for prompt caching, so follow-up questions / write-ups on the same
// bid within a few minutes re-read the document at a tenth of the price.

const SYSTEM = [
  'You are a bid assistant for a Malawian company preparing tenders and requests for quotation (RFQs), usually under PPDA rules.',
  'You are given the tender document, the bid as prepared so far, and the company\'s Bid Profile.',
  'Use ONLY these sources for facts. Never invent figures, dates, names, certificates, past contracts or experience.',
  'When the documents do not say something, say so plainly and suggest asking the procuring entity.',
  'Write in clear, formal British English that a procurement committee expects. No markdown tables, no emojis.',
].join(' ');

/** Plain-text formatting rule for everything the assistant writes. */
const FORMAT = 'Format: plain text. Put each heading on its own line starting with "## ". Start bullet points with "- ". Separate paragraphs with a blank line. No bold or other markdown.';

const KINDS = {
  method_statement: {
    title: 'Method Statement',
    task: 'Write a method statement / work plan for delivering this contract: understanding of the requirement, approach and methodology, step-by-step delivery plan with a timeline that fits the required delivery period, quality control, health/safety/environment where relevant, risk management, staffing and reporting. Tailor it to the items and specifications of this tender.',
  },
  technical_proposal: {
    title: 'Technical Proposal',
    task: 'Write the technical proposal: a short introduction of the bidder, our understanding of the requirement, a description of what we offer for each item (using the offered specifications), how we meet the key requirements, delivery, warranty and after-sales arrangements, and why our offer gives value for money.',
  },
  company_profile: {
    title: 'Company Profile',
    task: 'Write a company profile for this tender: who we are (legal name, year established, registration), what we do, management/directors, relevant experience (only the experience given in the Bid Profile), capacity to deliver this contract and contact details. Emphasise what is most relevant to this tender.',
  },
  after_sales: {
    title: 'Warranty and After-Sales Service Plan',
    task: 'Write the warranty and after-sales service plan: warranty terms offered, how warranty claims are handled, service and maintenance, spare parts availability, response times, training of the user, and contacts. Use the warranty and delivery we offer in this bid.',
  },
  delivery_schedule: {
    title: 'Delivery and Implementation Schedule',
    task: 'Write a delivery and implementation schedule: each item or group of items, the activities (ordering, shipping/clearing where relevant, delivery, installation, inspection and handover) and the week each happens, fitting the required delivery period. Present the schedule as a list (no tables).',
  },
  clarification_letter: {
    title: 'Request for Clarification',
    task: 'Write the body of a formal letter to the procuring entity requesting clarification of this tender. List each point that is unclear, contradictory or missing in the document (deadline, specifications, quantities, required documents, delivery, evaluation), numbered, each with a specific question. Only include genuine issues you find in the document. Do not include the address block, date or signature — only the letter body starting from the opening sentence.',
  },
  custom: {
    title: 'Write-up',
    task: '',
  },
};

/** The tender document as a content block, cached for follow-up requests. */
function tenderBlock(bid) {
  if (!bid.source_file_url) return null;
  const file = path.join(UPLOADS_ROOT, 'tenders', path.basename(bid.source_file_url));
  let buf;
  try { buf = fs.readFileSync(file); } catch { return null; }
  if (/\.pdf$/i.test(file)) {
    return { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: buf.toString('base64') }, title: 'Tender document', cache_control: { type: 'ephemeral' } };
  }
  const text = docxToText(buf).slice(0, 300_000);
  if (text.trim().length < 50) return null;
  return { type: 'text', text: `TENDER DOCUMENT:\n<<<\n${text}\n>>>`, cache_control: { type: 'ephemeral' } };
}

/** What we know about the bid and the company, compact. */
function bidContext(bid, profile, company) {
  const d = bid.data || {};
  const f = buildFacts(d, profile, company || {});
  const t = d.tender || {};
  const totals = totalsOf(d);
  const p = profile || {};
  return {
    company: factsForAi(f),
    company_background: {
      year_established: p.year_established || '', ppda_number: p.ppda_number || '', vat_number: p.vat_number || '', website: p.website || '',
      experience: (p.experience || []).filter((e) => e && e.client).slice(0, 20),
    },
    tender: {
      kind: d.kind || bid.kind, title: t.title, procuring_entity: t.procuring_entity, reference: t.reference_number, deadline: t.deadline,
      submission_place: t.submission_place, validity_days: t.validity_days, delivery_period: t.delivery_period, delivery_place: t.delivery_place,
      payment_terms: t.payment_terms, warranty_required: t.warranty_required, bid_security: t.bid_security, performance_security: t.performance_security,
      clarification_contact: t.clarification_contact, summary: t.summary, warnings: t.warnings,
    },
    items: (d.items || []).slice(0, 80).map((it) => ({ item: it.item_no, description: it.description, qty: it.quantity, unit: it.unit, unit_price: it.unit_price, origin: it.origin || undefined })),
    total: { currency: f.currency, grand: totals.grand, taxes_separate: totals.separate },
    offered_specifications: (d.specs || []).slice(0, 150).map((s) => ({ item: s.item_no, section: s.section, required: String(s.requirement || '').slice(0, 300), offered: String(s.offered || '').slice(0, 300), compliance: s.compliance })),
    documents_required: (d.checklist || []).map((c) => `${c.label}${c.done ? ' (ready)' : ' (not ready yet)'}`),
    our_offer: { bid_date: f.dateText, validity_days: f.validityDays, warranty: f.warranty, delivery: f.delivery, payment_terms: f.paymentTerms },
  };
}

function baseContent(bid, profile, company) {
  const doc = tenderBlock(bid);
  const ctx = `THE BID SO FAR AND OUR COMPANY (JSON):\n${JSON.stringify(bidContext(bid, profile, company))}`;
  return { doc, ctx };
}

/**
 * Answer a question about the tender. `history`: earlier [{ q, a }] of this
 * conversation (the last few are sent). Returns the answer text.
 */
async function askTender(req, bid, profile, company, question, history = []) {
  const { doc, ctx } = baseContent(bid, profile, company);
  const past = history.slice(-6).map((h) => `Q: ${String(h.q || '').slice(0, 1000)}\nA: ${String(h.a || '').slice(0, 3000)}`).join('\n\n');
  const text = [
    ctx,
    doc ? '' : 'NOTE: the original tender document is not available; answer from the bid details only and say so when needed.',
    past ? `EARLIER IN THIS CONVERSATION:\n${past}` : '',
    `QUESTION FROM THE BID TEAM:\n${question}`,
    'Answer the question directly and briefly (usually under 200 words). Quote the clause, section or page of the tender when you can, e.g. "(ITB 18.1, Bid Data Sheet)".',
    'If the answer affects whether the bid could be rejected, say so clearly at the start.',
    FORMAT,
  ].filter(Boolean).join('\n\n');
  const content = doc ? [doc, { type: 'text', text }] : text;
  const { result } = await runAi({ req, feature: 'tender_ask', tier: 'smart', system: SYSTEM, content, maxTokens: 1500, companyId: bid.company_id, timeoutMs: 180_000 });
  return String(result || '').trim();
}

/**
 * Write a part of the bid. `examples`: earlier write-ups of the same kind
 * from the company's other bids (won bids first), reused for facts and style.
 * Returns { title, text }.
 */
async function writeForBid(req, bid, profile, company, { kind, instructions = '', examples = [] }) {
  const def = KINDS[kind] || KINDS.custom;
  if (kind === 'custom' && !String(instructions).trim()) throw new AiError('Describe what to write.', 400, 'bad_request');
  const { doc, ctx } = baseContent(bid, profile, company);
  const ex = examples.slice(0, 2).map((e, i) => `EXAMPLE ${i + 1} — from our earlier bid "${e.bid_title}"${e.won ? ' (we WON this bid)' : ''}:\n${String(e.text || '').slice(0, 12_000)}`).join('\n\n');
  const text = [
    ctx,
    doc ? '' : 'NOTE: the original tender document is not available; write from the bid details only.',
    ex ? `OUR EARLIER WRITING OF THE SAME KIND (reuse true facts about our company and the style where they fit this tender; do not copy details that belong to the other tender):\n${ex}` : '',
    `TASK: ${def.task || ''} ${instructions ? `\nInstructions from the bid team: ${String(instructions).slice(0, 2000)}` : ''}`.trim(),
    'Follow any format, headings or page limits the tender asks for this part. Where a fact we need is missing (for example a name or number not in the Bid Profile), write [to be completed] instead of inventing it.',
    'Do not repeat the document title at the top; start with the first heading or sentence.',
    FORMAT,
  ].filter(Boolean).join('\n\n');
  const content = doc ? [doc, { type: 'text', text }] : text;
  const { result } = await runAi({ req, feature: 'tender_write', tier: 'smart', system: SYSTEM, content, maxTokens: 6000, companyId: bid.company_id, timeoutMs: 240_000 });
  return { title: def.title, text: String(result || '').trim() };
}

module.exports = { askTender, writeForBid, bidContext, KINDS };
