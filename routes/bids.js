const express = require('express');
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const db = require('../config/database');
const { isAuthenticated, canManageBids, hasBidManage } = require('../middleware/auth');
const { moveToRecycleBin } = require('../utils/recycleBin');
const { requireCompanyAccess, companyInOrg, orgParamGuard } = require('../utils/tenancy');
const { getCompanyPrefix } = require('../utils/quotePrefix');
const { UPLOADS_ROOT } = require('../config/paths');
const { aiStatus, AiError } = require('../utils/ai');
const { readTender, fillBlanksWithAi, specsFromBrochure, DOC_TYPES } = require('../utils/tenderAi');
const { fillDocx } = require('../utils/docxFill');
const { buildFacts, factsForAi } = require('../utils/bidFacts');
const { docxToText } = require('../utils/docxText');
const { askTender, writeForBid, KINDS } = require('../utils/bidAssistant');
const { textToDocx } = require('../utils/docxWrite');

// Tenders & RFQs.
//   /api/bids/profile     the company's Bid Profile (facts every bid asks for)
//   /api/bids/documents   the company's document vault (certificates etc.)
//   /api/bids             bids: upload a tender → AI reads it → workspace
// Admins and bid managers (users.can_manage_bids) keep the profile and the
// vault, see every bid and approve; other staff see the bids they created.
// Uploaded files are never deleted automatically.

const router = express.Router();
router.use(isAuthenticated);
router.use(requireCompanyAccess);
router.param('id', orgParamGuard('SELECT 1 FROM bids t JOIN companies c ON t.company_id = c.id WHERE t.id = ? AND c.organization_id = ? LIMIT 1'));
router.param('docId', orgParamGuard('SELECT 1 FROM bid_documents t JOIN companies c ON t.company_id = c.id WHERE t.id = ? AND c.organization_id = ? LIMIT 1'));

class BidError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}
const sendError = (res, error, fallback) => {
  if (error instanceof BidError || error instanceof AiError) return res.status(error.status).json({ error: error.message });
  if (error && error.code === 'LIMIT_FILE_SIZE') return res.status(400).json({ error: 'The file is too large.' });
  if (error && error.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'That bid number is already used.' });
  console.error(fallback, error);
  return res.status(500).json({ error: fallback });
};

const parse = (s) => { try { const v = JSON.parse(s || '{}'); return v && typeof v === 'object' ? v : {}; } catch { return {}; } };
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const ymd = (v) => (v && /^\d{4}-\d{2}-\d{2}$/.test(String(v).slice(0, 10)) && !Number.isNaN(Date.parse(String(v).slice(0, 10))) ? String(v).slice(0, 10) : null);

async function assertCompany(req, companyId) {
  if (!companyId || !(await companyInOrg(companyId, req.user.organization_id))) throw new BidError('That company is not in your organization.', 403);
}

function uploader(folder, prefix, maxMb, allow) {
  const dir = path.join(UPLOADS_ROOT, folder);
  return multer({
    storage: multer.diskStorage({
      destination: (req, file, cb) => { if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true }); cb(null, dir); },
      filename: (req, file, cb) => {
        const ext = (path.extname(file.originalname || '') || '').toLowerCase().replace(/[^.a-z0-9]/g, '').slice(0, 8);
        cb(null, `${prefix}-${Date.now()}-${Math.round(Math.random() * 1e9)}${ext}`);
      },
    }),
    limits: { fileSize: maxMb * 1024 * 1024 },
    fileFilter: (req, file, cb) => (allow(file) ? cb(null, true) : cb(new BidError('This type of file is not supported here.'))),
  }).single('file');
}
const isPdfOrImage = (f) => f.mimetype === 'application/pdf' || /^image\/(jpeg|png|webp)$/.test(f.mimetype);
const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const isTenderFile = (f) => f.mimetype === 'application/pdf' || f.mimetype === DOCX || /\.docx$/i.test(f.originalname || '');
const vaultUpload = uploader('bid-docs', 'bid-doc', 15, isPdfOrImage);
const tenderUpload = uploader('tenders', 'tender', 25, isTenderFile);

const run = (mw, req, res) => new Promise((resolve, reject) => mw(req, res, (e) => (e ? reject(e) : resolve())));

/* ------------------------------- Bid Profile ------------------------------ */

// GET /api/bids/profile?company_id=X — with sensible defaults from the company.
router.get('/profile', async (req, res) => {
  try {
    await assertCompany(req, req.query.company_id);
    const [[co]] = await db.execute('SELECT name, address, tpin, bank_details FROM companies WHERE id = ?', [req.query.company_id]);
    const [[row]] = await db.execute('SELECT data, updated_at FROM bid_profiles WHERE company_id = ?', [req.query.company_id]);
    const saved = row ? parse(row.data) : null;
    res.json({
      saved: !!saved,
      updated_at: row ? row.updated_at : null,
      profile: saved || {
        legal_name: co.name, physical_address: co.address || '', tpin: co.tpin || '', nationality: 'Malawian',
        bank_details: co.bank_details || '', validity_days: 120, payment_terms: 'Within 30 days of receipt of invoice',
        warranty: '', delivery: '', directors: [], beneficial_owners: [], experience: [],
      },
    });
  } catch (error) {
    sendError(res, error, 'Could not load the bid profile');
  }
});

// PUT /api/bids/profile — { company_id, profile } (admins)
router.put('/profile', canManageBids, async (req, res) => {
  try {
    await assertCompany(req, req.body.company_id);
    const json = JSON.stringify(req.body.profile || {});
    if (json.length > 500_000) throw new BidError('The profile is too large.');
    await db.execute(
      `INSERT INTO bid_profiles (company_id, data, updated_by) VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE data = VALUES(data), updated_by = VALUES(updated_by)`,
      [req.body.company_id, json, req.user.id]
    );
    res.json({ saved: true, profile: req.body.profile || {} });
  } catch (error) {
    sendError(res, error, 'Could not save the bid profile');
  }
});

/* ----------------------------- Document vault ----------------------------- */

const DOC_SELECT = `SELECT d.*, DATE_FORMAT(d.issued_on, '%Y-%m-%d') AS issued, DATE_FORMAT(d.expires_on, '%Y-%m-%d') AS expires,
                           DATEDIFF(d.expires_on, CURRENT_DATE) AS days_left, u.name AS uploaded_by_name
                      FROM bid_documents d LEFT JOIN users u ON u.id = d.uploaded_by`;

// GET /api/bids/documents?company_id=X
router.get('/documents', async (req, res) => {
  try {
    await assertCompany(req, req.query.company_id);
    const [rows] = await db.execute(`${DOC_SELECT} WHERE d.company_id = ? ORDER BY d.doc_type, d.expires_on DESC, d.id DESC`, [req.query.company_id]);
    res.json(rows);
  } catch (error) {
    sendError(res, error, 'Could not load the documents');
  }
});

// POST /api/bids/documents — multipart: file + company_id, doc_type, title, issued_on, expires_on, notes (admins)
router.post('/documents', canManageBids, async (req, res) => {
  try {
    await run(vaultUpload, req, res);
    if (!req.file) throw new BidError('Choose a file (PDF or photo).');
    const b = req.body || {};
    await assertCompany(req, b.company_id);
    const type = DOC_TYPES.includes(b.doc_type) ? b.doc_type : 'other';
    const [r] = await db.execute(
      `INSERT INTO bid_documents (company_id, doc_type, title, file_url, file_name, mime, issued_on, expires_on, notes, uploaded_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [b.company_id, type, String(b.title || req.file.originalname || 'Document').slice(0, 255),
        `/uploads/bid-docs/${req.file.filename}`, String(req.file.originalname || '').slice(0, 255), req.file.mimetype,
        ymd(b.issued_on), ymd(b.expires_on), b.notes ? String(b.notes).slice(0, 2000) : null, req.user.id]
    );
    const [[doc]] = await db.execute(`${DOC_SELECT} WHERE d.id = ?`, [r.insertId]);
    res.status(201).json(doc);
  } catch (error) {
    sendError(res, error, 'Could not upload the document');
  }
});

// PUT /api/bids/documents/:docId — { title, doc_type, issued_on, expires_on, notes } (admins)
router.put('/documents/:docId', canManageBids, async (req, res) => {
  try {
    const b = req.body || {};
    await db.execute(
      'UPDATE bid_documents SET title = ?, doc_type = ?, issued_on = ?, expires_on = ?, notes = ? WHERE id = ?',
      [String(b.title || 'Document').slice(0, 255), DOC_TYPES.includes(b.doc_type) ? b.doc_type : 'other',
        ymd(b.issued_on), ymd(b.expires_on), b.notes ? String(b.notes).slice(0, 2000) : null, req.params.docId]
    );
    const [[doc]] = await db.execute(`${DOC_SELECT} WHERE d.id = ?`, [req.params.docId]);
    res.json(doc);
  } catch (error) {
    sendError(res, error, 'Could not save the document');
  }
});

// DELETE /api/bids/documents/:docId — to Recently Deleted (the file is kept).
router.delete('/documents/:docId', canManageBids, async (req, res) => {
  try {
    const r = await moveToRecycleBin('bid_document', req.params.docId, req);
    if (!r.affectedRows) return res.status(404).json({ error: 'Document not found' });
    res.json({ message: 'Document removed.' });
  } catch (error) {
    sendError(res, error, 'Could not remove the document');
  }
});

/* ------------------------------ Company stamp ----------------------------- */

const stampUpload = uploader('stamps', 'stamp', 5, (f) => /^image\/(png|jpeg|webp)$/.test(f.mimetype));

// POST /api/bids/stamp — multipart: file (PNG with a clear background is best) + company_id.
router.post('/stamp', canManageBids, async (req, res) => {
  try {
    await run(stampUpload, req, res);
    if (!req.file) throw new BidError('Choose a photo or scan of the stamp (PNG or JPEG).');
    await assertCompany(req, req.body && req.body.company_id);
    const url = `/uploads/stamps/${req.file.filename}`;
    await db.execute('UPDATE companies SET stamp_url = ? WHERE id = ?', [url, req.body.company_id]);
    res.json({ stamp_url: url });
  } catch (error) {
    sendError(res, error, 'Could not upload the stamp');
  }
});

// DELETE /api/bids/stamp?company_id=X — stop using the stamp (the file is kept).
router.delete('/stamp', canManageBids, async (req, res) => {
  try {
    await assertCompany(req, req.query.company_id);
    await db.execute('UPDATE companies SET stamp_url = NULL WHERE id = ?', [req.query.company_id]);
    res.json({ stamp_url: null });
  } catch (error) {
    sendError(res, error, 'Could not remove the stamp');
  }
});

/* ---------------------------- Saved signatures ---------------------------- */

const signatureUpload = uploader('signatures', 'company-sig', 5, (f) => /^image\/(png|jpeg|webp)$/.test(f.mimetype));
const SIG_SELECT = 'SELECT id, company_id, name, title, image_url, created_at FROM company_signatures';
const ownSignature = async (req, id) => {
  const [[s]] = await db.query(`${SIG_SELECT} WHERE id = ?`, [id]);
  if (!s) throw new BidError('Signature not found.', 404);
  await assertCompany(req, s.company_id);
  return s;
};

// GET /api/bids/signatures?company_id=X — everyone who works on the company's bids.
router.get('/signatures', async (req, res) => {
  try {
    await assertCompany(req, req.query.company_id);
    const [rows] = await db.query(`${SIG_SELECT} WHERE company_id = ? ORDER BY name, id`, [req.query.company_id]);
    res.json(rows);
  } catch (error) {
    sendError(res, error, 'Could not load the signatures');
  }
});

// POST /api/bids/signatures — multipart: file + company_id + name (+ title).
router.post('/signatures', canManageBids, async (req, res) => {
  try {
    await run(signatureUpload, req, res);
    if (!req.file) throw new BidError('Choose a photo or scan of the signature (PNG or JPEG).');
    const b = req.body || {};
    await assertCompany(req, b.company_id);
    const name = String(b.name || '').trim().slice(0, 255);
    if (!name) throw new BidError('Enter the name of the person who signs.');
    const [r] = await db.execute(
      'INSERT INTO company_signatures (company_id, name, title, image_url, created_by) VALUES (?, ?, ?, ?, ?)',
      [b.company_id, name, String(b.title || '').trim().slice(0, 255) || null, `/uploads/signatures/${req.file.filename}`, req.user.id],
    );
    res.status(201).json(await ownSignature(req, r.insertId));
  } catch (error) {
    if (req.file && req.file.path) fs.unlink(req.file.path, () => {}); // don't keep a rejected upload
    sendError(res, error, 'Could not save the signature');
  }
});

// PUT /api/bids/signatures/:id — rename / change the title.
router.put('/signatures/:sigId', canManageBids, async (req, res) => {
  try {
    const s = await ownSignature(req, req.params.sigId);
    const b = req.body || {};
    const name = b.name !== undefined ? String(b.name).trim().slice(0, 255) : s.name;
    if (!name) throw new BidError('Enter the name of the person who signs.');
    const title = b.title !== undefined ? (String(b.title).trim().slice(0, 255) || null) : s.title;
    await db.execute('UPDATE company_signatures SET name = ?, title = ? WHERE id = ?', [name, title, s.id]);
    res.json(await ownSignature(req, s.id));
  } catch (error) {
    sendError(res, error, 'Could not update the signature');
  }
});

// DELETE /api/bids/signatures/:id — to the Recycle Bin (bids that used it fall back to the default signatory).
router.delete('/signatures/:sigId', canManageBids, async (req, res) => {
  try {
    const s = await ownSignature(req, req.params.sigId);
    await moveToRecycleBin('company_signature', s.id, req);
    res.json({ message: 'Signature removed.' });
  } catch (error) {
    sendError(res, error, 'Could not remove the signature');
  }
});

/* ---------------------------------- Bids ---------------------------------- */

const BID_SELECT = `
  SELECT b.*, DATE_FORMAT(b.deadline_at, '%Y-%m-%d %H:%i') AS deadline, u.name AS created_by_name, a.name AS approved_by_name,
         TIMESTAMPDIFF(MINUTE, NOW(), b.deadline_at) AS minutes_left
    FROM bids b LEFT JOIN users u ON u.id = b.created_by LEFT JOIN users a ON a.id = b.approved_by`;

const shape = (row) => {
  if (!row) return null;
  let report = null;
  try { report = row.word_report ? JSON.parse(row.word_report) : null; } catch { report = null; }
  return { ...row, data: parse(row.data), word_report: report };
};

/** Width / height ratio of a PNG or JPEG (for placing the signature). */
function imageRatio(buf) {
  try {
    if (buf.readUInt32BE(0) === 0x89504e47) return buf.readUInt32BE(16) / buf.readUInt32BE(20);
    let i = 2;
    while (i < buf.length) {
      if (buf[i] !== 0xff) { i++; continue; }
      const marker = buf[i + 1];
      const len = buf.readUInt16BE(i + 2);
      if (marker >= 0xc0 && marker <= 0xc3) return buf.readUInt16BE(i + 7) / buf.readUInt16BE(i + 5);
      i += 2 + len;
    }
  } catch { /* fall through */ }
  return 3;
}
async function loadBid(id) {
  // A read that never finished (e.g. the server restarted) is marked failed after 10 minutes.
  await db.execute(
    "UPDATE bids SET ai_status = 'failed', ai_error = 'Reading did not finish. Please try again.' WHERE id = ? AND ai_status = 'reading' AND updated_at < NOW() - INTERVAL 10 MINUTE",
    [id]
  );
  const [[row]] = await db.execute(`${BID_SELECT} WHERE b.id = ?`, [id]);
  return shape(row);
}
async function accessibleBid(req, id) {
  const bid = await loadBid(id);
  if (!bid) throw new BidError('Bid not found', 404);
  if (!hasBidManage(req.user) && bid.created_by !== req.user.id) throw new BidError('You do not have access to this bid', 403);
  return bid;
}

async function nextBidNumber(companyId) {
  const [[co]] = await db.execute('SELECT name FROM companies WHERE id = ?', [companyId]);
  const prefix = `${getCompanyPrefix(co ? co.name : '')}-BID`;
  const [[r]] = await db.execute(
    `SELECT MAX(CAST(SUBSTRING_INDEX(bid_number, '-', -1) AS UNSIGNED)) AS n FROM bids WHERE company_id = ? AND bid_number LIKE ?`,
    [companyId, `${prefix}-%`]
  );
  return `${prefix}-${String((Number(r.n) || 0) + 1).padStart(4, '0')}`;
}

/** "2026-08-25 14:00" / "2026-08-25" → MySQL DATETIME, or null. */
const toDeadline = (s) => {
  const m = String(s || '').match(/^(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}):(\d{2}))?/);
  if (!m || Number.isNaN(Date.parse(m[1]))) return null;
  return `${m[1]} ${m[2] || '23'}:${m[3] || '59'}:00`;
};

const DEFAULT_FORMS = {
  tender: ['cover_letter', 'bid_submission_sheet', 'price_schedule', 'bid_securing_declaration', 'beneficial_ownership', 'anti_corruption', 'eshs_declaration', 'eligible_countries', 'technical_compliance'],
  rfq: ['cover_letter', 'quotation'],
};

/** Turn what the AI read into the bid's working data (keeping anything the user already entered). */
function applyTender(data, t) {
  const kind = t.kind === 'rfq' ? 'rfq' : 'tender';
  const keptPrices = data._prices || {}; // prices typed before "read again"
  const items = (t.items || []).map((it, i) => ({
    item_no: String(it.item_no || i + 1), description: String(it.description || ''), quantity: Number(it.quantity) || 1,
    unit: String(it.unit || 'Each'), lot: String(it.lot || ''), unit_price: keptPrices[String(it.description || '')] ?? null, origin: '',
  }));
  const specs = (t.specs || []).map((s, i) => ({
    item_no: String(s.item_no || i + 1), section: String(s.section || ''), requirement: String(s.requirement || ''),
    mandatory: s.mandatory !== false, offered: String(s.requirement || ''), compliance: 'Comply',
  }));
  const checklist = (t.mandatory_documents || []).map((d) => ({
    label: String(d.label || ''), doc_type: d.doc_type || 'other', mandatory: d.mandatory !== false, done: false, document_id: null,
  }));
  const forms = (t.forms_required || []).length ? t.forms_required : DEFAULT_FORMS[kind];
  const { _prices, ...rest } = data;
  return {
    ...rest,
    kind,
    tender: {
      title: t.title || '', procuring_entity: t.procuring_entity || '', addressee: t.addressee || '',
      reference_number: t.reference_number || '', procurement_method: t.procurement_method || '', lots: t.lots || [],
      deadline: t.deadline || '', submission_place: t.submission_place || '', opening: t.opening || '',
      validity_days: Number(t.validity_days) || 0, currency: t.currency || 'Malawi Kwacha', copies_required: t.copies_required || '',
      bid_security: t.bid_security || '', performance_security: t.performance_security || '',
      performance_security_percent: Number(t.performance_security_percent) || 0, delivery_period: t.delivery_period || '',
      delivery_place: t.delivery_place || '', payment_terms: t.payment_terms || '', warranty_required: t.warranty_required || '',
      price_basis: t.price_basis || '', clarification_contact: t.clarification_contact || '',
      summary: t.summary || '', warnings: t.warnings || [],
    },
    items: (data.items && data.items.length) ? data.items : items,
    specs: (data.specs && data.specs.length) ? data.specs : specs,
    checklist: (data.checklist && data.checklist.length) ? data.checklist : checklist,
    forms: (data.forms && data.forms.length) ? data.forms : forms,
  };
}

/** Read the uploaded tender with AI in the background and store the result. */
async function readInBackground(req, bidId) {
  try {
    const bid = await loadBid(bidId);
    const file = path.join(UPLOADS_ROOT, 'tenders', path.basename(bid.source_file_url || ''));
    const buf = fs.readFileSync(file);
    const isPdf = /\.pdf$/i.test(file);
    const [[co]] = await db.execute('SELECT name FROM companies WHERE id = ?', [bid.company_id]);
    const t = await readTender(req, isPdf ? { pdf: buf } : { text: docxToText(buf) }, { companyId: bid.company_id, companyName: co.name, today: today() });
    const data = applyTender(bid.data, t || {});
    await db.execute(
      `UPDATE bids SET data = ?, kind = ?, title = ?, procuring_entity = ?, reference_number = ?, deadline_at = ?,
              ai_status = 'done', ai_error = NULL WHERE id = ?`,
      [JSON.stringify(data), data.kind, (data.tender.title || bid.title || '').slice(0, 500), (data.tender.procuring_entity || '').slice(0, 255),
        (data.tender.reference_number || '').slice(0, 150), toDeadline(data.tender.deadline), bidId]
    );
  } catch (e) {
    console.error('Tender reading failed:', e.message);
    await db.execute("UPDATE bids SET ai_status = 'failed', ai_error = ? WHERE id = ?",
      [String(e instanceof AiError || e instanceof BidError ? e.message : 'Could not read the document.').slice(0, 255), bidId]).catch(() => {});
  }
}

// GET /api/bids?company_id=X
router.get('/', async (req, res) => {
  try {
    await assertCompany(req, req.query.company_id);
    const where = ['b.company_id = ?'];
    const args = [req.query.company_id];
    if (!hasBidManage(req.user)) { where.push('b.created_by = ?'); args.push(req.user.id); }
    const [rows] = await db.execute(`${BID_SELECT} WHERE ${where.join(' AND ')} ORDER BY (b.deadline_at IS NULL), b.deadline_at DESC, b.id DESC`, args);
    res.json(rows.map((r) => {
      const d = parse(r.data);
      const sub = (d.items || []).reduce((s, it) => s + Math.round((Number(it.quantity) || 0) * (Number(it.unit_price) || 0) * 100) / 100, 0);
      const o = d.options || {};
      // Same rule as the forms: VAT and the levy are added only when shown separately.
      const total = o.tax_mode === 'separate'
        ? sub + Math.round(sub * (Number(o.vat_rate ?? 0.165) || 0) * 100) / 100 + Math.round(sub * (Number(o.levy_rate ?? 0.01) || 0) * 100) / 100
        : sub;
      return { ...r, data: undefined, total, item_count: (d.items || []).length };
    }));
  } catch (error) {
    sendError(res, error, 'Could not load bids');
  }
});

const ACTIVE = ['draft', 'review', 'approved'];

// GET /api/bids/summary?company_id=X — deadlines coming up and documents
// running out (Dashboard card and the menu badge).
router.get('/summary', async (req, res) => {
  try {
    await assertCompany(req, req.query.company_id);
    const own = !hasBidManage(req.user) ? ' AND b.created_by = ?' : '';
    const args = !hasBidManage(req.user) ? [req.query.company_id, req.user.id] : [req.query.company_id];
    const [upcoming] = await db.execute(
      `SELECT b.id, b.bid_number, b.kind, b.status, b.title, b.procuring_entity, DATE_FORMAT(b.deadline_at, '%Y-%m-%d %H:%i') AS deadline,
              TIMESTAMPDIFF(MINUTE, NOW(), b.deadline_at) AS minutes_left
         FROM bids b
        WHERE b.company_id = ?${own} AND b.status IN ('draft', 'review', 'approved')
          AND b.deadline_at IS NOT NULL AND b.deadline_at >= NOW() AND b.deadline_at < NOW() + INTERVAL 14 DAY
        ORDER BY b.deadline_at LIMIT 8`,
      args
    );
    const [[docs]] = await db.execute(
      'SELECT SUM(expires_on < CURRENT_DATE) AS expired, SUM(expires_on >= CURRENT_DATE AND expires_on < CURRENT_DATE + INTERVAL 30 DAY) AS expiring FROM bid_documents WHERE company_id = ?',
      [req.query.company_id]
    );
    const [[review]] = await db.execute(
      `SELECT COUNT(*) AS n FROM bids b WHERE b.company_id = ?${own} AND b.status = 'review'`, args
    );
    res.json({
      upcoming,
      due_within_3_days: upcoming.filter((b) => Number(b.minutes_left) < 3 * 1440).length,
      awaiting_review: Number(review.n) || 0,
      documents_expired: Number(docs.expired) || 0,
      documents_expiring: Number(docs.expiring) || 0,
    });
  } catch (error) {
    sendError(res, error, 'Could not load the tender summary');
  }
});

// GET /api/bids/reports?company_id=X&from=YYYY-MM-DD&to=YYYY-MM-DD — results and win rate.
router.get('/reports', async (req, res) => {
  try {
    await assertCompany(req, req.query.company_id);
    const where = ['b.company_id = ?'];
    const args = [req.query.company_id];
    if (!hasBidManage(req.user)) { where.push('b.created_by = ?'); args.push(req.user.id); }
    if (ymd(req.query.from)) { where.push('COALESCE(b.deadline_at, b.created_at) >= ?'); args.push(ymd(req.query.from)); }
    if (ymd(req.query.to)) { where.push('COALESCE(b.deadline_at, b.created_at) < ? + INTERVAL 1 DAY'); args.push(ymd(req.query.to)); }
    const [rows] = await db.execute(
      `SELECT b.id, b.bid_number, b.kind, b.status, b.title, b.procuring_entity, b.data,
              DATE_FORMAT(COALESCE(b.deadline_at, b.created_at), '%Y-%m') AS month
         FROM bids b WHERE ${where.join(' AND ')}`,
      args
    );
    const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
    const list = rows.map((r) => {
      const d = parse(r.data);
      const o = d.options || {};
      const sub = (d.items || []).reduce((s, it) => s + r2((Number(it.quantity) || 0) * (Number(it.unit_price) || 0)), 0);
      const value = o.tax_mode === 'separate' ? sub + r2(sub * (Number(o.vat_rate ?? 0.165) || 0)) + r2(sub * (Number(o.levy_rate ?? 0.01) || 0)) : sub;
      return { ...r, data: undefined, value, result: d.result || null };
    });
    const decided = list.filter((b) => b.status === 'won' || b.status === 'lost');
    const won = list.filter((b) => b.status === 'won');
    const sum = (a, f) => a.reduce((s, x) => s + (Number(f(x)) || 0), 0);
    const byEntity = new Map();
    for (const b of list) {
      const k = (b.procuring_entity || 'Unknown').trim();
      const e = byEntity.get(k) || { entity: k, bids: 0, submitted: 0, won: 0, lost: 0, value_bid: 0, value_won: 0 };
      e.bids += 1;
      if (['submitted', 'won', 'lost'].includes(b.status)) { e.submitted += 1; e.value_bid += b.value; }
      if (b.status === 'won') { e.won += 1; e.value_won += Number(b.result && b.result.awarded_amount) || b.value; }
      if (b.status === 'lost') e.lost += 1;
      byEntity.set(k, e);
    }
    const byMonth = new Map();
    for (const b of list) {
      const m = byMonth.get(b.month) || { month: b.month, submitted: 0, won: 0, lost: 0, value_won: 0 };
      if (['submitted', 'won', 'lost'].includes(b.status)) m.submitted += 1;
      if (b.status === 'won') { m.won += 1; m.value_won += Number(b.result && b.result.awarded_amount) || b.value; }
      if (b.status === 'lost') m.lost += 1;
      byMonth.set(b.month, m);
    }
    // How far above the winning price our lost bids were (when the winner's price was recorded).
    const gaps = list.filter((b) => b.status === 'lost' && b.result && Number(b.result.winner_price) > 0 && b.value > 0)
      .map((b) => ((b.value - Number(b.result.winner_price)) / Number(b.result.winner_price)) * 100);
    const lostReasons = new Map();
    for (const b of list.filter((x) => x.status === 'lost' && x.result && x.result.reason)) {
      lostReasons.set(b.result.reason, (lostReasons.get(b.result.reason) || 0) + 1);
    }
    res.json({
      totals: {
        bids: list.length,
        in_progress: list.filter((b) => ACTIVE.includes(b.status)).length,
        submitted: list.filter((b) => ['submitted', 'won', 'lost'].includes(b.status)).length,
        won: won.length,
        lost: decided.length - won.length,
        win_rate: decided.length ? Math.round((won.length / decided.length) * 100) : null,
        value_bid: sum(list.filter((b) => ['submitted', 'won', 'lost'].includes(b.status)), (b) => b.value),
        value_won: sum(won, (b) => (b.result && b.result.awarded_amount) || b.value),
        avg_gap_percent: gaps.length ? Math.round((gaps.reduce((a, g) => a + g, 0) / gaps.length) * 10) / 10 : null,
      },
      by_entity: Array.from(byEntity.values()).sort((a, b) => b.bids - a.bids).slice(0, 15),
      by_month: Array.from(byMonth.values()).sort((a, b) => a.month.localeCompare(b.month)).slice(-12),
      lost_reasons: Array.from(lostReasons, ([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count),
      decided: decided.map((b) => ({ id: b.id, bid_number: b.bid_number, title: b.title, procuring_entity: b.procuring_entity, status: b.status, value: b.value, result: b.result }))
        .slice(0, 50),
    });
  } catch (error) {
    sendError(res, error, 'Could not load the tender reports');
  }
});

// GET /api/bids/:id
router.get('/:id', async (req, res) => {
  try {
    res.json(await accessibleBid(req, req.params.id));
  } catch (error) {
    sendError(res, error, 'Could not load the bid');
  }
});

// POST /api/bids/upload — multipart: file (Word .docx or PDF) + company_id → new bid, read by AI.
router.post('/upload', async (req, res) => {
  try {
    await run(tenderUpload, req, res);
    if (!req.file) throw new BidError('Choose the tender document (Word .docx or PDF).');
    const companyId = req.body && req.body.company_id;
    await assertCompany(req, companyId);
    const ai = await aiStatus(req.user);
    const name = String(req.file.originalname || 'Tender').slice(0, 255);
    const [r] = await db.execute(
      `INSERT INTO bids (company_id, created_by, bid_number, kind, status, title, data, source_file_url, source_file_name, ai_status)
       VALUES (?, ?, ?, 'tender', 'draft', ?, ?, ?, ?, ?)`,
      [companyId, req.user.id, await nextBidNumber(companyId), name.replace(/\.(docx|pdf)$/i, '').slice(0, 500),
        JSON.stringify({ forms: [], items: [], specs: [], checklist: [] }),
        `/uploads/tenders/${req.file.filename}`, name, ai.available ? 'reading' : 'unavailable']
    );
    if (ai.available) readInBackground(req, r.insertId); // not awaited: the page polls
    res.status(201).json(await loadBid(r.insertId));
  } catch (error) {
    sendError(res, error, 'Could not upload the tender');
  }
});

// POST /api/bids — { company_id, kind, title } (typed in, no document)
router.post('/', async (req, res) => {
  try {
    const b = req.body || {};
    await assertCompany(req, b.company_id);
    const kind = b.kind === 'rfq' ? 'rfq' : 'tender';
    const data = { kind, tender: { title: b.title || '', procuring_entity: b.procuring_entity || '', validity_days: 0, currency: 'Malawi Kwacha', warnings: [] }, items: [], specs: [], checklist: [], forms: DEFAULT_FORMS[kind] };
    const [r] = await db.execute(
      `INSERT INTO bids (company_id, created_by, bid_number, kind, status, title, procuring_entity, data) VALUES (?, ?, ?, ?, 'draft', ?, ?, ?)`,
      [b.company_id, req.user.id, await nextBidNumber(b.company_id), kind, String(b.title || 'New bid').slice(0, 500), String(b.procuring_entity || '').slice(0, 255), JSON.stringify(data)]
    );
    res.status(201).json(await loadBid(r.insertId));
  } catch (error) {
    sendError(res, error, 'Could not create the bid');
  }
});

// POST /api/bids/:id/read — read the uploaded document again with AI.
router.post('/:id/read', async (req, res) => {
  try {
    const bid = await accessibleBid(req, req.params.id);
    if (!bid.source_file_url) throw new BidError('This bid has no uploaded document.');
    const ai = await aiStatus(req.user);
    if (!ai.available) throw new BidError('AI is not available right now.', 503);
    if (bid.ai_status === 'reading') throw new BidError('The document is already being read.');
    // Start fresh from the document (the user's prices are kept by item description).
    const prices = new Map((bid.data.items || []).map((it) => [it.description, it.unit_price]));
    await db.execute("UPDATE bids SET ai_status = 'reading', ai_error = NULL, data = ? WHERE id = ?",
      [JSON.stringify({ ...bid.data, items: [], specs: [], checklist: [], forms: [], _prices: Object.fromEntries(prices) }), bid.id]);
    readInBackground(req, bid.id);
    res.json(await loadBid(bid.id));
  } catch (error) {
    sendError(res, error, 'Could not start reading');
  }
});

// PUT /api/bids/:id — { data, title?, kind? } (the workspace saves here)
router.put('/:id', async (req, res) => {
  try {
    const bid = await accessibleBid(req, req.params.id);
    if (bid.ai_status === 'reading') throw new BidError('Please wait until the document has been read.');
    const data = req.body && req.body.data ? { ...req.body.data } : { ...bid.data };
    // The award result is only set by the status route — keep the stored one.
    if (bid.data && bid.data.result) data.result = bid.data.result; else delete data.result;
    const json = JSON.stringify(data);
    if (json.length > 3_000_000) throw new BidError('This bid is too large to save.');
    const t = data.tender || {};
    await db.execute(
      `UPDATE bids SET data = ?, kind = ?, title = ?, procuring_entity = ?, reference_number = ?, deadline_at = ? WHERE id = ?`,
      [json, data.kind === 'rfq' ? 'rfq' : 'tender', String(t.title || bid.title || '').slice(0, 500),
        String(t.procuring_entity || '').slice(0, 255), String(t.reference_number || '').slice(0, 150), toDeadline(t.deadline), bid.id]
    );
    res.json(await loadBid(bid.id));
  } catch (error) {
    sendError(res, error, 'Could not save the bid');
  }
});

// POST /api/bids/:id/fill-word — { highlight } fill the tender's own Word file.
router.post('/:id/fill-word', async (req, res) => {
  try {
    const bid = await accessibleBid(req, req.params.id);
    if (!bid.source_file_url || !/\.docx$/i.test(bid.source_file_url)) {
      throw new BidError('Only a Word (.docx) tender can be filled in. For a PDF tender, use the bid pack.');
    }
    const [[co]] = await db.execute('SELECT * FROM companies WHERE id = ?', [bid.company_id]);
    const [[pr]] = await db.execute('SELECT data FROM bid_profiles WHERE company_id = ?', [bid.company_id]);
    const profile = pr ? parse(pr.data) : {};
    const facts = buildFacts(bid.data || {}, profile, co);

    // The signatory's saved signature (unless the bid says not to print it).
    let signature = null;
    if ((bid.data.options || {}).show_signature !== false && profile.signatory_user_id) {
      const [[u]] = await db.execute('SELECT signature_url FROM users WHERE id = ? AND organization_id = ?', [profile.signatory_user_id, req.user.organization_id]);
      if (u && u.signature_url) {
        try {
          const data = fs.readFileSync(path.join(UPLOADS_ROOT, 'signatures', path.basename(u.signature_url)));
          const ext = data.readUInt32BE(0) === 0x89504e47 ? 'png' : 'jpeg';
          signature = { data, ext, ratio: imageRatio(data) };
        } catch { signature = null; }
      }
    }

    const ai = await aiStatus(req.user);
    const original = fs.readFileSync(path.join(UPLOADS_ROOT, 'tenders', path.basename(bid.source_file_url)));
    const { buffer, report } = await fillDocx(original, facts, {
      highlight: !!(req.body && req.body.highlight),
      signature,
      resolve: ai.available ? (blanks) => fillBlanksWithAi(req, blanks, factsForAi(facts), bid.company_id) : null,
    });
    report.ai = ai.available;
    const dir = path.join(UPLOADS_ROOT, 'tenders');
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const stored = `filled-${bid.id}-${Date.now()}.docx`;
    fs.writeFileSync(path.join(dir, stored), buffer);
    const niceName = `${[bid.bid_number, (bid.data.tender || {}).reference_number].filter(Boolean).join('_').replace(/[^A-Za-z0-9_-]+/g, '_')}_filled.docx`;
    await db.execute(
      'UPDATE bids SET word_file_url = ?, word_file_name = ?, word_report = ?, word_filled_at = NOW() WHERE id = ?',
      [`/uploads/tenders/${stored}`, niceName, JSON.stringify(report).slice(0, 2_000_000), bid.id]
    );
    res.json(await loadBid(bid.id));
  } catch (error) {
    sendError(res, error, 'Could not fill the Word document');
  }
});

// GET /api/bids/:id/events — the bid's timeline (status changes and comments).
router.get('/:id/events', async (req, res) => {
  try {
    const bid = await accessibleBid(req, req.params.id);
    const [rows] = await db.execute(
      `SELECT e.id, e.kind, e.status, e.note, e.created_at, e.user_id, u.name AS user_name
         FROM bid_events e LEFT JOIN users u ON u.id = e.user_id WHERE e.bid_id = ? ORDER BY e.id DESC LIMIT 200`,
      [bid.id]
    );
    res.json(rows);
  } catch (error) {
    sendError(res, error, 'Could not load the activity');
  }
});

// POST /api/bids/:id/events — { note } add a comment.
router.post('/:id/events', async (req, res) => {
  try {
    const bid = await accessibleBid(req, req.params.id);
    const note = String((req.body && req.body.note) || '').trim();
    if (!note) throw new BidError('Write a comment first.');
    await db.execute('INSERT INTO bid_events (bid_id, user_id, kind, note) VALUES (?, ?, ?, ?)', [bid.id, req.user.id, 'comment', note.slice(0, 2000)]);
    res.status(201).json({ ok: true });
  } catch (error) {
    sendError(res, error, 'Could not add the comment');
  }
});

// GET /api/bids/:id/calendar.ics — the deadline as a calendar event with reminders.
router.get('/:id/calendar.ics', async (req, res) => {
  try {
    const bid = await accessibleBid(req, req.params.id);
    const [[row]] = await db.execute("SELECT DATE_FORMAT(deadline_at, '%Y%m%dT%H%i00') AS dl FROM bids WHERE id = ?", [bid.id]);
    if (!row || !row.dl) throw new BidError('This bid has no deadline yet.');
    const t = (bid.data && bid.data.tender) || {};
    const icsText = (s) => String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
    const fold = (line) => line.match(/.{1,73}/g).join('\r\n ');
    const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
    // Malawi time (CAT, UTC+2) — the deadline is stored as local wall-clock time.
    const lines = [
      'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//QuoteFlow//Tenders//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
      'BEGIN:VTIMEZONE', 'TZID:Africa/Blantyre', 'BEGIN:STANDARD', 'DTSTART:19700101T000000', 'TZOFFSETFROM:+0200', 'TZOFFSETTO:+0200', 'TZNAME:CAT', 'END:STANDARD', 'END:VTIMEZONE',
      'BEGIN:VEVENT',
      `UID:bid-${bid.id}@quoteflow`,
      `DTSTAMP:${stamp}`,
      `DTSTART;TZID=Africa/Blantyre:${row.dl}`,
      `DTEND;TZID=Africa/Blantyre:${row.dl}`,
      fold(`SUMMARY:${icsText(`Bid deadline: ${t.title || bid.title || bid.bid_number}`)}`),
      fold(`DESCRIPTION:${icsText([`${bid.bid_number}${t.reference_number ? ` · ${t.reference_number}` : ''}`, t.procuring_entity, t.submission_place ? `Submit at: ${t.submission_place}` : '', t.copies_required ? `Copies: ${t.copies_required}` : ''].filter(Boolean).join('\n'))}`),
      ...(t.submission_place ? [fold(`LOCATION:${icsText(t.submission_place)}`)] : []),
      'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Bid deadline in 3 days', 'TRIGGER:-P3D', 'END:VALARM',
      'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Bid deadline tomorrow', 'TRIGGER:-P1D', 'END:VALARM',
      'END:VEVENT', 'END:VCALENDAR',
    ];
    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${bid.bid_number}-deadline.ics"`);
    res.send(lines.join('\r\n'));
  } catch (error) {
    sendError(res, error, 'Could not make the calendar event');
  }
});

// POST /api/bids/:id/specs-from-brochure — multipart "file" (PDF or photo of a
// brochure / spec sheet): AI suggests the offered specification and compliance
// for each requirement. Nothing is saved — the page shows the suggestions.
const brochureUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024 },
  fileFilter: (req, file, cb) => (file.mimetype === 'application/pdf' || /^image\/(jpeg|png|webp)$/.test(file.mimetype) ? cb(null, true) : cb(new BidError('Upload the brochure as a PDF or a photo.'))),
}).single('file');
router.post('/:id/specs-from-brochure', async (req, res) => {
  try {
    await run(brochureUpload, req, res);
    const bid = await accessibleBid(req, req.params.id);
    if (!req.file) throw new BidError('Choose the brochure or spec sheet.');
    const specs = (bid.data && bid.data.specs) || [];
    if (!specs.length) throw new BidError('This bid has no technical specifications to compare with.');
    const ai = await aiStatus(req.user);
    if (!ai.available) throw new BidError('AI is not available right now.', 503);
    const product = String((req.body && req.body.product) || '').slice(0, 200);
    const suggestions = await specsFromBrochure(req, req.file, specs, { companyId: bid.company_id, product });
    res.json({ suggestions });
  } catch (error) {
    sendError(res, error, 'Could not read the brochure');
  }
});

/* ----------------------------- Bid assistant ------------------------------ */

async function assistantInputs(req, bid) {
  const ai = await aiStatus(req.user);
  if (!ai.available) throw new BidError('AI is not available right now.', 503);
  const [[co]] = await db.execute('SELECT * FROM companies WHERE id = ?', [bid.company_id]);
  const [[pr]] = await db.execute('SELECT data FROM bid_profiles WHERE company_id = ?', [bid.company_id]);
  return { company: co || {}, profile: pr ? parse(pr.data) : {} };
}

// POST /api/bids/:id/ask — { question, history: [{ q, a }] } → { answer }.
// Nothing is saved here; the page keeps the conversation in the bid.
router.post('/:id/ask', async (req, res) => {
  try {
    const bid = await accessibleBid(req, req.params.id);
    const question = String((req.body && req.body.question) || '').trim().slice(0, 2000);
    if (!question) throw new BidError('Type a question first.');
    const history = Array.isArray(req.body && req.body.history) ? req.body.history : [];
    const { company, profile } = await assistantInputs(req, bid);
    const answer = await askTender(req, bid, profile, company, question, history);
    res.json({ answer });
  } catch (error) {
    sendError(res, error, 'Could not answer the question');
  }
});

/** Earlier write-ups of one kind from the company's other bids (won bids first). */
async function pastWriteups(req, bid, kind) {
  const where = ['b.company_id = ?', 'b.id <> ?'];
  const args = [bid.company_id, bid.id];
  if (!hasBidManage(req.user)) { where.push('b.created_by = ?'); args.push(req.user.id); }
  const [rows] = await db.execute(
    `SELECT b.id, b.bid_number, b.title, b.status, b.data FROM bids b WHERE ${where.join(' AND ')} ORDER BY (b.status = 'won') DESC, b.id DESC LIMIT 200`,
    args
  );
  const out = [];
  for (const r of rows) {
    for (const w of parse(r.data).writeups || []) {
      if (!w || !w.text || (kind && w.kind !== kind)) continue;
      out.push({ bid_id: r.id, bid_number: r.bid_number, bid_title: r.title, won: r.status === 'won', status: r.status, kind: w.kind, title: w.title, text: w.text, updated_at: w.updated_at || null });
    }
  }
  return out;
}

// GET /api/bids/:id/past-writeups?kind= — reuse what we wrote for earlier bids.
router.get('/:id/past-writeups', async (req, res) => {
  try {
    const bid = await accessibleBid(req, req.params.id);
    const kind = req.query.kind && KINDS[req.query.kind] ? String(req.query.kind) : null;
    res.json((await pastWriteups(req, bid, kind)).slice(0, 30));
  } catch (error) {
    sendError(res, error, 'Could not load earlier write-ups');
  }
});

// POST /api/bids/:id/write — { kind, instructions } → { kind, title, text }.
// The page adds the result to the bid's write-ups (and saves it).
router.post('/:id/write', async (req, res) => {
  try {
    const bid = await accessibleBid(req, req.params.id);
    const kind = KINDS[req.body && req.body.kind] ? String(req.body.kind) : 'custom';
    const instructions = String((req.body && req.body.instructions) || '').slice(0, 2000);
    const { company, profile } = await assistantInputs(req, bid);
    const examples = kind === 'custom' ? [] : await pastWriteups(req, bid, kind);
    const out = await writeForBid(req, bid, profile, company, { kind, instructions, examples });
    res.json({ kind, ...out, reused: examples.slice(0, 2).map((e) => e.bid_number) });
  } catch (error) {
    sendError(res, error, 'Could not write this');
  }
});

// POST /api/bids/:id/writeup-docx — { title, text } → Word file to download.
router.post('/:id/writeup-docx', async (req, res) => {
  try {
    const bid = await accessibleBid(req, req.params.id);
    const title = String((req.body && req.body.title) || 'Write-up').slice(0, 200);
    const text = String((req.body && req.body.text) || '').slice(0, 300_000);
    if (!text.trim()) throw new BidError('There is nothing to download yet.');
    const t = bid.data.tender || {};
    const [[pr]] = await db.execute('SELECT data FROM bid_profiles WHERE company_id = ?', [bid.company_id]);
    const [[co]] = await db.execute('SELECT name FROM companies WHERE id = ?', [bid.company_id]);
    const buf = textToDocx({
      title, text,
      subtitle: [t.title, t.reference_number].filter(Boolean).join(' — '),
      company: (pr && parse(pr.data).legal_name) || (co && co.name) || '',
    });
    const name = `${[bid.bid_number, title].join('_').replace(/[^A-Za-z0-9_-]+/g, '_')}.docx`;
    res.setHeader('Content-Type', DOCX);
    res.setHeader('Content-Disposition', `attachment; filename="${name}"`);
    res.send(buf);
  } catch (error) {
    sendError(res, error, 'Could not make the Word file');
  }
});

// POST /api/bids/:id/status — { status } draft | review | approved | submitted | won | lost | cancelled
const STATUSES = ['draft', 'review', 'approved', 'submitted', 'won', 'lost', 'cancelled'];
router.post('/:id/status', async (req, res) => {
  try {
    const bid = await accessibleBid(req, req.params.id);
    const status = String((req.body && req.body.status) || '');
    if (!STATUSES.includes(status)) throw new BidError('Unknown status.');
    if (status === 'approved' && !hasBidManage(req.user)) throw new BidError('Only an admin or a bid manager can approve a bid.', 403);
    const note = req.body && req.body.note ? String(req.body.note).trim().slice(0, 2000) : null;
    // Won / lost: keep the award details with the bid.
    if ((status === 'won' || status === 'lost') && req.body && req.body.result) {
      const x = req.body.result;
      const result = {
        awarded_amount: Number(x.awarded_amount) > 0 ? Number(x.awarded_amount) : null,
        contract_date: ymd(x.contract_date),
        winner: x.winner ? String(x.winner).slice(0, 255) : '',
        winner_price: Number(x.winner_price) > 0 ? Number(x.winner_price) : null,
        reason: x.reason ? String(x.reason).slice(0, 100) : '',
        notes: x.notes ? String(x.notes).slice(0, 2000) : '',
        recorded_by: req.user.name, recorded_at: today(),
      };
      await db.execute('UPDATE bids SET data = ? WHERE id = ?', [JSON.stringify({ ...bid.data, result }), bid.id]);
    }
    await db.execute(
      `UPDATE bids SET status = ?,
              approved_by = IF(? = 'approved', ?, IF(? IN ('draft', 'review'), NULL, approved_by)),
              approved_at = IF(? = 'approved', NOW(), IF(? IN ('draft', 'review'), NULL, approved_at)),
              submitted_at = IF(? = 'submitted', NOW(), IF(? IN ('draft', 'review', 'approved'), NULL, submitted_at))
        WHERE id = ?`,
      [status, status, req.user.id, status, status, status, status, status, bid.id]
    );
    await db.execute('INSERT INTO bid_events (bid_id, user_id, kind, status, note) VALUES (?, ?, ?, ?, ?)', [bid.id, req.user.id, 'status', status, note]);
    res.json(await loadBid(bid.id));
  } catch (error) {
    sendError(res, error, 'Could not change the status');
  }
});

// POST /api/bids/:id/duplicate — start a similar bid from this one.
router.post('/:id/duplicate', async (req, res) => {
  try {
    const bid = await accessibleBid(req, req.params.id);
    const data = { ...bid.data, result: undefined, qa: undefined, tender: { ...(bid.data.tender || {}), deadline: '', reference_number: '' } };
    const [r] = await db.execute(
      `INSERT INTO bids (company_id, created_by, bid_number, kind, status, title, procuring_entity, data)
       VALUES (?, ?, ?, ?, 'draft', ?, ?, ?)`,
      [bid.company_id, req.user.id, await nextBidNumber(bid.company_id), bid.kind, `${bid.title || 'Bid'} (copy)`.slice(0, 500), bid.procuring_entity, JSON.stringify(data)]
    );
    res.status(201).json(await loadBid(r.insertId));
  } catch (error) {
    sendError(res, error, 'Could not copy the bid');
  }
});

// DELETE /api/bids/:id — admins; to Recently Deleted.
router.delete('/:id', canManageBids, async (req, res) => {
  try {
    const r = await moveToRecycleBin('bid', req.params.id, req);
    if (!r.affectedRows) return res.status(404).json({ error: 'Bid not found' });
    res.json({ message: 'Bid deleted.' });
  } catch (error) {
    sendError(res, error, 'Could not delete the bid');
  }
});

module.exports = router;
module.exports.applyTender = applyTender;
