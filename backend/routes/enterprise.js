const express = require('express');
const crypto = require('crypto');
const mongoose = require('mongoose');
const auth = require('../middleware/auth');
const { authorizeRoles } = require('../middleware/roleAuth');
const { apiKeyAuth } = require('../middleware/apiKeyAuth');
const ApiKey = require('../models/ApiKey');
const User = require('../models/User');
const Customer = require('../models/Customer');
const Lead = require('../models/Lead');
const Deal = require('../models/Deal');
const Order = require('../models/Order');
const Invoice = require('../models/Invoice');
const AuditLog = require('../models/AuditLog');
const CommunicationLog = require('../models/CommunicationLog');
const WorkflowJob = require('../models/WorkflowJob');
const WorkflowExecutionLog = require('../models/WorkflowExecutionLog');
const { scopeToOrg, recordAudit } = require('../utils/crmAutomation');

const router = express.Router();

function computeTotpToken(secret, stepOffset = 0) {
  const counter = Math.floor(Date.now() / 30000) + stepOffset;
  const hmac = crypto.createHmac('sha1', secret).update(String(counter)).digest('hex');
  const codeNum = parseInt(hmac.slice(-6), 16) % 1000000;
  return String(codeNum).padStart(6, '0');
}

// ==========================================
// 1. Public API Keys Management
// ==========================================
router.get('/api-keys', [auth, authorizeRoles('Organization Owner', 'admin', 'CEO')], async (req, res) => {
  try {
    const keys = await ApiKey.find(scopeToOrg(req, {}))
      .select('-keyHash')
      .populate('createdBy', 'name email')
      .sort({ createdAt: -1 });
    res.json(keys);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

router.post('/api-keys', [auth, authorizeRoles('Organization Owner', 'admin', 'CEO')], async (req, res) => {
  try {
    if (!req.organizationId) return res.status(400).json({ msg: 'Organization required for API keys' });
    const { name, scopes = ['read'], rateLimitPerMinute = 120, expiresDays } = req.body;
    if (!name) return res.status(400).json({ msg: 'API key name is required' });

    const rawKey = `pk_live_${crypto.randomBytes(24).toString('hex')}`;
    const keyHash = crypto.createHash('sha256').update(rawKey).digest('hex');
    const expiresAt = expiresDays ? new Date(Date.now() + Number(expiresDays) * 24 * 60 * 60 * 1000) : null;

    const apiKey = await ApiKey.create({
      organizationId: req.organizationId,
      name,
      keyPrefix: rawKey.slice(0, 14),
      keyHash,
      scopes,
      rateLimitPerMinute: Number(rateLimitPerMinute) || 120,
      expiresAt,
      createdBy: req.user.id,
    });

    await recordAudit({ action: 'CREATE', entity: 'ApiKey', entityId: apiKey._id, details: `Created API key "${name}"`, req });
    res.status(201).json({
      apiKey: { ...apiKey.toObject(), keyHash: undefined },
      rawKey,
    });
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

router.delete('/api-keys/:id', [auth, authorizeRoles('Organization Owner', 'admin', 'CEO')], async (req, res) => {
  try {
    const deleted = await ApiKey.findOneAndDelete(scopeToOrg(req, { _id: req.params.id }));
    if (!deleted) return res.status(404).json({ msg: 'API key not found' });
    res.json({ msg: 'API key revoked' });
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

// ==========================================
// 2. Public Rate-Limited Tenant API (/v1/*)
// ==========================================
router.get('/v1/customers', apiKeyAuth, async (req, res) => {
  try {
    const customers = await Customer.find(scopeToOrg(req, { isDeleted: { $ne: true } })).limit(100).lean();
    res.json({ data: customers });
  } catch (err) {
    res.status(500).json({ msg: 'Server error' });
  }
});

router.get('/v1/leads', apiKeyAuth, async (req, res) => {
  try {
    const leads = await Lead.find(scopeToOrg(req, {})).limit(100).lean();
    res.json({ data: leads });
  } catch (err) {
    res.status(500).json({ msg: 'Server error' });
  }
});

router.get('/v1/orders', apiKeyAuth, async (req, res) => {
  try {
    const orders = await Order.find(scopeToOrg(req, {})).limit(100).lean();
    res.json({ data: orders });
  } catch (err) {
    res.status(500).json({ msg: 'Server error' });
  }
});

// ==========================================
// 3. Multi-Factor Authentication (MFA)
// ==========================================
router.post('/mfa/setup', auth, async (req, res) => {
  try {
    const user = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ msg: 'User not found' });

    const secret = crypto.randomBytes(16).toString('hex');
    const recoveryCodes = Array.from({ length: 6 }, () => crypto.randomBytes(4).toString('hex').toUpperCase());
    user.mfa = { enabled: false, secret, recoveryCodes };
    await user.save();

    res.json({
      secret,
      currentTestCode: computeTotpToken(secret, 0),
      recoveryCodes,
    });
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

router.post('/mfa/verify', auth, async (req, res) => {
  try {
    const { code } = req.body;
    const user = await User.findById(req.user.id);
    if (!user || !user.mfa?.secret) return res.status(400).json({ msg: 'MFA not initialized' });

    const validWindow = [-1, 0, 1].some((offset) => computeTotpToken(user.mfa.secret, offset) === String(code));
    const isRecovery = user.mfa.recoveryCodes?.includes(String(code).toUpperCase());
    if (!validWindow && !isRecovery) {
      return res.status(400).json({ msg: 'Invalid MFA verification code' });
    }

    user.mfa.enabled = true;
    await user.save();
    res.json({ mfaEnabled: true });
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

router.post('/mfa/disable', auth, async (req, res) => {
  try {
    await User.findByIdAndUpdate(req.user.id, { $set: { 'mfa.enabled': false, 'mfa.secret': '', 'mfa.recoveryCodes': [] } });
    res.json({ mfaEnabled: false });
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

// ==========================================
// 4. Compliance: Data Retention, Export & Backup/Restore
// ==========================================
router.post('/compliance/retention', [auth, authorizeRoles('Organization Owner', 'admin')], async (req, res) => {
  try {
    const days = Math.max(30, Number(req.body.retentionDays || 365));
    const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

    const [auditRes, commRes, wfLogRes] = await Promise.all([
      AuditLog.deleteMany(scopeToOrg(req, { createdAt: { $lt: cutoff } })),
      CommunicationLog.deleteMany(scopeToOrg(req, { createdAt: { $lt: cutoff } })),
      WorkflowExecutionLog.deleteMany(scopeToOrg(req, { createdAt: { $lt: cutoff } })),
    ]);

    res.json({
      retentionDays: days,
      purged: {
        auditLogs: auditRes.deletedCount || 0,
        communicationLogs: commRes.deletedCount || 0,
        workflowLogs: wfLogRes.deletedCount || 0,
      },
    });
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

router.get('/backup', [auth, authorizeRoles('Organization Owner', 'admin', 'CEO')], async (req, res) => {
  try {
    const [customers, leads, deals, orders, invoices] = await Promise.all([
      Customer.find(scopeToOrg(req, {})).lean(),
      Lead.find(scopeToOrg(req, {})).lean(),
      Deal.find(scopeToOrg(req, {})).lean(),
      Order.find(scopeToOrg(req, {})).lean(),
      Invoice.find(scopeToOrg(req, {})).lean(),
    ]);

    const backup = {
      exportedAt: new Date().toISOString(),
      organizationId: req.organizationId || null,
      counts: {
        customers: customers.length,
        leads: leads.length,
        deals: deals.length,
        orders: orders.length,
        invoices: invoices.length,
      },
      data: { customers, leads, deals, orders, invoices },
    };

    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', `attachment; filename=prodify-backup-${Date.now()}.json`);
    res.send(JSON.stringify(backup, null, 2));
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

router.post('/restore', [auth, authorizeRoles('Organization Owner', 'admin')], async (req, res) => {
  try {
    const { data } = req.body;
    if (!data || typeof data !== 'object') return res.status(400).json({ msg: 'Backup data object required' });

    const orgId = req.organizationId || null;
    let restoredCustomers = 0;

    if (Array.isArray(data.customers)) {
      for (const c of data.customers.slice(0, 200)) {
        if (!c.email) continue;
        await Customer.findOneAndUpdate(
          scopeToOrg(req, { email: c.email }),
          { $setOnInsert: { ...c, _id: undefined, organizationId: orgId } },
          { upsert: true }
        );
        restoredCustomers += 1;
      }
    }

    await recordAudit({ action: 'RESTORE', entity: 'Organization', entityId: orgId, details: `Restored ${restoredCustomers} customer records`, req });
    res.json({ restoredCustomers });
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

// ==========================================
// 5. System Monitoring, Queue Health & Error Tracking
// ==========================================
router.get('/monitoring/health', [auth, authorizeRoles('Organization Owner', 'admin', 'CEO')], async (req, res) => {
  try {
    const mem = process.memoryUsage();
    const [queued, retrying, failed, completed, recentErrors] = await Promise.all([
      WorkflowJob.countDocuments(scopeToOrg(req, { status: 'queued' })),
      WorkflowJob.countDocuments(scopeToOrg(req, { status: 'retrying' })),
      WorkflowJob.countDocuments(scopeToOrg(req, { status: 'failed' })),
      WorkflowJob.countDocuments(scopeToOrg(req, { status: 'completed' })),
      WorkflowJob.find(scopeToOrg(req, { status: 'failed' })).select('trigger lastError updatedAt').sort({ updatedAt: -1 }).limit(10).lean(),
    ]);

    res.json({
      status: mongoose.connection.readyState === 1 ? 'healthy' : 'degraded',
      dbState: mongoose.connection.readyState,
      uptimeSeconds: Math.round(process.uptime()),
      memoryMB: {
        rss: Math.round(mem.rss / (1024 * 1024)),
        heapUsed: Math.round(mem.heapUsed / (1024 * 1024)),
      },
      queue: { queued, retrying, failed, completed },
      recentErrors,
    });
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

module.exports = router;
