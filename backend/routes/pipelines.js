const express = require('express');
const auth = require('../middleware/auth');
const { authorizePermissions, authorizeRoles } = require('../middleware/roleAuth');
const Pipeline = require('../models/Pipeline');
const SalesTarget = require('../models/SalesTarget');
const Deal = require('../models/Deal');
const { scopeToOrg, sanitizeTenantBody, recordAudit } = require('../utils/crmAutomation');

const router = express.Router();

// Get all pipelines (auto-provisions Default Sales Pipeline if org has none)
router.get('/', [auth, authorizePermissions('deals.read')], async (req, res) => {
  try {
    let pipelines = await Pipeline.find(scopeToOrg(req, {})).sort({ isDefault: -1, createdAt: 1 });
    if (pipelines.length === 0) {
      const defaultPipeline = await Pipeline.create({
        organizationId: req.organizationId || null,
        name: 'Default Sales Pipeline',
        description: 'Standard B2B sales pipeline',
        isDefault: true,
      });
      pipelines = [defaultPipeline];
    }
    res.json(pipelines);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Create custom pipeline
router.post('/', [auth, authorizeRoles('Organization Owner', 'admin', 'CEO', 'Manager')], async (req, res) => {
  try {
    const clean = sanitizeTenantBody(req.body);
    if (!clean.name) return res.status(400).json({ msg: 'Pipeline name is required' });

    const pipeline = await Pipeline.create({
      ...clean,
      organizationId: req.organizationId || null,
    });
    await recordAudit({ action: 'CREATE', entity: 'Pipeline', entityId: pipeline._id, details: `Created pipeline "${pipeline.name}"`, req });
    res.status(201).json(pipeline);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Update pipeline / custom stages
router.put('/:id', [auth, authorizeRoles('Organization Owner', 'admin', 'CEO', 'Manager')], async (req, res) => {
  try {
    const clean = sanitizeTenantBody(req.body);
    const pipeline = await Pipeline.findOneAndUpdate(
      scopeToOrg(req, { _id: req.params.id }),
      { $set: clean },
      { returnDocument: 'after' }
    );
    if (!pipeline) return res.status(404).json({ msg: 'Pipeline not found' });
    res.json(pipeline);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Pipeline comparison report
router.get('/comparison', [auth, authorizePermissions('deals.read')], async (req, res) => {
  try {
    const [pipelines, deals] = await Promise.all([
      Pipeline.find(scopeToOrg(req, {})).lean(),
      Deal.find(scopeToOrg(req, { isDeleted: { $ne: true } })).lean(),
    ]);

    const comparison = pipelines.map((p) => {
      const pDeals = deals.filter((d) =>
        d.pipeline ? String(d.pipeline) === String(p._id) : p.isDefault
      );
      const won = pDeals.filter((d) => d.stage === 'closed_won');
      const closed = pDeals.filter((d) => ['closed_won', 'closed_lost'].includes(d.stage));
      const totalValue = pDeals.reduce((s, d) => s + (d.value || 0), 0);
      const weightedValue = pDeals
        .filter((d) => !['closed_won', 'closed_lost'].includes(d.stage))
        .reduce((s, d) => s + (d.value || 0) * ((d.probability ?? 10) / 100), 0);
      const wonValue = won.reduce((s, d) => s + (d.value || 0), 0);

      return {
        pipelineId: p._id,
        name: p.name,
        dealCount: pDeals.length,
        totalValue,
        weightedValue: Math.round(weightedValue),
        wonValue,
        winRate: closed.length ? Math.round((won.length / closed.length) * 100) : 0,
      };
    });

    res.json(comparison);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Sales Targets & Commission attainment
router.get('/targets', [auth, authorizePermissions('deals.read')], async (req, res) => {
  try {
    const [targets, wonDeals] = await Promise.all([
      SalesTarget.find(scopeToOrg(req, {})).populate('user', 'name email').sort({ createdAt: -1 }),
      Deal.find(scopeToOrg(req, { stage: 'closed_won', isDeleted: { $ne: true } })).lean(),
    ]);

    const enriched = targets.map((t) => {
      const matchingDeals = wonDeals.filter((d) => {
        const date = new Date(d.wonAt || d.updatedAt);
        const inRange = date >= t.startDate && date <= t.endDate;
        if (!inRange) return false;
        if (t.targetType === 'individual' && t.user) {
          return String(d.assignedTo) === String(t.user._id || t.user);
        }
        return true;
      });
      const achievedAmount = matchingDeals.reduce((s, d) => s + (d.value || 0), 0);
      const commissionEarned = Number(((achievedAmount * (t.commissionRate || 0)) / 100).toFixed(2));
      const attainmentPercent = t.targetAmount > 0 ? Math.round((achievedAmount / t.targetAmount) * 100) : 0;

      return {
        ...t.toObject(),
        achievedAmount,
        commissionEarned,
        attainmentPercent,
      };
    });

    res.json(enriched);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Create sales target
router.post('/targets', [auth, authorizeRoles('Organization Owner', 'admin', 'CEO', 'Manager')], async (req, res) => {
  try {
    const clean = sanitizeTenantBody(req.body);
    if (!clean.name || !clean.targetAmount || !clean.startDate || !clean.endDate) {
      return res.status(400).json({ msg: 'name, targetAmount, startDate, and endDate are required' });
    }
    const target = await SalesTarget.create({
      ...clean,
      organizationId: req.organizationId || null,
    });
    res.status(201).json(target);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Delete sales target
router.delete('/targets/:id', [auth, authorizeRoles('Organization Owner', 'admin', 'CEO', 'Manager')], async (req, res) => {
  try {
    await SalesTarget.findOneAndDelete(scopeToOrg(req, { _id: req.params.id }));
    res.json({ msg: 'Target deleted' });
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

module.exports = router;
