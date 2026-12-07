const express = require('express');
const PDFDocument = require('pdfkit');
const auth = require('../middleware/auth');
const { authorizePermissions } = require('../middleware/roleAuth');
const Customer = require('../models/Customer');
const Lead = require('../models/Lead');
const Deal = require('../models/Deal');
const Order = require('../models/Order');
const Invoice = require('../models/Invoice');
const Payment = require('../models/Payment');
const Ticket = require('../models/Ticket');
const Inventory = require('../models/Inventory');
const Warehouse = require('../models/Warehouse');
const Campaign = require('../models/Campaign');
const SalesTarget = require('../models/SalesTarget');
const SavedReport = require('../models/SavedReport');
const { scopeToOrg, sanitizeTenantBody, notifyUser } = require('../utils/crmAutomation');

const router = express.Router();

function buildDateRange(startDate, endDate, fallbackDays = 30) {
  const end = endDate ? new Date(endDate) : new Date();
  const start = startDate ? new Date(startDate) : new Date(end.getTime() - fallbackDays * 24 * 60 * 60 * 1000);
  const spanMs = Math.max(24 * 60 * 60 * 1000, end.getTime() - start.getTime());
  const prevStart = new Date(start.getTime() - spanMs);
  const prevEnd = new Date(start.getTime());
  return { start, end, prevStart, prevEnd };
}

function getEntityModel(entity) {
  switch (entity) {
    case 'leads': return Lead;
    case 'deals': return Deal;
    case 'customers': return Customer;
    case 'orders': return Order;
    case 'invoices': return Invoice;
    case 'payments': return Payment;
    case 'tickets': return Ticket;
    case 'inventory': return Inventory;
    case 'campaigns': return Campaign;
    default: return null;
  }
}

// ==========================================
// 7 Role-Based Dashboards (Tenant-Scoped)
// ==========================================
router.get('/role-dashboard', [auth, authorizePermissions('reports.read')], async (req, res) => {
  try {
    const role = String(req.query.role || req.user.role || 'ceo').toLowerCase().replace(/\s+/g, '_');
    const { start, end, prevStart, prevEnd } = buildDateRange(req.query.startDate, req.query.endDate, 30);

    if (role === 'ceo' || role === 'admin' || role === 'org_owner' || role === 'organization_owner') {
      const [ordersCurr, ordersPrev, targets, deals, customersCount] = await Promise.all([
        Order.find(scopeToOrg(req, { createdAt: { $gte: start, $lte: end }, status: { $ne: 'cancelled' } })).lean(),
        Order.find(scopeToOrg(req, { createdAt: { $gte: prevStart, $lt: prevEnd }, status: { $ne: 'cancelled' } })).lean(),
        SalesTarget.find(scopeToOrg(req, {})).lean(),
        Deal.find(scopeToOrg(req, { stage: { $nin: ['closed_won', 'closed_lost'] } })).lean(),
        Customer.countDocuments(scopeToOrg(req, { isDeleted: { $ne: true } })),
      ]);

      const revenue = ordersCurr.reduce((s, o) => s + (o.totalAmount || 0), 0);
      const prevRevenue = ordersPrev.reduce((s, o) => s + (o.totalAmount || 0), 0);
      const growthPct = prevRevenue > 0 ? Math.round(((revenue - prevRevenue) / prevRevenue) * 100) : (revenue > 0 ? 100 : 0);
      const targetTotal = targets.reduce((s, t) => s + (t.targetAmount || 0), 0);
      const weightedPipeline = deals.reduce((s, d) => s + ((d.value || 0) * ((d.probability || 50) / 100)), 0);

      return res.json({
        role: 'ceo',
        kpis: [
          { label: 'Period Revenue', value: Number(revenue.toFixed(2)), format: 'currency', delta: `${growthPct}% vs prev` },
          { label: 'Revenue Growth', value: growthPct, format: 'percent' },
          { label: 'Sales Targets', value: Number(targetTotal.toFixed(2)), format: 'currency' },
          { label: 'Weighted Pipeline', value: Number(weightedPipeline.toFixed(2)), format: 'currency' },
          { label: 'Total Customers', value: customersCount, format: 'number' },
        ],
      });
    }

    if (role === 'sales_manager' || role === 'manager') {
      const deals = await Deal.find(scopeToOrg(req, {})).populate('assignedTo', 'name').lean();
      const won = deals.filter((d) => d.stage === 'closed_won');
      const lost = deals.filter((d) => d.stage === 'closed_lost');
      const closed = won.length + lost.length;
      const winRate = closed > 0 ? Math.round((won.length / closed) * 100) : 0;
      const openPipeline = deals
        .filter((d) => !['closed_won', 'closed_lost'].includes(d.stage))
        .reduce((s, d) => s + (d.value || 0), 0);

      const repMap = {};
      for (const d of won) {
        const rep = d.assignedTo?.name || 'Unassigned';
        repMap[rep] = (repMap[rep] || 0) + (d.value || 0);
      }

      return res.json({
        role: 'sales_manager',
        kpis: [
          { label: 'Open Pipeline', value: Number(openPipeline.toFixed(2)), format: 'currency' },
          { label: 'Win Rate', value: winRate, format: 'percent' },
          { label: 'Won Deals', value: won.length, format: 'number' },
          { label: 'Total Deals', value: deals.length, format: 'number' },
        ],
        breakdown: Object.entries(repMap).map(([name, value]) => ({ name, value })),
      });
    }

    if (role === 'salesperson' || role === 'sales') {
      const [myLeads, myDeals, myTargets] = await Promise.all([
        Lead.countDocuments(scopeToOrg(req, { assignedTo: req.user.id })),
        Deal.find(scopeToOrg(req, { assignedTo: req.user.id })).lean(),
        SalesTarget.find(scopeToOrg(req, { user: req.user.id })).lean(),
      ]);
      const wonValue = myDeals.filter((d) => d.stage === 'closed_won').reduce((s, d) => s + (d.value || 0), 0);
      const targetVal = myTargets.reduce((s, t) => s + (t.targetAmount || 0), 0);

      return res.json({
        role: 'salesperson',
        kpis: [
          { label: 'My Assigned Leads', value: myLeads, format: 'number' },
          { label: 'My Active Deals', value: myDeals.filter((d) => !['closed_won', 'closed_lost'].includes(d.stage)).length, format: 'number' },
          { label: 'My Won Revenue', value: Number(wonValue.toFixed(2)), format: 'currency' },
          { label: 'My Target', value: Number(targetVal.toFixed(2)), format: 'currency' },
        ],
      });
    }

    if (role === 'support_manager' || role === 'support') {
      const tickets = await Ticket.find(scopeToOrg(req, { createdAt: { $gte: start, $lte: end } })).lean();
      const openCount = tickets.filter((t) => !['resolved', 'closed'].includes(t.status)).length;
      const breachedCount = tickets.filter((t) => t.sla?.firstResponseBreached || t.sla?.resolutionBreached).length;
      const slaRate = tickets.length ? Math.round(((tickets.length - breachedCount) / tickets.length) * 100) : 100;
      const rated = tickets.filter((t) => t.csat?.rating >= 1);
      const csatAvg = rated.length ? Number((rated.reduce((s, t) => s + t.csat.rating, 0) / rated.length).toFixed(2)) : 0;

      return res.json({
        role: 'support_manager',
        kpis: [
          { label: 'Ticket Volume', value: tickets.length, format: 'number' },
          { label: 'Open Tickets', value: openCount, format: 'number' },
          { label: 'SLA Compliance', value: slaRate, format: 'percent' },
          { label: 'CSAT Average', value: csatAvg, format: 'number' },
        ],
      });
    }

    if (role === 'accountant') {
      const [invoices, payments] = await Promise.all([
        Invoice.find(scopeToOrg(req, { isDeleted: { $ne: true }, status: { $ne: 'cancelled' } })).lean(),
        Payment.find(scopeToOrg(req, { status: 'completed', paidAt: { $gte: start, $lte: end } })).lean(),
      ]);
      const receivables = invoices.reduce((s, i) => s + (i.balanceDue ?? (i.totalAmount - (i.paidAmount || 0))), 0);
      const overdueCount = invoices.filter((i) => i.status === 'overdue').length;
      const overdueAmt = invoices.filter((i) => i.status === 'overdue').reduce((s, i) => s + (i.balanceDue || 0), 0);
      const collected = payments.reduce((s, p) => s + (p.amount || 0), 0);

      return res.json({
        role: 'accountant',
        kpis: [
          { label: 'Total Receivables', value: Number(receivables.toFixed(2)), format: 'currency' },
          { label: 'Payments Collected', value: Number(collected.toFixed(2)), format: 'currency' },
          { label: 'Overdue Amount', value: Number(overdueAmt.toFixed(2)), format: 'currency' },
          { label: 'Overdue Invoices', value: overdueCount, format: 'number' },
        ],
      });
    }

    if (role === 'marketing') {
      const [campaigns, leadsCount] = await Promise.all([
        Campaign.find(scopeToOrg(req, {})).lean(),
        Lead.countDocuments(scopeToOrg(req, { createdAt: { $gte: start, $lte: end } })),
      ]);
      const sent = campaigns.reduce((s, c) => s + (c.stats?.sent || 0), 0);
      const opened = campaigns.reduce((s, c) => s + (c.stats?.opened || 0), 0);
      const clicked = campaigns.reduce((s, c) => s + (c.stats?.clicked || 0), 0);
      const openRate = sent ? Math.round((opened / sent) * 100) : 0;

      return res.json({
        role: 'marketing',
        kpis: [
          { label: 'Total Campaigns', value: campaigns.length, format: 'number' },
          { label: 'Messages Sent', value: sent, format: 'number' },
          { label: 'Open Rate', value: openRate, format: 'percent' },
          { label: 'Period Leads', value: leadsCount, format: 'number' },
          { label: 'Total Clicks', value: clicked, format: 'number' },
        ],
      });
    }

    // Operations
    const [orders, inventory, warehousesCount] = await Promise.all([
      Order.find(scopeToOrg(req, { createdAt: { $gte: start, $lte: end } })).lean(),
      Inventory.find(scopeToOrg(req, {})).lean(),
      Warehouse.countDocuments(scopeToOrg(req, { isActive: true })),
    ]);
    const delivered = orders.filter((o) => o.status === 'delivered').length;
    const fulfillmentRate = orders.length ? Math.round((delivered / orders.length) * 100) : 0;
    const lowStock = inventory.filter((i) => i.quantity <= i.reorderPoint).length;

    return res.json({
      role: 'operations',
      kpis: [
        { label: 'Period Orders', value: orders.length, format: 'number' },
        { label: 'Fulfillment Rate', value: fulfillmentRate, format: 'percent' },
        { label: 'Low Stock SKUs', value: lowStock, format: 'number' },
        { label: 'Active Warehouses', value: warehousesCount, format: 'number' },
      ],
    });
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

// ==========================================
// Overview, Period Comparison & Forecasting
// ==========================================
router.get('/overview', [auth, authorizePermissions('reports.read')], async (req, res) => {
  try {
    const { start, end, prevStart, prevEnd } = buildDateRange(req.query.startDate, req.query.endDate, 90);

    const [
      totalCustomers,
      activeCustomers,
      newCustomers,
      orders,
      prevOrders,
      customerGrowthAgg,
      orderStatusAgg,
      monthlyRevenueAgg,
      categorySalesAgg,
    ] = await Promise.all([
      Customer.countDocuments(scopeToOrg(req, { isDeleted: { $ne: true } })),
      Customer.countDocuments(scopeToOrg(req, { status: 'active', isDeleted: { $ne: true } })),
      Customer.countDocuments(scopeToOrg(req, { createdAt: { $gte: start, $lte: end }, isDeleted: { $ne: true } })),
      Order.find(scopeToOrg(req, { createdAt: { $gte: start, $lte: end }, status: { $ne: 'cancelled' } })).lean(),
      Order.find(scopeToOrg(req, { createdAt: { $gte: prevStart, $lt: prevEnd }, status: { $ne: 'cancelled' } })).lean(),
      Customer.aggregate([
        { $match: scopeToOrg(req, { isDeleted: { $ne: true } }) },
        { $group: { _id: { $dateToString: { format: '%Y-%m', date: '$createdAt' } }, count: { $sum: 1 } } },
        { $sort: { _id: 1 } },
        { $limit: 12 },
      ]),
      Order.aggregate([
        { $match: scopeToOrg(req, {}) },
        { $group: { _id: '$status', count: { $sum: 1 } } },
      ]),
      Order.aggregate([
        { $match: scopeToOrg(req, { status: { $ne: 'cancelled' } }) },
        { $group: { _id: { $dateToString: { format: '%Y-%m', date: '$createdAt' } }, total: { $sum: '$totalAmount' } } },
        { $sort: { _id: 1 } },
        { $limit: 12 },
      ]),
      Order.aggregate([
        { $match: scopeToOrg(req, { status: { $ne: 'cancelled' } }) },
        { $unwind: '$items' },
        { $lookup: { from: 'products', localField: 'items.product', foreignField: '_id', as: 'prod' } },
        { $unwind: { path: '$prod', preserveNullAndEmptyArrays: true } },
        { $group: { _id: { $ifNull: ['$prod.category', 'General'] }, total: { $sum: { $multiply: ['$items.quantity', '$items.price'] } } } },
        { $sort: { total: -1 } },
        { $limit: 6 },
      ]),
    ]);

    const currentRevenue = orders.reduce((s, o) => s + (o.totalAmount || 0), 0);
    const previousRevenue = prevOrders.reduce((s, o) => s + (o.totalAmount || 0), 0);

    // Simple 3-month linear forecast based on recent monthly revenue
    const revValues = monthlyRevenueAgg.map((m) => m.total);
    const avgRev = revValues.length ? revValues.reduce((a, b) => a + b, 0) / revValues.length : 0;
    const forecast = [1, 2, 3].map((offset) => {
      const d = new Date();
      d.setMonth(d.getMonth() + offset);
      return {
        month: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`,
        projected: Number((avgRev * (1 + offset * 0.05)).toFixed(2)),
      };
    });

    res.json({
      kpis: {
        totalCustomers,
        activeCustomers,
        newCustomers,
        currentRevenue: Number(currentRevenue.toFixed(2)),
        previousRevenue: Number(previousRevenue.toFixed(2)),
        orderCount: orders.length,
      },
      monthlyRevenue: monthlyRevenueAgg,
      forecast,
      orderStatus: orderStatusAgg,
      customerGrowth: customerGrowthAgg,
      categorySales: categorySalesAgg,
    });
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

// Legacy endpoints preserved
router.get('/dashboard', [auth, authorizePermissions('reports.read')], async (req, res) => {
  try {
    const totalCustomers = await Customer.countDocuments(scopeToOrg(req, { isDeleted: { $ne: true } }));
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const activeCustomers = await Customer.countDocuments(scopeToOrg(req, { createdAt: { $gte: thirtyDaysAgo }, isDeleted: { $ne: true } }));
    const startOfMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
    const newCustomers = await Customer.countDocuments(scopeToOrg(req, { createdAt: { $gte: startOfMonth }, isDeleted: { $ne: true } }));
    const monthlyRevenue = await Order.aggregate([
      { $match: scopeToOrg(req, { createdAt: { $gte: startOfMonth }, status: { $ne: 'cancelled' } }) },
      { $group: { _id: null, total: { $sum: '$totalAmount' } } },
    ]);

    res.json({
      totalCustomers,
      activeCustomers,
      newCustomers,
      monthlyRevenue: monthlyRevenue.length > 0 ? monthlyRevenue[0].total : 0,
    });
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

router.get('/sales', [auth, authorizePermissions('reports.read')], async (req, res) => {
  try {
    const salesData = await Order.aggregate([
      { $match: scopeToOrg(req, { status: { $ne: 'cancelled' } }) },
      {
        $group: {
          _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } },
          totalSales: { $sum: '$totalAmount' },
          orderCount: { $sum: 1 },
        },
      },
      { $sort: { _id: 1 } },
    ]);
    res.json(salesData);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

// ==========================================
// Custom Report Builder & Drill-Down
// ==========================================
router.post('/custom-report', [auth, authorizePermissions('reports.read')], async (req, res) => {
  try {
    const { entity, startDate, endDate, status, groupBy } = req.body;
    const Model = getEntityModel(entity);
    if (!Model) return res.status(400).json({ msg: 'Unsupported report entity' });

    const query = scopeToOrg(req, {});
    if (status) query.status = status;
    if (startDate || endDate) {
      query.createdAt = {};
      if (startDate) query.createdAt.$gte = new Date(startDate);
      if (endDate) query.createdAt.$lte = new Date(endDate);
    }

    const rows = await Model.find(query).sort({ createdAt: -1 }).limit(100).lean();

    let grouped = [];
    if (groupBy) {
      grouped = await Model.aggregate([
        { $match: query },
        { $group: { _id: `$${groupBy}`, count: { $sum: 1 } } },
        { $sort: { count: -1 } },
      ]);
    }

    res.json({ total: rows.length, grouped, rows });
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

// ==========================================
// Saved & Scheduled Reports
// ==========================================
router.get('/saved-reports', [auth, authorizePermissions('reports.read')], async (req, res) => {
  try {
    const reports = await SavedReport.find(scopeToOrg(req, {})).sort({ createdAt: -1 });
    res.json(reports);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

router.post('/saved-reports', [auth, authorizePermissions('reports.create')], async (req, res) => {
  try {
    const clean = sanitizeTenantBody(req.body);
    if (!clean.name || !clean.entity) return res.status(400).json({ msg: 'name and entity are required' });

    const report = await SavedReport.create({
      ...clean,
      organizationId: req.organizationId || null,
      createdBy: req.user.id,
    });
    res.status(201).json(report);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

router.delete('/saved-reports/:id', [auth, authorizePermissions('reports.delete')], async (req, res) => {
  try {
    const deleted = await SavedReport.findOneAndDelete(scopeToOrg(req, { _id: req.params.id }));
    if (!deleted) return res.status(404).json({ msg: 'Saved report not found' });
    res.json({ msg: 'Saved report deleted' });
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

router.post('/saved-reports/run-scheduled', [auth, authorizePermissions('reports.read')], async (req, res) => {
  try {
    const now = new Date();
    const due = await SavedReport.find(scopeToOrg(req, { 'schedule.enabled': true }));
    for (const r of due) {
      r.schedule.lastSentAt = now;
      await r.save();
      await notifyUser({
        organizationId: r.organizationId,
        userId: r.createdBy || req.user.id,
        type: 'info',
        message: `Scheduled report "${r.name}" (${r.entity}) generated`,
      });
    }
    res.json({ executedCount: due.length });
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

// ==========================================
// Export Data (CSV, Excel, PDF)
// ==========================================
router.get('/export', [auth, authorizePermissions('reports.export')], async (req, res) => {
  try {
    const { Parser } = require('json2csv');
    const { type = 'customers', format = 'csv', startDate, endDate } = req.query;
    const dateFilter = startDate || endDate
      ? {
          createdAt: {
            ...(startDate ? { $gte: new Date(startDate) } : {}),
            ...(endDate ? { $lte: new Date(endDate) } : {}),
          },
        }
      : {};

    let data = [];
    if (type === 'customers') {
      const customers = await Customer.find(scopeToOrg(req, { isDeleted: { $ne: true }, ...dateFilter })).lean();
      data = customers.map((c) => ({ Name: c.name, Email: c.email, Status: c.status, Segment: c.segment || '' }));
    } else if (type === 'orders') {
      const orders = await Order.find(scopeToOrg(req, dateFilter)).populate('customer', 'name').lean();
      data = orders.map((o) => ({ OrderNumber: o.orderNumber || o._id, Customer: o.customer?.name || '', Status: o.status, Total: o.totalAmount, Date: o.createdAt }));
    } else if (type === 'inventory') {
      const inventory = await Inventory.find(scopeToOrg(req, {})).populate('product', 'title name').lean();
      data = inventory.map((i) => ({ Product: i.product?.title || i.product?.name || '', SKU: i.sku || '', Quantity: i.quantity, ReorderPoint: i.reorderPoint }));
    } else if (type === 'invoices') {
      const invoices = await Invoice.find(scopeToOrg(req, { isDeleted: { $ne: true }, ...dateFilter })).populate('customer', 'name').lean();
      data = invoices.map((i) => ({ InvoiceNumber: i.invoiceNumber, Customer: i.customer?.name || '', Status: i.status, Total: i.totalAmount, BalanceDue: i.balanceDue }));
    } else if (type === 'leads') {
      const leads = await Lead.find(scopeToOrg(req, dateFilter)).lean();
      data = leads.map((l) => ({ Name: l.name, Email: l.email, Source: l.source, Status: l.status, Score: l.score }));
    } else if (type === 'deals') {
      const deals = await Deal.find(scopeToOrg(req, dateFilter)).lean();
      data = deals.map((d) => ({ Title: d.title, Stage: d.stage, Value: d.value, Probability: d.probability }));
    } else if (type === 'tickets') {
      const tickets = await Ticket.find(scopeToOrg(req, dateFilter)).lean();
      data = tickets.map((t) => ({ TicketNumber: t.ticketNumber, Subject: t.subject, Priority: t.priority, Status: t.status }));
    } else {
      return res.status(400).json({ msg: 'Invalid export type' });
    }

    if (format === 'pdf') {
      const doc = new PDFDocument({ margin: 40 });
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename=${type}_report.pdf`);
      doc.pipe(res);
      doc.fontSize(18).text(`${type.toUpperCase()} REPORT`, { align: 'center' });
      doc.moveDown();
      doc.fontSize(10).text(`Generated: ${new Date().toLocaleString()} | Records: ${data.length}`);
      doc.moveDown();
      data.slice(0, 60).forEach((row, idx) => {
        doc.fontSize(9).text(`${idx + 1}. ${Object.entries(row).map(([k, v]) => `${k}: ${v}`).join(' | ')}`);
      });
      doc.end();
      return;
    }

    if (!data || data.length === 0) {
      return res.status(404).json({ msg: 'No data to export' });
    }

    const parser = new Parser();
    const csv = parser.parse(data);
    if (format === 'excel') {
      res.header('Content-Type', 'application/vnd.ms-excel');
      res.attachment(`${type}_report.xls`);
      return res.send(csv);
    }

    res.header('Content-Type', 'text/csv');
    res.attachment(`${type}_report.csv`);
    return res.send(csv);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

module.exports = router;
