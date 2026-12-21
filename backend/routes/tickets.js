const express = require('express');
const crypto = require('crypto');
const rateLimit = require('express-rate-limit');
const auth = require('../middleware/auth');
const { authorizePermissions } = require('../middleware/roleAuth');
const Ticket = require('../models/Ticket');
const SlaPolicy = require('../models/SlaPolicy');
const Customer = require('../models/Customer');
const User = require('../models/User');
const Organization = require('../models/Organization');
const { createUploader, saveUploadedFile } = require('../config/upload');
const {
  scopeToOrg,
  scopeRecordAccess,
  sanitizeTenantBody,
  assertSameTenant,
  logActivity,
  notifyUser,
  recordAudit,
} = require('../utils/crmAutomation');
const { emitWorkflowEvent } = require('../utils/workflowEngine');

const router = express.Router();

const uploadAttachment = createUploader({
  subfolder: 'tickets',
  maxSizeMB: 10,
  allowedTypes: /jpeg|jpg|png|gif|webp|pdf|doc|docx|xls|xlsx|txt|csv|zip/,
  errorMessage: 'Allowed ticket attachment types: images, pdf, office docs, txt, csv, zip',
});

const DEFAULT_SLA_MINUTES = {
  urgent: { firstResponseMinutes: 30, resolutionMinutes: 240 },
  high: { firstResponseMinutes: 60, resolutionMinutes: 480 },
  medium: { firstResponseMinutes: 240, resolutionMinutes: 1440 },
  low: { firstResponseMinutes: 480, resolutionMinutes: 2880 },
};

async function computeSlaForTicket(organizationId, priority = 'medium', baseDate = new Date()) {
  const orgQuery = organizationId
    ? { organizationId, priority, isActive: true }
    : { $or: [{ organizationId: null }, { organizationId: { $exists: false } }], priority, isActive: true };
  const policy = await SlaPolicy.findOne(orgQuery).sort({ updatedAt: -1 });
  const defaults = DEFAULT_SLA_MINUTES[priority] || DEFAULT_SLA_MINUTES.medium;
  const firstResponseMinutesTarget = policy ? policy.firstResponseMinutes : defaults.firstResponseMinutes;
  const resolutionMinutesTarget = policy ? policy.resolutionMinutes : defaults.resolutionMinutes;

  return {
    policyId: policy ? policy._id : null,
    firstResponseMinutesTarget,
    resolutionMinutesTarget,
    firstResponseDueAt: new Date(baseDate.getTime() + firstResponseMinutesTarget * 60 * 1000),
    resolutionDueAt: new Date(baseDate.getTime() + resolutionMinutesTarget * 60 * 1000),
    firstResponseBreached: false,
    resolutionBreached: false,
  };
}

async function resolveOrCreateCustomer(organizationId, { email, name }) {
  const cleanEmail = (email || '').trim().toLowerCase();
  const scope = organizationId ? { organizationId } : { $or: [{ organizationId: null }, { organizationId: { $exists: false } }] };
  if (cleanEmail) {
    const existing = await Customer.findOne({ ...scope, email: cleanEmail });
    if (existing) return existing;
  }
  return Customer.create({
    organizationId: organizationId || null,
    name: (name || cleanEmail.split('@')[0] || 'Portal Customer').trim(),
    email: cleanEmail || `portal-${Date.now()}@example.com`,
    status: 'active',
  });
}

// ==========================================
// SLA Policy Configuration
// ==========================================
router.get('/sla-policies', [auth, authorizePermissions('tickets.read')], async (req, res) => {
  try {
    const policies = await SlaPolicy.find(scopeToOrg(req, {}))
      .populate('escalateToUser', 'name email')
      .sort({ priority: 1, createdAt: -1 });
    res.json(policies);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

router.post('/sla-policies', [auth, authorizePermissions('tickets.update')], async (req, res) => {
  try {
    const cleanBody = sanitizeTenantBody(req.body);
    if (!cleanBody.name || !cleanBody.priority) {
      return res.status(400).json({ msg: 'name and priority are required' });
    }
    if (cleanBody.escalateToUser) {
      await assertSameTenant(req, User, cleanBody.escalateToUser, 'Escalation user');
    }
    const policy = await SlaPolicy.create({
      ...cleanBody,
      organizationId: req.organizationId || null,
    });
    res.status(201).json(policy);
  } catch (err) {
    console.error(err.message);
    if (err.status) return res.status(err.status).json({ msg: err.message });
    res.status(500).json({ msg: 'Server error' });
  }
});

router.put('/sla-policies/:policyId', [auth, authorizePermissions('tickets.update')], async (req, res) => {
  try {
    const cleanBody = sanitizeTenantBody(req.body);
    if (cleanBody.escalateToUser) {
      await assertSameTenant(req, User, cleanBody.escalateToUser, 'Escalation user');
    }
    const policy = await SlaPolicy.findOneAndUpdate(
      scopeToOrg(req, { _id: req.params.policyId }),
      { $set: cleanBody },
      { returnDocument: 'after' }
    );
    if (!policy) return res.status(404).json({ msg: 'SLA policy not found' });
    res.json(policy);
  } catch (err) {
    console.error(err.message);
    if (err.status) return res.status(err.status).json({ msg: err.message });
    res.status(500).json({ msg: 'Server error' });
  }
});

router.delete('/sla-policies/:policyId', [auth, authorizePermissions('tickets.delete')], async (req, res) => {
  try {
    const policy = await SlaPolicy.findOneAndDelete(scopeToOrg(req, { _id: req.params.policyId }));
    if (!policy) return res.status(404).json({ msg: 'SLA policy not found' });
    res.json({ msg: 'SLA policy deleted' });
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

// ==========================================
// Support Performance Dashboard
// ==========================================
router.get('/reports/performance', [auth, authorizePermissions('tickets.read')], async (req, res) => {
  try {
    const tickets = await Ticket.find(scopeToOrg(req, {}))
      .populate('assignedTo', 'name email')
      .lean();

    const now = new Date();
    const total = tickets.length;
    const statusCounts = {
      open: 0,
      in_progress: 0,
      waiting_on_customer: 0,
      escalated: 0,
      resolved: 0,
      closed: 0,
      reopened: 0,
    };
    const byPriority = { low: 0, medium: 0, high: 0, urgent: 0 };
    const categoryMap = {};
    const agentMap = {};

    let firstRespSum = 0;
    let firstRespCount = 0;
    let resolutionSum = 0;
    let resolutionCount = 0;
    let slaCompliantCount = 0;
    let slaEvaluatedCount = 0;
    let csatSum = 0;
    let csatCount = 0;
    const csatDistribution = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    let breachedCount = 0;

    for (const t of tickets) {
      statusCounts[t.status] = (statusCounts[t.status] || 0) + 1;
      byPriority[t.priority] = (byPriority[t.priority] || 0) + 1;
      const cat = t.category || 'General';
      categoryMap[cat] = (categoryMap[cat] || 0) + 1;

      if (typeof t.firstResponseMinutes === 'number') {
        firstRespSum += t.firstResponseMinutes;
        firstRespCount += 1;
      }
      if (typeof t.resolutionMinutes === 'number') {
        resolutionSum += t.resolutionMinutes;
        resolutionCount += 1;
      }

      const isClosed = t.status === 'resolved' || t.status === 'closed';
      const firstBreached =
        t.sla?.firstResponseBreached ||
        (!t.firstResponseAt && t.sla?.firstResponseDueAt && now > new Date(t.sla.firstResponseDueAt));
      const resBreached =
        t.sla?.resolutionBreached ||
        (!isClosed && t.sla?.resolutionDueAt && now > new Date(t.sla.resolutionDueAt));

      if (firstBreached || resBreached) breachedCount += 1;
      if (t.sla?.resolutionDueAt) {
        slaEvaluatedCount += 1;
        if (!firstBreached && !resBreached) slaCompliantCount += 1;
      }

      if (t.csat && typeof t.csat.rating === 'number' && t.csat.rating >= 1) {
        csatSum += t.csat.rating;
        csatCount += 1;
        csatDistribution[t.csat.rating] = (csatDistribution[t.csat.rating] || 0) + 1;
      }

      if (t.assignedTo) {
        const aid = String(t.assignedTo._id || t.assignedTo);
        if (!agentMap[aid]) {
          agentMap[aid] = {
            agentId: aid,
            name: t.assignedTo.name || 'Agent',
            total: 0,
            resolved: 0,
            open: 0,
          };
        }
        agentMap[aid].total += 1;
        if (isClosed) agentMap[aid].resolved += 1;
        else agentMap[aid].open += 1;
      }
    }

    res.json({
      total,
      statusCounts,
      byPriority,
      byCategory: Object.entries(categoryMap).map(([category, count]) => ({ category, count })),
      byAgent: Object.values(agentMap),
      avgFirstResponseMinutes: firstRespCount ? Math.round(firstRespSum / firstRespCount) : 0,
      avgResolutionMinutes: resolutionCount ? Math.round(resolutionSum / resolutionCount) : 0,
      slaComplianceRate: slaEvaluatedCount ? Math.round((slaCompliantCount / slaEvaluatedCount) * 100) : 100,
      breachedCount,
      csatAverage: csatCount ? Number((csatSum / csatCount).toFixed(2)) : 0,
      csatCount,
      csatDistribution,
    });
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

// ==========================================
// Escalation Rules Execution (SLA Breach Scan)
// ==========================================
router.post('/escalate-breached', [auth, authorizePermissions('tickets.update')], async (req, res) => {
  try {
    const now = new Date();
    const candidates = await Ticket.find(
      scopeToOrg(req, {
        status: { $in: ['open', 'in_progress', 'waiting_on_customer', 'reopened'] },
        $or: [
          { firstResponseAt: null, 'sla.firstResponseDueAt': { $lt: now } },
          { 'sla.resolutionDueAt': { $lt: now } },
        ],
      })
    );

    const managers = await User.find(
      scopeToOrg(req, { role: { $in: ['admin', 'org_owner', 'manager', 'ceo'] }, isActive: true })
    ).select('_id');

    const escalatedIds = [];
    for (const ticket of candidates) {
      const firstBreached = !ticket.firstResponseAt && ticket.sla?.firstResponseDueAt && now > ticket.sla.firstResponseDueAt;
      const resBreached = ticket.sla?.resolutionDueAt && now > ticket.sla.resolutionDueAt;
      if (!firstBreached && !resBreached) continue;

      const prevStatus = ticket.status;
      ticket.sla.firstResponseBreached = Boolean(firstBreached || ticket.sla.firstResponseBreached);
      ticket.sla.resolutionBreached = Boolean(resBreached || ticket.sla.resolutionBreached);
      ticket.status = 'escalated';
      ticket.priority = 'urgent';
      ticket.escalatedAt = now;
      ticket.escalationReason = firstBreached ? 'First response SLA breached' : 'Resolution SLA breached';
      ticket.statusHistory.push({
        from: prevStatus,
        to: 'escalated',
        changedBy: req.user.id,
        reason: ticket.escalationReason,
        changedAt: now,
      });
      await ticket.save();
      escalatedIds.push(ticket._id);

      for (const mgr of managers) {
        await notifyUser({
          organizationId: ticket.organizationId || null,
          userId: mgr._id,
          type: 'warning',
          message: `Ticket ${ticket.ticketNumber} escalated (${ticket.escalationReason})`,
        });
      }
    }

    res.json({ escalatedCount: escalatedIds.length, escalatedIds });
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

const portalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 25,
  standardHeaders: true,
  legacyHeaders: false,
  message: { msg: 'Too many ticket submissions, please try again later.' },
});

function verifyInboundEmailAuth(req) {
  const secret = process.env.INBOUND_EMAIL_SECRET;
  if (!secret) return false;
  const headerToken = req.header('x-inbound-secret') || '';
  if (headerToken && headerToken.length === secret.length) {
    return crypto.timingSafeEqual(Buffer.from(headerToken), Buffer.from(secret));
  }
  const sig = req.header('x-inbound-signature') || '';
  if (!sig) return false;
  const expected = crypto.createHmac('sha256', secret).update(JSON.stringify(req.body || {})).digest('hex');
  return sig.length === expected.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
}

// ==========================================
// Web Portal Ticket Submission (Public/Tenant-Scoped, Rate-Limited)
// ==========================================
router.post('/portal', portalLimiter, async (req, res) => {
  try {
    const { organizationSlug, name, email, subject, description, category, priority } = req.body;
    if (!subject || !description || !email) {
      return res.status(400).json({ msg: 'email, subject, and description are required' });
    }

    let orgId = null;
    if (organizationSlug) {
      const org = await Organization.findOne({ slug: organizationSlug.toLowerCase(), isActive: true }).select('_id');
      if (!org) return res.status(404).json({ msg: 'Organization portal not found' });
      orgId = org._id;
    }

    const customer = await resolveOrCreateCustomer(orgId, { email, name });
    const sla = await computeSlaForTicket(orgId, priority || 'medium');

    const ticket = await Ticket.create({
      organizationId: orgId,
      subject,
      description,
      customer: customer._id,
      requesterName: customer.name,
      requesterEmail: customer.email,
      channel: 'web_portal',
      category: category || 'General',
      queue: category || 'General',
      priority: priority || 'medium',
      sla,
      statusHistory: [{ from: null, to: 'open', reason: 'Submitted via web portal' }],
    });

    await logActivity({
      organizationId: orgId,
      type: 'ticket_created',
      description: `Portal ticket ${ticket.ticketNumber} created: ${ticket.subject}`,
      model: 'Customer',
      id: customer._id,
    });

    res.status(201).json({
      ticketNumber: ticket.ticketNumber,
      _id: ticket._id,
      status: ticket.status,
      sla: ticket.sla,
    });
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

// ==========================================
// Email-to-Ticket Inbound Webhook (Secret / HMAC Verified + Rate-Limited)
// ==========================================
router.post('/inbound-email', portalLimiter, async (req, res) => {
  try {
    if (!verifyInboundEmailAuth(req)) {
      return res.status(401).json({ msg: 'Unauthorized inbound email webhook' });
    }
    const { from, fromName, subject, text, html, organizationSlug, attachments } = req.body;
    if (!from || !subject) {
      return res.status(400).json({ msg: 'from and subject are required' });
    }

    let orgId = null;
    if (organizationSlug) {
      const org = await Organization.findOne({ slug: organizationSlug.toLowerCase(), isActive: true }).select('_id');
      if (!org) return res.status(404).json({ msg: 'Organization not found' });
      orgId = org._id;
    }

    const bodyText = (text || html || '(No message body)').toString();
    const ticketMatch = subject.match(/\b(TK-\d{6}-\d{4})\b/i);

    if (ticketMatch) {
      const scope = orgId ? { organizationId: orgId } : { $or: [{ organizationId: null }, { organizationId: { $exists: false } }] };
      const existing = await Ticket.findOne({ ...scope, ticketNumber: ticketMatch[1].toUpperCase() });
      if (existing) {
        const prevStatus = existing.status;
        existing.messages.push({
          sender: null,
          senderName: fromName || from,
          senderType: 'email',
          message: bodyText,
          isInternal: false,
          attachments: Array.isArray(attachments) ? attachments : [],
        });
        if (existing.status === 'resolved' || existing.status === 'closed' || existing.status === 'waiting_on_customer') {
          existing.status = existing.status === 'waiting_on_customer' ? 'open' : 'reopened';
          if (existing.status === 'reopened') {
            existing.reopenedAt = new Date();
            existing.reopenCount = (existing.reopenCount || 0) + 1;
          }
          existing.statusHistory.push({
            from: prevStatus,
            to: existing.status,
            reason: 'Customer email reply received',
          });
        }
        await existing.save();
        return res.json({ mode: 'reply_appended', ticketNumber: existing.ticketNumber, _id: existing._id });
      }
    }

    const customer = await resolveOrCreateCustomer(orgId, { email: from, name: fromName });
    const sla = await computeSlaForTicket(orgId, 'medium');
    const ticket = await Ticket.create({
      organizationId: orgId,
      subject,
      description: bodyText,
      customer: customer._id,
      requesterName: customer.name,
      requesterEmail: customer.email,
      channel: 'email',
      category: 'General',
      queue: 'General',
      priority: 'medium',
      attachments: Array.isArray(attachments) ? attachments : [],
      sla,
      statusHistory: [{ from: null, to: 'open', reason: 'Created via inbound email' }],
    });

    res.status(201).json({ mode: 'ticket_created', ticketNumber: ticket.ticketNumber, _id: ticket._id });
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

// ==========================================
// Ticket CRUD & Queues
// ==========================================
router.get('/', [auth, authorizePermissions('tickets.read')], async (req, res) => {
  try {
    const { status, priority, customer, category, queue, scope, assignedTo, search, slaBreached } = req.query;
    let query = scopeRecordAccess(req, scopeToOrg(req, {}), 'assignedTo');

    if (status && status !== 'all') query.status = status;
    if (priority && priority !== 'all') query.priority = priority;
    if (customer) query.customer = customer;
    if (category && category !== 'all') query.category = category;
    if (queue && queue !== 'all') query.queue = queue;
    if (assignedTo) query.assignedTo = assignedTo;

    if (scope === 'mine') {
      query.assignedTo = req.user.id;
    } else if (scope === 'unassigned') {
      query.assignedTo = null;
    } else if (scope === 'team' && req.user.teamId) {
      query.teamId = req.user.teamId;
    }

    if (slaBreached === 'true') {
      query.$or = [
        { 'sla.firstResponseBreached': true },
        { 'sla.resolutionBreached': true },
      ];
    }

    if (search) {
      const regex = { $regex: search, $options: 'i' };
      query.$and = [
        ...(query.$and || []),
        { $or: [{ subject: regex }, { ticketNumber: regex }, { description: regex }, { requesterEmail: regex }] },
      ];
    }

    const tickets = await Ticket.find(query)
      .populate('customer', 'name email phone')
      .populate('assignedTo', 'name email')
      .sort({ createdAt: -1 });
    res.json(tickets);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

router.get('/:id', [auth, authorizePermissions('tickets.read')], async (req, res) => {
  try {
    const query = scopeRecordAccess(req, scopeToOrg(req, { _id: req.params.id }), 'assignedTo');
    const ticket = await Ticket.findOne(query)
      .populate('customer', 'name email phone')
      .populate('assignedTo', 'name email')
      .populate('messages.sender', 'name avatar email')
      .populate('sla.policyId', 'name firstResponseMinutes resolutionMinutes');
    if (!ticket) return res.status(404).json({ msg: 'Ticket not found' });
    res.json(ticket);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

router.post('/', [auth, authorizePermissions('tickets.create')], async (req, res) => {
  try {
    const cleanBody = sanitizeTenantBody(req.body);
    let customerId = cleanBody.customer;

    if (customerId) {
      await assertSameTenant(req, Customer, customerId, 'Customer');
    } else if (cleanBody.requesterEmail) {
      const cust = await resolveOrCreateCustomer(req.organizationId || null, {
        email: cleanBody.requesterEmail,
        name: cleanBody.requesterName,
      });
      customerId = cust._id;
    } else {
      return res.status(400).json({ msg: 'customer or requesterEmail is required' });
    }

    if (cleanBody.assignedTo) {
      await assertSameTenant(req, User, cleanBody.assignedTo, 'Assigned user');
    }

    const sla = await computeSlaForTicket(req.organizationId || null, cleanBody.priority || 'medium');
    const ticket = await Ticket.create({
      ...cleanBody,
      customer: customerId,
      organizationId: req.organizationId || null,
      teamId: cleanBody.teamId || req.user.teamId || null,
      sla,
      statusHistory: [{ from: null, to: cleanBody.status || 'open', changedBy: req.user.id, reason: 'Created' }],
    });

    if (ticket.assignedTo) {
      await notifyUser({
        organizationId: req.organizationId || null,
        userId: ticket.assignedTo,
        type: 'info',
        message: `New ticket assigned: ${ticket.ticketNumber} (${ticket.subject})`,
      });
    }

    await logActivity({
      organizationId: req.organizationId || null,
      type: 'ticket_created',
      description: `Ticket ${ticket.ticketNumber} created`,
      model: 'Customer',
      id: customerId,
      performedBy: req.user.id,
    });
    await emitWorkflowEvent({ organizationId: ticket.organizationId, trigger: 'ticket.created', payload: ticket });

    const populated = await Ticket.findById(ticket._id)
      .populate('customer', 'name email')
      .populate('assignedTo', 'name email');
    res.status(201).json(populated);
  } catch (err) {
    console.error(err.message);
    if (err.status) return res.status(err.status).json({ msg: err.message });
    res.status(500).json({ msg: 'Server error' });
  }
});

router.put('/:id', [auth, authorizePermissions('tickets.update')], async (req, res) => {
  try {
    const updates = sanitizeTenantBody(req.body);
    const existing = await Ticket.findOne(scopeRecordAccess(req, scopeToOrg(req, { _id: req.params.id }), 'assignedTo'));
    if (!existing) return res.status(404).json({ msg: 'Ticket not found' });

    if (updates.customer) await assertSameTenant(req, Customer, updates.customer, 'Customer');
    if (updates.assignedTo) await assertSameTenant(req, User, updates.assignedTo, 'Assigned user');

    const prevStatus = existing.status;
    const prevAssigned = existing.assignedTo ? String(existing.assignedTo) : null;
    const now = new Date();

    if (updates.priority && updates.priority !== existing.priority) {
      const nextSla = await computeSlaForTicket(existing.organizationId, updates.priority, existing.createdAt);
      existing.sla = {
        ...nextSla,
        firstResponseBreached: Boolean(existing.sla?.firstResponseBreached),
        resolutionBreached: Boolean(existing.sla?.resolutionBreached),
      };
    }

    if (updates.status && updates.status !== prevStatus) {
      existing.statusHistory.push({
        from: prevStatus,
        to: updates.status,
        changedBy: req.user.id,
        reason: updates.statusReason || '',
        changedAt: now,
      });

      if (updates.status === 'resolved' && !existing.resolvedAt) {
        existing.resolvedAt = now;
        existing.resolutionMinutes = Math.max(1, Math.round((now.getTime() - existing.createdAt.getTime()) / 60000));
        if (existing.sla?.resolutionDueAt && now > existing.sla.resolutionDueAt) {
          existing.sla.resolutionBreached = true;
        }
      }
      if (updates.status === 'closed') {
        existing.closedAt = now;
        if (!existing.resolvedAt) {
          existing.resolvedAt = now;
          existing.resolutionMinutes = Math.max(1, Math.round((now.getTime() - existing.createdAt.getTime()) / 60000));
        }
      }
      if (updates.status === 'reopened') {
        existing.reopenedAt = now;
        existing.reopenCount = (existing.reopenCount || 0) + 1;
      }
    }

    const allowedFields = ['subject', 'description', 'status', 'priority', 'category', 'queue', 'assignedTo', 'teamId', 'tags'];
    for (const field of allowedFields) {
      if (updates[field] !== undefined) {
        existing[field] = updates[field];
      }
    }

    await existing.save();

    if (updates.assignedTo && String(updates.assignedTo) !== prevAssigned) {
      await notifyUser({
        organizationId: existing.organizationId || null,
        userId: updates.assignedTo,
        type: 'info',
        message: `Ticket ${existing.ticketNumber} assigned to you`,
      });
    }

    const populated = await Ticket.findById(existing._id)
      .populate('customer', 'name email phone')
      .populate('assignedTo', 'name email')
      .populate('messages.sender', 'name avatar');

    res.json(populated);
  } catch (err) {
    console.error(err.message);
    if (err.status) return res.status(err.status).json({ msg: err.message });
    res.status(500).json({ msg: 'Server error' });
  }
});

// Add message (customer-facing reply or internal note)
router.post('/:id/messages', [auth, authorizePermissions('tickets.update')], async (req, res) => {
  try {
    const { message, isInternal = false, senderType = 'agent', attachments = [] } = req.body;
    if (!message || !message.trim()) {
      return res.status(400).json({ msg: 'Message is required' });
    }
    const ticket = await Ticket.findOne(scopeRecordAccess(req, scopeToOrg(req, { _id: req.params.id }), 'assignedTo'));
    if (!ticket) return res.status(404).json({ msg: 'Ticket not found' });

    const now = new Date();
    ticket.messages.push({
      sender: req.user.id,
      senderName: req.user.name || 'Agent',
      senderType,
      message: message.trim(),
      isInternal: Boolean(isInternal),
      attachments: Array.isArray(attachments) ? attachments : [],
      createdAt: now,
    });

    // Track First Response Time on first public agent reply
    if (!isInternal && senderType === 'agent' && !ticket.firstResponseAt) {
      ticket.firstResponseAt = now;
      ticket.firstResponseMinutes = Math.max(1, Math.round((now.getTime() - ticket.createdAt.getTime()) / 60000));
      if (ticket.sla?.firstResponseDueAt && now > ticket.sla.firstResponseDueAt) {
        ticket.sla.firstResponseBreached = true;
      }
    }

    // Reopen if customer replies on resolved/closed ticket
    if (!isInternal && senderType === 'customer' && (ticket.status === 'resolved' || ticket.status === 'closed')) {
      const prevStatus = ticket.status;
      ticket.status = 'reopened';
      ticket.reopenedAt = now;
      ticket.reopenCount = (ticket.reopenCount || 0) + 1;
      ticket.statusHistory.push({
        from: prevStatus,
        to: 'reopened',
        changedBy: req.user.id,
        reason: 'Customer reply received',
        changedAt: now,
      });
    } else if (!isInternal && senderType === 'agent' && ticket.status === 'open') {
      ticket.status = 'in_progress';
      ticket.statusHistory.push({
        from: 'open',
        to: 'in_progress',
        changedBy: req.user.id,
        reason: 'Agent replied',
        changedAt: now,
      });
    }

    await ticket.save();

    const updatedTicket = await Ticket.findById(ticket._id)
      .populate('customer', 'name email phone')
      .populate('assignedTo', 'name email')
      .populate('messages.sender', 'name avatar');

    res.json(updatedTicket);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

// Upload attachment to ticket
router.post('/:id/attachments', [auth, authorizePermissions('tickets.update'), uploadAttachment.single('file')], async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ msg: 'Please upload a file' });
    const ticket = await Ticket.findOne(scopeRecordAccess(req, scopeToOrg(req, { _id: req.params.id }), 'assignedTo'));
    if (!ticket) return res.status(404).json({ msg: 'Ticket not found' });

    const uploaded = await saveUploadedFile(req.file, 'tickets');
    ticket.attachments.push({
      name: req.file.originalname,
      url: uploaded.url,
      mimeType: req.file.mimetype,
      size: req.file.size,
      uploadedBy: req.user.id,
    });
    await ticket.save();
    res.json(ticket);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

// Manual Escalate
router.post('/:id/escalate', [auth, authorizePermissions('tickets.update')], async (req, res) => {
  try {
    const ticket = await Ticket.findOne(scopeRecordAccess(req, scopeToOrg(req, { _id: req.params.id }), 'assignedTo'));
    if (!ticket) return res.status(404).json({ msg: 'Ticket not found' });

    const prevStatus = ticket.status;
    const now = new Date();
    ticket.status = 'escalated';
    ticket.priority = 'urgent';
    ticket.escalatedAt = now;
    ticket.escalationReason = req.body.reason || 'Manually escalated by support';
    ticket.statusHistory.push({
      from: prevStatus,
      to: 'escalated',
      changedBy: req.user.id,
      reason: ticket.escalationReason,
      changedAt: now,
    });
    await ticket.save();

    await recordAudit({
      organizationId: ticket.organizationId,
      userId: req.user.id,
      action: 'ticket.escalate',
      entity: 'Ticket',
      entityId: ticket._id,
      details: ticket.escalationReason,
      req,
    });

    res.json(ticket);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

// Reopen Ticket
router.post('/:id/reopen', [auth, authorizePermissions('tickets.update')], async (req, res) => {
  try {
    const ticket = await Ticket.findOne(scopeRecordAccess(req, scopeToOrg(req, { _id: req.params.id }), 'assignedTo'));
    if (!ticket) return res.status(404).json({ msg: 'Ticket not found' });

    const prevStatus = ticket.status;
    const now = new Date();
    ticket.status = 'reopened';
    ticket.reopenedAt = now;
    ticket.reopenCount = (ticket.reopenCount || 0) + 1;
    ticket.statusHistory.push({
      from: prevStatus,
      to: 'reopened',
      changedBy: req.user.id,
      reason: req.body.reason || 'Ticket reopened',
      changedAt: now,
    });
    await ticket.save();
    res.json(ticket);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

// Customer Satisfaction Rating (CSAT)
router.post('/:id/csat', [auth, authorizePermissions('tickets.read')], async (req, res) => {
  try {
    const rating = Number(req.body.rating);
    if (!Number.isFinite(rating) || rating < 1 || rating > 5) {
      return res.status(400).json({ msg: 'Rating must be between 1 and 5' });
    }
    const ticket = await Ticket.findOne(scopeToOrg(req, { _id: req.params.id }));
    if (!ticket) return res.status(404).json({ msg: 'Ticket not found' });

    ticket.csat = {
      rating,
      comment: (req.body.comment || '').trim(),
      submittedAt: new Date(),
    };
    await ticket.save();
    res.json(ticket);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

module.exports = router;
