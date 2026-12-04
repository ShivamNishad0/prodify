const express = require('express');
const auth = require('../middleware/auth');
const { authorizePermissions } = require('../middleware/roleAuth');
const Account = require('../models/Account');
const Customer = require('../models/Customer');
const Deal = require('../models/Deal');
const { scopeToOrg, recordAudit } = require('../utils/crmAutomation');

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

// Get single account with linked contacts and deals
router.get('/:id', [auth, authorizePermissions('accounts.read')], async (req, res) => {
  try {
    const account = await Account.findOne(scopeToOrg(req, { _id: req.params.id }))
      .populate('owner', 'name email')
      .populate('parentAccount', 'name');
    if (!account) return res.status(404).json({ msg: 'Account not found' });

    const [contacts, deals] = await Promise.all([
      Customer.find({ account: account._id, isDeleted: { $ne: true } }).select('name email phone status'),
      Deal.find({ account: account._id, isDeleted: { $ne: true } }).select('title value stage probability'),
    ]);

    res.json({ ...account.toObject(), contacts, deals });
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Create account
router.post('/', [auth, authorizePermissions('accounts.create')], async (req, res) => {
  try {
    const account = await Account.create({
      ...req.body,
      organizationId: req.organizationId || null,
      owner: req.body.owner || req.user.id,
    });
    await recordAudit({ action: 'CREATE', entity: 'Account', entityId: account._id, details: `Created account "${account.name}"`, req });
    res.status(201).json(account);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Update account
router.put('/:id', [auth, authorizePermissions('accounts.update')], async (req, res) => {
  try {
    const account = await Account.findOneAndUpdate(
      scopeToOrg(req, { _id: req.params.id }),
      { $set: req.body },
      { new: true }
    );
    if (!account) return res.status(404).json({ msg: 'Account not found' });
    await recordAudit({ action: 'UPDATE', entity: 'Account', entityId: account._id, details: `Updated account "${account.name}"`, req });
    res.json(account);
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
      { new: true }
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
      { new: true }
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
