const express = require('express');
const crypto = require('crypto');
const auth = require('../middleware/auth');
const { authorizeRoles } = require('../middleware/roleAuth');
const Webhook = require('../models/Webhook');
const { scopeToOrg, recordAudit } = require('../utils/crmAutomation');

const router = express.Router();

async function sendWebhookRequest(webhook, event, payload) {
  const body = JSON.stringify({ event, timestamp: new Date().toISOString(), data: payload });
  const headers = { 'Content-Type': 'application/json', 'x-prodify-event': event };

  if (webhook.secret) {
    headers['x-prodify-signature'] = crypto.createHmac('sha256', webhook.secret).update(body).digest('hex');
  }

  try {
    const response = await fetch(webhook.url, { method: 'POST', headers, body });
    webhook.lastStatus = response.status;
    webhook.lastTriggeredAt = new Date();
    await webhook.save();
    return response.status;
  } catch (err) {
    webhook.lastStatus = 0;
    webhook.lastTriggeredAt = new Date();
    await webhook.save();
    return 0;
  }
}

function verifyWebhookSignature(rawBody, signature, secret) {
  if (!rawBody || !signature || !secret) return false;
  const payloadStr = typeof rawBody === 'string' ? rawBody : JSON.stringify(rawBody);
  const expected = crypto.createHmac('sha256', secret).update(payloadStr).digest('hex');
  const sigBuf = Buffer.from(String(signature), 'utf8');
  const expBuf = Buffer.from(expected, 'utf8');
  if (sigBuf.length !== expBuf.length) return false;
  return crypto.timingSafeEqual(sigBuf, expBuf);
}

async function dispatchTenantWebhooks(organizationId, event, payload) {
  try {
    const orgFilter = organizationId
      ? { organizationId }
      : { $or: [{ organizationId: null }, { organizationId: { $exists: false } }] };
    const hooks = await Webhook.find({ ...orgFilter, isActive: true, events: { $in: [event, '*'] } });
    await Promise.all(hooks.map((h) => sendWebhookRequest(h, event, payload)));
  } catch (err) {
    console.warn('dispatchTenantWebhooks warning:', err.message);
  }
}

// Get all webhooks
router.get('/', [auth, authorizeRoles('admin', 'CEO')], async (req, res) => {
  try {
    const webhooks = await Webhook.find(scopeToOrg(req, {})).sort({ createdAt: -1 });
    res.json(webhooks);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Create webhook
router.post('/', [auth, authorizeRoles('admin', 'CEO')], async (req, res) => {
  try {
    const { name, url, events, secret } = req.body;
    if (!name || !url) return res.status(400).json({ msg: 'name and url are required' });

    const webhook = await Webhook.create({
      organizationId: req.organizationId || null,
      name,
      url,
      events: Array.isArray(events) && events.length ? events : ['*'],
      secret: secret || crypto.randomBytes(16).toString('hex'),
      createdBy: req.user.id,
    });
    await recordAudit({ action: 'CREATE', entity: 'Webhook', entityId: webhook._id, details: `Created webhook "${webhook.name}"`, req });
    res.status(201).json(webhook);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Test webhook
router.post('/:id/test', [auth, authorizeRoles('admin', 'CEO')], async (req, res) => {
  try {
    const webhook = await Webhook.findOne(scopeToOrg(req, { _id: req.params.id }));
    if (!webhook) return res.status(404).json({ msg: 'Webhook not found' });

    const status = await sendWebhookRequest(webhook, 'webhook.test', { message: 'Test ping from Prodify CRM' });
    res.json({ status, webhook });
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Delete webhook
router.delete('/:id', [auth, authorizeRoles('admin', 'CEO')], async (req, res) => {
  try {
    const webhook = await Webhook.findOneAndDelete(scopeToOrg(req, { _id: req.params.id }));
    if (!webhook) return res.status(404).json({ msg: 'Webhook not found' });
    res.json({ msg: 'Webhook deleted' });
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Verify webhook HMAC-SHA256 signature
router.post('/verify-signature', auth, (req, res) => {
  const { payload, signature, secret } = req.body;
  const valid = verifyWebhookSignature(payload, signature, secret);
  res.json({ valid });
});

module.exports = router;
module.exports.sendWebhookRequest = sendWebhookRequest;
module.exports.verifyWebhookSignature = verifyWebhookSignature;
module.exports.dispatchTenantWebhooks = dispatchTenantWebhooks;
