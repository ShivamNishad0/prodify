const express = require('express');
const auth = require('../middleware/auth');
const { authorizePermissions, authorizeRoles } = require('../middleware/roleAuth');
const Deal = require('../models/Deal');
const Contract = require('../models/Contract');
const Task = require('../models/Task');
const {
  logActivity,
  notifyUser,
  scopeToOrg,
  scopeRecordAccess,
  sanitizeTenantBody,
  recordAudit,
} = require('../utils/crmAutomation');
const { emitWorkflowEvent } = require('../utils/workflowEngine');

const router = express.Router();

// Get pipeline summary (weighted + unweighted forecast, win rate, avg sales cycle, lost reasons)
router.get('/pipeline/summary', [auth, authorizePermissions('deals.read')], async (req, res) => {
  try {
    const query = scopeRecordAccess(req, { isDeleted: { $ne: true } }, 'assignedTo');
    if (req.query.pipeline) query.pipeline = req.query.pipeline;
    const deals = await Deal.find(query);

    let totalValue = 0;
    let weightedForecast = 0;
    let unweightedOpenValue = 0;
    const stageValues = {};
    const lostByCategory = {};

    const wonDeals = deals.filter((d) => d.stage === 'closed_won');
    const lostDeals = deals.filter((d) => d.stage === 'closed_lost');
    const closedCount = wonDeals.length + lostDeals.length;
    const winRate = closedCount > 0 ? (wonDeals.length / closedCount) * 100 : 0;
    const totalWonValue = wonDeals.reduce((sum, d) => sum + (d.value || 0), 0);
    const avgDealSize = wonDeals.length > 0 ? totalWonValue / wonDeals.length : 0;

    let totalCycleDays = 0;
    wonDeals.forEach((d) => {
      const end = new Date(d.wonAt || d.updatedAt).getTime();
      const start = new Date(d.createdAt).getTime();
      totalCycleDays += Math.max(1, (end - start) / (1000 * 60 * 60 * 24));
    });
    const avgSalesCycleDays = wonDeals.length > 0 ? Math.round(totalCycleDays / wonDeals.length) : 0;

    deals.forEach((deal) => {
      const val = deal.value || 0;
      totalValue += val;
      stageValues[deal.stage] = (stageValues[deal.stage] || 0) + val;
      if (!['closed_won', 'closed_lost'].includes(deal.stage)) {
        unweightedOpenValue += val;
        weightedForecast += val * ((deal.probability ?? 10) / 100);
      }
      if (deal.stage === 'closed_lost') {
        const cat = deal.lostCategory || 'other';
        lostByCategory[cat] = (lostByCategory[cat] || 0) + 1;
      }
    });

    res.json({
      totalValue,
      unweightedOpenValue,
      weightedForecast: Math.round(weightedForecast),
      totalWonValue,
      winRate,
      avgDealSize,
      avgSalesCycleDays,
      totalDeals: deals.length,
      stageValues,
      lostByCategory,
    });
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Get all deals (supports ?pipeline=&stage=&assignedTo=&search=&page=&limit=)
router.get('/', [auth, authorizePermissions('deals.read')], async (req, res) => {
  try {
    const { stage, assignedTo, pipeline, search, includeDeleted, page, limit } = req.query;
    let query = scopeRecordAccess(req, includeDeleted === 'true' ? {} : { isDeleted: { $ne: true } }, 'assignedTo');
    if (stage) query.stage = stage;
    if (assignedTo) query.assignedTo = assignedTo;
    if (pipeline) query.pipeline = pipeline;
    if (search) query.title = { $regex: search, $options: 'i' };

    const baseQuery = Deal.find(query)
      .populate('customer', 'name email')
      .populate('account', 'name')
      .populate('assignedTo', 'name email')
      .populate('approvedBy', 'name')
      .sort({ expectedCloseDate: 1, createdAt: -1 });

    if (page !== undefined) {
      const pageNum = Math.max(1, parseInt(page, 10) || 1);
      const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));
      const [data, total] = await Promise.all([
        baseQuery.skip((pageNum - 1) * limitNum).limit(limitNum),
        Deal.countDocuments(query),
      ]);
      return res.json({ data, pagination: { total, page: pageNum, limit: limitNum, pages: Math.ceil(total / limitNum) } });
    }

    const deals = await baseQuery;
    res.json(deals);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Get single deal
router.get('/:id', [auth, authorizePermissions('deals.read')], async (req, res) => {
  try {
    const deal = await Deal.findOne(scopeRecordAccess(req, { _id: req.params.id }, 'assignedTo'))
      .populate('customer', 'name email address')
      .populate('account', 'name industry')
      .populate('lead', 'name company')
      .populate('assignedTo', 'name email')
      .populate('approvedBy', 'name')
      .populate('products.product', 'title price');
    if (!deal) return res.status(404).json({ msg: 'Deal not found' });
    res.json(deal);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Create deal
router.post('/', [auth, authorizePermissions('deals.create')], async (req, res) => {
  try {
    const clean = sanitizeTenantBody(req.body);
    let computedValue = Number(clean.value) || 0;
    if (Array.isArray(clean.products) && clean.products.length > 0) {
      computedValue = clean.products.reduce((sum, p) => sum + (Number(p.qty) || 1) * (Number(p.price) || 0), 0);
    }

    const discountPercent = Number(clean.discountPercent) || 0;
    const approvalStatus = discountPercent > 15 ? 'pending' : 'not_required';
    const commissionRate = Number(clean.commissionRate) || 0;
    const commissionAmount = Number(((computedValue * commissionRate) / 100).toFixed(2));

    const deal = await Deal.create({
      ...clean,
      organizationId: req.organizationId || null,
      value: computedValue,
      discountPercent,
      approvalStatus,
      commissionRate,
      commissionAmount,
      assignedTo: clean.assignedTo || req.user.id,
      stageHistory: [{ from: null, to: clean.stage || 'prospecting', changedBy: req.user.id }],
      valueHistory: [{ from: 0, to: computedValue, changedBy: req.user.id }],
    });

    await recordAudit({ action: 'CREATE', entity: 'Deal', entityId: deal._id, details: `Created deal "${deal.title}"`, req });

    if (deal.customer) {
      await logActivity({
        organizationId: req.organizationId || null,
        type: 'status_change',
        description: `New deal created: "${deal.title}" ($${deal.value || 0})`,
        model: 'Customer',
        id: deal.customer,
        performedBy: req.user?.id,
        metadata: { dealId: deal._id },
      });
    }

    if (deal.assignedTo && String(deal.assignedTo) !== String(req.user?.id)) {
      await notifyUser({
        organizationId: req.organizationId || null,
        userId: deal.assignedTo,
        message: `New deal assigned to you: "${deal.title}"`,
        type: 'info',
      });
    }

    res.status(201).json(deal);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Update deal (tracks stageHistory, valueHistory, discount approval, and stage automation)
router.put('/:id', [auth, authorizePermissions('deals.update')], async (req, res) => {
  try {
    const existingDeal = await Deal.findOne(scopeRecordAccess(req, { _id: req.params.id }, 'assignedTo'));
    if (!existingDeal) return res.status(404).json({ msg: 'Deal not found' });

    const clean = sanitizeTenantBody(req.body);
    const updateData = { ...clean, updatedAt: Date.now() };
    const pushOps = {};

    if (Array.isArray(clean.products) && clean.products.length > 0) {
      updateData.value = clean.products.reduce((sum, p) => sum + (Number(p.qty) || 1) * (Number(p.price) || 0), 0);
    }

    if (updateData.discountPercent !== undefined && Number(updateData.discountPercent) > 15 && existingDeal.approvalStatus === 'not_required') {
      updateData.approvalStatus = 'pending';
    }

    const nextValue = updateData.value !== undefined ? Number(updateData.value) : existingDeal.value;
    const nextCommRate = updateData.commissionRate !== undefined ? Number(updateData.commissionRate) : existingDeal.commissionRate;
    updateData.commissionAmount = Number(((nextValue * (nextCommRate || 0)) / 100).toFixed(2));

    if (updateData.value !== undefined && Number(updateData.value) !== Number(existingDeal.value)) {
      pushOps.valueHistory = { from: existingDeal.value, to: Number(updateData.value), changedBy: req.user.id };
    }

    if (clean.stage && clean.stage !== existingDeal.stage) {
      pushOps.stageHistory = { from: existingDeal.stage, to: clean.stage, changedBy: req.user.id };
      if (clean.stage === 'closed_won') {
        updateData.wonAt = new Date();
      } else if (clean.stage === 'closed_lost') {
        updateData.lostAt = new Date();
      }
    }

    const mongoUpdate = { $set: updateData };
    if (Object.keys(pushOps).length > 0) mongoUpdate.$push = pushOps;

    const deal = await Deal.findOneAndUpdate(
      scopeRecordAccess(req, { _id: req.params.id }, 'assignedTo'),
      mongoUpdate,
      { returnDocument: 'after' }
    )
      .populate('customer', 'name email')
      .populate('assignedTo', 'name email');

    if (clean.stage && clean.stage !== existingDeal.stage) {
      if (deal.stage === 'closed_won') {
        await emitWorkflowEvent({ organizationId: deal.organizationId, trigger: 'deal.won', payload: deal });
      } else if (deal.stage === 'closed_lost') {
        await emitWorkflowEvent({ organizationId: deal.organizationId, trigger: 'deal.lost', payload: deal });
      }
      if (deal.customer) {
        await logActivity({
          organizationId: req.organizationId || null,
          type: 'status_change',
          description: `Deal "${deal.title}" moved from ${existingDeal.stage} to ${deal.stage}`,
          model: 'Customer',
          id: deal.customer._id || deal.customer,
          performedBy: req.user?.id,
          metadata: { dealId: deal._id },
        });
      }

      // Stage-based task automation for Proposal / Negotiation
      if (clean.stage === 'proposal' || clean.stage === 'negotiation') {
        await Task.create({
          organizationId: req.organizationId || deal.organizationId || null,
          title: clean.stage === 'proposal'
            ? `Send proposal & follow up: ${deal.title}`
            : `Manager review & close negotiation: ${deal.title}`,
          type: 'follow_up',
          priority: 'high',
          dueDate: new Date(Date.now() + 2 * 24 * 60 * 60 * 1000),
          assignedTo: deal.assignedTo?._id || deal.assignedTo || req.user.id,
          relatedTo: { model: 'Deal', id: deal._id },
        });
      }

      if (deal.stage === 'closed_won' && deal.customer) {
        const existingContract = await Contract.findOne({ deal: deal._id });
        if (!existingContract) {
          await Contract.create({
            organizationId: req.organizationId || deal.organizationId || null,
            title: `${deal.title} - Agreement`,
            customer: deal.customer._id || deal.customer,
            deal: deal._id,
            status: 'Draft',
            value: deal.value || 0,
            startDate: new Date(),
            notes: `Auto-generated when deal "${deal.title}" was marked closed_won`,
          });
        }
        await notifyUser({
          organizationId: req.organizationId || null,
          userId: deal.assignedTo?._id || deal.assignedTo || req.user?.id,
          message: `Deal won: "${deal.title}" ($${deal.value || 0}). Draft contract created!`,
          type: 'success',
        });
      }
    }

    if (
      clean.assignedTo &&
      String(clean.assignedTo) !== String(existingDeal.assignedTo || '') &&
      String(clean.assignedTo) !== String(req.user?.id)
    ) {
      await notifyUser({
        organizationId: req.organizationId || null,
        userId: clean.assignedTo,
        message: `Deal "${deal.title}" has been assigned to you`,
        type: 'info',
      });
    }

    res.json(deal);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Manager / CEO discount & deal approval
router.post('/:id/approve', [auth, authorizeRoles('Organization Owner', 'admin', 'CEO', 'Manager')], async (req, res) => {
  try {
    const { status, notes } = req.body;
    if (!['approved', 'rejected'].includes(status)) {
      return res.status(400).json({ msg: 'Approval status must be approved or rejected' });
    }

    const deal = await Deal.findOneAndUpdate(
      scopeToOrg(req, { _id: req.params.id }),
      {
        $set: {
          approvalStatus: status,
          approvedBy: req.user.id,
          approvedAt: new Date(),
          approvalNotes: notes || '',
        },
      },
      { returnDocument: 'after' }
    );
    if (!deal) return res.status(404).json({ msg: 'Deal not found' });

    await notifyUser({
      organizationId: req.organizationId || null,
      userId: deal.assignedTo,
      message: `Deal "${deal.title}" discount/approval was ${status}`,
      type: status === 'approved' ? 'success' : 'warning',
    });
    await recordAudit({ action: 'UPDATE', entity: 'Deal', entityId: deal._id, details: `Deal approval ${status}`, req });
    res.json(deal);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Log call, meeting, demo, or follow-up activity on a Deal
router.post('/:id/activities', [auth, authorizePermissions('deals.update')], async (req, res) => {
  try {
    const deal = await Deal.findOne(scopeRecordAccess(req, { _id: req.params.id }, 'assignedTo'));
    if (!deal) return res.status(404).json({ msg: 'Deal not found' });

    const { type = 'call', description } = req.body;
    if (!description) return res.status(400).json({ msg: 'Activity description is required' });

    const activity = await logActivity({
      organizationId: req.organizationId || null,
      type,
      description: `[Deal: ${deal.title}] ${description}`,
      model: deal.customer ? 'Customer' : 'Deal',
      id: deal.customer || deal._id,
      performedBy: req.user.id,
      metadata: { dealId: deal._id },
    });
    res.status(201).json(activity);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Soft-delete deal
router.delete('/:id', [auth, authorizePermissions('deals.delete')], async (req, res) => {
  try {
    const deal = await Deal.findOneAndUpdate(
      scopeRecordAccess(req, { _id: req.params.id }, 'assignedTo'),
      { isDeleted: true, deletedAt: new Date() },
      { returnDocument: 'after' }
    );
    if (!deal) return res.status(404).json({ msg: 'Deal not found' });
    await recordAudit({ action: 'DELETE', entity: 'Deal', entityId: deal._id, details: `Archived deal "${deal.title}"`, req });
    res.json({ msg: 'Deal archived' });
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Restore soft-deleted deal
router.put('/:id/restore', [auth, authorizePermissions('deals.update')], async (req, res) => {
  try {
    const deal = await Deal.findOneAndUpdate(
      scopeRecordAccess(req, { _id: req.params.id }, 'assignedTo'),
      { isDeleted: false, deletedAt: null },
      { returnDocument: 'after' }
    );
    if (!deal) return res.status(404).json({ msg: 'Deal not found' });
    await recordAudit({ action: 'RESTORE', entity: 'Deal', entityId: deal._id, details: `Restored deal "${deal.title}"`, req });
    res.json(deal);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

module.exports = router;
