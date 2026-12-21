const express = require('express');
const { Parser } = require('json2csv');
const auth = require('../middleware/auth');
const { authorizePermissions } = require('../middleware/roleAuth');
const Customer = require('../models/Customer');
const Account = require('../models/Account');
const Activity = require('../models/Activity');
const Deal = require('../models/Deal');
const Ticket = require('../models/Ticket');
const {
  scopeToOrg,
  scopeRecordAccess,
  sanitizeTenantBody,
  assertSameTenant,
  logActivity,
  recordAudit,
} = require('../utils/crmAutomation');

const router = express.Router();

// Export contacts to CSV (must be before /:id)
router.get('/export', [auth, authorizePermissions('customers.read')], async (req, res) => {
  try {
    const query = scopeRecordAccess(req, { isDeleted: { $ne: true } }, 'owner');
    const contacts = await Customer.find(query)
      .populate('account', 'name')
      .populate('owner', 'name')
      .lean();

    const rows = contacts.map((c) => ({
      Name: c.name,
      Email: c.email,
      Phone: c.phone || '',
      Designation: c.designation || '',
      Account: c.account?.name || '',
      Primary: c.isPrimary ? 'Yes' : 'No',
      Status: c.status,
      Owner: c.owner?.name || '',
    }));

    const parser = new Parser();
    const csv = rows.length ? parser.parse(rows) : 'Name,Email,Phone,Designation,Account,Primary,Status,Owner\n';
    res.header('Content-Type', 'text/csv');
    res.attachment(`contacts_export_${new Date().toISOString().split('T')[0]}.csv`);
    return res.send(csv);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Get all contacts (supports ?account=&owner=&search=&page=&limit=)
router.get('/', [auth, authorizePermissions('customers.read')], async (req, res) => {
  try {
    const { account, owner, status, search, page, limit } = req.query;
    const query = scopeRecordAccess(req, { isDeleted: { $ne: true } }, 'owner');
    if (account) query.account = account;
    if (owner) query.owner = owner;
    if (status) query.status = status;
    if (search) {
      const regex = { $regex: search, $options: 'i' };
      query.$or = [{ name: regex }, { email: regex }, { phone: regex }, { designation: regex }];
    }

    const baseQuery = Customer.find(query)
      .populate('account', 'name industry')
      .populate('owner', 'name email')
      .sort({ isPrimary: -1, createdAt: -1 });

    if (page !== undefined) {
      const pageNum = Math.max(1, parseInt(page, 10) || 1);
      const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));
      const [data, total] = await Promise.all([
        baseQuery.skip((pageNum - 1) * limitNum).limit(limitNum),
        Customer.countDocuments(query),
      ]);
      return res.json({ data, pagination: { total, page: pageNum, limit: limitNum, pages: Math.ceil(total / limitNum) } });
    }

    const contacts = await baseQuery;
    res.json(contacts);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Get single contact with communication history, deals, and tickets
router.get('/:id', [auth, authorizePermissions('customers.read')], async (req, res) => {
  try {
    const contact = await Customer.findOne(scopeRecordAccess(req, { _id: req.params.id, isDeleted: { $ne: true } }, 'owner'))
      .populate('account', 'name industry gstin website')
      .populate('owner', 'name email');
    if (!contact) return res.status(404).json({ msg: 'Contact not found' });

    const [activities, deals, tickets] = await Promise.all([
      Activity.find(scopeToOrg(req, { 'relatedTo.model': 'Customer', 'relatedTo.id': contact._id }))
        .populate('performedBy', 'name')
        .sort({ createdAt: -1 })
        .limit(30),
      Deal.find(scopeToOrg(req, { customer: contact._id, isDeleted: { $ne: true } }))
        .select('title value stage expectedCloseDate'),
      Ticket.find(scopeToOrg(req, { customer: contact._id }))
        .select('ticketNumber subject status priority'),
    ]);

    res.json({ ...contact.toObject(), activities, deals, tickets });
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Create contact (duplicate detection + primary contact enforcement)
router.post('/', [auth, authorizePermissions('customers.create')], async (req, res) => {
  try {
    const clean = sanitizeTenantBody(req.body);
    const { name, email, phone, account, designation, isPrimary, owner, status, secondaryEmails, secondaryPhones, doNotDisturb, allowDuplicate } = clean;
    if (!name || !email) {
      return res.status(400).json({ msg: 'Name and email are required' });
    }

    if (account) await assertSameTenant(req, Account, account, 'Account');

    if (!allowDuplicate) {
      const dupOr = [{ email: email.toLowerCase().trim() }];
      if (phone) dupOr.push({ phone: phone.trim() });
      const existing = await Customer.findOne(scopeToOrg(req, { $or: dupOr, isDeleted: { $ne: true } })).select('_id name email');
      if (existing) {
        return res.status(409).json({
          msg: `Duplicate contact detected (${existing.name} - ${existing.email})`,
          existingContactId: existing._id,
        });
      }
    }

    if (isPrimary && account) {
      await Customer.updateMany(scopeToOrg(req, { account }), { $set: { isPrimary: false } });
    }

    const contact = await Customer.create({
      organizationId: req.organizationId || null,
      account: account || null,
      owner: owner || req.user.id,
      name,
      email: email.toLowerCase().trim(),
      phone: phone || '',
      designation: designation || '',
      isPrimary: Boolean(isPrimary),
      status: status || 'active',
      secondaryEmails: Array.isArray(secondaryEmails) ? secondaryEmails : [],
      secondaryPhones: Array.isArray(secondaryPhones) ? secondaryPhones : [],
      doNotDisturb: Boolean(doNotDisturb),
    });

    await recordAudit({ action: 'CREATE', entity: 'Contact', entityId: contact._id, details: `Created contact "${contact.name}"`, req });
    res.status(201).json(contact);
  } catch (err) {
    console.error(err.message);
    if (err.status) return res.status(err.status).json({ msg: err.message });
    res.status(500).send('Server error');
  }
});

// Bulk import contacts
router.post('/import', [auth, authorizePermissions('customers.create')], async (req, res) => {
  try {
    const raw = Array.isArray(req.body.contacts) ? req.body.contacts : [];
    if (raw.length === 0) return res.status(400).json({ msg: 'No contacts provided' });

    let importedCount = 0;
    let skippedDuplicates = 0;

    for (const item of raw) {
      if (!item.name || !item.email) continue;
      const emailLower = String(item.email).toLowerCase().trim();
      const exists = await Customer.findOne(scopeToOrg(req, { email: emailLower })).select('_id');
      if (exists) {
        skippedDuplicates += 1;
        continue;
      }

      await Customer.create({
        organizationId: req.organizationId || null,
        owner: req.user.id,
        name: String(item.name).trim(),
        email: emailLower,
        phone: item.phone || '',
        designation: item.designation || '',
        status: item.status || 'active',
      });
      importedCount += 1;
    }

    await recordAudit({ action: 'CREATE', entity: 'Contact', details: `Imported ${importedCount} contacts (${skippedDuplicates} duplicates skipped)`, req });
    res.json({ importedCount, skippedDuplicates });
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Update contact (including primary designation sync)
router.put('/:id', [auth, authorizePermissions('customers.update')], async (req, res) => {
  try {
    const clean = sanitizeTenantBody(req.body);
    if (clean.account) await assertSameTenant(req, Account, clean.account, 'Account');

    const existing = await Customer.findOne(scopeRecordAccess(req, { _id: req.params.id, isDeleted: { $ne: true } }, 'owner'));
    if (!existing) return res.status(404).json({ msg: 'Contact not found' });

    const targetAccount = clean.account !== undefined ? clean.account : existing.account;
    if (clean.isPrimary && targetAccount) {
      await Customer.updateMany(scopeToOrg(req, { account: targetAccount, _id: { $ne: existing._id } }), { $set: { isPrimary: false } });
    }

    const contact = await Customer.findOneAndUpdate(
      scopeRecordAccess(req, { _id: req.params.id }, 'owner'),
      { $set: clean },
      { returnDocument: 'after' }
    )
      .populate('account', 'name')
      .populate('owner', 'name email');

    await recordAudit({ action: 'UPDATE', entity: 'Contact', entityId: contact._id, details: `Updated contact "${contact.name}"`, req });
    res.json(contact);
  } catch (err) {
    console.error(err.message);
    if (err.status) return res.status(err.status).json({ msg: err.message });
    res.status(500).send('Server error');
  }
});

// Log communication activity (call, email, meeting, note) on contact timeline
router.post('/:id/activities', [auth, authorizePermissions('customers.update')], async (req, res) => {
  try {
    const contact = await Customer.findOne(scopeRecordAccess(req, { _id: req.params.id, isDeleted: { $ne: true } }, 'owner'));
    if (!contact) return res.status(404).json({ msg: 'Contact not found' });

    const { type = 'note', description } = req.body;
    if (!description) return res.status(400).json({ msg: 'Activity description is required' });

    const activity = await logActivity({
      organizationId: req.organizationId || null,
      type,
      description,
      model: 'Customer',
      id: contact._id,
      performedBy: req.user.id,
    });
    res.status(201).json(activity);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Soft-delete contact
router.delete('/:id', [auth, authorizePermissions('customers.delete')], async (req, res) => {
  try {
    const contact = await Customer.findOneAndUpdate(
      scopeRecordAccess(req, { _id: req.params.id }, 'owner'),
      { isDeleted: true, deletedAt: new Date() },
      { returnDocument: 'after' }
    );
    if (!contact) return res.status(404).json({ msg: 'Contact not found' });
    await recordAudit({ action: 'DELETE', entity: 'Contact', entityId: contact._id, details: `Archived contact "${contact.name}"`, req });
    res.json({ msg: 'Contact archived' });
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

module.exports = router;
