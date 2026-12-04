const express = require('express');
const auth = require('../middleware/auth');
const { authorizeRoles } = require('../middleware/roleAuth');
const Workflow = require('../models/Workflow');
const Invoice = require('../models/Invoice');
const Contract = require('../models/Contract');
const { scopeToOrg, notifyUser, recordAudit } = require('../utils/crmAutomation');

const router = express.Router();

// Get all workflows
router.get('/', auth, async (req, res) => {
  try {
    const workflows = await Workflow.find(scopeToOrg(req, {})).sort({ createdAt: -1 });
    res.json(workflows);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Create workflow rule
router.post('/', [auth, authorizeRoles('admin', 'CEO', 'Manager')], async (req, res) => {
  try {
    const workflow = await Workflow.create({
      ...req.body,
      organizationId: req.organizationId || null,
      createdBy: req.user.id,
    });
    await recordAudit({ action: 'CREATE', entity: 'Workflow', entityId: workflow._id, details: `Created workflow "${workflow.name}"`, req });
    res.status(201).json(workflow);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Update / toggle workflow
router.put('/:id', [auth, authorizeRoles('admin', 'CEO', 'Manager')], async (req, res) => {
  try {
    const workflow = await Workflow.findOneAndUpdate(
      scopeToOrg(req, { _id: req.params.id }),
      { $set: req.body },
      { new: true }
    );
    if (!workflow) return res.status(404).json({ msg: 'Workflow not found' });
    res.json(workflow);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Delete workflow
router.delete('/:id', [auth, authorizeRoles('admin', 'CEO', 'Manager')], async (req, res) => {
  try {
    const workflow = await Workflow.findOneAndDelete(scopeToOrg(req, { _id: req.params.id }));
    if (!workflow) return res.status(404).json({ msg: 'Workflow not found' });
    res.json({ msg: 'Workflow deleted' });
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Run scheduled checks (overdue invoices + expiring contracts within 15 days)
router.post('/run-scheduled', [auth, authorizeRoles('admin', 'CEO', 'Manager')], async (req, res) => {
  try {
    const now = new Date();
    const in15Days = new Date(now.getTime() + 15 * 24 * 60 * 60 * 1000);

    const overdueResult = await Invoice.updateMany(
      scopeToOrg(req, {
        status: { $in: ['sent', 'partially_paid'] },
        dueDate: { $lt: now },
        isDeleted: { $ne: true },
      }),
      { $set: { status: 'overdue' } }
    );

    const expiringContracts = await Contract.find(
      scopeToOrg(req, {
        status: { $in: ['Signed', 'Active'] },
        endDate: { $gte: now, $lte: in15Days },
        isDeleted: { $ne: true },
      })
    );

    if (overdueResult.modifiedCount > 0) {
      await notifyUser({
        userId: req.user.id,
        message: `${overdueResult.modifiedCount} invoice(s) marked overdue`,
        type: 'warning',
      });
    }
    if (expiringContracts.length > 0) {
      await notifyUser({
        userId: req.user.id,
        message: `${expiringContracts.length} contract(s) expiring within 15 days`,
        type: 'warning',
      });
    }

    res.json({
      overdueInvoicesUpdated: overdueResult.modifiedCount || 0,
      expiringContractsCount: expiringContracts.length,
    });
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

module.exports = router;
