const express = require('express');
const auth = require('../middleware/auth');
const { authorizePermissions } = require('../middleware/roleAuth');
const Workflow = require('../models/Workflow');
const WorkflowJob = require('../models/WorkflowJob');
const WorkflowExecutionLog = require('../models/WorkflowExecutionLog');
const Invoice = require('../models/Invoice');
const Contract = require('../models/Contract');
const Ticket = require('../models/Ticket');
const Customer = require('../models/Customer');
const {
  TRIGGER_REGISTRY,
  processWorkflowQueue,
  emitWorkflowEvent,
} = require('../utils/workflowEngine');
const { scopeToOrg, sanitizeTenantBody, notifyUser, recordAudit } = require('../utils/crmAutomation');

const router = express.Router();

// Trigger Registry
router.get('/triggers', [auth, authorizePermissions('workflows.read')], (req, res) => {
  res.json(TRIGGER_REGISTRY);
});

// Event Queue / Background Jobs
router.get('/jobs', [auth, authorizePermissions('workflows.read')], async (req, res) => {
  try {
    const query = scopeToOrg(req, {});
    if (req.query.status && req.query.status !== 'all') query.status = req.query.status;
    const jobs = await WorkflowJob.find(query)
      .populate('workflow', 'name trigger')
      .sort({ createdAt: -1 })
      .limit(100);
    res.json(jobs);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

// Retry Failed Job
router.post('/jobs/:jobId/retry', [auth, authorizePermissions('workflows.update')], async (req, res) => {
  try {
    const job = await WorkflowJob.findOneAndUpdate(
      scopeToOrg(req, { _id: req.params.jobId }),
      { $set: { status: 'queued', nextRunAt: new Date(), lastError: '' } },
      { returnDocument: 'after' }
    );
    if (!job) return res.status(404).json({ msg: 'Job not found' });
    const processed = await processWorkflowQueue({ limit: 5 });
    res.json({ job, processed });
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

// Process Queue Manually
router.post('/process-queue', [auth, authorizePermissions('workflows.update')], async (req, res) => {
  try {
    const processed = await processWorkflowQueue({ limit: 50 });
    res.json({ processed });
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

// Execution Logs
router.get('/logs', [auth, authorizePermissions('workflows.read')], async (req, res) => {
  try {
    const query = scopeToOrg(req, {});
    if (req.query.workflow) query.workflow = req.query.workflow;
    const logs = await WorkflowExecutionLog.find(query)
      .populate('workflow', 'name trigger')
      .sort({ createdAt: -1 })
      .limit(100);
    res.json(logs);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

// Run scheduled checks (overdue invoices, expiring contracts, SLA breaches, inactive customers)
router.post('/run-scheduled', [auth, authorizePermissions('workflows.update')], async (req, res) => {
  try {
    const now = new Date();
    const in15Days = new Date(now.getTime() + 15 * 24 * 60 * 60 * 1000);
    const inactiveCutoff = new Date(now.getTime() - 60 * 24 * 60 * 60 * 1000);

    const overdueInvoices = await Invoice.find(
      scopeToOrg(req, {
        status: { $in: ['sent', 'partially_paid'] },
        dueDate: { $lt: now },
        isDeleted: { $ne: true },
      })
    );
    for (const inv of overdueInvoices) {
      inv.status = 'overdue';
      await inv.save();
      await emitWorkflowEvent({
        organizationId: inv.organizationId,
        trigger: 'invoice.overdue',
        payload: inv,
      });
    }

    const breachedTickets = await Ticket.find(
      scopeToOrg(req, {
        status: { $in: ['open', 'in_progress', 'reopened'] },
        'sla.resolutionDueAt': { $lt: now },
      })
    ).limit(25);
    for (const t of breachedTickets) {
      await emitWorkflowEvent({
        organizationId: t.organizationId,
        trigger: 'ticket.sla_breached',
        payload: t,
      });
    }

    const inactiveCustomers = await Customer.find(
      scopeToOrg(req, {
        status: 'active',
        updatedAt: { $lt: inactiveCutoff },
      })
    ).limit(25);
    for (const c of inactiveCustomers) {
      await emitWorkflowEvent({
        organizationId: c.organizationId,
        trigger: 'customer.inactive',
        payload: c,
      });
    }

    const expiringContracts = await Contract.find(
      scopeToOrg(req, {
        status: { $in: ['Signed', 'Active'] },
        endDate: { $gte: now, $lte: in15Days },
        isDeleted: { $ne: true },
      })
    );

    if (overdueInvoices.length > 0) {
      await notifyUser({
        organizationId: req.organizationId || null,
        userId: req.user.id,
        message: `${overdueInvoices.length} invoice(s) marked overdue`,
        type: 'warning',
      });
    }
    if (expiringContracts.length > 0) {
      await notifyUser({
        organizationId: req.organizationId || null,
        userId: req.user.id,
        message: `${expiringContracts.length} contract(s) expiring within 15 days`,
        type: 'warning',
      });
    }

    const processed = await processWorkflowQueue({ limit: 50 });

    res.json({
      overdueInvoicesUpdated: overdueInvoices.length,
      slaBreachedTicketsQueued: breachedTickets.length,
      inactiveCustomersQueued: inactiveCustomers.length,
      expiringContractsCount: expiringContracts.length,
      jobsProcessed: processed,
    });
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

// Get all workflows
router.get('/', [auth, authorizePermissions('workflows.read')], async (req, res) => {
  try {
    const workflows = await Workflow.find(scopeToOrg(req, {})).sort({ createdAt: -1 });
    res.json(workflows);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

// Create workflow rule
router.post('/', [auth, authorizePermissions('workflows.create')], async (req, res) => {
  try {
    const clean = sanitizeTenantBody(req.body);
    const workflow = await Workflow.create({
      ...clean,
      organizationId: req.organizationId || null,
      version: 1,
      versions: [],
      createdBy: req.user.id,
    });
    await recordAudit({ action: 'CREATE', entity: 'Workflow', entityId: workflow._id, details: `Created workflow "${workflow.name}"`, req });
    res.status(201).json(workflow);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

// Update workflow (with automatic version snapshot)
router.put('/:id', [auth, authorizePermissions('workflows.update')], async (req, res) => {
  try {
    const clean = sanitizeTenantBody(req.body);
    const workflow = await Workflow.findOne(scopeToOrg(req, { _id: req.params.id }));
    if (!workflow) return res.status(404).json({ msg: 'Workflow not found' });

    const definitionChanged =
      clean.trigger !== undefined || clean.conditions !== undefined || clean.actions !== undefined;
    if (definitionChanged) {
      workflow.versions.push({
        version: workflow.version || 1,
        trigger: workflow.trigger,
        conditionLogic: workflow.conditionLogic,
        conditions: workflow.conditions,
        actions: workflow.actions,
        changeNote: clean.changeNote || 'Updated workflow definition',
        editedBy: req.user.id,
        editedAt: new Date(),
      });
      workflow.version = (workflow.version || 1) + 1;
    }

    ['name', 'description', 'isActive', 'trigger', 'conditionLogic', 'conditions', 'actions', 'schedule'].forEach((f) => {
      if (clean[f] !== undefined) workflow[f] = clean[f];
    });

    await workflow.save();
    res.json(workflow);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

// Restore workflow version
router.post('/:id/restore/:versionNumber', [auth, authorizePermissions('workflows.update')], async (req, res) => {
  try {
    const targetVer = Number(req.params.versionNumber);
    const workflow = await Workflow.findOne(scopeToOrg(req, { _id: req.params.id }));
    if (!workflow) return res.status(404).json({ msg: 'Workflow not found' });

    const snap = workflow.versions.find((v) => v.version === targetVer);
    if (!snap) return res.status(404).json({ msg: 'Version not found' });

    workflow.versions.push({
      version: workflow.version || 1,
      trigger: workflow.trigger,
      conditionLogic: workflow.conditionLogic,
      conditions: workflow.conditions,
      actions: workflow.actions,
      changeNote: `Restored from v${targetVer}`,
      editedBy: req.user.id,
      editedAt: new Date(),
    });
    workflow.trigger = snap.trigger;
    workflow.conditionLogic = snap.conditionLogic;
    workflow.conditions = snap.conditions;
    workflow.actions = snap.actions;
    workflow.version = (workflow.version || 1) + 1;
    await workflow.save();

    res.json(workflow);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

// Test-execute a workflow with sample payload
router.post('/:id/test', [auth, authorizePermissions('workflows.update')], async (req, res) => {
  try {
    const workflow = await Workflow.findOne(scopeToOrg(req, { _id: req.params.id }));
    if (!workflow) return res.status(404).json({ msg: 'Workflow not found' });

    const job = await WorkflowJob.create({
      organizationId: workflow.organizationId,
      workflow: workflow._id,
      workflowVersion: workflow.version || 1,
      trigger: workflow.trigger,
      payload: req.body.payload || {},
      status: 'queued',
      nextRunAt: new Date(),
    });
    const processed = await processWorkflowQueue({ limit: 5 });
    res.json({ job, processed });
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

// Delete workflow
router.delete('/:id', [auth, authorizePermissions('workflows.delete')], async (req, res) => {
  try {
    const workflow = await Workflow.findOneAndDelete(scopeToOrg(req, { _id: req.params.id }));
    if (!workflow) return res.status(404).json({ msg: 'Workflow not found' });
    res.json({ msg: 'Workflow deleted' });
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

module.exports = router;
