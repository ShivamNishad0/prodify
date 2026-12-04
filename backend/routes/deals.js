const express = require('express');
const auth = require('../middleware/auth');
const { authorizePermissions } = require('../middleware/roleAuth');
const Deal = require('../models/Deal');
const Contract = require('../models/Contract');
const { logActivity, notifyUser, scopeToOrg, scopeRecordAccess, recordAudit } = require('../utils/crmAutomation');

const router = express.Router();

// Get pipeline summary
router.get('/pipeline/summary', [auth, authorizePermissions('deals.read')], async (req, res) => {
  try {
    const deals = await Deal.find(scopeRecordAccess(req, { isDeleted: { $ne: true } }, 'assignedTo'));
    
    let totalValue = 0;
    let weightedForecast = 0;
    const stageValues = {};
    const winCount = deals.filter(d => d.stage === 'closed_won').length;
    const closedCount = deals.filter(d => ['closed_won', 'closed_lost'].includes(d.stage)).length;
    const winRate = closedCount > 0 ? (winCount / closedCount) * 100 : 0;
    const totalWonValue = deals.filter(d => d.stage === 'closed_won').reduce((sum, d) => sum + (d.value || 0), 0);
    const avgDealSize = winCount > 0 ? totalWonValue / winCount : 0;

    deals.forEach(deal => {
        const val = deal.value || 0;
        totalValue += val;
        stageValues[deal.stage] = (stageValues[deal.stage] || 0) + val;
        if (!['closed_won', 'closed_lost'].includes(deal.stage)) {
          weightedForecast += val * ((deal.probability ?? 10) / 100);
        }
    });

    res.json({
        totalValue,
        weightedForecast: Math.round(weightedForecast),
        totalWonValue,
        stageValues,
        winRate,
        avgDealSize,
        totalDeals: deals.length
    });
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Get all deals (supports optional ?page=&limit=&search=)
router.get('/', [auth, authorizePermissions('deals.read')], async (req, res) => {
  try {
    const { stage, assignedTo, search, includeDeleted, page, limit } = req.query;
    let query = scopeRecordAccess(req, includeDeleted === 'true' ? {} : { isDeleted: { $ne: true } }, 'assignedTo');
    if (stage) query.stage = stage;
    if (assignedTo) query.assignedTo = assignedTo;
    if (search) query.title = { $regex: search, $options: 'i' };

    const baseQuery = Deal.find(query)
      .populate('customer', 'name email')
      .populate('assignedTo', 'name')
      .sort({ expectedCloseDate: 1 });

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
      .populate('lead', 'name company')
      .populate('assignedTo', 'name email')
      .populate('products.product', 'name price');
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
    const dealData = { ...req.body, organizationId: req.organizationId || null };
    const deal = new Deal(dealData);
    await deal.save();
    await recordAudit({ action: 'CREATE', entity: 'Deal', entityId: deal._id, details: `Created deal "${deal.title}"`, req });

    if (deal.customer) {
      await logActivity({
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
        userId: deal.assignedTo,
        message: `New deal assigned to you: "${deal.title}"`,
        type: 'info',
      });
    }

    res.json(deal);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Update deal
router.put('/:id', [auth, authorizePermissions('deals.update')], async (req, res) => {
  try {
    const existingDeal = await Deal.findOne(scopeRecordAccess(req, { _id: req.params.id }, 'assignedTo'));
    if (!existingDeal) return res.status(404).json({ msg: 'Deal not found' });

    const { organizationId, ...cleanDealBody } = req.body;
    const updateData = { ...cleanDealBody, updatedAt: Date.now() };
    const deal = await Deal.findOneAndUpdate(scopeToOrg(req, { _id: req.params.id }), updateData, { new: true });

    if (req.body.stage && req.body.stage !== existingDeal.stage) {
      if (deal.customer) {
        await logActivity({
          type: 'status_change',
          description: `Deal "${deal.title}" moved from ${existingDeal.stage} to ${deal.stage}`,
          model: 'Customer',
          id: deal.customer,
          performedBy: req.user?.id,
          metadata: { dealId: deal._id },
        });
      }

      if (deal.stage === 'closed_won' && deal.customer) {
        const existingContract = await Contract.findOne({ deal: deal._id });
        if (!existingContract) {
          await Contract.create({
            title: `${deal.title} - Agreement`,
            customer: deal.customer,
            deal: deal._id,
            status: 'Draft',
            value: deal.value || 0,
            startDate: new Date(),
            notes: `Auto-generated when deal "${deal.title}" was marked closed_won`,
          });
        }
        await notifyUser({
          userId: deal.assignedTo || req.user?.id,
          message: `Deal won: "${deal.title}" ($${deal.value || 0}). Draft contract created!`,
          type: 'success',
        });
      }
    }

    if (
      req.body.assignedTo &&
      String(req.body.assignedTo) !== String(existingDeal.assignedTo || '') &&
      String(req.body.assignedTo) !== String(req.user?.id)
    ) {
      await notifyUser({
        userId: req.body.assignedTo,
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

// Soft-delete deal
router.delete('/:id', [auth, authorizePermissions('deals.delete')], async (req, res) => {
  try {
    const deal = await Deal.findOneAndUpdate(
      scopeToOrg(req, { _id: req.params.id }),
      { isDeleted: true, deletedAt: new Date() },
      { new: true }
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
      scopeToOrg(req, { _id: req.params.id }),
      { isDeleted: false, deletedAt: null },
      { new: true }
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
