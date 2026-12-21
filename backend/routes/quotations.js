const express = require('express');
const PDFDocument = require('pdfkit');
const auth = require('../middleware/auth');
const { authorizePermissions } = require('../middleware/roleAuth');
const Quotation = require('../models/Quotation');
const Order = require('../models/Order');
const Invoice = require('../models/Invoice');
const Product = require('../models/Product');
const Inventory = require('../models/Inventory');
const Organization = require('../models/Organization');
const Customer = require('../models/Customer');
const { validateGSTIN, determineTaxType, computeGstTotals } = require('../utils/gst');
const { scopeToOrg, sanitizeTenantBody, assertSameTenant, logActivity, notifyUser, recordAudit } = require('../utils/crmAutomation');

const router = express.Router();

// Get all quotations
router.get('/', [auth, authorizePermissions('quotations.read')], async (req, res) => {
  try {
    const { status, customer, page, limit } = req.query;
    const query = scopeToOrg(req, { isDeleted: { $ne: true } });
    if (status) query.status = status;
    if (customer) query.customer = customer;

    const baseQuery = Quotation.find(query)
      .populate('customer', 'name email phone')
      .populate('account', 'name gstin')
      .populate('deal', 'title')
      .sort({ createdAt: -1 });

    if (page !== undefined) {
      const pageNum = Math.max(1, parseInt(page, 10) || 1);
      const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));
      const [data, total] = await Promise.all([
        baseQuery.skip((pageNum - 1) * limitNum).limit(limitNum),
        Quotation.countDocuments(query),
      ]);
      return res.json({ data, pagination: { total, page: pageNum, limit: limitNum, pages: Math.ceil(total / limitNum) } });
    }

    const quotations = await baseQuery;
    res.json(quotations);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

// Get single quotation
router.get('/:id', [auth, authorizePermissions('quotations.read')], async (req, res) => {
  try {
    const quotation = await Quotation.findOne(scopeToOrg(req, { _id: req.params.id }))
      .populate('customer', 'name email phone address')
      .populate('account', 'name gstin address')
      .populate('deal', 'title');
    if (!quotation) return res.status(404).json({ msg: 'Quotation not found' });
    res.json(quotation);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

// Create quotation
router.post('/', [auth, authorizePermissions('quotations.create')], async (req, res) => {
  try {
    const clean = sanitizeTenantBody(req.body);
    const { customer, account, deal, items, taxType, taxInclusive, placeOfSupply, customerGstin, discount, shipping, validUntil, terms, notes, requireApproval } = clean;
    if (!customer) return res.status(400).json({ msg: 'Customer is required' });
    await assertSameTenant(req, Customer, customer, 'Customer');

    if (customerGstin) {
      const gstCheck = validateGSTIN(customerGstin);
      if (!gstCheck.valid) return res.status(400).json({ msg: 'Invalid Customer GSTIN format' });
    }

    const org = req.organizationId ? await Organization.findById(req.organizationId).select('gstin') : null;
    const resolvedTaxType = determineTaxType({
      supplierGstin: org?.gstin || '',
      customerGstin: customerGstin || '',
      placeOfSupplyCode: placeOfSupply || '',
      requestedTaxType: taxType || 'cgst_sgst',
    });

    const totals = computeGstTotals({
      items,
      taxType: resolvedTaxType,
      taxInclusive: Boolean(taxInclusive),
      discount,
      shipping,
    });

    const quotation = await Quotation.create({
      organizationId: req.organizationId || null,
      customer,
      account: account || null,
      deal: deal || null,
      items: totals.normalizedItems,
      subtotal: totals.subtotal,
      taxType: resolvedTaxType,
      taxInclusive: Boolean(taxInclusive),
      placeOfSupply: placeOfSupply || '',
      customerGstin: customerGstin ? customerGstin.toUpperCase() : '',
      cgst: totals.cgst,
      sgst: totals.sgst,
      igst: totals.igst,
      taxAmount: totals.taxAmount,
      discount: totals.discount,
      shipping: totals.shipping,
      totalAmount: totals.totalAmount,
      status: requireApproval ? 'pending_approval' : 'draft',
      approval: { status: requireApproval ? 'pending' : 'not_required' },
      validUntil: validUntil || new Date(Date.now() + 15 * 24 * 60 * 60 * 1000),
      terms: terms || '',
      notes: notes || '',
    });

    await recordAudit({ action: 'CREATE', entity: 'Quotation', entityId: quotation._id, details: `Created quotation ${quotation.quotationNumber}`, req });
    res.status(201).json(quotation);
  } catch (err) {
    console.error(err.message);
    if (err.status) return res.status(err.status).json({ msg: err.message });
    res.status(500).json({ msg: 'Server error' });
  }
});

// Update quotation (snapshots previous revision)
router.put('/:id', [auth, authorizePermissions('quotations.update')], async (req, res) => {
  try {
    const existing = await Quotation.findOne(scopeToOrg(req, { _id: req.params.id }));
    if (!existing) return res.status(404).json({ msg: 'Quotation not found' });

    const clean = sanitizeTenantBody(req.body);
    if (clean.customerGstin) {
      const gstCheck = validateGSTIN(clean.customerGstin);
      if (!gstCheck.valid) return res.status(400).json({ msg: 'Invalid Customer GSTIN format' });
    }

    if (clean.items) {
      existing.revisions.push({
        revisionNumber: existing.revisionNumber || 1,
        items: existing.items,
        subtotal: existing.subtotal,
        taxAmount: existing.taxAmount,
        totalAmount: existing.totalAmount,
        editedBy: req.user.id,
        note: clean.revisionNote || 'Updated quotation',
        editedAt: new Date(),
      });
      existing.revisionNumber = (existing.revisionNumber || 1) + 1;

      const totals = computeGstTotals({
        items: clean.items,
        taxType: clean.taxType || existing.taxType,
        taxInclusive: clean.taxInclusive !== undefined ? Boolean(clean.taxInclusive) : existing.taxInclusive,
        discount: clean.discount ?? existing.discount,
        shipping: clean.shipping ?? existing.shipping,
      });
      existing.items = totals.normalizedItems;
      existing.subtotal = totals.subtotal;
      existing.cgst = totals.cgst;
      existing.sgst = totals.sgst;
      existing.igst = totals.igst;
      existing.taxAmount = totals.taxAmount;
      existing.discount = totals.discount;
      existing.shipping = totals.shipping;
      existing.totalAmount = totals.totalAmount;
    }

    ['taxType', 'taxInclusive', 'placeOfSupply', 'customerGstin', 'validUntil', 'terms', 'notes', 'status'].forEach((f) => {
      if (clean[f] !== undefined) existing[f] = clean[f];
    });

    await existing.save();
    await recordAudit({ action: 'UPDATE', entity: 'Quotation', entityId: existing._id, details: `Updated quotation ${existing.quotationNumber} (rev ${existing.revisionNumber})`, req });
    res.json(existing);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

// Approval workflow
router.post('/:id/approve', [auth, authorizePermissions('quotations.update')], async (req, res) => {
  try {
    const quotation = await Quotation.findOne(scopeToOrg(req, { _id: req.params.id }));
    if (!quotation) return res.status(404).json({ msg: 'Quotation not found' });

    quotation.approval = {
      status: 'approved',
      approvedBy: req.user.id,
      approvedAt: new Date(),
      note: req.body.note || 'Approved',
    };
    quotation.status = 'approved';
    await quotation.save();
    res.json(quotation);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

// Send quotation to customer (email sharing)
router.post('/:id/send', [auth, authorizePermissions('quotations.update')], async (req, res) => {
  try {
    const quotation = await Quotation.findOne(scopeToOrg(req, { _id: req.params.id })).populate('customer', 'name email');
    if (!quotation) return res.status(404).json({ msg: 'Quotation not found' });

    quotation.status = 'sent';
    quotation.sentAt = new Date();
    await quotation.save();

    await logActivity({
      organizationId: quotation.organizationId,
      type: 'email',
      description: `Quotation ${quotation.quotationNumber} shared with ${quotation.customer?.email || 'customer'}`,
      model: 'Customer',
      id: quotation.customer?._id || quotation.customer,
      performedBy: req.user.id,
    });

    res.json({ quotation, msg: `Quotation ${quotation.quotationNumber} marked as sent` });
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

// Customer Acceptance / Rejection
router.post('/:id/accept', [auth, authorizePermissions('quotations.update')], async (req, res) => {
  try {
    const quotation = await Quotation.findOne(scopeToOrg(req, { _id: req.params.id }));
    if (!quotation) return res.status(404).json({ msg: 'Quotation not found' });
    quotation.status = 'accepted';
    quotation.respondedAt = new Date();
    await quotation.save();
    res.json(quotation);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

router.post('/:id/reject', [auth, authorizePermissions('quotations.update')], async (req, res) => {
  try {
    const quotation = await Quotation.findOne(scopeToOrg(req, { _id: req.params.id }));
    if (!quotation) return res.status(404).json({ msg: 'Quotation not found' });
    quotation.status = 'rejected';
    quotation.respondedAt = new Date();
    quotation.rejectionReason = req.body.reason || '';
    await quotation.save();
    res.json(quotation);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

// Convert quotation directly to GST Invoice
router.post('/:id/convert-to-invoice', [auth, authorizePermissions('quotations.update', 'invoices.create')], async (req, res) => {
  try {
    const quotation = await Quotation.findOne(scopeToOrg(req, { _id: req.params.id }));
    if (!quotation) return res.status(404).json({ msg: 'Quotation not found' });
    if (quotation.convertedInvoice) {
      return res.status(400).json({ msg: 'Quotation already converted to an invoice' });
    }

    const dueDate = new Date();
    dueDate.setDate(dueDate.getDate() + 14);
    const invoice = await Invoice.create({
      organizationId: req.organizationId || quotation.organizationId || null,
      customer: quotation.customer,
      items: quotation.items.map((i) => ({
        description: i.description,
        hsnSac: i.hsnSac || '',
        qty: i.qty,
        unitPrice: i.unitPrice,
        taxRate: i.taxRate,
        taxAmount: i.taxAmount || 0,
        total: i.total,
      })),
      subtotal: quotation.subtotal,
      taxType: quotation.taxType,
      taxInclusive: quotation.taxInclusive,
      placeOfSupply: quotation.placeOfSupply,
      customerGstin: quotation.customerGstin,
      cgst: quotation.cgst,
      sgst: quotation.sgst,
      igst: quotation.igst,
      taxAmount: quotation.taxAmount,
      discount: quotation.discount,
      shipping: quotation.shipping,
      totalAmount: quotation.totalAmount,
      balanceDue: quotation.totalAmount,
      status: 'draft',
      dueDate,
      notes: `Generated from Quotation ${quotation.quotationNumber}`,
    });

    quotation.status = 'accepted';
    quotation.convertedInvoice = invoice._id;
    await quotation.save();

    res.json({ quotation, invoice });
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

// Convert quotation to Sales Order + GST Invoice
router.post('/:id/convert-to-order', [auth, authorizePermissions('quotations.update', 'orders.create')], async (req, res) => {
  try {
    const quotation = await Quotation.findOne(scopeToOrg(req, { _id: req.params.id }));
    if (!quotation) return res.status(404).json({ msg: 'Quotation not found' });
    if (quotation.convertedOrder) {
      return res.status(400).json({ msg: 'Quotation has already been converted to an order' });
    }

    const orderItems = quotation.items
      .filter((i) => i.product)
      .map((i) => ({ product: i.product, title: i.description, quantity: i.qty, price: i.unitPrice }));

    const order = await Order.create({
      organizationId: req.organizationId || quotation.organizationId || null,
      customer: quotation.customer,
      items: orderItems,
      subtotal: quotation.subtotal,
      taxAmount: quotation.taxAmount,
      discountAmount: quotation.discount,
      shippingFee: quotation.shipping,
      totalAmount: quotation.totalAmount,
      status: 'processing',
    });

    for (const item of orderItems) {
      await Product.findOneAndUpdate(
        scopeToOrg(req, { _id: item.product, quantity: { $gte: item.quantity } }),
        { $inc: { quantity: -item.quantity } }
      );
      await Inventory.findOneAndUpdate(
        scopeToOrg(req, { product: item.product, quantity: { $gte: item.quantity } }),
        {
          $inc: { quantity: -item.quantity },
          $push: { history: { type: 'out', quantity: item.quantity, reason: `Quotation ${quotation.quotationNumber} converted`, performedBy: req.user?.id } },
        }
      );
    }

    const dueDate = new Date();
    dueDate.setDate(dueDate.getDate() + 14);
    const invoice = await Invoice.create({
      organizationId: req.organizationId || quotation.organizationId || null,
      customer: quotation.customer,
      order: order._id,
      items: quotation.items.map((i) => ({
        description: i.description,
        hsnSac: i.hsnSac || '',
        qty: i.qty,
        unitPrice: i.unitPrice,
        taxRate: i.taxRate,
        taxAmount: i.taxAmount || 0,
        total: i.total,
      })),
      subtotal: quotation.subtotal,
      taxType: quotation.taxType,
      taxInclusive: quotation.taxInclusive,
      placeOfSupply: quotation.placeOfSupply,
      customerGstin: quotation.customerGstin,
      cgst: quotation.cgst,
      sgst: quotation.sgst,
      igst: quotation.igst,
      taxAmount: quotation.taxAmount,
      discount: quotation.discount,
      shipping: quotation.shipping,
      totalAmount: quotation.totalAmount,
      balanceDue: quotation.totalAmount,
      status: 'draft',
      dueDate,
      notes: `Generated from Quotation ${quotation.quotationNumber}`,
    });

    quotation.status = 'accepted';
    quotation.convertedOrder = order._id;
    quotation.convertedInvoice = invoice._id;
    await quotation.save();

    await logActivity({
      organizationId: quotation.organizationId,
      type: 'order',
      description: `Quotation ${quotation.quotationNumber} converted to Order & GST Invoice ${invoice.invoiceNumber}`,
      model: 'Customer',
      id: quotation.customer,
      performedBy: req.user?.id,
    });
    await notifyUser({ organizationId: quotation.organizationId, userId: req.user?.id, message: `Quotation ${quotation.quotationNumber} converted to Order & Invoice`, type: 'success' });
    await recordAudit({ action: 'UPDATE', entity: 'Quotation', entityId: quotation._id, details: `Converted ${quotation.quotationNumber} to Order ${order._id}`, req });

    res.json({ quotation, order, invoice });
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

// Download Quotation PDF
router.get('/:id/pdf', [auth, authorizePermissions('quotations.read')], async (req, res) => {
  try {
    const quotation = await Quotation.findOne(scopeToOrg(req, { _id: req.params.id }))
      .populate('customer', 'name email address')
      .populate('account', 'name gstin');
    if (!quotation) return res.status(404).json({ msg: 'Quotation not found' });

    const doc = new PDFDocument({ margin: 50 });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename=${quotation.quotationNumber}.pdf`);
    doc.pipe(res);

    doc.fontSize(20).text('QUOTATION', { align: 'right' });
    doc.fontSize(10).text(`Quotation #: ${quotation.quotationNumber} (Rev ${quotation.revisionNumber || 1})`, { align: 'right' });
    doc.text(`Status: ${quotation.status.toUpperCase()}`, { align: 'right' });
    if (quotation.validUntil) {
      doc.text(`Valid Until: ${new Date(quotation.validUntil).toLocaleDateString()}`, { align: 'right' });
    }
    doc.moveDown();

    doc.fontSize(12).text('Prepared For:');
    doc.fontSize(10).text(quotation.customer?.name || 'Customer');
    if (quotation.account?.name) doc.text(`Company: ${quotation.account.name}`);
    if (quotation.customerGstin || quotation.account?.gstin) doc.text(`GSTIN: ${quotation.customerGstin || quotation.account.gstin}`);
    if (quotation.customer?.email) doc.text(quotation.customer.email);
    doc.moveDown();

    quotation.items.forEach((item) => {
      doc.text(`${item.description}${item.hsnSac ? ` [HSN/SAC: ${item.hsnSac}]` : ''} | Qty: ${item.qty} x ${item.unitPrice.toFixed(2)} (Tax ${item.taxRate}%) = ${item.total.toFixed(2)}`);
    });
    doc.moveDown();

    doc.text(`Subtotal: ${quotation.subtotal.toFixed(2)}`, { align: 'right' });
    if (quotation.discount > 0) doc.text(`Discount: -${quotation.discount.toFixed(2)}`, { align: 'right' });
    if (quotation.taxType === 'cgst_sgst') {
      doc.text(`CGST: ${quotation.cgst.toFixed(2)}`, { align: 'right' });
      doc.text(`SGST: ${quotation.sgst.toFixed(2)}`, { align: 'right' });
    } else if (quotation.taxType === 'igst') {
      doc.text(`IGST: ${quotation.igst.toFixed(2)}`, { align: 'right' });
    }
    if (quotation.shipping > 0) doc.text(`Shipping: ${quotation.shipping.toFixed(2)}`, { align: 'right' });
    doc.fontSize(12).text(`Grand Total: ${quotation.totalAmount.toFixed(2)}`, { align: 'right' });

    if (quotation.terms) {
      doc.moveDown().fontSize(9).text(`Terms & Conditions: ${quotation.terms}`);
    }

    doc.end();
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error generating PDF' });
  }
});

// Soft-delete quotation
router.delete('/:id', [auth, authorizePermissions('quotations.delete')], async (req, res) => {
  try {
    const quotation = await Quotation.findOneAndUpdate(
      scopeToOrg(req, { _id: req.params.id }),
      { isDeleted: true, deletedAt: new Date() },
      { returnDocument: 'after' }
    );
    if (!quotation) return res.status(404).json({ msg: 'Quotation not found' });
    await recordAudit({ action: 'DELETE', entity: 'Quotation', entityId: quotation._id, details: `Archived quotation ${quotation.quotationNumber}`, req });
    res.json({ msg: 'Quotation archived' });
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

module.exports = router;
