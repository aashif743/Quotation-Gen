import React, { useEffect, useState } from 'react';
import { ManagedUser, UserRole } from '../types';
import { getUsers, createUser, updateUser, deleteUser } from '../services/api';
import { useAuth } from '../context/AuthContext';
import {
  Users as UsersIcon,
  UserPlus,
  ShieldCheck,
  User as UserIcon,
  Pencil,
  Trash2,
  X,
  AlertCircle,
  FileText,
  Receipt,
  Mail,
  Fingerprint,
  Gavel,
} from 'lucide-react';

interface FormState {
  name: string;
  email: string;
  password: string;
  role: UserRole;
  canManageAttendance: boolean;
  canManageBids: boolean;
  /** Admin only: hide staff salaries & pay slips (e.g. Sales, Operations). */
  noPayrollAccess: boolean;
  /** Can open the Audit Log (only grantable by someone who has it). */
  canViewAudit: boolean;
  noPaymentAccess: boolean;
  noDeliveryAccess: boolean;
}

const emptyForm: FormState = { name: '', email: '', password: '', role: 'staff', canManageAttendance: false, canManageBids: false, noPayrollAccess: false, canViewAudit: false, noPaymentAccess: false, noDeliveryAccess: false };

const UserManagement: React.FC = () => {
  const { user: currentUser, canAccessPayroll, canViewAudit, canHandlePayments, canUseDeliveryNotes } = useAuth();
  const [users, setUsers] = useState<ManagedUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [isModalOpen, setModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<ManagedUser | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  const [userToDelete, setUserToDelete] = useState<ManagedUser | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadUsers = async () => {
    try {
      const data = await getUsers();
      setUsers(data);
    } catch (error) {
      setMessage({ type: 'error', text: 'Failed to load users.' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadUsers();
  }, []);

  const openCreate = () => {
    setEditingUser(null);
    setForm(emptyForm);
    setFormError('');
    setModalOpen(true);
  };

  const openEdit = (u: ManagedUser) => {
    setEditingUser(u);
    setForm({ name: u.name, email: u.email, password: '', role: u.role, canManageAttendance: !!u.can_manage_attendance, canManageBids: !!u.can_manage_bids, noPayrollAccess: !!u.no_payroll_access, canViewAudit: !!u.can_view_audit, noPaymentAccess: !!u.no_payment_access, noDeliveryAccess: !!u.no_delivery_access });
    setFormError('');
    setModalOpen(true);
  };

  const handleSave = async () => {
    setFormError('');

    if (!form.name.trim() || !form.email.trim()) {
      setFormError('Name and email are required.');
      return;
    }
    if (!editingUser && form.password.length < 6) {
      setFormError('Password must be at least 6 characters long.');
      return;
    }
    if (editingUser && form.password && form.password.length < 6) {
      setFormError('Password must be at least 6 characters long.');
      return;
    }

    setSaving(true);
    try {
      // Only staff carry the attendance flag; admins already have full access.
      const attendanceFlag = form.role === 'admin' ? false : form.canManageAttendance;
      if (editingUser) {
        const payload: { name: string; email: string; role: UserRole; password?: string; can_manage_attendance: boolean; can_manage_bids: boolean; no_payroll_access?: boolean; can_view_audit?: boolean; no_payment_access?: boolean; no_delivery_access?: boolean } = {
          name: form.name,
          email: form.email,
          role: form.role,
          can_manage_attendance: attendanceFlag,
          can_manage_bids: form.role === 'admin' ? false : form.canManageBids,
        };
        // Only admins who can see payroll may change the restriction.
        if (canAccessPayroll) payload.no_payroll_access = form.role === 'admin' && form.noPayrollAccess;
        if (canViewAudit) payload.can_view_audit = form.role === 'admin' && form.canViewAudit;
        if (canHandlePayments) payload.no_payment_access = form.noPaymentAccess;
        if (canUseDeliveryNotes) payload.no_delivery_access = form.noDeliveryAccess;
        if (form.password) payload.password = form.password;
        await updateUser(editingUser.id, payload);
        setMessage({ type: 'success', text: `Updated ${form.name}.` });
      } else {
        await createUser({
          name: form.name,
          email: form.email,
          password: form.password,
          role: form.role,
          can_manage_attendance: attendanceFlag,
          can_manage_bids: form.role === 'admin' ? false : form.canManageBids,
          ...(canAccessPayroll ? { no_payroll_access: form.role === 'admin' && form.noPayrollAccess } : {}),
          ...(canViewAudit ? { can_view_audit: form.role === 'admin' && form.canViewAudit } : {}),
          ...(canHandlePayments ? { no_payment_access: form.noPaymentAccess } : {}),
          ...(canUseDeliveryNotes ? { no_delivery_access: form.noDeliveryAccess } : {}),
        });
        setMessage({ type: 'success', text: `Created account for ${form.name}.` });
      }
      setModalOpen(false);
      await loadUsers();
    } catch (error: any) {
      setFormError(error.response?.data?.message || 'Could not save the user.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!userToDelete) return;
    setDeleting(true);
    try {
      await deleteUser(userToDelete.id);
      setMessage({ type: 'success', text: `Deleted ${userToDelete.name}.` });
      setUserToDelete(null);
      await loadUsers();
    } catch (error: any) {
      setMessage({ type: 'error', text: error.response?.data?.message || 'Could not delete the user.' });
      setUserToDelete(null);
    } finally {
      setDeleting(false);
    }
  };

  const adminCount = users.filter((u) => u.role === 'admin').length;

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold text-gray-900">User Management</h1>
          <p className="text-gray-600 mt-2">
            Create staff accounts and control who can access the system.
          </p>
        </div>
        <button
          onClick={openCreate}
          className="inline-flex items-center px-4 py-2 rounded-lg text-white bg-green-600 hover:bg-green-700 shadow-sm transition-colors"
        >
          <UserPlus className="h-5 w-5 mr-2" />
          Add User
        </button>
      </div>

      {message && (
        <div
          className={`p-4 rounded-lg flex items-center space-x-2 ${
            message.type === 'success' ? 'bg-green-50 text-green-800' : 'bg-red-50 text-red-700'
          }`}
        >
          <AlertCircle className="h-5 w-5 flex-shrink-0" />
          <span>{message.text}</span>
        </div>
      )}

      {/* Summary cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-6">
        <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-6 flex items-center">
          <div className="p-3 rounded-lg bg-green-100">
            <UsersIcon className="h-6 w-6 text-green-600" />
          </div>
          <div className="ml-4">
            <p className="text-sm font-medium text-gray-600">Total Users</p>
            <p className="text-2xl font-bold text-gray-900">{users.length}</p>
          </div>
        </div>
        <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-6 flex items-center">
          <div className="p-3 rounded-lg bg-amber-100">
            <ShieldCheck className="h-6 w-6 text-amber-600" />
          </div>
          <div className="ml-4">
            <p className="text-sm font-medium text-gray-600">Admins</p>
            <p className="text-2xl font-bold text-gray-900">{adminCount}</p>
          </div>
        </div>
        <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-6 flex items-center">
          <div className="p-3 rounded-lg bg-gray-100">
            <UserIcon className="h-6 w-6 text-gray-600" />
          </div>
          <div className="ml-4">
            <p className="text-sm font-medium text-gray-600">Staff</p>
            <p className="text-2xl font-bold text-gray-900">{users.length - adminCount}</p>
          </div>
        </div>
      </div>

      <div className="bg-white rounded-lg shadow-sm border border-gray-200 overflow-hidden">
        {loading ? (
          <div className="p-12 text-center">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-slate-400 mx-auto"></div>
            <p className="text-gray-600 mt-2">Loading users...</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="bg-gray-50">
                <tr>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">User</th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Role</th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Activity</th>
                  <th className="px-6 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">Actions</th>
                </tr>
              </thead>
              <tbody className="bg-white divide-y divide-gray-200">
                {users.map((u) => (
                  <tr key={u.id} className="hover:bg-gray-50">
                    <td className="px-6 py-4">
                      <div className="flex items-center">
                        <div
                          className={`h-10 w-10 rounded-full flex items-center justify-center font-semibold ${
                            u.role === 'admin' ? 'bg-amber-100 text-amber-700' : 'bg-green-100 text-green-700'
                          }`}
                        >
                          {u.name.charAt(0).toUpperCase()}
                        </div>
                        <div className="ml-3">
                          <div className="text-sm font-medium text-gray-900">
                            {u.name}
                            {currentUser?.id === u.id && (
                              <span className="ml-2 text-xs text-gray-400">(you)</span>
                            )}
                          </div>
                          <div className="text-sm text-gray-500 flex items-center">
                            <Mail className="h-3 w-3 mr-1" />
                            {u.email}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="px-6 py-4">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`inline-flex items-center text-xs font-semibold uppercase tracking-wide px-2.5 py-1 rounded-full ${
                            u.role === 'admin' ? 'bg-amber-100 text-amber-700' : 'bg-gray-100 text-gray-600'
                          }`}
                        >
                          {u.role === 'admin' && <ShieldCheck className="h-3 w-3 mr-1" />}
                          {u.role}
                        </span>
                        {u.role === 'admin' && !!u.can_view_audit && (
                          <span className="inline-flex items-center text-xs font-medium px-2 py-1 rounded-full bg-violet-100 text-violet-700" title="Can open the audit log">
                            Audit log
                          </span>
                        )}
                        {u.role === 'admin' && !!u.no_payroll_access && (
                          <span className="inline-flex items-center text-xs font-medium px-2 py-1 rounded-full bg-gray-100 text-gray-600" title="Cannot see staff salaries or pay slips">
                            No payroll
                          </span>
                        )}
                        {!!u.no_payment_access && (
                          <span className="inline-flex items-center text-xs font-medium px-2 py-1 rounded-full bg-gray-100 text-gray-600" title="Cannot record or change payments">
                            No payments
                          </span>
                        )}
                        {!!u.no_delivery_access && (
                          <span className="inline-flex items-center text-xs font-medium px-2 py-1 rounded-full bg-gray-100 text-gray-600" title="Cannot use delivery notes">
                            No delivery notes
                          </span>
                        )}
                        {u.role !== 'admin' && !!u.can_manage_bids && (
                          <span className="inline-flex items-center text-xs font-medium px-2 py-1 rounded-full bg-amber-100 text-amber-800" title="Runs tenders: sees all bids, keeps the Bid Profile and documents, approves bids">
                            <Gavel className="h-3 w-3 mr-1" />
                            Bid manager
                          </span>
                        )}
                        {u.role !== 'admin' && !!u.can_manage_attendance && (
                          <span className="inline-flex items-center text-xs font-medium px-2 py-1 rounded-full bg-indigo-100 text-indigo-700">
                            <Fingerprint className="h-3 w-3 mr-1" />
                            Attendance
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-6 py-4">
                      <div className="flex items-center space-x-4 text-sm text-gray-600">
                        <span className="flex items-center">
                          <FileText className="h-4 w-4 mr-1 text-gray-400" />
                          {u.quotation_count} quotes
                        </span>
                        <span className="flex items-center">
                          <Receipt className="h-4 w-4 mr-1 text-gray-400" />
                          {u.invoice_count} invoices
                        </span>
                      </div>
                    </td>
                    <td className="px-6 py-4 text-right">
                      <div className="flex items-center justify-end space-x-2">
                        <button
                          onClick={() => openEdit(u)}
                          className="p-2 text-gray-500 hover:text-green-600 hover:bg-green-50 rounded-lg transition-colors"
                          title="Edit"
                        >
                          <Pencil className="h-4 w-4" />
                        </button>
                        <button
                          onClick={() => setUserToDelete(u)}
                          disabled={currentUser?.id === u.id}
                          className="p-2 text-gray-500 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors disabled:opacity-30 disabled:cursor-not-allowed disabled:hover:bg-transparent"
                          title={currentUser?.id === u.id ? 'You cannot delete yourself' : 'Delete'}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Create / Edit modal */}
      {isModalOpen && (
        <div className="fixed inset-0 bg-gray-900/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-md">
            <div className="flex justify-between items-center px-6 py-4 border-b border-gray-200">
              <h3 className="text-lg font-semibold text-gray-900">
                {editingUser ? 'Edit User' : 'Add New User'}
              </h3>
              <button onClick={() => setModalOpen(false)} className="text-gray-400 hover:text-gray-600">
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              {formError && (
                <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-red-600 text-sm">
                  {formError}
                </div>
              )}

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Full Name</label>
                <input
                  type="text"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-green-500"
                  placeholder="e.g. Jane Banda"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Email Address</label>
                <input
                  type="email"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-green-500"
                  placeholder="jane@example.com"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  {editingUser ? 'New Password' : 'Password'}
                </label>
                <input
                  type="password"
                  value={form.password}
                  onChange={(e) => setForm({ ...form, password: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-green-500"
                  placeholder={editingUser ? 'Leave blank to keep current password' : 'At least 6 characters'}
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Role</label>
                <div className="grid grid-cols-2 gap-3">
                  {(['staff', 'admin'] as UserRole[]).map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setForm({ ...form, role: r })}
                      className={`flex items-center justify-center px-3 py-2 rounded-lg border text-sm font-medium capitalize transition-colors ${
                        form.role === r
                          ? r === 'admin'
                            ? 'border-amber-400 bg-amber-50 text-amber-700'
                            : 'border-green-400 bg-green-50 text-green-700'
                          : 'border-gray-300 text-gray-600 hover:bg-gray-50'
                      }`}
                    >
                      {r === 'admin' ? <ShieldCheck className="h-4 w-4 mr-1.5" /> : <UserIcon className="h-4 w-4 mr-1.5" />}
                      {r}
                    </button>
                  ))}
                </div>
                <p className="text-xs text-gray-500 mt-2">
                  Admins see every quotation and manage users and companies. Staff only see their own
                  quotations.
                </p>
              </div>

              {/* Attendance access — a staff-only permission (admins already have it). */}
              {form.role !== 'admin' && (
                <div className="rounded-lg border border-gray-200 p-3">
                  <label className="flex items-start cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.canManageAttendance}
                      onChange={(e) => setForm({ ...form, canManageAttendance: e.target.checked })}
                      className="mt-0.5 h-4 w-4 rounded border-gray-300 text-green-600 focus:ring-green-500"
                    />
                    <span className="ml-2">
                      <span className="block text-sm font-medium text-gray-800">Attendance access</span>
                      <span className="block text-xs text-gray-500">
                        Let this staff member open the Attendance section (manage devices, enroll staff,
                        view records) without making them an admin.
                      </span>
                    </span>
                  </label>
                </div>
              )}

              {/* Bid manager — a staff-only permission (admins already have it). */}
              {form.role !== 'admin' && (
                <div className="rounded-lg border border-gray-200 p-3">
                  <label className="flex items-start cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.canManageBids}
                      onChange={(e) => setForm({ ...form, canManageBids: e.target.checked })}
                      className="mt-0.5 h-4 w-4 rounded border-gray-300 text-green-600 focus:ring-green-500"
                    />
                    <span className="ml-2">
                      <span className="block text-sm font-medium text-gray-800">Bid manager</span>
                      <span className="block text-xs text-gray-500">
                        Let this staff member run tenders without an admin: see every bid, keep the Bid Profile
                        and company documents up to date, and approve bids for submission.
                      </span>
                    </span>
                  </label>
                </div>
              )}

              {/* Audit log access — e.g. MD / Co-MD. Only someone who has it can grant it. */}
              {form.role === 'admin' && canViewAudit && (
                <div className="rounded-lg border border-gray-200 p-3">
                  <label className="flex items-start cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.canViewAudit}
                      onChange={(e) => setForm({ ...form, canViewAudit: e.target.checked })}
                      className="mt-0.5 h-4 w-4 rounded border-gray-300 text-green-600 focus:ring-green-500"
                    />
                    <span className="ml-2">
                      <span className="block text-sm font-medium text-gray-800">Audit log access</span>
                      <span className="block text-xs text-gray-500">
                        Can see who signs in and every change staff make (e.g. MD, Co-MD).
                      </span>
                    </span>
                  </label>
                </div>
              )}

              {/* Payroll access — admins can be kept away from staff salaries. */}
              {form.role === 'admin' && canAccessPayroll && (
                <div className="rounded-lg border border-gray-200 p-3">
                  <label className="flex items-start cursor-pointer">
                    <input
                      type="checkbox"
                      checked={!form.noPayrollAccess}
                      onChange={(e) => setForm({ ...form, noPayrollAccess: !e.target.checked })}
                      className="mt-0.5 h-4 w-4 rounded border-gray-300 text-green-600 focus:ring-green-500"
                    />
                    <span className="ml-2">
                      <span className="block text-sm font-medium text-gray-800">Payroll access</span>
                      <span className="block text-xs text-gray-500">
                        Can see staff salaries and pay slips. Untick for admins who should see everything else
                        (e.g. Sales, Operations).
                      </span>
                    </span>
                  </label>
                </div>
              )}

              {/* Payments & delivery notes — any role can be switched off either. */}
              {(canHandlePayments || canUseDeliveryNotes) && (
                <div className="rounded-lg border border-gray-200 p-3 space-y-3">
                  {canHandlePayments && (
                    <label className="flex items-start cursor-pointer">
                      <input
                        type="checkbox"
                        checked={!form.noPaymentAccess}
                        onChange={(e) => setForm({ ...form, noPaymentAccess: !e.target.checked })}
                        className="mt-0.5 h-4 w-4 rounded border-gray-300 text-green-600 focus:ring-green-500"
                      />
                      <span className="ml-2">
                        <span className="block text-sm font-medium text-gray-800">Payments</span>
                        <span className="block text-xs text-gray-500">
                          Can record, edit and delete payments on invoices and purchases (and their proofs).
                        </span>
                      </span>
                    </label>
                  )}
                  {canUseDeliveryNotes && (
                    <label className="flex items-start cursor-pointer">
                      <input
                        type="checkbox"
                        checked={!form.noDeliveryAccess}
                        onChange={(e) => setForm({ ...form, noDeliveryAccess: !e.target.checked })}
                        className="mt-0.5 h-4 w-4 rounded border-gray-300 text-green-600 focus:ring-green-500"
                      />
                      <span className="ml-2">
                        <span className="block text-sm font-medium text-gray-800">Delivery notes</span>
                        <span className="block text-xs text-gray-500">Can see, create and edit delivery notes.</span>
                      </span>
                    </label>
                  )}
                </div>
              )}
            </div>

            <div className="px-6 py-4 border-t border-gray-200 flex justify-end space-x-3">
              <button
                onClick={() => setModalOpen(false)}
                className="px-4 py-2 bg-gray-100 text-gray-700 rounded-lg hover:bg-gray-200"
              >
                Cancel
              </button>
              <button
                onClick={handleSave}
                disabled={saving}
                className="px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 disabled:opacity-50"
              >
                {saving ? 'Saving...' : editingUser ? 'Save Changes' : 'Create User'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete confirmation */}
      {userToDelete && (
        <div className="fixed inset-0 bg-gray-900/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-md p-6">
            <h3 className="text-lg font-semibold text-gray-900">Delete User</h3>
            <p className="mt-2 text-sm text-gray-600">
              Are you sure you want to delete <span className="font-medium">{userToDelete.name}</span>? Their
              quotations and invoices will be kept but will no longer be attributed to them. This cannot be
              undone.
            </p>
            <div className="mt-6 flex justify-end space-x-3">
              <button
                onClick={() => setUserToDelete(null)}
                className="px-4 py-2 bg-gray-100 text-gray-700 rounded-lg hover:bg-gray-200"
              >
                Cancel
              </button>
              <button
                onClick={handleDelete}
                disabled={deleting}
                className="px-4 py-2 bg-red-600 text-white rounded-lg hover:bg-red-700 disabled:opacity-50"
              >
                {deleting ? 'Deleting...' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default UserManagement;
