const express = require('express');
const auth = require('../middleware/auth');
const EmailTemplate = require('../models/EmailTemplate');
const nodemailer = require('nodemailer');
const { scopeToOrg, sanitizeTenantBody } = require('../utils/crmAutomation');

const router = express.Router();

// Configure SMTP transporter from environment variables
const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST,
  port: Number(process.env.SMTP_PORT) || 587,
  secure: Number(process.env.SMTP_PORT) === 465,
  auth: {
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
  },
});

// Get all templates
router.get('/', auth, async (req, res) => {
  try {
    const templates = await EmailTemplate.find(scopeToOrg(req, {})).populate('createdBy', 'name').sort({ createdAt: -1 });
    res.json(templates);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Create template
router.post('/', auth, async (req, res) => {
  try {
    const { name, subject, body, variables, category } = req.body;
    const template = new EmailTemplate({
      organizationId: req.organizationId || null,
      name, subject, body, variables, category,
      createdBy: req.user ? req.user.id : null
    });
    await template.save();
    res.json(template);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Update template
router.put('/:id', auth, async (req, res) => {
  try {
    const updates = sanitizeTenantBody(req.body);
    const template = await EmailTemplate.findOneAndUpdate(scopeToOrg(req, { _id: req.params.id }), updates, { returnDocument: 'after' });
    if (!template) return res.status(404).json({ msg: 'Template not found' });
    res.json(template);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Delete template
router.delete('/:id', auth, async (req, res) => {
  try {
    const template = await EmailTemplate.findOneAndDelete(scopeToOrg(req, { _id: req.params.id }));
    if (!template) return res.status(404).json({ msg: 'Template not found' });
    res.json({ msg: 'Template deleted' });
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Send email using a template
router.post('/send', auth, async (req, res) => {
  try {
    const { templateId, to, context } = req.body; // context is an object mapping variables to values
    const template = await EmailTemplate.findOne(scopeToOrg(req, { _id: templateId }));
    if (!template) return res.status(404).json({ msg: 'Template not found' });

    let finalHtml = template.body;
    let finalSubject = template.subject;
    
    // Replace variables
    if (context) {
      for (const [key, value] of Object.entries(context)) {
        const regex = new RegExp(`{{${key}}}`, 'g');
        finalHtml = finalHtml.replace(regex, value);
        finalSubject = finalSubject.replace(regex, value);
      }
    }

    if (!to) {
      return res.status(400).json({ msg: 'Recipient email (to) is required' });
    }
    if (!process.env.SMTP_HOST || !process.env.SMTP_USER || !process.env.SMTP_PASS) {
      return res.status(500).json({ msg: 'SMTP email service is not configured on the server' });
    }

    await transporter.sendMail({
      from: process.env.SMTP_USER,
      to,
      subject: finalSubject,
      html: finalHtml,
    });
    
    // Log the activity to recent activity (optional integration)
    const Activity = require('../models/Activity');
    const Customer = require('../models/Customer');
    const customer = await Customer.findOne({ email: to });
    
    if (customer) {
      await Activity.create({
        type: 'email',
        description: `Sent email: ${finalSubject}`,
        relatedTo: { model: 'Customer', id: customer._id },
        performedBy: req.user ? req.user.id : null
      });
    }

    res.json({ msg: 'Email sent successfully', subject: finalSubject });
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error during email send');
  }
});

module.exports = router;
