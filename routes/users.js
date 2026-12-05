const express = require('express');
const bcrypt = require('bcryptjs');
const db = require('../config/database');
const { isAuthenticated, isAdmin, hasPayrollAccess, hasAuditAccess, hasPaymentAccess, hasDeliveryAccess } = require('../middleware/auth');

const router = express.Router();

// Every route here requires an authenticated admin.
router.use(isAuthenticated, isAdmin);

const VALID_ROLES = ['staff', 'admin'];

// GET /api/users - list all users with how many quotations each has created
router.get('/', async (req, res) => {
  try {
    const [users] = await db.execute(`
      SELECT u.id, u.name, u.email, u.role, u.can_manage_attendance, u.can_manage_bids, u.no_payroll_access, u.no_payment_access, u.no_delivery_access, u.can_view_audit,
             u.last_login_at, u.last_seen_at, u.created_at,
             (SELECT COUNT(*) FROM quotations q WHERE q.created_by = u.id) AS quotation_count,
             (SELECT COUNT(*) FROM invoices i WHERE i.created_by = u.id) AS invoice_count
      FROM users u
      WHERE u.organization_id = ?
      ORDER BY u.created_at DESC
    `, [req.user.organization_id]);
    res.json(users);
  } catch (error) {
    console.error('Error fetching users:', error);
    res.status(500).json({ error: 'Failed to fetch users' });
  }
});

// POST /api/users - create a new staff or admin account
router.post('/', async (req, res) => {
  try {
    const { name, email, password, role, can_manage_attendance } = req.body;
    // Only an admin who can see payroll may restrict (or not) another admin's
    // payroll access; others always create accounts with the default.
    const noPayroll = hasPayrollAccess(req.user) && req.body.no_payroll_access ? 1 : 0;
    // Audit-log access can only be handed out by someone who has it.
    const auditFlag = hasAuditAccess(req.user) && req.body.can_view_audit ? 1 : 0;
    // Payment / delivery-note restrictions: set by an admin who has that access.
    const noPayments = hasPaymentAccess(req.user) && req.body.no_payment_access ? 1 : 0;
    const noDelivery = hasDeliveryAccess(req.user) && req.body.no_delivery_access ? 1 : 0;

    if (!name || !email || !password) {
      return res.status(400).json({ message: 'Name, email, and password are required.' });
    }
    if (password.length < 6) {
      return res.status(400).json({ message: 'Password must be at least 6 characters long.' });
    }
    const userRole = VALID_ROLES.includes(role) ? role : 'staff';

    const [existing] = await db.execute('SELECT id FROM users WHERE email = ?', [email]);
    if (existing.length > 0) {
      return res.status(409).json({ message: 'An account with this email already exists.' });
    }

    const hashed = await bcrypt.hash(password, await bcrypt.genSalt(10));
    // New accounts join the creating admin's organization.
    const [result] = await db.execute(
      'INSERT INTO users (organization_id, name, email, password, role, can_manage_attendance, can_manage_bids, no_payroll_access, can_view_audit, no_payment_access, no_delivery_access) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [req.user.organization_id, name, email, hashed, userRole, can_manage_attendance ? 1 : 0, req.body.can_manage_bids ? 1 : 0, noPayroll, auditFlag, noPayments, noDelivery]
    );

    const [newUser] = await db.execute(
      'SELECT id, name, email, role, can_manage_attendance, can_manage_bids, no_payroll_access, no_payment_access, no_delivery_access, can_view_audit, created_at FROM users WHERE id = ?',
      [result.insertId]
    );
    res.status(201).json(newUser[0]);
  } catch (error) {
    console.error('Error creating user:', error);
    res.status(500).json({ error: 'Failed to create user' });
  }
});

// PUT /api/users/:id - update name, role, and optionally reset the password
router.put('/:id', async (req, res) => {
  try {
    const userId = parseInt(req.params.id, 10);
    const { name, email, role, password, can_manage_attendance } = req.body;

    const [rows] = await db.execute(
      'SELECT id, role FROM users WHERE id = ? AND organization_id = ?',
      [userId, req.user.organization_id]
    );
    if (rows.length === 0) {
      return res.status(404).json({ message: 'User not found.' });
    }
    const target = rows[0];

    // Guard against removing the final admin of THIS organization.
    if (target.role === 'admin' && role && role !== 'admin') {
      const [admins] = await db.execute(
        "SELECT COUNT(*) AS count FROM users WHERE role = 'admin' AND organization_id = ?",
        [req.user.organization_id]
      );
      if (admins[0].count <= 1) {
        return res.status(400).json({ message: 'You cannot remove the last remaining admin.' });
      }
    }

    if (email) {
      const [dupe] = await db.execute('SELECT id FROM users WHERE email = ? AND id <> ?', [email, userId]);
      if (dupe.length > 0) {
        return res.status(409).json({ message: 'Another account already uses this email.' });
      }
    }

    const fields = [];
    const values = [];
    if (name) { fields.push('name = ?'); values.push(name); }
    if (email) { fields.push('email = ?'); values.push(email); }
    if (role && VALID_ROLES.includes(role)) { fields.push('role = ?'); values.push(role); }
    if (can_manage_attendance !== undefined) {
      fields.push('can_manage_attendance = ?');
      values.push(can_manage_attendance ? 1 : 0);
    }
    if (req.body.can_manage_bids !== undefined) {
      fields.push('can_manage_bids = ?');
      values.push(req.body.can_manage_bids ? 1 : 0);
    }
    // Payroll restriction can only be changed by an admin who has payroll
    // access themselves (so a restricted admin can't lift their own block).
    if (req.body.no_payroll_access !== undefined) {
      if (!hasPayrollAccess(req.user)) {
        return res.status(403).json({ message: 'Only an admin with payroll access can change payroll access.' });
      }
      fields.push('no_payroll_access = ?');
      values.push(req.body.no_payroll_access ? 1 : 0);
    }
    if (req.body.can_view_audit !== undefined) {
      if (!hasAuditAccess(req.user)) {
        return res.status(403).json({ message: 'Only someone with audit log access can change audit log access.' });
      }
      fields.push('can_view_audit = ?');
      values.push(req.body.can_view_audit ? 1 : 0);
    }
    // A restricted admin can't lift their own (or anyone's) restriction.
    for (const [key, allowed, what] of [
      ['no_payment_access', hasPaymentAccess(req.user), 'payments'],
      ['no_delivery_access', hasDeliveryAccess(req.user), 'delivery notes'],
    ]) {
      if (req.body[key] === undefined) continue;
      if (!allowed) {
        return res.status(403).json({ message: `Only an admin with access to ${what} can change access to ${what}.` });
      }
      fields.push(`${key} = ?`);
      values.push(req.body[key] ? 1 : 0);
    }
    if (password) {
      if (password.length < 6) {
        return res.status(400).json({ message: 'Password must be at least 6 characters long.' });
      }
      const hashed = await bcrypt.hash(password, await bcrypt.genSalt(10));
      fields.push('password = ?');
      values.push(hashed);
    }

    if (fields.length === 0) {
      return res.status(400).json({ message: 'No changes provided.' });
    }

    values.push(userId);
    await db.execute(`UPDATE users SET ${fields.join(', ')} WHERE id = ?`, values);

    const [updated] = await db.execute(
      'SELECT id, name, email, role, can_manage_attendance, can_manage_bids, no_payroll_access, no_payment_access, no_delivery_access, can_view_audit, created_at FROM users WHERE id = ?',
      [userId]
    );
    res.json(updated[0]);
  } catch (error) {
    console.error('Error updating user:', error);
    res.status(500).json({ error: 'Failed to update user' });
  }
});

// DELETE /api/users/:id - remove a user
router.delete('/:id', async (req, res) => {
  try {
    const userId = parseInt(req.params.id, 10);

    if (userId === req.user.id) {
      return res.status(400).json({ message: 'You cannot delete your own account.' });
    }

    const [rows] = await db.execute(
      'SELECT role FROM users WHERE id = ? AND organization_id = ?',
      [userId, req.user.organization_id]
    );
    if (rows.length === 0) {
      return res.status(404).json({ message: 'User not found.' });
    }

    if (rows[0].role === 'admin') {
      const [admins] = await db.execute(
        "SELECT COUNT(*) AS count FROM users WHERE role = 'admin' AND organization_id = ?",
        [req.user.organization_id]
      );
      if (admins[0].count <= 1) {
        return res.status(400).json({ message: 'You cannot delete the last remaining admin.' });
      }
    }

    await db.execute('DELETE FROM users WHERE id = ? AND organization_id = ?', [userId, req.user.organization_id]);
    res.json({ message: 'User deleted successfully.' });
  } catch (error) {
    console.error('Error deleting user:', error);
    res.status(500).json({ error: 'Failed to delete user' });
  }
});

module.exports = router;
