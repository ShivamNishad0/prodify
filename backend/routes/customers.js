const express = require('express');
const auth = require('../middleware/auth');
const { authorizePermissions } = require('../middleware/roleAuth');
const Customer = require('../models/Customer');
const Order = require('../models/Order');
const Deal = require('../models/Deal');
const Invoice = require('../models/Invoice');
const Lead = require('../models/Lead');
const Ticket = require('../models/Ticket');
const Activity = require('../models/Activity');
const Payment = require('../models/Payment');
const Contract = require('../models/Contract');
const Quotation = require('../models/Quotation');
const Task = require('../models/Task');
const Document = require('../models/Document');
const { scopeToOrg, sanitizeTenantBody, recordAudit } = require('../utils/crmAutomation');

const router = express.Router();

// Get all customers with metrics, filters, search, and sorting
router.get('/', [auth, authorizePermissions('customers.read')], async (req, res) => {
  try {
    const { tags, segment, industry, companySize, region, status, search, sortBy = 'createdAt', sortOrder = 'desc', includeDeleted } = req.query;
    let query = scopeToOrg(req, includeDeleted === 'true' ? {} : { isDeleted: { $ne: true } });
    if (tags) query.tags = { $in: tags.split(',') };
    if (segment) query.segment = segment;
    if (industry) query.industry = industry;
    if (companySize) query.companySize = companySize;
    if (region) query.region = region;
    if (status) query.status = status;
    if (search) {
      const regex = { $regex: search, $options: 'i' };
      query.$or = [{ name: regex }, { email: regex }, { phone: regex }, { segment: regex }];
    }

    const sortDir = sortOrder === 'asc' ? 1 : -1;
    const mongoSort = sortBy === 'name' ? { name: sortDir } : { createdAt: sortDir };

    const customers = await Customer.find(query).populate('account', 'name').sort(mongoSort);

    const customersWithMetrics = await Promise.all(
      customers.map(async (customer) => {
        const customerOrders = await Order.find(scopeToOrg(req, { customer: customer._id }));
        const totalSpent = customerOrders.reduce((sum, order) => sum + (order.totalAmount || 0), 0);
        const orderCount = customerOrders.length;
        const lastOrder = customerOrders.length > 0
          ? customerOrders.sort((a, b) => new Date(b.orderDate) - new Date(a.orderDate))[0]
          : null;

        return {
          ...customer.toObject(),
          metrics: {
            totalSpent,
            orderCount,
            lastOrderDate: lastOrder ? lastOrder.orderDate : null
          }
        };
      })
    );

    if (sortBy === 'totalSpent') {
      customersWithMetrics.sort((a, b) =>
        sortOrder === 'asc'
          ? a.metrics.totalSpent - b.metrics.totalSpent
          : b.metrics.totalSpent - a.metrics.totalSpent
      );
    }

    res.json(customersWithMetrics);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Get customer by ID
router.get('/:id', [auth, authorizePermissions('customers.read')], async (req, res) => {
  try {
    const customer = await Customer.findOne(scopeToOrg(req, { _id: req.params.id }));
    if (!customer) {
      return res.status(404).json({ msg: 'Customer not found' });
    }
    res.json(customer);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Get Customer 360° Profile
router.get('/:id/360', [auth, authorizePermissions('customers.read')], async (req, res) => {
  try {
    const customer = await Customer.findOne(scopeToOrg(req, { _id: req.params.id }))
      .populate('account', 'name industry gstin website')
      .populate('owner', 'name email');
    if (!customer) return res.status(404).json({ msg: 'Customer not found' });

    const [orders, invoices, deals, leads, tickets, activities, payments, contracts, quotations, documents] = await Promise.all([
      Order.find(scopeToOrg(req, { customer: customer._id })).sort({ orderDate: -1 }).limit(20),
      Invoice.find(scopeToOrg(req, { customer: customer._id, isDeleted: { $ne: true } })).sort({ createdAt: -1 }).limit(20),
      Deal.find(scopeToOrg(req, { customer: customer._id, isDeleted: { $ne: true } })).sort({ createdAt: -1 }).limit(20),
      Lead.find(scopeToOrg(req, { convertedToCustomer: customer._id })).sort({ createdAt: -1 }).limit(10),
      Ticket.find(scopeToOrg(req, { customer: customer._id })).sort({ createdAt: -1 }).limit(20),
      Activity.find(scopeToOrg(req, { 'relatedTo.model': 'Customer', 'relatedTo.id': customer._id }))
        .populate('performedBy', 'name')
        .sort({ createdAt: -1 })
        .limit(30),
      Payment.find(scopeToOrg(req, { customer: customer._id })).sort({ paidAt: -1 }).limit(20),
      Contract.find(scopeToOrg(req, { customer: customer._id, isDeleted: { $ne: true } })).sort({ createdAt: -1 }).limit(20),
      Quotation.find(scopeToOrg(req, { customer: customer._id, isDeleted: { $ne: true } })).sort({ createdAt: -1 }).limit(20),
      Document.find(scopeToOrg(req, { relatedTo: 'Customer', relatedId: customer._id })).sort({ createdAt: -1 }).limit(20),
    ]);

    const leadIds = leads.map((l) => l._id);
    const taskOr = [{ 'relatedTo.model': 'Customer', 'relatedTo.id': customer._id }];
    if (leadIds.length > 0) {
      taskOr.push({ 'relatedTo.model': 'Lead', 'relatedTo.id': { $in: leadIds } });
    }
    const tasks = await Task.find(scopeToOrg(req, { $or: taskOr }))
      .populate('assignedTo', 'name')
      .sort({ dueDate: 1 })
      .limit(20);

    const totalSpent = orders.reduce((sum, o) => sum + (o.totalAmount || 0), 0);
    const totalPaid = payments.filter((p) => p.status === 'completed').reduce((sum, p) => sum + (p.amount || 0), 0);

    res.json({
      customer,
      metrics: {
        totalSpent,
        totalPaid,
        orderCount: orders.length,
        dealCount: deals.length,
        invoiceCount: invoices.length,
        paymentCount: payments.length,
        contractCount: contracts.length,
        ticketCount: tickets.length,
      },
      orders,
      invoices,
      payments,
      contracts,
      quotations,
      deals,
      leads,
      tickets,
      tasks,
      documents,
      activities,
    });
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Create customer
router.post('/', [auth, authorizePermissions('customers.create')], async (req, res) => {
  try {
    const clean = sanitizeTenantBody(req.body);
    const customer = new Customer({
      ...clean,
      organizationId: req.organizationId || null,
      owner: clean.owner || req.user.id,
    });
    await customer.save();
    await recordAudit({ action: 'CREATE', entity: 'Customer', entityId: customer._id, details: `Created customer ${customer.name}`, req });
    res.json(customer);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Update customer
router.put('/:id', [auth, authorizePermissions('customers.update')], async (req, res) => {
  try {
    const clean = sanitizeTenantBody(req.body);
    const customer = await Customer.findOneAndUpdate(
      scopeToOrg(req, { _id: req.params.id }),
      { ...clean, updatedAt: Date.now() },
      { returnDocument: 'after' }
    );
    if (!customer) {
      return res.status(404).json({ msg: 'Customer not found' });
    }
    res.json(customer);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Soft-delete customer
router.delete('/:id', [auth, authorizePermissions('customers.delete')], async (req, res) => {
  try {
    const customer = await Customer.findOneAndUpdate(
      scopeToOrg(req, { _id: req.params.id }),
      { isDeleted: true, deletedAt: new Date() },
      { returnDocument: 'after' }
    );
    if (!customer) {
      return res.status(404).json({ msg: 'Customer not found' });
    }
    await recordAudit({ action: 'DELETE', entity: 'Customer', entityId: customer._id, details: `Archived customer ${customer.name}`, req });
    res.json({ msg: 'Customer archived' });
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Restore soft-deleted customer
router.put('/:id/restore', [auth, authorizePermissions('customers.update')], async (req, res) => {
  try {
    const customer = await Customer.findOneAndUpdate(
      scopeToOrg(req, { _id: req.params.id }),
      { isDeleted: false, deletedAt: null },
      { returnDocument: 'after' }
    );
    if (!customer) {
      return res.status(404).json({ msg: 'Customer not found' });
    }
    await recordAudit({ action: 'RESTORE', entity: 'Customer', entityId: customer._id, details: `Restored customer ${customer.name}`, req });
    res.json(customer);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Get customer timeline
router.get('/:id/timeline', [auth, authorizePermissions('customers.read')], async (req, res) => {
  try {
    const page = parseInt(req.query.page) || 1;
    const limit = 20;
    const skip = (page - 1) * limit;

    const activities = await Activity.find(scopeToOrg(req, {
      'relatedTo.model': 'Customer',
      'relatedTo.id': req.params.id
    }))
    .populate('performedBy', 'name')
    .sort({ createdAt: -1 })
    .skip(skip)
    .limit(limit);

    res.json(activities);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Segments and Tags logic
router.get('/segments/all', [auth, authorizePermissions('customers.read')], async (req, res) => {
  try {
    const segments = await Customer.aggregate([
      { $match: scopeToOrg(req, { segment: { $exists: true, $ne: null, $ne: '' }, isDeleted: { $ne: true } }) },
      { $group: { _id: "$segment", count: { $sum: 1 }, totalRevenue: { $sum: "$annualRevenue" } } }
    ]);
    res.json(segments.map(s => ({ segment: s._id, count: s.count, totalRevenue: s.totalRevenue })));
  } catch (err) {
    res.status(500).send('Server error');
  }
});

router.get('/tags/all', [auth, authorizePermissions('customers.read')], async (req, res) => {
  try {
    const tags = await Customer.aggregate([
      { $match: scopeToOrg(req, { isDeleted: { $ne: true } }) },
      { $unwind: "$tags" },
      { $group: { _id: "$tags", count: { $sum: 1 } } }
    ]);
    res.json(tags.map(t => ({ tag: t._id, count: t.count })));
  } catch (err) {
    res.status(500).send('Server error');
  }
});

router.post('/:id/tags', [auth, authorizePermissions('customers.update')], async (req, res) => {
  try {
    const { tags } = req.body;
    const customer = await Customer.findOneAndUpdate(
      scopeToOrg(req, { _id: req.params.id }),
      { $addToSet: { tags: { $each: Array.isArray(tags) ? tags : [tags] } } },
      { returnDocument: 'after' }
    );
    res.json(customer);
  } catch (err) {
    res.status(500).send('Server error');
  }
});

router.delete('/:id/tags/:tag', [auth, authorizePermissions('customers.update')], async (req, res) => {
  try {
    const customer = await Customer.findOneAndUpdate(
      scopeToOrg(req, { _id: req.params.id }),
      { $pull: { tags: req.params.tag } },
      { returnDocument: 'after' }
    );
    res.json(customer);
  } catch (err) {
    res.status(500).send('Server error');
  }
});

router.put('/:id/segment', auth, async (req, res) => {
  try {
    const { segment } = req.body;
    const customer = await Customer.findByIdAndUpdate(req.params.id, { segment }, { returnDocument: 'after' });
    res.json(customer);
  } catch (err) {
    res.status(500).send('Server error');
  }
});

module.exports = router;
