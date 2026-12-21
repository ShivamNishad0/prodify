const express = require('express');
const { Parser } = require('json2csv');
const auth = require('../middleware/auth');
const { authorizePermissions } = require('../middleware/roleAuth');
const Lead = require('../models/Lead');
const Customer = require('../models/Customer');
const Account = require('../models/Account');
const Deal = require('../models/Deal');
const Task = require('../models/Task');
const { emitWorkflowEvent } = require('../utils/workflowEngine');
const {
  logActivity,
  notifyUser,
  scopeToOrg,
  scopeRecordAccess,
  sanitizeTenantBody,
  recordAudit,
} = require('../utils/crmAutomation');

const router = express.Router();

const FREE_EMAIL_DOMAINS = new Set(['gmail.com', 'yahoo.com', 'hotmail.com', 'outlook.com', 'icloud.com']);

function calculateLeadScore({ email, company, phone, source, status, qualification }) {
  let score = 10;
  const domain = String(email || '').split('@')[1]?.toLowerCase();
  if (domain && !FREE_EMAIL_DOMAINS.has(domain)) score += 15;
  if (company) score += 10;
  if (phone) score += 5;

  const sourceBonus = {
    referral: 25,
    website: 15,
    landing_page: 20,
    whatsapp: 15,
    ads: 15,
    social_media: 10,
    email_campaign: 10,
    cold_call: 5,
    other: 0,
  };
  score += sourceBonus[source] || 0;

  const statusBonus = {
    qualified: 30,
    converted: 30,
    contacted: 15,
    nurturing: 10,
    attempted: 5,
    new: 5,
    unqualified: -10,
    lost: -20,
  };
  score += statusBonus[status] || 0;

  if (qualification?.decisionMaker) score += 10;
  if (Number(qualification?.budget) > 0) score += 10;

  return Math.max(0, Math.min(100, score));
}

// Export leads to CSV (must be before /:id)
router.get('/export', [auth, authorizePermissions('leads.read')], async (req, res) => {
  try {
    const query = scopeRecordAccess(req, {}, 'assignedTo');
    const leads = await Lead.find(query).populate('assignedTo', 'name').lean();
    const rows = leads.map((l) => ({
      Name: l.name,
      Email: l.email,
      Phone: l.phone || '',
      Company: l.company || '',
      Source: l.source,
      Status: l.status,
      Priority: l.priority || 'medium',
      Score: l.score || 0,
      Owner: l.assignedTo?.name || '',
      CreatedAt: l.createdAt,
    }));

    const parser = new Parser();
    const csv = rows.length ? parser.parse(rows) : 'Name,Email,Phone,Company,Source,Status,Priority,Score,Owner,CreatedAt\n';
    res.header('Content-Type', 'text/csv');
    res.attachment(`leads_export_${new Date().toISOString().split('T')[0]}.csv`);
    return res.send(csv);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Get all leads with filters (supports optional ?page=&limit=&search=)
router.get('/', [auth, authorizePermissions('leads.read')], async (req, res) => {
  try {
    const { status, source, assignedTo, priority, search, page, limit } = req.query;
    const query = scopeRecordAccess(req, {}, 'assignedTo');
    if (status) query.status = status;
    if (source) query.source = source;
    if (assignedTo) query.assignedTo = assignedTo;
    if (priority) query.priority = priority;
    if (search) {
      const regex = { $regex: search, $options: 'i' };
      query.$or = [{ name: regex }, { email: regex }, { company: regex }, { phone: regex }];
    }

    const baseQuery = Lead.find(query)
      .populate('assignedTo', 'name email')
      .populate('convertedToCustomer', 'name')
      .sort({ createdAt: -1 });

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
    const lead = await Lead.findOne(scopeRecordAccess(req, { _id: req.params.id }, 'assignedTo'))
      .populate('assignedTo', 'name email')
      .populate('convertedToCustomer', 'name email')
      .populate('statusHistory.changedBy', 'name')
      .populate('assignmentHistory.to', 'name');
    if (!lead) return res.status(404).json({ msg: 'Lead not found' });
    res.json(lead);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Create lead (with duplicate detection + auto-scoring + lifecycle history)
router.post('/', [auth, authorizePermissions('leads.create')], async (req, res) => {
  try {
    const clean = sanitizeTenantBody(req.body);
    const { name, email, phone, company, source, status, score, assignedTo, notes, priority, designation, industry, location, qualification, allowDuplicate } = clean;

    if (!name || !email) {
      return res.status(400).json({ msg: 'Name and email are required' });
    }

    if (!allowDuplicate) {
      const dupOr = [{ email: email.toLowerCase().trim() }];
      if (phone) dupOr.push({ phone: phone.trim() });
      const existing = await Lead.findOne(scopeToOrg(req, { $or: dupOr })).select('_id name email');
      if (existing) {
        return res.status(409).json({
          msg: `Duplicate lead detected (${existing.name} - ${existing.email})`,
          existingLeadId: existing._id,
        });
      }
    }

    const computedScore = score !== undefined && score !== null && score !== ''
      ? Number(score)
      : calculateLeadScore({ email, company, phone, source, status, qualification });

    const lead = new Lead({
      organizationId: req.organizationId || null,
      name,
      email,
      phone: phone || '',
      company: company || '',
      designation: designation || '',
      industry: industry || '',
      location: location || '',
      priority: priority || 'medium',
      source: source || 'website',
      status: status || 'new',
      score: computedScore,
      assignedTo: assignedTo || null,
      notes: notes || '',
      qualification: qualification || {},
      statusHistory: [{ status: status || 'new', changedBy: req.user.id, note: 'Lead created' }],
      assignmentHistory: assignedTo ? [{ from: null, to: assignedTo, changedBy: req.user.id }] : [],
    });

    await lead.save();

    if (lead.assignedTo && String(lead.assignedTo) !== String(req.user?.id)) {
      await notifyUser({
        organizationId: req.organizationId || null,
        userId: lead.assignedTo,
        message: `New lead assigned to you: ${lead.name}`,
        type: 'info',
      });
    }

    await recordAudit({ action: 'CREATE', entity: 'Lead', entityId: lead._id, details: `Created lead "${lead.name}"`, req });
    await emitWorkflowEvent({ organizationId: lead.organizationId, trigger: 'lead.created', payload: lead });
    res.status(201).json(lead);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Bulk import leads (skips duplicates in same org)
router.post('/import', [auth, authorizePermissions('leads.create')], async (req, res) => {
  try {
    const rawLeads = Array.isArray(req.body.leads) ? req.body.leads : [];
    if (rawLeads.length === 0) {
      return res.status(400).json({ msg: 'No leads provided for import' });
    }

    let importedCount = 0;
    let skippedDuplicates = 0;

    for (const item of rawLeads) {
      if (!item.name || !item.email) continue;
      const emailLower = String(item.email).toLowerCase().trim();
      const exists = await Lead.findOne(scopeToOrg(req, { email: emailLower })).select('_id');
      if (exists) {
        skippedDuplicates += 1;
        continue;
      }

      const source = item.source || 'other';
      const status = item.status || 'new';
      await Lead.create({
        organizationId: req.organizationId || null,
        name: String(item.name).trim(),
        email: emailLower,
        phone: item.phone || '',
        company: item.company || '',
        source,
        status,
        priority: item.priority || 'medium',
        score: calculateLeadScore({ email: emailLower, company: item.company, phone: item.phone, source, status }),
        assignedTo: req.user.id,
        statusHistory: [{ status, changedBy: req.user.id, note: 'Imported via CSV' }],
      });
      importedCount += 1;
    }

    await recordAudit({ action: 'CREATE', entity: 'Lead', details: `Imported ${importedCount} leads (${skippedDuplicates} duplicates skipped)`, req });
    res.json({ importedCount, skippedDuplicates });
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Bulk actions: update_status, assign, delete
router.post('/bulk', [auth, authorizePermissions('leads.update')], async (req, res) => {
  try {
    const { ids, action, status, assignedTo } = req.body;
    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ msg: 'Select at least one lead' });
    }

    const filter = scopeRecordAccess(req, { _id: { $in: ids } }, 'assignedTo');

    if (action === 'delete') {
      const result = await Lead.deleteMany(filter);
      return res.json({ msg: `Deleted ${result.deletedCount} lead(s)`, count: result.deletedCount });
    }

    if (action === 'update_status' && status) {
      const result = await Lead.updateMany(filter, {
        $set: { status, updatedAt: Date.now() },
        $push: { statusHistory: { status, changedBy: req.user.id, note: 'Bulk status update' } },
      });
      return res.json({ msg: `Updated ${result.modifiedCount} lead(s)`, count: result.modifiedCount });
    }

    if (action === 'assign') {
      const result = await Lead.updateMany(filter, {
        $set: { assignedTo: assignedTo || null, updatedAt: Date.now() },
        $push: { assignmentHistory: { from: null, to: assignedTo || null, changedBy: req.user.id } },
      });
      if (assignedTo) {
        await notifyUser({
          organizationId: req.organizationId || null,
          userId: assignedTo,
          message: `${result.modifiedCount} lead(s) assigned to you`,
          type: 'info',
        });
      }
      return res.json({ msg: `Assigned ${result.modifiedCount} lead(s)`, count: result.modifiedCount });
    }

    res.status(400).json({ msg: 'Invalid bulk action' });
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Update lead (tracks statusHistory & assignmentHistory)
router.put('/:id', [auth, authorizePermissions('leads.update')], async (req, res) => {
  try {
    const existing = await Lead.findOne(scopeRecordAccess(req, { _id: req.params.id }, 'assignedTo'));
    if (!existing) return res.status(404).json({ msg: 'Lead not found' });

    const clean = sanitizeTenantBody(req.body);
    const {
      name, email, phone, company, source, status, score,
      assignedTo, notes, priority, designation, industry, location, qualification,
    } = clean;

    const computedScore = score !== undefined && score !== null && score !== ''
      ? Number(score)
      : calculateLeadScore({
          email: email ?? existing.email,
          company: company ?? existing.company,
          phone: phone ?? existing.phone,
          source: source ?? existing.source,
          status: status ?? existing.status,
          qualification: qualification ?? existing.qualification,
        });

    const updateOps = {
      $set: {
        ...(name !== undefined && { name }),
        ...(email !== undefined && { email }),
        ...(phone !== undefined && { phone }),
        ...(company !== undefined && { company }),
        ...(designation !== undefined && { designation }),
        ...(industry !== undefined && { industry }),
        ...(location !== undefined && { location }),
        ...(priority !== undefined && { priority }),
        ...(source !== undefined && { source }),
        ...(status !== undefined && { status }),
        ...(assignedTo !== undefined && { assignedTo: assignedTo || null }),
        ...(notes !== undefined && { notes }),
        ...(qualification !== undefined && { qualification }),
        score: computedScore,
        updatedAt: Date.now(),
      },
    };

    const pushOps = {};
    if (status && status !== existing.status) {
      pushOps.statusHistory = { status, changedBy: req.user.id, note: 'Status updated' };
    }
    if (assignedTo !== undefined && String(assignedTo || '') !== String(existing.assignedTo || '')) {
      pushOps.assignmentHistory = { from: existing.assignedTo || null, to: assignedTo || null, changedBy: req.user.id };
    }
    if (Object.keys(pushOps).length > 0) {
      updateOps.$push = pushOps;
    }

    const lead = await Lead.findOneAndUpdate(
      scopeRecordAccess(req, { _id: req.params.id }, 'assignedTo'),
      updateOps,
      { returnDocument: 'after' }
    ).populate('assignedTo', 'name email');

    if (assignedTo && String(assignedTo) !== String(existing.assignedTo || '') && String(assignedTo) !== String(req.user.id)) {
      await notifyUser({
        organizationId: req.organizationId || null,
        userId: assignedTo,
        message: `Lead "${lead.name}" reassigned to you`,
        type: 'info',
      });
    }

    res.json(lead);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Schedule follow-up (sets nextFollowUpAt & creates a CRM Task)
router.post('/:id/follow-up', [auth, authorizePermissions('leads.update')], async (req, res) => {
  try {
    const { dueDate, note } = req.body;
    if (!dueDate) return res.status(400).json({ msg: 'Follow-up date is required' });

    const lead = await Lead.findOneAndUpdate(
      scopeRecordAccess(req, { _id: req.params.id }, 'assignedTo'),
      { $set: { nextFollowUpAt: new Date(dueDate), updatedAt: Date.now() } },
      { returnDocument: 'after' }
    );
    if (!lead) return res.status(404).json({ msg: 'Lead not found' });

    const task = await Task.create({
      organizationId: req.organizationId || lead.organizationId || null,
      title: `Follow up with ${lead.name}${lead.company ? ` (${lead.company})` : ''}`,
      description: note || 'Scheduled lead follow-up',
      type: 'follow_up',
      priority: lead.priority || 'medium',
      dueDate: new Date(dueDate),
      assignedTo: lead.assignedTo || req.user.id,
      relatedTo: { model: 'Lead', id: lead._id },
    });

    res.json({ lead, task });
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Delete lead
router.delete('/:id', [auth, authorizePermissions('leads.delete')], async (req, res) => {
  try {
    const lead = await Lead.findOneAndDelete(scopeRecordAccess(req, { _id: req.params.id }, 'assignedTo'));
    if (!lead) return res.status(404).json({ msg: 'Lead not found' });
    await recordAudit({ action: 'DELETE', entity: 'Lead', entityId: lead._id, details: `Deleted lead "${lead.name}"`, req });
    res.json({ msg: 'Lead deleted' });
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Convert lead to Account + Customer + optional Deal
router.post('/:id/convert', [auth, authorizePermissions('leads.update', 'customers.create')], async (req, res) => {
  try {
    const lead = await Lead.findOne(scopeRecordAccess(req, { _id: req.params.id }, 'assignedTo'));
    if (!lead) return res.status(404).json({ msg: 'Lead not found' });
    if (lead.status === 'converted') return res.status(400).json({ msg: 'Lead is already converted' });

    let account = null;
    if (lead.company) {
      account = await Account.findOne(
        scopeToOrg(req, {
          name: new RegExp(`^${lead.company.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'),
          isDeleted: { $ne: true },
        })
      );
      if (!account) {
        account = await Account.create({
          organizationId: req.organizationId || null,
          name: lead.company,
          industry: lead.industry || '',
          phone: lead.phone || '',
          owner: lead.assignedTo || req.user?.id,
        });
      }
    }

    let customer = await Customer.findOne(scopeToOrg(req, { email: lead.email.toLowerCase().trim(), isDeleted: { $ne: true } }));
    if (!customer) {
      customer = await Customer.create({
        organizationId: req.organizationId || null,
        account: account ? account._id : null,
        name: lead.name,
        email: lead.email,
        phone: lead.phone || '',
        source: lead.source || '',
        tags: lead.company ? [lead.company] : [],
        status: 'active',
      });
    } else if (account && !customer.account) {
      customer.account = account._id;
      await customer.save();
    }

    lead.status = 'converted';
    lead.convertedToCustomer = customer._id;
    lead.convertedAt = new Date();
    lead.convertedBy = req.user.id;
    lead.updatedAt = Date.now();
    lead.statusHistory.push({ status: 'converted', changedBy: req.user.id, note: 'Converted to customer' });
    await lead.save();

    let deal = null;
    if (req.body?.createDeal) {
      deal = await Deal.create({
        organizationId: req.organizationId || null,
        title: req.body.dealTitle || `${lead.company || lead.name} - Opportunity`,
        value: Number(req.body.dealValue) || Number(lead.qualification?.budget) || 0,
        customer: customer._id,
        account: account ? account._id : null,
        lead: lead._id,
        assignedTo: lead.assignedTo || req.user?.id,
        stage: 'prospecting',
      });
    }

    await recordAudit({ action: 'UPDATE', entity: 'Lead', entityId: lead._id, details: `Converted lead "${lead.name}"`, req });
    await logActivity({
      organizationId: req.organizationId || null,
      type: 'lead_converted',
      description: `Lead "${lead.name}" converted to customer${deal ? ` with deal "${deal.title}"` : ''}${lead.notes ? ` — Notes: ${lead.notes}` : ''}`,
      model: 'Customer',
      id: customer._id,
      performedBy: req.user?.id,
      metadata: { leadId: lead._id, dealId: deal?._id },
    });
    await notifyUser({
      organizationId: req.organizationId || null,
      userId: lead.assignedTo || req.user?.id,
      message: `Lead "${lead.name}" converted to customer`,
      type: 'success',
    });

    res.json({ lead, customer, account, deal });
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

module.exports = router;
