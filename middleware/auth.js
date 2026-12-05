function isAuthenticated(req, res, next) {
  if (req.isAuthenticated()) {
    // A suspended organization is locked out entirely (super-admins exempt).
    if (req.user.org_status === 'suspended' && !req.user.is_super_admin) {
      return res.status(403).json({ message: 'Your organization has been suspended. Please contact support.' });
    }
    return next();
  }
  res.status(401).json({ message: 'You are not authorized to view this resource.' });
}

function isAdmin(req, res, next) {
  if (req.isAuthenticated() && req.user.role === 'admin') {
    return next();
  }
  res.status(403).json({ message: 'Admin access is required for this action.' });
}

// Attendance section: any admin, OR a staff member explicitly granted the
// `can_manage_attendance` permission. Lets one trusted staffer run attendance
// without being made a full admin.
function canManageAttendance(req, res, next) {
  if (req.isAuthenticated() &&
      (req.user.role === 'admin' ||
       req.user.can_manage_attendance === 1 || req.user.can_manage_attendance === true)) {
    return next();
  }
  res.status(403).json({ message: 'You do not have access to attendance.' });
}

// Tenders: any admin, OR a staff member granted `can_manage_bids` (the
// company's bid officer) — sees every bid, keeps the Bid Profile and document
// vault, and approves bids without waiting for an admin.
const hasBidManage = (user) =>
  !!user && (user.role === 'admin' || user.can_manage_bids === 1 || user.can_manage_bids === true);

function canManageBids(req, res, next) {
  if (req.isAuthenticated() && hasBidManage(req.user)) return next();
  res.status(403).json({ message: 'Only an admin or a bid manager can do this.' });
}

// Staff salaries & pay slips: admins only, minus any admin explicitly
// flagged `no_payroll_access` (e.g. Sales / Operations who otherwise see
// everything).
const hasPayrollAccess = (user) =>
  !!user && user.role === 'admin' && !(user.no_payroll_access === 1 || user.no_payroll_access === true);

function canAccessPayroll(req, res, next) {
  if (req.isAuthenticated() && hasPayrollAccess(req.user)) return next();
  res.status(403).json({ message: 'You do not have access to staff salaries and pay slips.' });
}

// Audit log: super-admins, plus users explicitly granted `can_view_audit`
// (e.g. MD / Co-MD). Not implied by the admin role.
const hasAuditAccess = (user) =>
  !!user && (user.is_super_admin === 1 || user.is_super_admin === true ||
             user.can_view_audit === 1 || user.can_view_audit === true);

function canViewAudit(req, res, next) {
  if (req.isAuthenticated() && hasAuditAccess(req.user)) return next();
  res.status(403).json({ message: 'You do not have access to the audit log.' });
}

// Payments (recording / editing / deleting invoice and vendor payments, and
// their proofs) and delivery notes: allowed unless an admin has switched the
// person off (e.g. a Sales department that doesn't handle either).
const flagOn = (v) => v === 1 || v === true;
const hasPaymentAccess = (user) => !!user && !flagOn(user.no_payment_access);
const hasDeliveryAccess = (user) => !!user && !flagOn(user.no_delivery_access);

function canHandlePayments(req, res, next) {
  if (req.isAuthenticated() && hasPaymentAccess(req.user)) return next();
  res.status(403).json({ message: 'You do not have access to payments.' });
}

function canUseDeliveryNotes(req, res, next) {
  if (req.isAuthenticated() && hasDeliveryAccess(req.user)) return next();
  res.status(403).json({ message: 'You do not have access to delivery notes.' });
}

// Platform owner — manages organizations (tenants). Distinct from an org-admin.
function isSuperAdmin(req, res, next) {
  if (req.isAuthenticated() && (req.user.is_super_admin === 1 || req.user.is_super_admin === true)) {
    return next();
  }
  res.status(403).json({ message: 'Super-admin access is required for this action.' });
}

module.exports = {
  isAuthenticated,
  isAdmin,
  canManageAttendance,
  canManageBids,
  hasBidManage,
  canAccessPayroll,
  hasPayrollAccess,
  canViewAudit,
  hasAuditAccess,
  canHandlePayments,
  hasPaymentAccess,
  canUseDeliveryNotes,
  hasDeliveryAccess,
  isSuperAdmin,
};
