import { api } from './api';

/* --------------------------------- Profile -------------------------------- */

export interface Director { name: string; address: string; nationality?: string }
export interface BeneficialOwner {
  name: string; nationality: string; residence: string; address: string;
  shares: boolean; votes: boolean; board: boolean;
}
export interface Experience { client: string; description: string; amount: string; year: string; contact: string }

/** The facts every bid asks for (one per company). */
export interface BidProfile {
  legal_name?: string;
  registration_number?: string;
  tpin?: string;
  vat_number?: string;
  ppda_number?: string;
  physical_address?: string;
  postal_address?: string;
  phone?: string;
  email?: string;
  website?: string;
  nationality?: string;
  year_established?: string;
  signatory_user_id?: number | null;
  /** Default signature from the saved signatures (wins over signatory_user_id). */
  signatory_signature_id?: number | null;
  /** The company's default look for bid documents. */
  design?: BidDesign;
  signatory_name?: string;
  signatory_title?: string;
  bank_name?: string;
  bank_account_name?: string;
  bank_account_number?: string;
  bank_branch?: string;
  bank_account_type?: string;
  swift_code?: string;
  /** Older free-text bank details (from company settings). */
  bank_details?: string;
  validity_days?: number;
  payment_terms?: string;
  warranty?: string;
  delivery?: string;
  directors?: Director[];
  beneficial_owners?: BeneficialOwner[];
  experience?: Experience[];
}

export const getBidProfile = async (companyId: number): Promise<{ saved: boolean; updated_at: string | null; profile: BidProfile }> =>
  (await api.get('/bids/profile', { params: { company_id: companyId } })).data;
export const saveBidProfile = async (companyId: number, profile: BidProfile) =>
  (await api.put('/bids/profile', { company_id: companyId, profile })).data;

/* ---------------------------------- Vault --------------------------------- */

export interface BidDocument {
  id: number;
  company_id: number;
  doc_type: string;
  title: string;
  file_url: string;
  file_name?: string | null;
  mime?: string | null;
  issued?: string | null;
  expires?: string | null;
  days_left?: number | null;
  notes?: string | null;
  uploaded_by_name?: string | null;
  created_at?: string;
}

export const getBidDocuments = async (companyId: number): Promise<BidDocument[]> =>
  (await api.get('/bids/documents', { params: { company_id: companyId } })).data;
export const uploadBidDocument = async (companyId: number, file: File, meta: { doc_type: string; title: string; issued_on?: string; expires_on?: string; notes?: string }) => {
  const fd = new FormData();
  fd.append('company_id', String(companyId));
  Object.entries(meta).forEach(([k, v]) => { if (v) fd.append(k, v); });
  fd.append('file', file);
  return (await api.post('/bids/documents', fd)).data as BidDocument;
};
export const updateBidDocument = async (id: number, meta: { doc_type: string; title: string; issued_on?: string | null; expires_on?: string | null; notes?: string | null }) =>
  (await api.put(`/bids/documents/${id}`, meta)).data as BidDocument;
export const deleteBidDocument = async (id: number) => { await api.delete(`/bids/documents/${id}`); };

/* ------------------------------ Document design ---------------------------- */

export interface BidDesign {
  /** 'company' = the font of the company's document design. */
  font?: string;
  /** Body text size in points. */
  size?: number;
  spacing?: 'compact' | 'normal' | 'relaxed';
  margins?: 'narrow' | 'normal' | 'wide';
  /** Headings and tables in the company colours, or black and white for printing. */
  colors?: 'company' | 'mono';
  /** Company letterhead on every page, on the first page of each document only, or none (pre-printed paper). */
  letterhead?: 'all' | 'first' | 'none';
  page_numbers?: boolean;
  stamp_size?: 'small' | 'medium' | 'large';
  signature_size?: 'small' | 'medium' | 'large';
}

export const BID_FONTS: { key: string; label: string; css: string }[] = [
  { key: 'company', label: 'Company design', css: '' },
  { key: 'arial', label: 'Arial', css: 'Arial, Helvetica, sans-serif' },
  { key: 'calibri', label: 'Calibri', css: "Calibri, Carlito, 'Segoe UI', Arial, sans-serif" },
  { key: 'segoe', label: 'Segoe UI', css: "'Segoe UI', Helvetica, Arial, sans-serif" },
  { key: 'verdana', label: 'Verdana', css: 'Verdana, Geneva, sans-serif' },
  { key: 'tahoma', label: 'Tahoma', css: 'Tahoma, Verdana, sans-serif' },
  { key: 'times', label: 'Times New Roman', css: "'Times New Roman', Times, serif" },
  { key: 'georgia', label: 'Georgia', css: "Georgia, 'Times New Roman', serif" },
  { key: 'cambria', label: 'Cambria', css: "Cambria, Caladea, Georgia, serif" },
  { key: 'garamond', label: 'Garamond', css: "Garamond, 'EB Garamond', Georgia, serif" },
];
export const BID_SIZES = [10, 10.5, 11, 12, 13, 14];
export const DEFAULT_DESIGN: Required<BidDesign> = {
  font: 'company', size: 11, spacing: 'normal', margins: 'normal', colors: 'company',
  letterhead: 'all', page_numbers: true, stamp_size: 'medium', signature_size: 'medium',
};
/** This bid's design: its own choices, else the company default (Bid Profile), else the standard. */
export const resolveDesign = (bid?: BidDesign | null, company?: BidDesign | null): Required<BidDesign> =>
  ({ ...DEFAULT_DESIGN, ...(company || {}), ...(bid || {}) });

/* ---------------------------- Saved signatures ---------------------------- */

export interface CompanySignature { id: number; company_id: number; name: string; title?: string | null; image_url: string }
export const getSignatures = async (companyId: number): Promise<CompanySignature[]> =>
  (await api.get('/bids/signatures', { params: { company_id: companyId } })).data;
export const addSignature = async (companyId: number, file: File, name: string, title: string): Promise<CompanySignature> => {
  const fd = new FormData();
  fd.append('company_id', String(companyId));
  fd.append('name', name);
  fd.append('title', title);
  fd.append('file', file);
  return (await api.post('/bids/signatures', fd)).data;
};
export const updateSignature = async (id: number, patch: { name?: string; title?: string }): Promise<CompanySignature> =>
  (await api.put(`/bids/signatures/${id}`, patch)).data;
export const deleteSignature = async (id: number) => { await api.delete(`/bids/signatures/${id}`); };

/* ------------------------------ Company stamp ----------------------------- */

export const uploadStamp = async (companyId: number, file: File): Promise<string> => {
  const fd = new FormData();
  fd.append('company_id', String(companyId));
  fd.append('file', file);
  return (await api.post('/bids/stamp', fd)).data.stamp_url;
};
export const removeStamp = async (companyId: number) => { await api.delete('/bids/stamp', { params: { company_id: companyId } }); };

/* ---------------------------------- Bids ---------------------------------- */

export type BidKind = 'tender' | 'rfq';
export type BidStatus = 'draft' | 'review' | 'approved' | 'submitted' | 'won' | 'lost' | 'cancelled';

export interface TenderInfo {
  title?: string;
  procuring_entity?: string;
  addressee?: string;
  reference_number?: string;
  procurement_method?: string;
  lots?: string[];
  deadline?: string;
  submission_place?: string;
  opening?: string;
  validity_days?: number;
  currency?: string;
  copies_required?: string;
  bid_security?: string;
  performance_security?: string;
  performance_security_percent?: number;
  delivery_period?: string;
  delivery_place?: string;
  payment_terms?: string;
  warranty_required?: string;
  price_basis?: string;
  clarification_contact?: string;
  summary?: string;
  warnings?: string[];
}

export interface BidItem { item_no: string; description: string; quantity: number; unit: string; lot?: string; unit_price: number | null; origin?: string }
export interface BidSpec { item_no: string; section: string; requirement: string; mandatory: boolean; offered: string; compliance: 'Comply' | 'Partly comply' | 'Does not comply' | string }
export interface ChecklistItem { label: string; doc_type: string; mandatory: boolean; done: boolean; document_id: number | null }
export interface Commission { name: string; address: string; reason: string; amount: string }

/** What the bidder decides for this bid (prefilled from the Bid Profile). */
export interface BidOptions {
  bid_date?: string;
  validity_days?: number;
  warranty?: string;
  delivery?: string;
  payment_terms?: string;
  addenda?: string;
  alternative_no?: string;
  discounts?: string;
  discount_method?: string;
  nationality?: string;
  commissions?: Commission[];
  prices_include?: string;
  /** 'inclusive' = prices include VAT and the PPDA levy; 'separate' = added as lines. */
  tax_mode?: 'inclusive' | 'separate';
  vat_rate?: number;
  levy_rate?: number;
  show_signature?: boolean;
  cover_subject?: string;
  cover_body?: string;
  /** Vault documents attached to the bid pack, in order. */
  attachments?: number[];
  /** Company stamp: on all pages, on the chosen documents only, or none. */
  stamp?: { mode: 'all' | 'some' | 'none'; sections?: string[] };
  /** Contents page after the cover page (default on). */
  contents?: boolean;
  /** Marking on the cover page, e.g. ORIGINAL or COPY. */
  copy_label?: string;
  /** Look of the documents: font, size, spacing, margins… (see BidDesign). */
  design?: BidDesign;
  /** Who signs: '' = the Bid Profile signatory, 'sig:<id>' = a saved signature, 'user:<id>' = a team member's own signature. */
  signer?: string;
}

export interface BidData {
  kind?: BidKind;
  tender?: TenderInfo;
  items?: BidItem[];
  specs?: BidSpec[];
  checklist?: ChecklistItem[];
  forms?: string[];
  options?: BidOptions;
  /** Award details recorded when the bid was won / not won. */
  result?: BidResult;
  /** Long written parts of the bid (method statement, technical proposal …). */
  writeups?: Writeup[];
  /** Questions asked about the tender, with the AI's answers. */
  qa?: TenderQA[];
}

export type WriteupKind = 'method_statement' | 'technical_proposal' | 'company_profile' | 'after_sales' | 'delivery_schedule' | 'clarification_letter' | 'custom';
export interface Writeup {
  id: string;
  kind: WriteupKind;
  title: string;
  text: string;
  /** Added to the bid pack PDF after the forms. */
  in_pack: boolean;
  updated_at?: string;
  by?: string;
}
export interface TenderQA { q: string; a: string; at: string; by?: string }

export const WRITEUP_KINDS: { kind: WriteupKind; title: string; hint: string; pack: boolean }[] = [
  { kind: 'technical_proposal', title: 'Technical Proposal', hint: 'What we offer for each item and how we meet the requirements.', pack: true },
  { kind: 'method_statement', title: 'Method Statement', hint: 'Approach, delivery plan, quality control and risks.', pack: true },
  { kind: 'company_profile', title: 'Company Profile', hint: 'Who we are and our relevant experience, from the Bid Profile.', pack: true },
  { kind: 'delivery_schedule', title: 'Delivery and Implementation Schedule', hint: 'Week-by-week plan that fits the delivery period.', pack: true },
  { kind: 'after_sales', title: 'Warranty and After-Sales Service Plan', hint: 'Warranty, service, spare parts and training.', pack: true },
  { kind: 'clarification_letter', title: 'Request for Clarification', hint: 'Questions to the buyer about unclear points — send before the deadline.', pack: false },
  { kind: 'custom', title: 'Something else', hint: 'Describe what you need written.', pack: true },
];

export interface PastWriteup { bid_id: number; bid_number: string; bid_title?: string | null; won: boolean; status: BidStatus; kind: WriteupKind; title: string; text: string; updated_at?: string | null }

export const askTender = async (id: number, question: string, history: { q: string; a: string }[]): Promise<string> =>
  (await api.post(`/bids/${id}/ask`, { question, history })).data.answer;
export const writeForBid = async (id: number, kind: WriteupKind, instructions: string): Promise<{ kind: WriteupKind; title: string; text: string; reused: string[] }> =>
  (await api.post(`/bids/${id}/write`, { kind, instructions })).data;
export const getPastWriteups = async (id: number, kind?: WriteupKind): Promise<PastWriteup[]> =>
  (await api.get(`/bids/${id}/past-writeups`, { params: kind ? { kind } : {} })).data;
export const downloadWriteupDocx = async (id: number, title: string, text: string, fileName: string) => {
  const res = await api.post(`/bids/${id}/writeup-docx`, { title, text }, { responseType: 'blob' });
  const url = URL.createObjectURL(res.data as Blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
};

export interface Bid {
  id: number;
  company_id: number;
  created_by?: number | null;
  created_by_name?: string | null;
  bid_number: string;
  kind: BidKind;
  status: BidStatus;
  title?: string | null;
  procuring_entity?: string | null;
  reference_number?: string | null;
  deadline?: string | null;
  minutes_left?: number | null;
  data: BidData;
  source_file_url?: string | null;
  source_file_name?: string | null;
  ai_status?: 'reading' | 'done' | 'failed' | 'unavailable' | null;
  ai_error?: string | null;
  approved_by_name?: string | null;
  /** The tender's own Word file, filled in (phase 2). */
  word_file_url?: string | null;
  word_file_name?: string | null;
  word_filled_at?: string | null;
  word_report?: WordFillReport | null;
  approved_at?: string | null;
  submitted_at?: string | null;
  created_at?: string;
  updated_at?: string;
  // list only
  total?: number;
  item_count?: number;
}

export interface WordFillReport {
  tables: string[];
  filled: { where: string; blank: string; value: string; by: 'rule' | 'profile' | 'ai' }[];
  left: { where: string; blank: string }[];
  signatures: number;
  removed?: number;
  /** Forms left for the bank / manufacturer to fill (e.g. "Bid security"). */
  othersForms?: string[];
  ai?: boolean;
  aiError?: string;
}

export const fillWord = async (id: number, highlight: boolean): Promise<Bid> =>
  (await api.post(`/bids/${id}/fill-word`, { highlight })).data;

export const getBids = async (companyId: number): Promise<Bid[]> => (await api.get('/bids', { params: { company_id: companyId } })).data;
export const getBid = async (id: number): Promise<Bid> => (await api.get(`/bids/${id}`)).data;
export const uploadTender = async (companyId: number, file: File): Promise<Bid> => {
  const fd = new FormData();
  fd.append('company_id', String(companyId));
  fd.append('file', file);
  return (await api.post('/bids/upload', fd)).data;
};
export const createBid = async (companyId: number, kind: BidKind, title: string): Promise<Bid> =>
  (await api.post('/bids', { company_id: companyId, kind, title })).data;
export const saveBid = async (id: number, data: BidData): Promise<Bid> => (await api.put(`/bids/${id}`, { data })).data;
export const readBidAgain = async (id: number): Promise<Bid> => (await api.post(`/bids/${id}/read`)).data;
export interface BidResult {
  awarded_amount?: number | null;
  contract_date?: string | null;
  winner?: string;
  winner_price?: number | null;
  reason?: string;
  notes?: string;
  recorded_by?: string;
  recorded_at?: string;
}
export const setBidStatus = async (id: number, status: BidStatus, extra: { note?: string; result?: BidResult } = {}): Promise<Bid> =>
  (await api.post(`/bids/${id}/status`, { status, ...extra })).data;

export interface BidEvent { id: number; kind: 'status' | 'comment'; status?: BidStatus | null; note?: string | null; created_at: string; user_id?: number | null; user_name?: string | null }
export const getBidEvents = async (id: number): Promise<BidEvent[]> => (await api.get(`/bids/${id}/events`)).data;
export const addBidComment = async (id: number, note: string) => (await api.post(`/bids/${id}/events`, { note })).data;

/** Link to the deadline as a calendar event (.ics) with reminders. */
export const bidCalendarUrl = (id: number) => `${(api.defaults.baseURL || '/api').replace(/\/$/, '')}/bids/${id}/calendar.ics`;

export interface SpecSuggestion { index: number; offered: string; compliance: 'Comply' | 'Partly comply' | 'Does not comply' | 'Not stated'; evidence: string }
export const suggestSpecsFromBrochure = async (id: number, file: File, product: string): Promise<SpecSuggestion[]> => {
  const fd = new FormData();
  fd.append('file', file);
  if (product) fd.append('product', product);
  return (await api.post(`/bids/${id}/specs-from-brochure`, fd)).data.suggestions;
};

export interface BidSummary {
  upcoming: { id: number; bid_number: string; kind: BidKind; status: BidStatus; title: string | null; procuring_entity: string | null; deadline: string; minutes_left: number }[];
  due_within_3_days: number;
  awaiting_review: number;
  documents_expired: number;
  documents_expiring: number;
}
export const getBidSummary = async (companyId: number): Promise<BidSummary> => (await api.get('/bids/summary', { params: { company_id: companyId } })).data;

export interface BidReports {
  totals: { bids: number; in_progress: number; submitted: number; won: number; lost: number; win_rate: number | null; value_bid: number; value_won: number; avg_gap_percent: number | null };
  by_entity: { entity: string; bids: number; submitted: number; won: number; lost: number; value_bid: number; value_won: number }[];
  by_month: { month: string; submitted: number; won: number; lost: number; value_won: number }[];
  lost_reasons: { reason: string; count: number }[];
  decided: { id: number; bid_number: string; title: string | null; procuring_entity: string | null; status: BidStatus; value: number; result: BidResult | null }[];
}
export const getBidReports = async (companyId: number, from?: string, to?: string): Promise<BidReports> =>
  (await api.get('/bids/reports', { params: { company_id: companyId, ...(from ? { from } : {}), ...(to ? { to } : {}) } })).data;
export const duplicateBid = async (id: number): Promise<Bid> => (await api.post(`/bids/${id}/duplicate`)).data;
export const deleteBid = async (id: number) => { await api.delete(`/bids/${id}`); };

/* --------------------------------- Labels --------------------------------- */

export const DOC_TYPE_LABELS: Record<string, string> = {
  tax_clearance: 'Tax Clearance Certificate',
  ppda_registration: 'PPDA Registration Certificate',
  business_registration: 'Business Registration Certificate',
  vat_registration: 'VAT Registration Certificate',
  withholding_tax: 'Withholding Tax Exemption Certificate',
  company_profile: 'Company Profile',
  power_of_attorney: 'Power of Attorney',
  audited_accounts: 'Audited Financial Statements',
  bank_letter: 'Bank Letter / Credit Line',
  manufacturer_authorisation: "Manufacturer's Authorisation",
  brochure: 'Brochure / Catalogue',
  joint_venture_agreement: 'Joint Venture Agreement',
  experience: 'Past Contracts / Orders',
  other: 'Other document',
};

export const FORM_LABELS: Record<string, string> = {
  cover_page: 'Cover page',
  cover_letter: 'Cover letter',
  bid_submission_sheet: 'Bid Submission Sheet',
  price_schedule: 'Price Schedule',
  bid_securing_declaration: 'Bid Securing Declaration',
  beneficial_ownership: 'Beneficial Ownership Disclosure',
  anti_corruption: 'Anti-Corruption Declaration',
  eshs_declaration: 'Environmental, Social, Health & Safety Declaration',
  eligible_countries: 'Eligible Countries Declaration',
  technical_compliance: 'Technical Specifications & Compliance Sheet',
  quotation: 'Quotation',
  experience: 'Past Experience & References',
  bank_details: 'Bank Details',
};
export const FORM_ORDER = Object.keys(FORM_LABELS);

export const STATUS_LABELS: Record<BidStatus, string> = {
  draft: 'Draft', review: 'Ready for review', approved: 'Approved', submitted: 'Submitted', won: 'Won', lost: 'Not won', cancelled: 'Cancelled',
};
export const STATUS_STYLE: Record<BidStatus, string> = {
  draft: 'bg-gray-100 text-gray-700', review: 'bg-amber-100 text-amber-800', approved: 'bg-blue-100 text-blue-700',
  submitted: 'bg-indigo-100 text-indigo-700', won: 'bg-emerald-100 text-emerald-700', lost: 'bg-red-100 text-red-700', cancelled: 'bg-gray-100 text-gray-500',
};

/** The bid form a checklist line refers to (e.g. "Completed Bid Submission Form"), if any. */
export const formForLabel = (label: string): string | null => {
  const l = label.toLowerCase();
  if (/submission (form|sheet)|bid form\b/.test(l)) return 'bid_submission_sheet';
  if (/securing declaration/.test(l)) return 'bid_securing_declaration';
  if (/beneficial owner/.test(l)) return 'beneficial_ownership';
  if (/price schedule|bill of quantities|priced/.test(l)) return 'price_schedule';
  if (/anti.?corruption/.test(l)) return 'anti_corruption';
  if (/environmental|eshs/.test(l)) return 'eshs_declaration';
  if (/eligib(le|ility) countr/.test(l)) return 'eligible_countries';
  if (/technical (spec|compliance)|compliance sheet/.test(l)) return 'technical_compliance';
  if (/cover(ing)? letter/.test(l)) return 'cover_letter';
  if (/past experience|similar contracts|references/.test(l)) return 'experience';
  if (/bank details/.test(l)) return 'bank_details';
  return null;
};

/** Totals — one source for every form, so the figures always agree. */
export const lineTotal = (it: BidItem) => Math.round((Number(it.quantity) || 0) * (Number(it.unit_price) || 0) * 100) / 100;
export const bidTotals = (d: BidData) => {
  const subtotal = (d.items || []).reduce((s, it) => s + lineTotal(it), 0);
  const o = d.options || {};
  if (o.tax_mode !== 'separate') return { subtotal, vat: 0, levy: 0, grand: subtotal, separate: false };
  const vat = Math.round(subtotal * (Number(o.vat_rate ?? 0.165) || 0) * 100) / 100;
  const levy = Math.round(subtotal * (Number(o.levy_rate ?? 0.01) || 0) * 100) / 100;
  return { subtotal, vat, levy, grand: subtotal + vat + levy, separate: true };
};
export const bidTotal = (d: BidData) => bidTotals(d).grand;
