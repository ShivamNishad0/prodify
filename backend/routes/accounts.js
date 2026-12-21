const express = require('express');
const auth = require('../middleware/auth');
const { authorizePermissions } = require('../middleware/roleAuth');
const Account = require('../models/Account');
const Customer = require('../models/Customer');
const Deal = require('../models/Deal');
const Order = require('../models/Order');
const Invoice = require('../models/Invoice');
const Activity = require('../models/Activity');
const {
  scopeToOrg,
  sanitizeTenantBody,
  assertSameTenant,
  logActivity,
  recordAudit,
} = require('../utils/crmAutomation');

const router = express.Router();

// Get all accounts (supports ?search=&page=&limit=)
router.get('/', [auth, authorizePermissions('accounts.read')], async (req, res) => {
  try {
    const { search, industry, includeDeleted, page, limit } = req.query;
    const query = scopeToOrg(req, includeDeleted === 'true' ? {} : { isDeleted: { $ne: true } });
    if (industry) query.industry = industry;
    if (search) {
      const regex = { $regex: search, $options: 'i' };
      query.$or = [{ name: regex }, { industry: regex }, { gstin: regex }];
    }

    const baseQuery = Account.find(query)
      .populate('owner', 'name email')
      .populate('parentAccount', 'name')
      .sort({ createdAt: -1 });

    if (page !== undefined) {
      const pageNum = Math.max(1, parseInt(page, 10) || 1);
      const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));
      const [data, total] = await Promise.all([
        baseQuery.skip((pageNum - 1) * limitNum).limit(limitNum),
        Account.countDocuments(query),
      ]);
      return res.json({ data, pagination: { total, page: pageNum, limit: limitNum, pages: Math.ceil(total / limitNum) } });
    }

    const accounts = await baseQuery;
    res.json(accounts);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Get single account with hierarchy, contacts, opportunities, activities, and LTV metrics
router.get('/:id', [auth, authorizePermissions('accounts.read')], async (req, res) => {
  try {
    const account = await Account.findOne(scopeToOrg(req, { _id: req.params.id }))
      .populate('owner', 'name email')
      .populate('parentAccount', 'name industry');
    if (!account) return res.status(404).json({ msg: 'Account not found' });

    const [childAccounts, contacts] = await Promise.all([
      Account.find(scopeToOrg(req, { parentAccount: account._id, isDeleted: { $ne: true } })).select('name industry healthScore annualRevenue'),
      Customer.find(scopeToOrg(req, { account: account._id, isDeleted: { $ne: true } }))
        .select('name email phone designation isPrimary status')
        .sort({ isPrimary: -1, createdAt: -1 }),
    ]);

    const contactIds = contacts.map((c) => c._id);
    const dealMatch = contactIds.length > 0
      ? { $or: [{ account: account._id }, { customer: { $in: contactIds } }], isDeleted: { $ne: true } }
      : { account: account._id, isDeleted: { $ne: true } };

    const activityMatch = contactIds.length > 0
      ? {
          $or: [
            { 'relatedTo.model': 'Account', 'relatedTo.id': account._id },
            { 'relatedTo.model': 'Customer', 'relatedTo.id': { $in: contactIds } },
          ],
        }
      : { 'relatedTo.model': 'Account', 'relatedTo.id': account._id };

    const [deals, orders, invoices, activities] = await Promise.all([
      Deal.find(scopeToOrg(req, dealMatch)).select('title value stage probability expectedCloseDate'),
      contactIds.length > 0
        ? Order.find(scopeToOrg(req, { customer: { $in: contactIds }, status: { $ne: 'cancelled' } })).select('totalAmount status orderDate')
        : Promise.resolve([]),
      contactIds.length > 0
        ? Invoice.find(scopeToOrg(req, { customer: { $in: contactIds }, isDeleted: { $ne: true } })).select('totalAmount paidAmount status')
        : Promise.resolve([]),
      Activity.find(scopeToOrg(req, activityMatch))
        .populate('performedBy', 'name')
        .sort({ createdAt: -1 })
        .limit(30),
    ]);

    const orderRevenue = orders.reduce((sum, o) => sum + (o.totalAmount || 0), 0);
    const wonDealValue = deals.filter((d) => d.stage === 'closed_won').reduce((sum, d) => sum + (d.value || 0), 0);
    const openPipelineValue = deals
      .filter((d) => !['closed_won', 'closed_lost'].includes(d.stage))
      .reduce((sum, d) => sum + (d.value || 0), 0);
    const paidInvoicesTotal = invoices
      .filter((i) => i.status === 'paid')
      .reduce((sum, i) => sum + (i.totalAmount || 0), 0);

    const lifetimeValue = Math.max(orderRevenue, paidInvoicesTotal, wonDealValue);

    res.json({
      ...account.toObject(),
      childAccounts,
      contacts,
      deals,
      activities,
      metrics: {
        lifetimeValue,
        orderRevenue,
        wonDealValue,
        openPipelineValue,
        paidInvoicesTotal,
        orderCount: orders.length,
        contactCount: contacts.length,
        dealCount: deals.length,
      },
    });
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Create account
router.post('/', [auth, authorizePermissions('accounts.create')], async (req, res) => {
  try {
    const clean = sanitizeTenantBody(req.body);
    if (clean.parentAccount) {
      await assertSameTenant(req, Account, clean.parentAccount, 'Parent Account');
    } else {
      clean.parentAccount = null;
    }

    const account = await Account.create({
      ...clean,
      organizationId: req.organizationId || null,
      owner: clean.owner || req.user.id,
    });
    await recordAudit({ action: 'CREATE', entity: 'Account', entityId: account._id, details: `Created account "${account.name}"`, req });
    res.status(201).json(account);
  } catch (err) {
    console.error(err.message);
    if (err.status) return res.status(err.status).json({ msg: err.message });
    res.status(500).send('Server error');
  }
});

// Update account
router.put('/:id', [auth, authorizePermissions('accounts.update')], async (req, res) => {
  try {
    const clean = sanitizeTenantBody(req.body);
    if (clean.parentAccount) {
      if (String(clean.parentAccount) === String(req.params.id)) {
        return res.status(400).json({ msg: 'An account cannot be its own parent' });
      }
      await assertSameTenant(req, Account, clean.parentAccount, 'Parent Account');
    } else if (clean.parentAccount === '') {
      clean.parentAccount = null;
    }

    const account = await Account.findOneAndUpdate(
      scopeToOrg(req, { _id: req.params.id }),
      { $set: clean },
      { returnDocument: 'after' }
    );
    if (!account) return res.status(404).json({ msg: 'Account not found' });
    await recordAudit({ action: 'UPDATE', entity: 'Account', entityId: account._id, details: `Updated account "${account.name}"`, req });
    res.json(account);
  } catch (err) {
    console.error(err.message);
    if (err.status) return res.status(err.status).json({ msg: err.message });
    res.status(500).send('Server error');
  }
});

// Log account-level activity
router.post('/:id/activities', [auth, authorizePermissions('accounts.update')], async (req, res) => {
  try {
    const account = await Account.findOne(scopeToOrg(req, { _id: req.params.id, isDeleted: { $ne: true } }));
    if (!account) return res.status(404).json({ msg: 'Account not found' });

    const { type = 'note', description } = req.body;
    if (!description) return res.status(400).json({ msg: 'Activity description is required' });

    const activity = await logActivity({
      organizationId: req.organizationId || null,
      type,
      description,
      model: 'Account',
      id: account._id,
      performedBy: req.user.id,
    });
    res.status(201).json(activity);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Soft-delete account
router.delete('/:id', [auth, authorizePermissions('accounts.delete')], async (req, res) => {
  try {
    const account = await Account.findOneAndUpdate(
      scopeToOrg(req, { _id: req.params.id }),
      { isDeleted: true, deletedAt: new Date() },
      { returnDocument: 'after' }
    );
    if (!account) return res.status(404).json({ msg: 'Account not found' });
    await recordAudit({ action: 'DELETE', entity: 'Account', entityId: account._id, details: `Archived account "${account.name}"`, req });
    res.json({ msg: 'Account archived' });
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Restore account
router.put('/:id/restore', [auth, authorizePermissions('accounts.update')], async (req, res) => {
  try {
    const account = await Account.findOneAndUpdate(
      scopeToOrg(req, { _id: req.params.id }),
      { isDeleted: false, deletedAt: null },
      { returnDocument: 'after' }
    );
    if (!account) return res.status(404).json({ msg: 'Account not found' });
    await recordAudit({ action: 'RESTORE', entity: 'Account', entityId: account._id, details: `Restored account "${account.name}"`, req });
    res.json(account);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

module.exports = router;
