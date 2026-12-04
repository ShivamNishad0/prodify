const express = require('express');
const auth = require('../middleware/auth');
const Customer = require('../models/Customer');
const Lead = require('../models/Lead');
const Deal = require('../models/Deal');
const Invoice = require('../models/Invoice');
const Ticket = require('../models/Ticket');
const Contract = require('../models/Contract');

const { scopeToOrg } = require('../utils/crmAutomation');

const router = express.Router();

/**
 * @route   GET /api/search?q=...
 * @desc    Global search across core CRM entities
 * @access  Private
 */
router.get('/', auth, async (req, res) => {
  try {
    const q = (req.query.q || '').trim();
    if (!q || q.length < 2) {
      return res.json({
        customers: [],
        leads: [],
        deals: [],
        invoices: [],
        tickets: [],
        contracts: [],
      });
    }

    const regex = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    const notDeleted = { isDeleted: { $ne: true } };

    const [customers, leads, deals, invoices, tickets, contracts] = await Promise.all([
      Customer.find(scopeToOrg(req, { ...notDeleted, $or: [{ name: regex }, { email: regex }, { phone: regex }] }))
        .select('name email status')
        .limit(5),
      Lead.find(scopeToOrg(req, { $or: [{ name: regex }, { email: regex }, { company: regex }] }))
        .select('name email company status')
        .limit(5),
      Deal.find(scopeToOrg(req, { ...notDeleted, title: regex }))
        .select('title value stage')
        .limit(5),
      Invoice.find(scopeToOrg(req, { ...notDeleted, invoiceNumber: regex }))
        .select('invoiceNumber totalAmount status')
        .limit(5),
      Ticket.find(scopeToOrg(req, { $or: [{ subject: regex }, { ticketNumber: regex }] }))
        .select('ticketNumber subject status priority')
        .limit(5),
      Contract.find(scopeToOrg(req, { ...notDeleted, title: regex }))
        .select('title status value')
        .limit(5),
    ]);

    res.json({ customers, leads, deals, invoices, tickets, contracts });
  } catch (err) {
    console.error('Global search error:', err.message);
    res.status(500).send('Server error');
  }
});

module.exports = router;
