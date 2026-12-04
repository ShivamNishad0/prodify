const express = require('express');
const auth = require('../middleware/auth');
const { authorizePermissions } = require('../middleware/roleAuth');
const Lead = require('../models/Lead');
const Customer = require('../models/Customer');
const Account = require('../models/Account');
const Deal = require('../models/Deal');
const { logActivity, notifyUser, scopeToOrg, scopeRecordAccess, recordAudit } = require('../utils/crmAutomation');

const FREE_EMAIL_DOMAINS = new Set(['gmail.com', 'yahoo.com', 'hotmail.com', 'outlook.com', 'icloud.com']);

/**
 * Compute lead score (0-100) from email domain, company info, source, and status.
 */
function calculateLeadScore({ email, company, phone, source, status }) {
  let score = 10;
  const domain = String(email || '').split('@')[1]?.toLowerCase();
  if (domain && !FREE_EMAIL_DOMAINS.has(domain)) score += 15;
  if (company) score += 10;
  if (phone) score += 5;

  const sourceBonus = { referral: 25, website: 15, social_media: 10, email_campaign: 10, cold_call: 5, other: 0 };
  score += sourceBonus[source] || 0;

  const statusBonus = { qualified: 30, contacted: 15, converted: 30, new: 5, unqualified: -10 };
  score += statusBonus[status] || 0;

  return Math.max(0, Math.min(100, score));
}

const router = express.Router();

// Get all leads with filters (supports optional ?page=&limit=&search=)
router.get('/', [auth, authorizePermissions('leads.read')], async (req, res) => {
  try {
    const { status, source, assignedTo, search, page, limit } = req.query;
    let query = scopeRecordAccess(req, {}, 'assignedTo');
    if (status) query.status = status;
    if (source) query.source = source;
    if (assignedTo) query.assignedTo = assignedTo;
    if (search) {
      const regex = { $regex: search, $options: 'i' };
      query.$or = [{ name: regex }, { email: regex }, { company: regex }];
    }

    const baseQuery = Lead.find(query).populate('assignedTo', 'name email').sort({ createdAt: -1 });

    if (page !== undefined) {
      const pageNum = Math.max(1, parseInt(page, 10) || 1);
      const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));
      const [data, total] = await Promise.all([
        baseQuery.skip((pageNum - 1) * limitNum).limit(limitNum),
        Lead.countDocuments(query),
      ]);
      return res.json({ data, pagination: { total, page: pageNum, limit: limitNum, pages: Math.ceil(total / limitNum) } });
    }

    const leads = await baseQuery;
    res.json(leads);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Get single lead
router.get('/:id', [auth, authorizePermissions('leads.read')], async (req, res) => {
  try {
    const lead = await Lead.findOne(scopeRecordAccess(req, { _id: req.params.id }, 'assignedTo')).populate('assignedTo', 'name email').populate('convertedToCustomer', 'name');
    if (!lead) {
      return res.status(404).json({ msg: 'Lead not found' });
    }
    res.json(lead);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Create lead
router.post('/', [auth, authorizePermissions('leads.create')], async (req, res) => {
  try {
    const { name, email, phone, company, source, status, score, assignedTo, notes } = req.body;
    const computedScore = score !== undefined && score !== null && score !== ''
      ? Number(score)
      : calculateLeadScore({ email, company, phone, source, status });

    const lead = new Lead({
      organizationId: req.organizationId || null,
      name, email, phone, company, source, status, score: computedScore, assignedTo, notes
    });
    await lead.save();

    if (lead.assignedTo && String(lead.assignedTo) !== String(req.user?.id)) {
      await notifyUser({
        userId: lead.assignedTo,
        message: `New lead assigned to you: ${lead.name}`,
        type: 'info',
      });
    }

    res.json(lead);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Update lead
router.put('/:id', [auth, authorizePermissions('leads.update')], async (req, res) => {
  try {
    const { name, email, phone, company, source, status, score, assignedTo, notes } = req.body;
    const computedScore = score !== undefined && score !== null && score !== ''
      ? Number(score)
      : calculateLeadScore({ email, company, phone, source, status });

    const lead = await Lead.findOneAndUpdate(
      scopeRecordAccess(req, { _id: req.params.id }, 'assignedTo'),
      { name, email, phone, company, source, status, score: computedScore, assignedTo, notes, updatedAt: Date.now() },
      { new: true }
    );
    if (!lead) {
      return res.status(404).json({ msg: 'Lead not found' });
    }
    res.json(lead);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Delete lead
router.delete('/:id', [auth, authorizePermissions('leads.delete')], async (req, res) => {
  try {
    const lead = await Lead.findOneAndDelete(scopeRecordAccess(req, { _id: req.params.id }, 'assignedTo'));
    if (!lead) {
      return res.status(404).json({ msg: 'Lead not found' });
    }
    res.json({ msg: 'Lead deleted' });
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Convert lead to customer (and optionally create an initial Deal)
router.post('/:id/convert', [auth, authorizePermissions('leads.update', 'customers.create')], async (req, res) => {
  try {
    const lead = await Lead.findOne(scopeToOrg(req, { _id: req.params.id }));
    if (!lead) {
      return res.status(404).json({ msg: 'Lead not found' });
    }
    if (lead.status === 'converted') {
      return res.status(400).json({ msg: 'Lead is already converted' });
    }

    // Auto-create or link Account when lead has a company name
    let account = null;
    if (lead.company) {
      account = await Account.findOne(scopeToOrg(req, { name: new RegExp(`^${lead.company.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'), isDeleted: { $ne: true } }));
      if (!account) {
        account = await Account.create({
          organizationId: req.organizationId || null,
          name: lead.company,
          phone: lead.phone || '',
          owner: lead.assignedTo || req.user?.id,
        });
      }
    }

    // Reuse existing customer if email already exists
    let customer = await Customer.findOne({ email: lead.email });
    if (!customer) {
      customer = new Customer({
        organizationId: req.organizationId || null,
        account: account ? account._id : null,
        name: lead.name,
        email: lead.email,
        phone: lead.phone || '',
        source: lead.source || '',
        tags: lead.company ? [lead.company] : [],
        status: 'active'
      });
      await customer.save();
    } else if (account && !customer.account) {
      customer.account = account._id;
      await customer.save();
    }

    lead.status = 'converted';
    lead.convertedToCustomer = customer._id;
    lead.updatedAt = Date.now();
    await lead.save();

    let deal = null;
    if (req.body?.createDeal) {
      deal = await Deal.create({
        organizationId: req.organizationId || null,
        title: req.body.dealTitle || `${lead.company || lead.name} - Opportunity`,
        value: Number(req.body.dealValue) || 0,
        customer: customer._id,
        account: account ? account._id : null,
        lead: lead._id,
        assignedTo: lead.assignedTo || req.user?.id,
        stage: 'prospecting',
      });
    }

    await recordAudit({ action: 'UPDATE', entity: 'Lead', entityId: lead._id, details: `Converted lead "${lead.name}"`, req });

    await logActivity({
      type: 'lead_converted',
      description: `Lead "${lead.name}" converted to customer${deal ? ` with deal "${deal.title}"` : ''}`,
      model: 'Customer',
      id: customer._id,
      performedBy: req.user?.id,
      metadata: { leadId: lead._id, dealId: deal?._id },
    });

    await notifyUser({
      userId: lead.assignedTo || req.user?.id,
      message: `Lead "${lead.name}" converted to customer`,
      type: 'success',
    });

    res.json({ lead, customer, deal });
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

module.exports = router;
