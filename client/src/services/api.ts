import axios from 'axios';
import { Company, Quotation, Invoice, DeliveryNote, User, AuthStatus, ManagedUser, UserRole, Client, ClientDocSummary, Payment, Vendor, Purchase, PurchaseDocSummary, Expense, PettyCashEntry, PettyCashSummary, Organization,
  AttendanceDevice, AttendanceEnrollment, AttendanceEmployee, AttendancePunch, AttendanceTodayStaff, AttendanceReportRow, AttendanceSettings,
  Contract, ContractSection, ContractStyle, VendorPayment } from '../types';

// Use a relative base so the same build works in development (proxied by CRA
// to the local Express server) and in production (served by the same Express
// process from the same origin). Override via REACT_APP_API_URL only if the
// API lives on a different host than the static frontend.
const API_BASE_URL = process.env.REACT_APP_API_URL || '/api';

const api = axios.create({
  baseURL: API_BASE_URL,
  withCredentials: true,
});

// Single source of truth for "the session is gone". A 401 from *any* API
// call (other than the auth endpoints themselves, where a 401 is just a
// login failure) means the server has lost our session — most commonly
// after 7 days of inactivity. Quietly send the user to the login screen
// with a friendly banner instead of letting `alert()` dialogs fire.
api.interceptors.response.use(
  (response) => response,
  (error) => {
    const status = error?.response?.status;
    const url = error?.config?.url || '';
    const isAuthEndpoint = url.includes('/auth/');
    const alreadyOnLogin = window.location.pathname.startsWith('/login');

    // Public demo: the server refuses every change. Let the app show one
    // friendly explanation instead of each page's generic error.
    if (status === 403 && error?.response?.data?.demo) {
      window.dispatchEvent(new CustomEvent('quoteflow:demo-blocked'));
    }

    if (status === 401 && !isAuthEndpoint && !alreadyOnLogin) {
      // Tell the login page why we're sending them there.
      try {
        sessionStorage.setItem('sessionExpired', '1');
      } catch {
        /* private mode, etc. */
      }
      window.location.assign('/login');
      // Hang the promise so the page that initiated the call doesn't get
      // a chance to show its own error alert — we're navigating away anyway.
      return new Promise(() => {});
    }

    return Promise.reject(error);
  }
);

// Auth API functions
export const checkAuthStatus = async (): Promise<AuthStatus> => {
  const response = await api.get('/auth/status');
  return response.data;
};

export const login = async (email: string, password: string): Promise<User> => {
  const response = await api.post('/auth/login', { email, password });
  return response.data;
};

export interface ProfileUpdate {
  name?: string;
  email?: string;
  current_password?: string;
  new_password?: string;
}

// Update the signed-in user's own name / login email / password.
export const updateMyProfile = async (data: ProfileUpdate): Promise<User> => {
  const response = await api.put('/auth/me', data);
  return response.data;
};

export const logout = async (): Promise<void> => {
  await api.post('/auth/logout');
};

// Admin user-management API
export const getUsers = async (): Promise<ManagedUser[]> => {
  const response = await api.get('/users');
  return response.data;
};

export const createUser = async (data: {
  name: string;
  email: string;
  password: string;
  role: UserRole;
  can_manage_attendance?: boolean;
  can_manage_bids?: boolean;
  no_payroll_access?: boolean;
  can_view_audit?: boolean;
  no_payment_access?: boolean;
  no_delivery_access?: boolean;
}): Promise<ManagedUser> => {
  const response = await api.post('/users', data);
  return response.data;
};

export const updateUser = async (
  id: number,
  data: { name?: string; email?: string; role?: UserRole; password?: string; can_manage_attendance?: boolean; can_manage_bids?: boolean; no_payroll_access?: boolean; can_view_audit?: boolean; no_payment_access?: boolean; no_delivery_access?: boolean }
): Promise<ManagedUser> => {
  const response = await api.put(`/users/${id}`, data);
  return response.data;
};

export const deleteUser = async (id: number): Promise<void> => {
  await api.delete(`/users/${id}`);
};

export const getGoogleAuthUrl = (): string => {
  return `${API_BASE_URL}/auth/google`;
};

// Sign in to the public read-only demo (no password).
export const demoLogin = async (): Promise<User> => {
  const response = await api.post('/auth/demo');
  return response.data;
};

export const getAuthProviders = async (): Promise<{ local: boolean; google: boolean; demo?: boolean }> => {
  const response = await api.get('/auth/providers');
  return response.data;
};

export const getCompanies = async (): Promise<Company[]> => {
  const response = await api.get('/companies');
  return response.data;
};

export const getCompany = async (id: number): Promise<Company> => {
  const response = await api.get(`/companies/${id}`);
  return response.data;
};

export const updateCompany = async (
  id: number, 
  data: Partial<Company>, 
  logo?: File
): Promise<Company> => {
  const formData = new FormData();
  
  Object.entries(data).forEach(([key, value]) => {
    if (value === undefined || value === null) return;
    formData.append(key, value.toString());
  });

  if (logo) {
    formData.append('logo', logo);
  }

  const response = await api.put(`/companies/${id}`, formData, {
    headers: {
      'Content-Type': 'multipart/form-data',
    },
  });
  return response.data;
};

export const createCompany = async (companyName: string): Promise<Company> => {
  const response = await api.post('/companies', { name: companyName });
  return response.data;
};

export const deleteCompany = async (id: number): Promise<void> => {
  await api.delete(`/companies/${id}`);
};

export const getNextQuoteNumber = async (companyId: number): Promise<{ quoteNumber: string }> => {
  const response = await api.get(`/companies/${companyId}/next-quote-number`);
  return response.data;
};

export const getQuotations = async (companyId?: number): Promise<Quotation[]> => {
  const params = companyId ? { company_id: companyId } : {};
  const response = await api.get('/quotations', { params });
  return response.data;
};

export const getQuotation = async (id: number): Promise<Quotation> => {
  const response = await api.get(`/quotations/${id}`);
  return response.data;
};

export const createQuotation = async (quotation: Omit<Quotation, 'id'>): Promise<Quotation> => {
  const response = await api.post('/quotations', quotation);
  return response.data;
};

export const updateQuotation = async (
  id: number, 
  quotation: Partial<Quotation>
): Promise<Quotation> => {
  const response = await api.put(`/quotations/${id}`, quotation);
  return response.data;
};

export const deleteQuotation = async (id: number): Promise<void> => {
  await api.delete(`/quotations/${id}`);
};

// Invoice API functions
export const getNextInvoiceNumber = async (companyId: number): Promise<{ invoiceNumber: string }> => {
  const response = await api.get(`/companies/${companyId}/next-invoice-number`);
  return response.data;
};

/** docType 'invoice' leaves cash sales out; 'cash_sale' lists only them. */
export const getInvoices = async (companyId?: number, docType?: 'invoice' | 'cash_sale'): Promise<Invoice[]> => {
  const params: Record<string, string | number> = {};
  if (companyId) params.company_id = companyId;
  if (docType) params.doc_type = docType;
  const response = await api.get('/invoices', { params });
  return response.data;
};

export const getInvoice = async (id: number): Promise<Invoice> => {
  const response = await api.get(`/invoices/${id}`);
  return response.data;
};

export const createInvoice = async (invoice: Omit<Invoice, 'id'>): Promise<Invoice> => {
  const response = await api.post('/invoices', invoice);
  return response.data;
};

export const createInvoiceFromQuotation = async (quotationId: number): Promise<Invoice> => {
  const response = await api.post(`/invoices/from-quotation/${quotationId}`);
  return response.data;
};

export const updateInvoice = async (
  id: number,
  invoice: Partial<Invoice>
): Promise<Invoice> => {
  const response = await api.put(`/invoices/${id}`, invoice);
  return response.data;
};

export const deleteInvoice = async (id: number): Promise<void> => {
  await api.delete(`/invoices/${id}`);
};

// Delivery Note API
export const getNextDeliveryNoteNumber = async (companyId: number): Promise<{ deliveryNoteNumber: string }> => {
  const response = await api.get(`/companies/${companyId}/next-delivery-note-number`);
  return response.data;
};

export const getDeliveryNotes = async (companyId?: number): Promise<DeliveryNote[]> => {
  const params = companyId ? { company_id: companyId } : {};
  const response = await api.get('/delivery-notes', { params });
  return response.data;
};

export const getDeliveryNote = async (id: number): Promise<DeliveryNote> => {
  const response = await api.get(`/delivery-notes/${id}`);
  return response.data;
};

export const createDeliveryNote = async (data: Partial<DeliveryNote>): Promise<DeliveryNote> => {
  const response = await api.post('/delivery-notes', data);
  return response.data;
};

export const createDeliveryNoteFromQuotation = async (quotationId: number): Promise<DeliveryNote> => {
  const response = await api.post(`/delivery-notes/from-quotation/${quotationId}`);
  return response.data;
};

export const updateDeliveryNote = async (
  id: number,
  data: Partial<DeliveryNote>
): Promise<DeliveryNote> => {
  const response = await api.put(`/delivery-notes/${id}`, data);
  return response.data;
};

export const deleteDeliveryNote = async (id: number): Promise<void> => {
  await api.delete(`/delivery-notes/${id}`);
};

export const uploadSignedDeliveryNote = async (id: number, file: File): Promise<DeliveryNote> => {
  const formData = new FormData();
  formData.append('file', file);
  const response = await api.post(`/delivery-notes/${id}/signed`, formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  });
  return response.data;
};

export const deleteSignedDeliveryNote = async (id: number): Promise<void> => {
  await api.delete(`/delivery-notes/${id}/signed`);
};

// Clients API
export const getClients = async (companyId?: number, q?: string): Promise<Client[]> => {
  const params: Record<string, any> = {};
  if (companyId) params.company_id = companyId;
  if (q) params.q = q;
  const response = await api.get('/clients', { params });
  return response.data;
};

export const getClient = async (id: number): Promise<Client> => {
  const response = await api.get(`/clients/${id}`);
  return response.data;
};

export const createClient = async (
  data: Omit<Partial<Client>, 'id'> & { company_id: number; name: string }
): Promise<Client> => {
  const response = await api.post('/clients', data);
  return response.data;
};

export const updateClient = async (id: number, data: Partial<Client>): Promise<Client> => {
  const response = await api.put(`/clients/${id}`, data);
  return response.data;
};

export const deleteClient = async (id: number): Promise<void> => {
  await api.delete(`/clients/${id}`);
};

export const getClientQuotations = async (id: number): Promise<ClientDocSummary[]> => {
  const response = await api.get(`/clients/${id}/quotations`);
  return response.data;
};

export const getClientInvoices = async (id: number): Promise<ClientDocSummary[]> => {
  const response = await api.get(`/clients/${id}/invoices`);
  return response.data;
};

export const getClientDeliveryNotes = async (id: number): Promise<ClientDocSummary[]> => {
  const response = await api.get(`/clients/${id}/delivery-notes`);
  return response.data;
};

// Client statement (payment tracking report for a date range)
export interface ClientStatement {
  client: {
    id: number;
    company_id: number;
    name: string;
    contact_person?: string | null;
    email?: string | null;
    phone?: string | null;
    address?: string | null;
    tax_id?: string | null;
  } | null;
  company: {
    id: number;
    name: string;
    logo_url?: string | null;
    quote_logo_url?: string | null;
    address?: string | null;
    tpin?: string | null;
    bank_details?: string | null;
    primary_color?: string | null;
    secondary_color?: string | null;
    currency?: string | null;
    template?: string | null;
    letterhead?: string | null;
  } | null;
  period: { from: string; to: string };
  opening_balance: number;
  total_invoiced: number;
  total_paid: number;
  closing_balance: number;
  invoices: Array<{
    id: number;
    invoice_number: string;
    date: string;
    grand_total: number;
    amount_paid: number;
    balance_due: number;
    payment_status: 'pending' | 'partial' | 'paid';
  }>;
  payments: Array<{
    id: number;
    amount: number;
    payment_date: string;
    method?: string | null;
    reference?: string | null;
    notes?: string | null;
    invoice_id: number;
    invoice_number: string;
    recorded_by_name?: string | null;
    is_discount?: number | boolean;
  }>;
}

export const getClientStatement = async (
  id: number,
  from: string,
  to: string
): Promise<ClientStatement> => {
  const response = await api.get(`/clients/${id}/statement`, {
    params: { from, to },
  });
  return response.data;
};

// Payments API
export const getPaymentsForInvoice = async (invoiceId: number): Promise<Payment[]> => {
  const response = await api.get('/payments', { params: { invoice_id: invoiceId } });
  return response.data;
};

export const recordPayment = async (data: {
  invoice_id: number;
  amount: number;
  payment_date: string;
  method?: string;
  reference?: string;
  notes?: string;
  /** Settlement discount given with this payment (stored as its own row). */
  discount?: number;
  /** The bank / mobile money / cash account the money went into. */
  account_id?: number | null;
}): Promise<Payment> => {
  const response = await api.post('/payments', data);
  return response.data;
};

export const updatePayment = async (id: number, data: Partial<Payment>): Promise<Payment> => {
  const response = await api.put(`/payments/${id}`, data);
  return response.data;
};

export const deletePayment = async (id: number): Promise<void> => {
  await api.delete(`/payments/${id}`);
};

// Payment proof (bank slip / receipt) — one image or PDF per payment.
export const uploadPaymentProof = async (paymentId: number, file: File): Promise<Payment> => {
  const formData = new FormData();
  formData.append('file', file);
  const response = await api.post(`/payments/${paymentId}/proof`, formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  });
  return response.data;
};

export const deletePaymentProof = async (paymentId: number): Promise<void> => {
  await api.delete(`/payments/${paymentId}/proof`);
};

// Duplicate an invoice (new number + date; payments are not copied).
export const duplicateInvoice = async (
  invoiceId: number,
  data: { date: string; invoice_number?: string }
): Promise<Invoice> => {
  const response = await api.post(`/invoices/${invoiceId}/duplicate`, data);
  return response.data;
};

// ---------------------------------------------------------------------------
// Vendors API (buy side)
// ---------------------------------------------------------------------------
export const getVendors = async (companyId?: number, q?: string): Promise<Vendor[]> => {
  const params: Record<string, any> = {};
  if (companyId) params.company_id = companyId;
  if (q) params.q = q;
  const response = await api.get('/vendors', { params });
  return response.data;
};

export const getVendor = async (id: number): Promise<Vendor> => {
  const response = await api.get(`/vendors/${id}`);
  return response.data;
};

export const createVendor = async (
  data: Omit<Partial<Vendor>, 'id'> & { company_id: number; name: string }
): Promise<Vendor> => {
  const response = await api.post('/vendors', data);
  return response.data;
};

export const updateVendor = async (id: number, data: Partial<Vendor>): Promise<Vendor> => {
  const response = await api.put(`/vendors/${id}`, data);
  return response.data;
};

export const deleteVendor = async (id: number): Promise<void> => {
  await api.delete(`/vendors/${id}`);
};

export const getVendorPurchases = async (id: number): Promise<PurchaseDocSummary[]> => {
  const response = await api.get(`/vendors/${id}/purchases`);
  return response.data;
};

// ---------------------------------------------------------------------------
// Purchases API (bills recorded against a vendor)
// ---------------------------------------------------------------------------
export const getPurchases = async (
  filters: { company_id?: number; vendor_id?: number; quotation_id?: number; invoice_id?: number; q?: string } = {}
): Promise<PurchaseDocSummary[]> => {
  const params: Record<string, any> = {};
  Object.entries(filters).forEach(([k, v]) => { if (v != null && v !== '') params[k] = v; });
  const response = await api.get('/purchases', { params });
  return response.data;
};

export const getPurchase = async (id: number): Promise<Purchase> => {
  const response = await api.get(`/purchases/${id}`);
  return response.data;
};

export const createPurchase = async (data: Omit<Partial<Purchase>, 'id'> & { company_id: number }): Promise<Purchase> => {
  const response = await api.post('/purchases', data);
  return response.data;
};

export const updatePurchase = async (id: number, data: Partial<Purchase>): Promise<Purchase> => {
  const response = await api.put(`/purchases/${id}`, data);
  return response.data;
};

export const deletePurchase = async (id: number): Promise<void> => {
  await api.delete(`/purchases/${id}`);
};

export const recordVendorPayment = async (
  purchaseId: number,
  data: { amount: number; payment_date: string; method?: string; reference?: string; notes?: string; account_id?: number | null }
): Promise<{ payment_id: number; amount_paid: number; balance_due: number; payment_status: 'pending' | 'partial' | 'paid' }> => {
  const response = await api.post(`/purchases/${purchaseId}/payments`, data);
  return response.data;
};

export const deleteVendorPayment = async (purchaseId: number, paymentId: number): Promise<void> => {
  await api.delete(`/purchases/${purchaseId}/payments/${paymentId}`);
};

export const uploadVendorPaymentProof = async (purchaseId: number, paymentId: number, file: File): Promise<VendorPayment> => {
  const formData = new FormData();
  formData.append('file', file);
  const response = await api.post(`/purchases/${purchaseId}/payments/${paymentId}/proof`, formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  });
  return response.data;
};

export const deleteVendorPaymentProof = async (purchaseId: number, paymentId: number): Promise<void> => {
  await api.delete(`/purchases/${purchaseId}/payments/${paymentId}/proof`);
};

// ---------------------------------------------------------------------------
// Expenses API (general business costs)
// ---------------------------------------------------------------------------
export const getExpenses = async (
  filters: { company_id?: number; from?: string; to?: string; category?: string; q?: string } = {}
): Promise<Expense[]> => {
  const params: Record<string, any> = {};
  Object.entries(filters).forEach(([k, v]) => { if (v != null && v !== '') params[k] = v; });
  const response = await api.get('/expenses', { params });
  return response.data;
};

export const getExpense = async (id: number): Promise<Expense> => {
  const response = await api.get(`/expenses/${id}`);
  return response.data;
};

export const createExpense = async (
  data: Omit<Partial<Expense>, 'id'> & { company_id: number; amount: number; date: string }
): Promise<Expense> => {
  const response = await api.post('/expenses', data);
  return response.data;
};

export const updateExpense = async (id: number, data: Partial<Expense>): Promise<Expense> => {
  const response = await api.put(`/expenses/${id}`, data);
  return response.data;
};

export const deleteExpense = async (id: number): Promise<void> => {
  await api.delete(`/expenses/${id}`);
};

export const uploadExpenseReceipt = async (id: number, file: File): Promise<Expense> => {
  const formData = new FormData();
  formData.append('file', file);
  const response = await api.post(`/expenses/${id}/receipt`, formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  });
  return response.data;
};

export const deleteExpenseReceipt = async (id: number): Promise<void> => {
  await api.delete(`/expenses/${id}/receipt`);
};

// ---------------------------------------------------------------------------
// Petty cash API (shared cash fund ledger)
// ---------------------------------------------------------------------------
export const getPettyCash = async (
  filters: { company_id?: number; from?: string; to?: string; type?: 'in' | 'out'; category?: string; q?: string } = {}
): Promise<PettyCashEntry[]> => {
  const params: Record<string, any> = {};
  Object.entries(filters).forEach(([k, v]) => { if (v != null && v !== '') params[k] = v; });
  const response = await api.get('/petty-cash', { params });
  return response.data;
};

export const getPettyCashSummary = async (companyId: number): Promise<PettyCashSummary> => {
  const response = await api.get('/petty-cash/summary', { params: { company_id: companyId } });
  return response.data;
};

export const createPettyCash = async (
  data: Omit<Partial<PettyCashEntry>, 'id'> & { company_id: number; type: 'in' | 'out'; amount: number; date: string }
): Promise<PettyCashEntry> => {
  const response = await api.post('/petty-cash', data);
  return response.data;
};

export const updatePettyCash = async (id: number, data: Partial<PettyCashEntry>): Promise<PettyCashEntry> => {
  const response = await api.put(`/petty-cash/${id}`, data);
  return response.data;
};

export const deletePettyCash = async (id: number): Promise<void> => {
  await api.delete(`/petty-cash/${id}`);
};

export const uploadPettyCashReceipt = async (id: number, file: File): Promise<PettyCashEntry> => {
  const formData = new FormData();
  formData.append('file', file);
  const response = await api.post(`/petty-cash/${id}/receipt`, formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  });
  return response.data;
};

export const deletePettyCashReceipt = async (id: number): Promise<void> => {
  await api.delete(`/petty-cash/${id}/receipt`);
};

// ---------------------------------------------------------------------------
// Organizations API (super-admin only)
// ---------------------------------------------------------------------------
export const getOrganizations = async (): Promise<Organization[]> => {
  const response = await api.get('/organizations');
  return response.data;
};

export const createOrganization = async (data: {
  name: string;
  admin_name: string;
  admin_email: string;
  admin_password: string;
  contract_style?: ContractStyle;
}): Promise<Organization> => {
  const response = await api.post('/organizations', data);
  return response.data;
};

export const updateOrganization = async (
  id: number,
  data: { name?: string; status?: 'active' | 'suspended'; contract_style?: ContractStyle }
): Promise<Organization> => {
  const response = await api.put(`/organizations/${id}`, data);
  return response.data;
};

export const deleteOrganization = async (id: number): Promise<void> => {
  await api.delete(`/organizations/${id}`);
};

// Super-admin: enter an organization to inspect it, or exit back to the
// platform view. (A full page reload after these re-scopes the whole app.)
export const enterOrganization = async (id: number): Promise<void> => {
  await api.post(`/organizations/${id}/enter`);
};

export const exitOrganization = async (): Promise<void> => {
  await api.post('/organizations/exit');
};

// ---------------------------------------------------------------------------
// Dashboard (aggregated analytics for the selected company)
// ---------------------------------------------------------------------------
export interface DashboardData {
  totals: {
    quotations: number; total_quoted: number;
    invoices: number; total_invoiced: number;
    total_paid: number; outstanding: number;
    expenses: number; total_expenses: number;
    purchases: number; total_purchases: number;
    delivery_notes: number; clients: number;
    petty_balance: number; net: number;
  };
  trend: { invoiced_this_month: number; invoiced_last_month: number; invoiced_change_pct: number };
  revenue_series: Array<{ month: string; ym: string; invoiced: number; quoted: number; expenses: number }>;
  payment_status: { paid: number; partial: number; pending: number };
  expenses_by_category: Array<{ category: string; amount: number }>;
  top_clients: Array<{ name: string; invoiced: number; invoices: number }>;
  recent_invoices: Array<{
    id: number; invoice_number: string; client_name: string; date: string;
    grand_total: number; amount_paid: number; payment_status: 'paid' | 'partial' | 'pending';
  }>;
  /** Open money accounts with balances (admins who handle payments; otherwise null). */
  accounts?: Array<{ id: number; name: string; type: 'bank' | 'mobile' | 'cash' | 'petty_cash'; balance: number }> | null;
}

export const getDashboard = async (companyId: number): Promise<DashboardData> => {
  const response = await api.get('/dashboard', { params: { company_id: companyId } });
  return response.data;
};

// ---------------------------------------------------------------------------
// Staff attendance API (admin)
// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
// Contracts API
// ---------------------------------------------------------------------------
export const getNextContractNumber = async (companyId: number): Promise<{ contractNumber: string }> => {
  const r = await api.get('/contracts/next-number', { params: { company_id: companyId } });
  return r.data;
};
export const getContracts = async (companyId: number): Promise<Contract[]> => {
  const r = await api.get('/contracts', { params: { company_id: companyId } });
  return r.data;
};
export const getContract = async (id: number): Promise<Contract> => {
  const r = await api.get(`/contracts/${id}`);
  return r.data;
};
export const createContract = async (data: Partial<Contract> & { company_id: number }): Promise<Contract> => {
  const r = await api.post('/contracts', data);
  return r.data;
};
export const updateContract = async (id: number, data: Partial<Contract>): Promise<Contract> => {
  const r = await api.put(`/contracts/${id}`, data);
  return r.data;
};
export const deleteContract = async (id: number): Promise<void> => {
  await api.delete(`/contracts/${id}`);
};
export const getContractTemplate = async (companyId: number): Promise<{
  title: string | null;
  sections: ContractSection[] | null;
  style?: ContractStyle;
  /** 'mine' = the user's own default, 'company' = a colleague's, null = none saved. */
  source?: 'mine' | 'company' | null;
}> => {
  const r = await api.get('/contracts/template', { params: { company_id: companyId } });
  return r.data;
};
export const saveContractTemplate = async (data: { company_id: number; title: string; sections: ContractSection[] }): Promise<void> => {
  await api.put('/contracts/template', data);
};
export const uploadContractSignature = async (id: number, file: File): Promise<{ signature_url: string }> => {
  const fd = new FormData();
  fd.append('file', file);
  const r = await api.post(`/contracts/${id}/signature`, fd, { headers: { 'Content-Type': 'multipart/form-data' } });
  return r.data;
};
export const deleteContractSignature = async (id: number): Promise<void> => {
  await api.delete(`/contracts/${id}/signature`);
};

export const getAttendanceToday = async (companyId: number): Promise<{ settings: AttendanceSettings; staff: AttendanceTodayStaff[] }> => {
  const r = await api.get('/attendance/today', { params: { company_id: companyId } });
  return r.data;
};
export const getAttendanceRecords = async (companyId: number, f: { from?: string; to?: string; employee_id?: number } = {}): Promise<AttendancePunch[]> => {
  const r = await api.get('/attendance', { params: { company_id: companyId, ...f } });
  return r.data;
};
export const getAttendanceReport = async (companyId: number, from: string, to: string): Promise<{ settings: AttendanceSettings; rows: AttendanceReportRow[] }> => {
  const r = await api.get('/attendance/report', { params: { company_id: companyId, from, to } });
  return r.data;
};
export const addManualPunch = async (data: { company_id: number; employee_id: number; punch_time: string; note?: string }): Promise<void> => {
  await api.post('/attendance/manual', data);
};
export const deletePunch = async (id: number): Promise<void> => { await api.delete(`/attendance/punch/${id}`); };

export const getAttendanceDevices = async (companyId: number): Promise<AttendanceDevice[]> => {
  const r = await api.get('/attendance/devices', { params: { company_id: companyId } });
  return r.data;
};
export const createAttendanceDevice = async (data: { company_id: number; name: string }): Promise<AttendanceDevice> => {
  const r = await api.post('/attendance/devices', data);
  return r.data;
};
export const updateAttendanceDevice = async (id: number, data: { name?: string; active?: boolean }): Promise<AttendanceDevice> => {
  const r = await api.put(`/attendance/devices/${id}`, data);
  return r.data;
};
export const regenerateDeviceKey = async (id: number): Promise<{ api_key: string }> => {
  const r = await api.post(`/attendance/devices/${id}/regenerate`);
  return r.data;
};
export const deleteAttendanceDevice = async (id: number): Promise<void> => { await api.delete(`/attendance/devices/${id}`); };

// Attendance employees (the roster of people who clock in/out).
export const getAttendanceEmployees = async (companyId: number): Promise<AttendanceEmployee[]> => {
  const r = await api.get('/attendance/employees', { params: { company_id: companyId } });
  return r.data;
};
export const createAttendanceEmployee = async (data: { company_id: number; name: string; code?: string; device_user_id?: string }): Promise<AttendanceEmployee> => {
  const r = await api.post('/attendance/employees', data);
  return r.data;
};
export const updateAttendanceEmployee = async (id: number, data: { name?: string; code?: string; device_user_id?: string; active?: boolean }): Promise<AttendanceEmployee> => {
  const r = await api.put(`/attendance/employees/${id}`, data);
  return r.data;
};
export const deleteAttendanceEmployee = async (id: number): Promise<void> => { await api.delete(`/attendance/employees/${id}`); };

export const getAttendanceSettings = async (companyId: number): Promise<AttendanceSettings> => {
  const r = await api.get('/attendance/settings', { params: { company_id: companyId } });
  return r.data;
};
export const updateAttendanceSettings = async (data: { company_id: number; work_start: string; work_end: string; late_grace_minutes: number; min_gap_minutes: number }): Promise<AttendanceSettings> => {
  const r = await api.put('/attendance/settings', data);
  return r.data;
};
// Shared axios instance for feature-specific API modules (job cards, LPOs,
// payroll) so they reuse the same base URL, credentials and interceptors.
export { api };
