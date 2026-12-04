const express = require('express');
const auth = require('../middleware/auth');
const Lead = require('../models/Lead');
const Customer = require('../models/Customer');
const Deal = require('../models/Deal');
const { logActivity, notifyUser } = require('../utils/crmAutomation');

const router = express.Router();

// Get all leads with filters (supports optional ?page=&limit=&search=)
router.get('/', auth, async (req, res) => {
  try {
    const { status, source, assignedTo, search, page, limit } = req.query;
    let query = {};
    if (status) query.status = status;
    if (source) query.source = source;
    if (assignedTo) query.assignedTo = assignedTo;
    if (search) {
      const regex = { $regex: search, $options: 'i' };
      query.$or = [{ name: regex }, { email: regex }, { company: regex }];
    }

    const baseQuery = Lead.find(query).populate('assignedTo', 'name email').sort({ createdAt: -1 });

    if (page !== undefined) {
      const pageNum = Math.max(1, parseInt(page, 10) || 1);
      const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));
      const [data, total] = await Promise.all([
        baseQuery.skip((pageNum - 1) * limitNum).limit(limitNum),
        Lead.countDocuments(query),
      ]);
      return res.json({ data, pagination: { total, page: pageNum, limit: limitNum, pages: Math.ceil(total / limitNum) } });
    }

    const leads = await baseQuery;
    res.json(leads);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Get single lead
router.get('/:id', auth, async (req, res) => {
  try {
    const lead = await Lead.findById(req.params.id).populate('assignedTo', 'name email').populate('convertedToCustomer', 'name');
    if (!lead) {
      return res.status(404).json({ msg: 'Lead not found' });
    }
    res.json(lead);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Create lead
router.post('/', auth, async (req, res) => {
  try {
    const { name, email, phone, company, source, status, score, assignedTo, notes } = req.body;
    const lead = new Lead({
      name, email, phone, company, source, status, score, assignedTo, notes
    });
    await lead.save();

    if (lead.assignedTo && String(lead.assignedTo) !== String(req.user?.id)) {
      await notifyUser({
        userId: lead.assignedTo,
        message: `New lead assigned to you: ${lead.name}`,
        type: 'info',
      });
    }

    res.json(lead);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Update lead
router.put('/:id', auth, async (req, res) => {
  try {
    const { name, email, phone, company, source, status, score, assignedTo, notes } = req.body;
    const lead = await Lead.findByIdAndUpdate(
      req.params.id,
      { name, email, phone, company, source, status, score, assignedTo, notes, updatedAt: Date.now() },
      { new: true }
    );
    if (!lead) {
      return res.status(404).json({ msg: 'Lead not found' });
    }
    res.json(lead);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Delete lead
router.delete('/:id', auth, async (req, res) => {
  try {
    const lead = await Lead.findByIdAndDelete(req.params.id);
    if (!lead) {
      return res.status(404).json({ msg: 'Lead not found' });
    }
    res.json({ msg: 'Lead deleted' });
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Convert lead to customer (and optionally create an initial Deal)
router.post('/:id/convert', auth, async (req, res) => {
  try {
    const lead = await Lead.findById(req.params.id);
    if (!lead) {
      return res.status(404).json({ msg: 'Lead not found' });
    }
    if (lead.status === 'converted') {
      return res.status(400).json({ msg: 'Lead is already converted' });
    }

    // Reuse existing customer if email already exists
    let customer = await Customer.findOne({ email: lead.email });
    if (!customer) {
      customer = new Customer({
        name: lead.name,
        email: lead.email,
        phone: lead.phone || '',
        source: lead.source || '',
        tags: lead.company ? [lead.company] : [],
        status: 'active'
      });
      await customer.save();
    }

    lead.status = 'converted';
    lead.convertedToCustomer = customer._id;
    lead.updatedAt = Date.now();
    await lead.save();

    let deal = null;
    if (req.body?.createDeal) {
      deal = await Deal.create({
        title: req.body.dealTitle || `${lead.company || lead.name} - Opportunity`,
        value: Number(req.body.dealValue) || 0,
        customer: customer._id,
        lead: lead._id,
        assignedTo: lead.assignedTo || req.user?.id,
        stage: 'lead',
      });
    }

    await logActivity({
      type: 'lead_converted',
      description: `Lead "${lead.name}" converted to customer${deal ? ` with deal "${deal.title}"` : ''}`,
      model: 'Customer',
      id: customer._id,
      performedBy: req.user?.id,
      metadata: { leadId: lead._id, dealId: deal?._id },
    });

    await notifyUser({
      userId: lead.assignedTo || req.user?.id,
      message: `Lead "${lead.name}" converted to customer`,
      type: 'success',
    });

    res.json({ lead, customer, deal });
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

module.exports = router;
