export type UserRole = 'staff' | 'admin';

export interface Client {
  id: number;
  company_id: number;
  name: string;
  contact_person?: string | null;
  email?: string | null;
  phone?: string | null;
  address?: string | null;
  tax_id?: string | null;
  notes?: string | null;
  created_at?: string;
  updated_at?: string;

  // Joined in list endpoints
  quotation_count?: number;
  invoice_count?: number;
  delivery_note_count?: number;
  total_invoiced?: number;
  total_quoted?: number;
  total_paid?: number;
  last_activity?: string | null;
}

export interface ClientDocSummary {
  id: number;
  number: string;
  client_name: string;
  date: string;
  grand_total?: number;
  signed_file_url?: string | null;
  signed_at?: string | null;
  created_at: string;
  created_by?: number;
  created_by_name?: string;
  // Populated for invoices (used by the Client detail tab)
  /** 'cash_sale' for a cash sale listed with the invoices. */
  doc_type?: 'invoice' | 'cash_sale';
  amount_paid?: number;
  balance_due?: number;
  payment_status?: PaymentStatus;
}

export interface User {
  id: number;
  name: string;
  email: string;
  role: UserRole;
  organization_id?: number | null;
  is_super_admin?: boolean;
  // Grants a non-admin staff member access to the Attendance section only.
  can_manage_attendance?: boolean;
  // Bid manager: runs tenders (all bids, Bid Profile, vault, approval) without being an admin.
  can_manage_bids?: boolean;
  // False for an admin restricted from staff salaries / pay slips.
  can_access_payroll?: boolean;
  // Audit log access (super-admins always; others when granted).
  can_view_audit?: boolean;
  // Set when a super-admin has "entered" an organization to inspect it.
  acting_organization?: { id: number; name: string } | null;
  // False for an account that has never set a password (e.g. Google-only).
  has_password?: boolean;
  // Signed in to the public, read-only demo organization.
  is_demo?: boolean;
  // False when an admin has switched the person off payments / delivery notes.
  can_handle_payments?: boolean;
  can_use_delivery_notes?: boolean;
}

// ---------------------------------------------------------------------------
// Staff attendance (fingerprint / biometric)
// ---------------------------------------------------------------------------
export interface AttendanceDevice {
  id: number;
  name: string;
  api_key: string;
  active: number | boolean;
  last_seen_at?: string | null;
  created_at?: string;
}
export interface AttendanceEnrollment {
  id: number;
  user_id: number;
  device_user_id: string;
  name: string;
  email?: string;
  role?: string;
  created_at?: string;
}
// An attendance employee — someone who clocks in/out. NOT a login account.
export interface AttendanceEmployee {
  id: number;
  name: string;
  code?: string | null;
  device_user_id: string;
  active: number | boolean;
  created_at?: string;
}
export interface AttendancePunch {
  id: number;
  user_id: number | null;
  user_name: string | null;
  device_user_id: string | null;
  punch_time: string;
  source: 'device' | 'manual';
  note?: string | null;
}
export interface AttendanceTodayStaff {
  user_id: number;
  name: string;
  status: 'present' | 'late' | 'absent';
  first_in: string | null;
  last_out: string | null;
}
export interface AttendanceReportRow {
  user_id: number;
  name: string;
  date: string;
  first_in: string | null;
  last_out: string | null;
  hours: number;
  late: boolean;
}
export interface AttendanceSettings {
  work_start: string;
  work_end: string;
  late_grace_minutes: number;
  min_gap_minutes: number;
}

// ---------------------------------------------------------------------------
// Client contracts — a professional agreement generated from key inputs, with
// editable clause sections, downloadable as PDF.
// ---------------------------------------------------------------------------
export type PaymentFrequency = 'monthly' | 'quarterly' | 'annually' | 'one-time' | 'custom';
export type ContractStatus = 'draft' | 'active' | 'terminated' | 'completed';

export interface ContractSection {
  heading: string;
  body: string;
}

export interface Contract {
  id: number;
  company_id: number;
  created_by?: number;
  client_id?: number | null;
  contract_number: string;
  title: string;
  client_name: string;
  client_address?: string | null;
  client_email?: string | null;
  client_phone?: string | null;
  site?: string | null;
  amount?: number;
  currency?: string | null;
  payment_frequency?: PaymentFrequency | string | null;
  payment_amount?: number;
  effective_date?: string | null;
  start_date?: string | null;
  end_date?: string | null;
  contract_period?: string | null;
  termination_rules?: string | null;
  comments?: string | null;
  insurance?: number;
  printing_charges?: number;
  signature_url?: string | null;
  sections?: ContractSection[];
  status?: ContractStatus;
  created_at?: string;
  updated_at?: string;
  created_by_name?: string;
  company_name?: string;

  // Joined company branding for the view / PDF
  company_address?: string;
  company_tpin?: string;
  company_bank_details?: string;
  company_logo?: string;
  company_quote_logo?: string;
  primary_color?: string;
  secondary_color?: string;
  company_currency?: string;
  /** The organization's built-in contract wording (billboard or general). */
  contract_style?: ContractStyle;
}

// A tenant. Managed by the platform owner (super-admin).
export type ContractStyle = 'billboard' | 'general';

export interface Organization {
  id: number;
  name: string;
  status: 'active' | 'suspended';
  contract_style?: ContractStyle;
  created_at?: string;
  user_count?: number;
  company_count?: number;
}

// Returned by the admin user-management endpoints.
export interface ManagedUser {
  id: number;
  name: string;
  email: string;
  role: UserRole;
  can_manage_attendance?: number | boolean;
  can_manage_bids?: number | boolean;
  no_payroll_access?: number | boolean;
  // Switched off by an admin: payments / delivery notes.
  no_payment_access?: number | boolean;
  no_delivery_access?: number | boolean;
  can_view_audit?: number | boolean;
  last_login_at?: string | null;
  last_seen_at?: string | null;
  created_at: string;
  quotation_count: number;
  invoice_count: number;
}

export interface AuthStatus {
  isAuthenticated: boolean;
  user: User | null;
}

export interface Company {
  id: number;
  name: string;
  /** Uploaded thumbnail/website-header logo (managed via Settings) */
  logo_url?: string;
  /** Fixed quotation logo bundled in `client/public/Company_Logos/` */
  quote_logo_url?: string;
  address: string;
  tpin: string;
  bank_details: string;
  vat_rate: number;
  ppda_rate: number;
  /** 1 = new quotations / invoices start with VAT on; 0 = off. */
  vat_by_default?: number | boolean;
  currency?: string;
  primary_color: string;
  secondary_color: string;
  template?: QuotationTemplate;
  /** JSON letterhead details for the 'supreme' design (see utils/letterhead). */
  letterhead?: string | null;
  /** JSON phone / email / website for letters (other designs). */
  letter_details?: string | null;
  /** Company stamp printed on bid documents (uploaded in Bid Profile). */
  stamp_url?: string | null;
  default_terms_conditions?: string | null;
  created_at: string;
  updated_at: string;
}

// 'supreme' is a client-specific letterhead design (Supreme Printers). It is
// only offered in Settings to a company that already uses it.
export type QuotationTemplate =
  | 'classic' | 'modern' | 'elegant' | 'bold'
  | 'minimal' | 'corporate' | 'executive' | 'gradient'
  | 'supreme';

export interface QuotationItem {
  id?: number;
  quotation_id?: number;
  description: string;
  quantity: number;
  unit_price: number;
  total: number;
  sort_order?: number;
}

/** Discount on a quotation / invoice: a fixed amount or a percentage of the subtotal. */
export type DiscountType = 'amount' | 'percent';

export interface Quotation {
  id?: number;
  company_id: number;
  client_id?: number | null;
  quote_number: string;
  client_name: string;
  client_address?: string;
  client_email?: string;
  client_phone?: string;
  date: string;
  expiry_days: number;
  subtotal: number;
  vat_amount: number;
  ppda_amount: number;
  grand_total: number;
  // Optional document discount, applied before VAT / PPDA.
  discount_type?: DiscountType | null;
  discount_value?: number;
  discount_amount?: number;
  notes?: string;
  terms_conditions?: string;
  /** Optional subject line ("TITLE :" on the supreme letterhead). */
  title?: string | null;
  vat_rate?: number;
  ppda_rate?: number;
  items: QuotationItem[];
  created_at?: string;
  updated_at?: string;
  created_by?: number;
  created_by_name?: string;

  company_name?: string;
  company_address?: string;
  company_tpin?: string;
  company_bank_details?: string;
  company_logo?: string;
  company_quote_logo?: string;
  primary_color?: string;
  secondary_color?: string;
  company_template?: QuotationTemplate;
  company_letterhead?: string | null;
}

export interface InvoiceItem {
  id?: number;
  invoice_id?: number;
  description: string;
  quantity: number;
  unit_price: number;
  total: number;
  sort_order?: number;
}

export interface Invoice {
  id?: number;
  company_id: number;
  /** 'cash_sale' = sold and paid on the spot (made from Cash Sales). */
  doc_type?: 'invoice' | 'cash_sale';
  client_id?: number | null;
  quotation_id?: number;
  job_card_id?: number | null;
  job_card_number?: string | null;
  invoice_number: string;
  client_name: string;
  client_address?: string;
  client_email?: string;
  client_phone?: string;
  date: string;
  due_days: number;
  subtotal: number;
  vat_amount: number;
  ppda_amount: number;
  grand_total: number;
  /** VAT rate it was made with (0 = without VAT); null on older invoices. */
  vat_rate?: number | string | null;
  // Optional document discount, applied before VAT / PPDA.
  discount_type?: DiscountType | null;
  discount_value?: number;
  discount_amount?: number;
  notes?: string;
  terms_conditions?: string;
  /** Optional subject line ("TITLE :" on the supreme letterhead). */
  title?: string | null;
  items: InvoiceItem[];
  created_at?: string;
  updated_at?: string;
  created_by?: number;
  created_by_name?: string;

  company_name?: string;
  company_address?: string;
  company_tpin?: string;
  company_bank_details?: string;
  company_logo?: string;
  company_quote_logo?: string;
  primary_color?: string;
  secondary_color?: string;
  company_template?: QuotationTemplate;
  company_letterhead?: string | null;

  // Payment fields populated by the backend
  amount_paid?: number;
  balance_due?: number;
  payment_status?: PaymentStatus;
}

export type PaymentStatus = 'pending' | 'partial' | 'paid';

export interface Payment {
  id: number;
  invoice_id: number;
  amount: number;
  payment_date: string;
  method?: string | null;
  reference?: string | null;
  notes?: string | null;
  recorded_by?: number | null;
  recorded_by_name?: string | null;
  created_at?: string;
  // Uploaded proof of payment (bank slip / receipt photo or PDF).
  proof_file_url?: string | null;
  proof_file_name?: string | null;
  proof_uploaded_at?: string | null;
  proof_uploaded_by?: number | null;
  proof_uploaded_by_name?: string | null;
  // A settlement discount (reduces the balance; no money received).
  is_discount?: number | boolean;
  // The bank / mobile money / cash account the money went into.
  account_id?: number | null;
  account_name?: string | null;
  // Printed receipt number (money payments only; discounts have none).
  receipt_number?: string | null;
}

// ---------------------------------------------------------------------------
// Vendors (buy side) — suppliers the company buys from, the purchases (bills)
// recorded against them, and the payments made OUT to them.
// ---------------------------------------------------------------------------
export interface Vendor {
  id: number;
  company_id: number;
  name: string;
  contact_person?: string | null;
  email?: string | null;
  phone?: string | null;
  address?: string | null;
  tax_id?: string | null;
  notes?: string | null;
  created_at?: string;
  updated_at?: string;

  // Joined in list/detail endpoints
  purchase_count?: number;
  total_purchased?: number;
  total_paid?: number;
  balance_payable?: number;
  last_activity?: string | null;
}

export interface PurchaseItem {
  id?: number;
  purchase_id?: number;
  description: string;
  quantity: number;
  unit_cost: number;
  total: number;
  sort_order?: number;
}

export interface Purchase {
  id?: number;
  company_id: number;
  vendor_id?: number | null;
  purchase_number: string;
  vendor_name: string;
  vendor_address?: string;
  vendor_email?: string;
  vendor_phone?: string;
  quotation_id?: number | null;
  invoice_id?: number | null;
  date: string;
  subtotal: number;
  grand_total: number;
  notes?: string;
  items: PurchaseItem[];
  created_at?: string;
  updated_at?: string;
  created_by?: number;
  created_by_name?: string;

  // Joined / computed by GET /purchases/:id
  quotation_number?: string | null;
  quotation_total?: number | null;
  invoice_number?: string | null;
  invoice_total?: number | null;
  amount_paid?: number;
  balance_due?: number;
  payment_status?: PaymentStatus;
  payments?: VendorPayment[];
  profit?: { sale_value: number; order_cost: number; profit: number } | null;
}

// Compact purchase row used in vendor-detail + history tables.
export interface PurchaseDocSummary {
  id: number;
  number: string;
  vendor_name: string;
  date: string;
  grand_total?: number;
  created_at: string;
  created_by?: number;
  created_by_name?: string;
  amount_paid?: number;
  balance_due?: number;
  payment_status?: PaymentStatus;
}

export interface VendorPayment {
  id: number;
  purchase_id: number;
  account_id?: number | null;
  account_name?: string | null;
  amount: number;
  payment_date: string;
  method?: string | null;
  reference?: string | null;
  notes?: string | null;
  recorded_by?: number | null;
  recorded_by_name?: string | null;
  created_at?: string;
  // Uploaded proof of payment (bank slip / receipt photo or PDF).
  proof_file_url?: string | null;
  proof_file_name?: string | null;
  proof_uploaded_at?: string | null;
  proof_uploaded_by?: number | null;
  proof_uploaded_by_name?: string | null;
}

// Petty cash ledger entry — a top-up ('in') or payout ('out') of the cash fund.
export interface PettyCashEntry {
  id: number;
  company_id: number;
  created_by?: number;
  entry_number: string;
  type: 'in' | 'out';
  category?: string | null;
  description?: string | null;
  amount: number;
  date: string;
  reference?: string | null;
  receipt_url?: string | null;
  notes?: string | null;
  created_at?: string;
  created_by_name?: string;
  transfer_account_id?: number | null;
  transfer_account_name?: string | null;
}

export interface PettyCashSummary {
  total_in: number;
  total_out: number;
  balance: number;
  count: number;
}

// General business expense (rent, salaries, transport, …).
export interface Expense {
  id: number;
  company_id: number;
  created_by?: number;
  vendor_id?: number | null;
  expense_number: string;
  category?: string | null;
  description?: string | null;
  amount: number;
  date: string;
  payment_method?: string | null;
  reference?: string | null;
  receipt_url?: string | null;
  notes?: string | null;
  created_at?: string;
  updated_at?: string;
  created_by_name?: string;
  vendor_name?: string | null;
  account_id?: number | null;
  account_name?: string | null;
}

export interface DeliveryNoteItem {
  id?: number;
  delivery_note_id?: number;
  description: string;
  quantity: number;
  sort_order?: number;
}

export interface DeliveryNote {
  id?: number;
  company_id: number;
  client_id?: number | null;
  quotation_id?: number;
  invoice_id?: number | null;
  invoice_number?: string | null;
  delivery_note_number: string;
  client_name: string;
  client_address?: string;
  client_email?: string;
  client_phone?: string;
  date: string;
  items: DeliveryNoteItem[];
  created_at?: string;
  updated_at?: string;
  created_by?: number;
  created_by_name?: string;

  // Signed/stamped copy uploaded after physical delivery.
  signed_file_url?: string | null;
  signed_at?: string | null;
  signed_by?: number | null;
  signed_by_name?: string | null;

  company_name?: string;
  company_address?: string;
  company_tpin?: string;
  company_bank_details?: string;
  company_logo?: string;
  company_quote_logo?: string;
  primary_color?: string;
  secondary_color?: string;
  company_template?: QuotationTemplate;
  company_letterhead?: string | null;
}