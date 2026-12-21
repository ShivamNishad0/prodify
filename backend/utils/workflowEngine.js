const Workflow = require('../models/Workflow');
const WorkflowJob = require('../models/WorkflowJob');
const WorkflowExecutionLog = require('../models/WorkflowExecutionLog');
const Task = require('../models/Task');
const User = require('../models/User');
const Lead = require('../models/Lead');
const Deal = require('../models/Deal');
const Ticket = require('../models/Ticket');
const Order = require('../models/Order');
const CommunicationLog = require('../models/CommunicationLog');
const { notifyUser, logActivity } = require('./crmAutomation');
const { dispatchTenantWebhooks } = require('../routes/webhooks');

const TRIGGER_REGISTRY = [
  { key: 'lead.created', label: 'New Lead Created', entity: 'Lead', fields: ['source', 'status', 'score', 'estimatedValue', 'email'] },
  { key: 'lead.updated', label: 'Lead Updated', entity: 'Lead', fields: ['source', 'status', 'score'] },
  { key: 'deal.won', label: 'Deal Won', entity: 'Deal', fields: ['value', 'stage', 'customer'] },
  { key: 'deal.lost', label: 'Deal Lost', entity: 'Deal', fields: ['value', 'lostReason'] },
  { key: 'order.created', label: 'Order Created', entity: 'Order', fields: ['totalAmount', 'status'] },
  { key: 'invoice.overdue', label: 'Invoice Overdue', entity: 'Invoice', fields: ['invoiceNumber', 'balanceDue', 'totalAmount'] },
  { key: 'invoice.paid', label: 'Invoice Paid', entity: 'Invoice', fields: ['invoiceNumber', 'totalAmount'] },
  { key: 'ticket.created', label: 'Ticket Created', entity: 'Ticket', fields: ['priority', 'category', 'channel'] },
  { key: 'ticket.sla_breached', label: 'Ticket SLA Breached', entity: 'Ticket', fields: ['ticketNumber', 'priority', 'escalationReason'] },
  { key: 'customer.inactive', label: 'Customer Inactive', entity: 'Customer', fields: ['name', 'email', 'segment'] },
  { key: 'scheduled.daily', label: 'Daily Scheduled Check', entity: 'System', fields: [] },
];

function getNestedValue(obj, dotPath) {
  if (!obj || !dotPath) return undefined;
  return String(dotPath)
    .split('.')
    .reduce((acc, key) => (acc && acc[key] !== undefined ? acc[key] : undefined), obj);
}

function interpolate(str, payload) {
  if (typeof str !== 'string') return str;
  return str.replace(/\{\{([^}]+)\}\}/g, (_, path) => {
    const val = getNestedValue(payload, path.trim());
    return val !== undefined && val !== null ? String(val) : '';
  });
}

function evaluateSingleCondition(cond, payload) {
  const actual = getNestedValue(payload, cond.field);
  const expected = cond.value;
  switch (cond.operator) {
    case 'equals':
      return String(actual ?? '').toLowerCase() === String(expected ?? '').toLowerCase();
    case 'not_equals':
      return String(actual ?? '').toLowerCase() !== String(expected ?? '').toLowerCase();
    case 'contains':
      return String(actual ?? '').toLowerCase().includes(String(expected ?? '').toLowerCase());
    case 'gt':
      return Number(actual) > Number(expected);
    case 'lt':
      return Number(actual) < Number(expected);
    case 'gte':
      return Number(actual) >= Number(expected);
    case 'lte':
      return Number(actual) <= Number(expected);
    case 'in': {
      const list = Array.isArray(expected) ? expected : String(expected || '').split(',').map((s) => s.trim().toLowerCase());
      return list.includes(String(actual ?? '').toLowerCase());
    }
    case 'exists':
      return actual !== undefined && actual !== null && actual !== '';
    default:
      return true;
  }
}

function evaluateConditions(conditions = [], payload = {}, logic = 'AND') {
  if (!Array.isArray(conditions) || conditions.length === 0) return true;
  if (logic === 'OR') {
    return conditions.some((c) => evaluateSingleCondition(c, payload));
  }
  return conditions.every((c) => evaluateSingleCondition(c, payload));
}

async function executeAction(action, { organizationId, trigger, payload }) {
  const cfg = action.config || {};
  const orgFilter = organizationId
    ? { organizationId }
    : { $or: [{ organizationId: null }, { organizationId: { $exists: false } }] };

  switch (action.type) {
    case 'notify_user': {
      let targetUserId = cfg.userId || payload.assignedTo || payload.owner || payload.userId;
      if (!targetUserId) {
        const mgr = await User.findOne({ ...orgFilter, role: { $in: ['admin', 'org_owner', 'manager', 'CEO'] }, isActive: true }).select('_id');
        targetUserId = mgr?._id;
      }
      if (!targetUserId) return { skipped: 'No target user found' };
      const message = interpolate(cfg.message || `Workflow triggered: ${trigger}`, payload);
      await notifyUser({ organizationId, userId: targetUserId, message, type: cfg.level || 'info' });
      return { notified: String(targetUserId), message };
    }

    case 'create_task': {
      const title = interpolate(cfg.title || `Follow up (${trigger})`, payload);
      const dueDays = Number(cfg.dueDays ?? 2);
      const dueDate = new Date(Date.now() + dueDays * 24 * 60 * 60 * 1000);
      const assignedTo = cfg.assignedTo || payload.assignedTo || payload.owner || null;
      const relatedModel = payload._entityModel || (trigger.startsWith('lead') ? 'Lead' : trigger.startsWith('deal') ? 'Deal' : trigger.startsWith('ticket') ? 'Ticket' : 'Customer');
      const task = await Task.create({
        organizationId: organizationId || null,
        title,
        description: interpolate(cfg.description || '', payload),
        priority: cfg.priority || 'high',
        type: cfg.taskType || 'follow_up',
        dueDate,
        assignedTo,
        relatedTo: payload._id ? { model: relatedModel, id: payload._id } : undefined,
      });
      return { taskId: String(task._id), title };
    }

    case 'assign_owner': {
      let assigneeId = cfg.userId;
      if (!assigneeId) {
        const roleFilter = cfg.role || (trigger.startsWith('ticket') ? 'Support' : 'Sales');
        const users = await User.find({ ...orgFilter, role: { $regex: roleFilter, $options: 'i' }, isActive: true }).select('_id');
        if (users.length > 0) {
          assigneeId = users[Math.floor(Math.random() * users.length)]._id;
        }
      }
      if (!assigneeId || !payload._id) return { skipped: 'No assignee or record ID' };
      if (trigger.startsWith('lead')) {
        await Lead.findOneAndUpdate({ ...orgFilter, _id: payload._id }, { assignedTo: assigneeId });
      } else if (trigger.startsWith('deal')) {
        await Deal.findOneAndUpdate({ ...orgFilter, _id: payload._id }, { assignedTo: assigneeId });
      } else if (trigger.startsWith('ticket')) {
        await Ticket.findOneAndUpdate({ ...orgFilter, _id: payload._id }, { assignedTo: assigneeId });
      }
      return { assignedTo: String(assigneeId) };
    }

    case 'send_email': {
      const to = interpolate(cfg.to || payload.email || payload.requesterEmail || '', payload);
      if (!to) return { skipped: 'No recipient email' };
      const subject = interpolate(cfg.subject || `Notification: ${trigger}`, payload);
      const body = interpolate(cfg.body || 'Automated workflow notification.', payload);
      await CommunicationLog.create({
        organizationId: organizationId || null,
        channel: 'email',
        direction: 'outbound',
        to,
        subject,
        body,
        status: 'sent',
      });
      return { emailed: to, subject };
    }

    case 'create_order': {
      if (!payload.customer) return { skipped: 'No customer on payload' };
      const order = await Order.create({
        organizationId: organizationId || null,
        customer: payload.customer?._id || payload.customer,
        items: Array.isArray(payload.products) && payload.products.length > 0
          ? payload.products.map((p) => ({
              product: p.product || p._id,
              title: p.name || 'Deal Item',
              quantity: Number(p.quantity || 1),
              price: Number(p.price || 0),
            }))
          : [],
        totalAmount: Number(payload.value || payload.totalAmount || 0),
        status: 'confirmed',
      });
      return { orderId: String(order._id), orderNumber: order.orderNumber };
    }

    case 'escalate_ticket': {
      if (!payload._id) return { skipped: 'No ticket ID' };
      await Ticket.findOneAndUpdate(
        { ...orgFilter, _id: payload._id },
        { status: 'escalated', priority: 'urgent', escalatedAt: new Date(), escalationReason: cfg.reason || 'Workflow SLA Escalation' }
      );
      return { escalatedTicket: String(payload._id) };
    }

    case 'enroll_campaign': {
      if (payload._id && payload.email) {
        await logActivity({
          organizationId,
          type: 'note',
          description: `Enrolled ${payload.email} into retention/marketing workflow (${cfg.campaignName || 'Automated'})`,
          model: 'Customer',
          id: payload._id,
        });
      }
      return { enrolled: true };
    }

    case 'webhook': {
      if (!cfg.url) throw new Error('Webhook URL missing');
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 5000);
      try {
        const resp = await fetch(cfg.url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ trigger, organizationId, payload }),
          signal: controller.signal,
        });
        if (!resp.ok) throw new Error(`Webhook HTTP ${resp.status}`);
        return { webhookStatus: resp.status };
      } finally {
        clearTimeout(timeout);
      }
    }

    default:
      return { skipped: `Unknown action ${action.type}` };
  }
}

/**
 * Process queued/retrying WorkflowJobs with exponential backoff retry and dead-letter handling.
 */
async function processWorkflowQueue({ limit = 25 } = {}) {
  const now = new Date();
  let processed = 0;

  for (let i = 0; i < limit; i++) {
    const job = await WorkflowJob.findOneAndUpdate(
      { status: { $in: ['queued', 'retrying'] }, nextRunAt: { $lte: now } },
      { $set: { status: 'processing' } },
      { sort: { nextRunAt: 1 }, returnDocument: 'after' }
    );
    if (!job) break;

    const startedAt = Date.now();
    try {
      const workflow = await Workflow.findById(job.workflow);
      if (!workflow || !workflow.isActive) {
        job.status = 'completed';
        job.completedAt = new Date();
        await job.save();
        continue;
      }

      const matched = evaluateConditions(workflow.conditions, job.payload, workflow.conditionLogic);
      if (!matched) {
        await WorkflowExecutionLog.create({
          organizationId: job.organizationId,
          workflow: workflow._id,
          job: job._id,
          workflowVersion: workflow.version || 1,
          trigger: job.trigger,
          status: 'skipped',
          conditionMatched: false,
          actionsExecuted: [],
          durationMs: Date.now() - startedAt,
        });
        job.status = 'completed';
        job.completedAt = new Date();
        await job.save();
        processed += 1;
        continue;
      }

      const actionsExecuted = [];
      let anyFailed = false;
      let firstError = '';

      for (const action of workflow.actions || []) {
        try {
          const result = await executeAction(action, {
            organizationId: job.organizationId,
            trigger: job.trigger,
            payload: job.payload,
          });
          actionsExecuted.push({ type: action.type, status: 'success', result });
        } catch (actErr) {
          anyFailed = true;
          firstError = firstError || actErr.message;
          actionsExecuted.push({ type: action.type, status: 'failed', error: actErr.message });
        }
      }

      if (anyFailed) {
        throw new Error(firstError || 'One or more workflow actions failed');
      }

      await WorkflowExecutionLog.create({
        organizationId: job.organizationId,
        workflow: workflow._id,
        job: job._id,
        workflowVersion: workflow.version || 1,
        trigger: job.trigger,
        status: 'success',
        conditionMatched: true,
        actionsExecuted,
        durationMs: Date.now() - startedAt,
      });

      await Workflow.findByIdAndUpdate(workflow._id, {
        $inc: { executionCount: 1 },
        $set: { lastExecutedAt: new Date(), lastError: '' },
      });

      job.status = 'completed';
      job.completedAt = new Date();
      await job.save();
      processed += 1;
    } catch (err) {
      const nextAttempt = (job.attempts || 0) + 1;
      const isFinalFailure = nextAttempt >= (job.maxAttempts || 3);

      job.attempts = nextAttempt;
      job.lastError = err.message;
      if (isFinalFailure) {
        job.status = 'failed';
      } else {
        job.status = 'retrying';
        const backoffMs = Math.pow(2, nextAttempt) * 15000;
        job.nextRunAt = new Date(Date.now() + backoffMs);
      }
      await job.save();

      await WorkflowExecutionLog.create({
        organizationId: job.organizationId,
        workflow: job.workflow,
        job: job._id,
        workflowVersion: job.workflowVersion || 1,
        trigger: job.trigger,
        status: 'failed',
        conditionMatched: true,
        error: err.message,
        durationMs: Date.now() - startedAt,
      });

      await Workflow.findByIdAndUpdate(job.workflow, {
        $inc: { failedCount: 1 },
        $set: { lastError: err.message },
      });
    }
  }

  return processed;
}

/**
 * Emit a business event into the tenant-scoped workflow queue and trigger async processing.
 */
async function emitWorkflowEvent({ organizationId = null, trigger, payload = {} }) {
  try {
    const orgFilter = organizationId
      ? { organizationId }
      : { $or: [{ organizationId: null }, { organizationId: { $exists: false } }] };

    const workflows = await Workflow.find({ ...orgFilter, trigger, isActive: true }).lean();
    if (!workflows.length) return [];

    const plainPayload = payload && typeof payload.toObject === 'function' ? payload.toObject() : { ...payload };
    const jobs = await WorkflowJob.insertMany(
      workflows.map((wf) => ({
        organizationId: wf.organizationId || organizationId || null,
        workflow: wf._id,
        workflowVersion: wf.version || 1,
        trigger,
        payload: plainPayload,
        status: 'queued',
        nextRunAt: new Date(),
      }))
    );

    setImmediate(() => {
      processWorkflowQueue({ limit: 10 }).catch((e) => console.warn('Workflow processor warning:', e.message));
      dispatchTenantWebhooks(organizationId, trigger, plainPayload).catch(() => {});
    });

    return jobs;
  } catch (err) {
    console.warn('emitWorkflowEvent warning:', err.message);
    return [];
  }
}

let processorInterval = null;
function startWorkflowProcessor(intervalMs = 60000) {
  if (processorInterval) return;
  processorInterval = setInterval(() => {
    processWorkflowQueue({ limit: 25 }).catch((e) => console.warn('Workflow interval warning:', e.message));
  }, intervalMs);
  if (typeof processorInterval.unref === 'function') {
    processorInterval.unref();
  }
}

module.exports = {
  TRIGGER_REGISTRY,
  evaluateConditions,
  executeAction,
  processWorkflowQueue,
  emitWorkflowEvent,
  startWorkflowProcessor,
};
