const express = require('express');
const nodemailer = require('nodemailer');
const auth = require('../middleware/auth');
const { authorizePermissions } = require('../middleware/roleAuth');
const Campaign = require('../models/Campaign');
const CommunicationLog = require('../models/CommunicationLog');
const ConsentPreference = require('../models/ConsentPreference');
const EmailTemplate = require('../models/EmailTemplate');
const Customer = require('../models/Customer');
const Lead = require('../models/Lead');
const { scopeToOrg, sanitizeTenantBody, logActivity, recordAudit } = require('../utils/crmAutomation');

const router = express.Router();

const TRANSPARENT_GIF = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');

function getMailer() {
  if (!process.env.SMTP_HOST || !process.env.SMTP_USER || !process.env.SMTP_PASS) return null;
  return nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT) || 587,
    secure: Number(process.env.SMTP_PORT) === 465,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
  });
}

async function resolveAudience(reqOrOrgFilter, audience = {}) {
  const targetModel = audience.targetModel || 'Customer';
  const Model = targetModel === 'Lead' ? Lead : Customer;
  const query = typeof reqOrOrgFilter === 'function' ? reqOrOrgFilter({}) : { ...reqOrOrgFilter };

  if (audience.segment) query.segment = audience.segment;
  if (audience.statusFilter) query.status = audience.statusFilter;
  if (Array.isArray(audience.tags) && audience.tags.length > 0) {
    query.tags = { $in: audience.tags };
  }

  const docs = await Model.find(query).select('name firstName lastName email phone segment status tags').lean();
  return docs.map((d) => ({
    recipientId: d._id,
    name: d.name || `${d.firstName || ''} ${d.lastName || ''}`.trim() || 'Contact',
    email: (d.email || '').toLowerCase(),
    phone: d.phone || '',
  }));
}

async function isOptedOutOrBounced(organizationId, { email, phone, channel = 'email' }) {
  const orgFilter = organizationId ? { organizationId } : { $or: [{ organizationId: null }, { organizationId: { $exists: false } }] };
  const orConds = [];
  if (email) orConds.push({ email: email.toLowerCase() });
  if (phone) orConds.push({ phone });
  if (orConds.length === 0) return false;

  const pref = await ConsentPreference.findOne({ ...orgFilter, $or: orConds }).lean();
  if (!pref) return false;
  if (channel === 'email' && (pref.bounced || pref.channels?.email === false)) return true;
  if (channel === 'whatsapp' && pref.channels?.whatsapp === false) return true;
  if (channel === 'sms' && pref.channels?.sms === false) return true;
  if (channel === 'call' && pref.channels?.call === false) return true;
  return false;
}

// ==========================================
// Public Open / Click / Unsubscribe / Bounce Tracking
// ==========================================
router.get('/track/open/:campaignId/:recipientId', async (req, res) => {
  try {
    const campaign = await Campaign.findById(req.params.campaignId);
    if (campaign) {
      const rec = campaign.recipients.find((r) => String(r.recipientId) === req.params.recipientId);
      if (rec && !rec.openedAt) {
        rec.openedAt = new Date();
        if (rec.status === 'sent') rec.status = 'opened';
        campaign.stats.opened = (campaign.stats.opened || 0) + 1;
        await campaign.save();
      }
    }
  } catch {
    // Never fail tracking pixel
  }
  res.setHeader('Content-Type', 'image/gif');
  res.send(TRANSPARENT_GIF);
});

router.get('/track/click/:campaignId/:recipientId', async (req, res) => {
  const targetUrl = req.query.url ? String(req.query.url) : '/';
  try {
    const campaign = await Campaign.findById(req.params.campaignId);
    if (campaign) {
      const rec = campaign.recipients.find((r) => String(r.recipientId) === req.params.recipientId);
      if (rec && !rec.clickedAt) {
        rec.clickedAt = new Date();
        rec.status = 'clicked';
        campaign.stats.clicked = (campaign.stats.clicked || 0) + 1;
        await campaign.save();
      }
    }
  } catch {
    // Non-fatal
  }
  res.redirect(targetUrl);
});

router.post('/unsubscribe', async (req, res) => {
  try {
    const { email, phone, channel = 'email', campaignId, reason } = req.body;
    if (!email && !phone) return res.status(400).json({ msg: 'email or phone is required' });

    let orgId = null;
    if (campaignId) {
      const campaign = await Campaign.findById(campaignId);
      if (campaign) {
        orgId = campaign.organizationId;
        const rec = campaign.recipients.find((r) => (email && r.email === email.toLowerCase()) || (phone && r.phone === phone));
        if (rec && rec.status !== 'unsubscribed') {
          rec.status = 'unsubscribed';
          campaign.stats.unsubscribed = (campaign.stats.unsubscribed || 0) + 1;
          await campaign.save();
        }
      }
    }

    const query = {
      ...(orgId ? { organizationId: orgId } : {}),
      ...(email ? { email: email.toLowerCase() } : { phone }),
    };
    const pref = await ConsentPreference.findOneAndUpdate(
      query,
      {
        $set: {
          organizationId: orgId,
          email: email ? email.toLowerCase() : '',
          phone: phone || '',
          [`channels.${channel}`]: false,
          optOutReason: reason || 'User unsubscribed',
          unsubscribedAt: new Date(),
          source: 'unsubscribe_link',
        },
      },
      { upsert: true, returnDocument: 'after' }
    );
    res.json({ msg: 'Unsubscribed successfully', preference: pref });
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

router.post('/bounce', [auth, authorizePermissions('email_templates.update')], async (req, res) => {
  try {
    const { email, reason, campaignId } = req.body;
    if (!email) return res.status(400).json({ msg: 'email is required' });

    const pref = await ConsentPreference.findOneAndUpdate(
      scopeToOrg(req, { email: email.toLowerCase() }),
      {
        $set: {
          organizationId: req.organizationId || null,
          email: email.toLowerCase(),
          bounced: true,
          bounceReason: reason || 'Hard bounce',
        },
        $inc: { bounceCount: 1 },
      },
      { upsert: true, returnDocument: 'after' }
    );

    if (campaignId) {
      const campaign = await Campaign.findOne(scopeToOrg(req, { _id: campaignId }));
      if (campaign) {
        const rec = campaign.recipients.find((r) => r.email === email.toLowerCase());
        if (rec && rec.status !== 'bounced') {
          rec.status = 'bounced';
          campaign.stats.bounced = (campaign.stats.bounced || 0) + 1;
          await campaign.save();
        }
      }
    }
    res.json(pref);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

// ==========================================
// Analytics Summary
// ==========================================
router.get('/analytics/summary', [auth, authorizePermissions('email_templates.read')], async (req, res) => {
  try {
    const campaigns = await Campaign.find(scopeToOrg(req, {})).lean();
    let totalSent = 0;
    let totalOpened = 0;
    let totalClicked = 0;
    let totalBounced = 0;
    let totalUnsubscribed = 0;
    const byType = {};

    for (const c of campaigns) {
      totalSent += c.stats?.sent || 0;
      totalOpened += c.stats?.opened || 0;
      totalClicked += c.stats?.clicked || 0;
      totalBounced += c.stats?.bounced || 0;
      totalUnsubscribed += c.stats?.unsubscribed || 0;
      byType[c.type] = (byType[c.type] || 0) + 1;
    }

    res.json({
      totalCampaigns: campaigns.length,
      totalSent,
      totalOpened,
      totalClicked,
      totalBounced,
      totalUnsubscribed,
      openRate: totalSent ? Math.round((totalOpened / totalSent) * 100) : 0,
      clickRate: totalSent ? Math.round((totalClicked / totalSent) * 100) : 0,
      bounceRate: totalSent ? Math.round((totalBounced / totalSent) * 100) : 0,
      unsubscribeRate: totalSent ? Math.round((totalUnsubscribed / totalSent) * 100) : 0,
      byType: Object.entries(byType).map(([type, count]) => ({ type, count })),
    });
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

// ==========================================
// Audience Preview
// ==========================================
router.post('/audience-preview', [auth, authorizePermissions('email_templates.read')], async (req, res) => {
  try {
    const contacts = await resolveAudience((q) => scopeToOrg(req, q), req.body || {});
    res.json({ count: contacts.length, sample: contacts.slice(0, 20) });
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

// ==========================================
// Omnichannel Communication (WhatsApp, SMS, Call, History)
// ==========================================
router.get('/communications', [auth, authorizePermissions('email_templates.read')], async (req, res) => {
  try {
    const query = scopeToOrg(req, {});
    if (req.query.channel) query.channel = req.query.channel;
    const logs = await CommunicationLog.find(query)
      .populate('performedBy', 'name')
      .populate('campaign', 'name')
      .sort({ createdAt: -1 })
      .limit(100);
    res.json(logs);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

router.post('/send-whatsapp', [auth, authorizePermissions('email_templates.create')], async (req, res) => {
  try {
    const { to, message, recipientModel = 'Other', recipientId = null } = req.body;
    if (!to || !message) return res.status(400).json({ msg: 'to and message are required' });

    if (await isOptedOutOrBounced(req.organizationId, { phone: to, channel: 'whatsapp' })) {
      return res.status(400).json({ msg: 'Recipient has opted out of WhatsApp communications' });
    }

    const log = await CommunicationLog.create({
      organizationId: req.organizationId || null,
      channel: 'whatsapp',
      direction: 'outbound',
      recipientModel,
      recipientId,
      to,
      body: message,
      status: 'sent',
      providerMessageId: `WA-${Date.now()}`,
      performedBy: req.user.id,
    });

    if (recipientId && recipientModel !== 'Other') {
      await logActivity({
        organizationId: req.organizationId,
        type: 'note',
        description: `WhatsApp message sent to ${to}: ${message.slice(0, 80)}`,
        model: recipientModel,
        id: recipientId,
        performedBy: req.user.id,
      });
    }

    res.status(201).json(log);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

router.post('/send-sms', [auth, authorizePermissions('email_templates.create')], async (req, res) => {
  try {
    const { to, message, recipientModel = 'Other', recipientId = null } = req.body;
    if (!to || !message) return res.status(400).json({ msg: 'to and message are required' });

    if (await isOptedOutOrBounced(req.organizationId, { phone: to, channel: 'sms' })) {
      return res.status(400).json({ msg: 'Recipient has opted out of SMS communications' });
    }

    const log = await CommunicationLog.create({
      organizationId: req.organizationId || null,
      channel: 'sms',
      direction: 'outbound',
      recipientModel,
      recipientId,
      to,
      body: message,
      status: 'sent',
      providerMessageId: `SMS-${Date.now()}`,
      performedBy: req.user.id,
    });

    res.status(201).json(log);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

router.post('/log-call', [auth, authorizePermissions('email_templates.create')], async (req, res) => {
  try {
    const { to, outcome, notes, durationSeconds = 0, direction = 'outbound', recipientModel = 'Other', recipientId = null } = req.body;
    if (!to) return res.status(400).json({ msg: 'to phone number is required' });

    const log = await CommunicationLog.create({
      organizationId: req.organizationId || null,
      channel: 'call',
      direction,
      recipientModel,
      recipientId,
      to,
      outcome: outcome || 'Connected',
      body: notes || '',
      durationSeconds: Number(durationSeconds) || 0,
      status: 'completed',
      performedBy: req.user.id,
    });

    if (recipientId && recipientModel !== 'Other') {
      await logActivity({
        organizationId: req.organizationId,
        type: 'call',
        description: `Call (${direction}, ${durationSeconds}s) to ${to} — ${outcome || 'Connected'}`,
        model: recipientModel,
        id: recipientId,
        performedBy: req.user.id,
      });
    }

    res.status(201).json(log);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

// ==========================================
// Consent & Opt-Out Management
// ==========================================
router.get('/consents', [auth, authorizePermissions('email_templates.read')], async (req, res) => {
  try {
    const prefs = await ConsentPreference.find(scopeToOrg(req, {})).sort({ updatedAt: -1 });
    res.json(prefs);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

router.post('/consents', [auth, authorizePermissions('email_templates.update')], async (req, res) => {
  try {
    const clean = sanitizeTenantBody(req.body);
    const { email, phone, channels, bounced, optOutReason } = clean;
    if (!email && !phone) return res.status(400).json({ msg: 'email or phone is required' });

    const query = scopeToOrg(req, email ? { email: email.toLowerCase() } : { phone });
    const pref = await ConsentPreference.findOneAndUpdate(
      query,
      {
        $set: {
          organizationId: req.organizationId || null,
          email: email ? email.toLowerCase() : '',
          phone: phone || '',
          channels: channels || { email: true, whatsapp: true, sms: true, call: true },
          bounced: Boolean(bounced),
          optOutReason: optOutReason || '',
          source: 'admin',
        },
      },
      { upsert: true, returnDocument: 'after' }
    );
    res.json(pref);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

// ==========================================
// Scheduled & Automated Campaign Execution
// ==========================================
async function executeCampaignInternal(campaign, userId = null) {
  const orgFilter = campaign.organizationId
    ? { organizationId: campaign.organizationId }
    : { $or: [{ organizationId: null }, { organizationId: { $exists: false } }] };

  const audience = await resolveAudience(orgFilter, campaign.audience);
  const mailer = getMailer();
  const channel = campaign.type === 'whatsapp' ? 'whatsapp' : campaign.type === 'sms' ? 'sms' : 'email';

  let subject = campaign.subject;
  let body = campaign.body;
  if ((!subject || !body) && campaign.template) {
    const tpl = await EmailTemplate.findById(campaign.template);
    if (tpl) {
      subject = subject || tpl.subject;
      body = body || tpl.body;
    }
  }
  if (campaign.type === 'drip' && Array.isArray(campaign.dripSteps) && campaign.dripSteps.length > 0) {
    subject = subject || campaign.dripSteps[0].subject;
    body = body || campaign.dripSteps[0].body;
  }

  let sentCount = 0;
  const recipients = [];

  for (const contact of audience) {
    const optedOut = await isOptedOutOrBounced(campaign.organizationId, {
      email: contact.email,
      phone: contact.phone,
      channel,
    });
    if (optedOut || (channel === 'email' && !contact.email) || ((channel === 'whatsapp' || channel === 'sms') && !contact.phone)) {
      recipients.push({ ...contact, status: 'skipped' });
      continue;
    }

    const personalizedBody = (body || '').replace(/{{name}}/g, contact.name);
    const personalizedSubject = (subject || campaign.name).replace(/{{name}}/g, contact.name);

    if (channel === 'email' && mailer) {
      try {
        await mailer.sendMail({
          from: process.env.SMTP_USER,
          to: contact.email,
          subject: personalizedSubject,
          html: personalizedBody,
        });
      } catch (mailErr) {
        console.warn('Campaign email warning:', mailErr.message);
      }
    }

    await CommunicationLog.create({
      organizationId: campaign.organizationId || null,
      channel,
      direction: 'outbound',
      recipientModel: campaign.audience?.targetModel || 'Customer',
      recipientId: contact.recipientId,
      to: channel === 'email' ? contact.email : contact.phone,
      subject: personalizedSubject,
      body: personalizedBody,
      status: 'sent',
      campaign: campaign._id,
      performedBy: userId,
    });

    sentCount += 1;
    recipients.push({
      ...contact,
      status: 'sent',
      currentStep: 1,
      sentAt: new Date(),
    });
  }

  campaign.recipients = recipients;
  campaign.stats.totalRecipients = audience.length;
  campaign.stats.sent = sentCount;
  campaign.stats.delivered = sentCount;
  campaign.executedAt = new Date();
  campaign.status = campaign.type === 'drip' ? 'running' : 'completed';
  await campaign.save();
  return campaign;
}

router.post('/run-scheduled', [auth, authorizePermissions('email_templates.update')], async (req, res) => {
  try {
    const now = new Date();
    const dueCampaigns = await Campaign.find(
      scopeToOrg(req, {
        status: 'scheduled',
        scheduledAt: { $lte: now },
      })
    );

    const executedIds = [];
    for (const camp of dueCampaigns) {
      await executeCampaignInternal(camp, req.user.id);
      executedIds.push(camp._id);
    }
    res.json({ executedCount: executedIds.length, executedIds });
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

// ==========================================
// Campaigns CRUD & Execute
// ==========================================
router.get('/', [auth, authorizePermissions('email_templates.read')], async (req, res) => {
  try {
    const campaigns = await Campaign.find(scopeToOrg(req, {}))
      .populate('template', 'name subject')
      .populate('createdBy', 'name')
      .sort({ createdAt: -1 });
    res.json(campaigns);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

router.post('/', [auth, authorizePermissions('email_templates.create')], async (req, res) => {
  try {
    const clean = sanitizeTenantBody(req.body);
    if (!clean.name) return res.status(400).json({ msg: 'Campaign name is required' });

    const campaign = await Campaign.create({
      ...clean,
      organizationId: req.organizationId || null,
      status: clean.scheduledAt ? 'scheduled' : (clean.status || 'draft'),
      createdBy: req.user.id,
    });
    res.status(201).json(campaign);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

router.put('/:id', [auth, authorizePermissions('email_templates.update')], async (req, res) => {
  try {
    const clean = sanitizeTenantBody(req.body);
    const campaign = await Campaign.findOneAndUpdate(scopeToOrg(req, { _id: req.params.id }), { $set: clean }, { returnDocument: 'after' });
    if (!campaign) return res.status(404).json({ msg: 'Campaign not found' });
    res.json(campaign);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

router.post('/:id/execute', [auth, authorizePermissions('email_templates.update')], async (req, res) => {
  try {
    const campaign = await Campaign.findOne(scopeToOrg(req, { _id: req.params.id }));
    if (!campaign) return res.status(404).json({ msg: 'Campaign not found' });

    const updated = await executeCampaignInternal(campaign, req.user.id);
    await recordAudit({ action: 'EXECUTE', entity: 'Campaign', entityId: campaign._id, details: `Executed campaign ${campaign.name} (${updated.stats.sent} sent)`, req });
    res.json(updated);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

router.delete('/:id', [auth, authorizePermissions('email_templates.delete')], async (req, res) => {
  try {
    const campaign = await Campaign.findOneAndDelete(scopeToOrg(req, { _id: req.params.id }));
    if (!campaign) return res.status(404).json({ msg: 'Campaign not found' });
    res.json({ msg: 'Campaign deleted' });
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

module.exports = router;
