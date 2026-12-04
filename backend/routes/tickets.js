const express = require('express');
const auth = require('../middleware/auth');
const { authorizePermissions } = require('../middleware/roleAuth');
const Ticket = require('../models/Ticket');
const Customer = require('../models/Customer');
const { scopeToOrg, sanitizeTenantBody, assertSameTenant } = require('../utils/crmAutomation');

const router = express.Router();

// Get all
router.get('/', [auth, authorizePermissions('tickets.read')], async (req, res) => {
  try {
    const { status, priority, customer } = req.query;
    let query = scopeToOrg(req, {});
    if (status) query.status = status;
    if (priority) query.priority = priority;
    if (customer) query.customer = customer;

    const tickets = await Ticket.find(query)
      .populate('customer', 'name email')
      .populate('assignedTo', 'name')
      .sort({ createdAt: -1 });
    res.json(tickets);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Get single
router.get('/:id', [auth, authorizePermissions('tickets.read')], async (req, res) => {
  try {
    const ticket = await Ticket.findOne(scopeToOrg(req, { _id: req.params.id }))
      .populate('customer', 'name email phone')
      .populate('assignedTo', 'name')
      .populate('messages.sender', 'name avatar');
    if (!ticket) return res.status(404).json({ msg: 'Ticket not found' });
    res.json(ticket);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Create
router.post('/', [auth, authorizePermissions('tickets.create')], async (req, res) => {
  try {
    const cleanBody = sanitizeTenantBody(req.body);
    if (cleanBody.customer) {
      await assertSameTenant(req, Customer, cleanBody.customer, 'Customer');
    }
    const ticket = new Ticket({
      ...cleanBody,
      organizationId: req.organizationId || null,
    });
    await ticket.save();
    res.json(ticket);
  } catch (err) {
    console.error(err.message);
    if (err.status) return res.status(err.status).json({ msg: err.message });
    res.status(500).send('Server error');
  }
});

// Update
router.put('/:id', [auth, authorizePermissions('tickets.update')], async (req, res) => {
  try {
    const updates = sanitizeTenantBody(req.body);
    const ticket = await Ticket.findOneAndUpdate(scopeToOrg(req, { _id: req.params.id }), updates, { new: true });
    if (!ticket) return res.status(404).json({ msg: 'Ticket not found' });
    res.json(ticket);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Add message
router.post('/:id/messages', [auth, authorizePermissions('tickets.update')], async (req, res) => {
  try {
    const { message, isInternal } = req.body;
    const ticket = await Ticket.findOne(scopeToOrg(req, { _id: req.params.id }));
    if (!ticket) return res.status(404).json({ msg: 'Ticket not found' });

    ticket.messages.push({
      sender: req.user.id,
      senderName: req.user.name || 'Agent', // Will use populated sender instead
      message,
      isInternal: isInternal || false
    });

    if (ticket.status === 'resolved' || ticket.status === 'closed') {
      ticket.status = 'open'; // Reopen ticket if a new message comes in
    }

    await ticket.save();
    
    // Return with populated messages
    const updatedTicket = await Ticket.findById(req.params.id)
      .populate('messages.sender', 'name avatar');

    res.json(updatedTicket);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

module.exports = router;
