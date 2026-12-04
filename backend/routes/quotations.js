const express = require('express');
const PDFDocument = require('pdfkit');
const auth = require('../middleware/auth');
const { authorizePermissions } = require('../middleware/roleAuth');
const Quotation = require('../models/Quotation');
const Order = require('../models/Order');
const Invoice = require('../models/Invoice');
const Product = require('../models/Product');
const Inventory = require('../models/Inventory');
const { scopeToOrg, logActivity, notifyUser, recordAudit } = require('../utils/crmAutomation');

const router = express.Router();

function computeQuotationTotals({ items = [], taxType = 'cgst_sgst', discount = 0, shipping = 0 }) {
  let subtotal = 0;
  let totalTax = 0;

  const normalizedItems = items.map((item) => {
    const qty = Math.max(1, Number(item.qty) || 1);
    const unitPrice = Math.max(0, Number(item.unitPrice) || 0);
    const taxRate = Math.max(0, Number(item.taxRate ?? 18));
    const lineTotal = qty * unitPrice;
    subtotal += lineTotal;
    if (taxType !== 'none') {
      totalTax += (lineTotal * taxRate) / 100;
    }
    return {
      product: item.product || null,
      description: item.description || 'Item',
      qty,
      unitPrice,
      taxRate,
      total: lineTotal,
    };
  });

  const discountVal = Math.max(0, Number(discount) || 0);
  const shippingVal = Math.max(0, Number(shipping) || 0);
  const cgst = taxType === 'cgst_sgst' ? Number((totalTax / 2).toFixed(2)) : 0;
  const sgst = taxType === 'cgst_sgst' ? Number((totalTax / 2).toFixed(2)) : 0;
  const igst = taxType === 'igst' ? Number(totalTax.toFixed(2)) : 0;
  const taxAmount = Number((cgst + sgst + igst).toFixed(2));
  const totalAmount = Math.max(0, Number((subtotal - discountVal + taxAmount + shippingVal).toFixed(2)));

  return { normalizedItems, subtotal, cgst, sgst, igst, taxAmount, discount: discountVal, shipping: shippingVal, totalAmount };
}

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
    res.status(500).send('Server error');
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
    res.status(500).send('Server error');
  }
});

// Create quotation
router.post('/', [auth, authorizePermissions('quotations.create')], async (req, res) => {
  try {
    const { customer, account, deal, items, taxType, discount, shipping, validUntil, terms, notes } = req.body;
    if (!customer) return res.status(400).json({ msg: 'Customer is required' });

    const totals = computeQuotationTotals({ items, taxType, discount, shipping });
    const quotation = await Quotation.create({
      organizationId: req.organizationId || null,
      customer,
      account: account || null,
      deal: deal || null,
      items: totals.normalizedItems,
      subtotal: totals.subtotal,
      taxType: taxType || 'cgst_sgst',
      cgst: totals.cgst,
      sgst: totals.sgst,
      igst: totals.igst,
      taxAmount: totals.taxAmount,
      discount: totals.discount,
      shipping: totals.shipping,
      totalAmount: totals.totalAmount,
      validUntil: validUntil || new Date(Date.now() + 15 * 24 * 60 * 60 * 1000),
      terms: terms || '',
      notes: notes || '',
    });

    await recordAudit({ action: 'CREATE', entity: 'Quotation', entityId: quotation._id, details: `Created quotation ${quotation.quotationNumber}`, req });
    res.status(201).json(quotation);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Update quotation
router.put('/:id', [auth, authorizePermissions('quotations.update')], async (req, res) => {
  try {
    const existing = await Quotation.findOne(scopeToOrg(req, { _id: req.params.id }));
    if (!existing) return res.status(404).json({ msg: 'Quotation not found' });

    const updateData = { ...req.body };
    if (req.body.items) {
      const totals = computeQuotationTotals({
        items: req.body.items,
        taxType: req.body.taxType || existing.taxType,
        discount: req.body.discount ?? existing.discount,
        shipping: req.body.shipping ?? existing.shipping,
      });
      Object.assign(updateData, {
        items: totals.normalizedItems,
        subtotal: totals.subtotal,
        cgst: totals.cgst,
        sgst: totals.sgst,
        igst: totals.igst,
        taxAmount: totals.taxAmount,
        totalAmount: totals.totalAmount,
      });
    }

    const quotation = await Quotation.findByIdAndUpdate(req.params.id, { $set: updateData }, { new: true });
    await recordAudit({ action: 'UPDATE', entity: 'Quotation', entityId: quotation._id, details: `Updated quotation ${quotation.quotationNumber}`, req });
    res.json(quotation);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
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
      .map((i) => ({ product: i.product, quantity: i.qty, price: i.unitPrice }));

    const order = await Order.create({
      organizationId: req.organizationId || quotation.organizationId || null,
      customer: quotation.customer,
      items: orderItems,
      totalAmount: quotation.totalAmount,
      status: 'processing',
    });

    for (const item of orderItems) {
      await Product.findByIdAndUpdate(item.product, { $inc: { quantity: -item.quantity } });
      const inv = await Inventory.findOne({ product: item.product });
      if (inv) {
        inv.quantity = Math.max(0, inv.quantity - item.quantity);
        inv.history.push({ type: 'out', quantity: item.quantity, reason: `Quotation ${quotation.quotationNumber} converted`, performedBy: req.user?.id });
        await inv.save();
      }
    }

    const dueDate = new Date();
    dueDate.setDate(dueDate.getDate() + 14);
    const invoice = await Invoice.create({
      organizationId: req.organizationId || quotation.organizationId || null,
      customer: quotation.customer,
      order: order._id,
      items: quotation.items.map((i) => ({
        description: i.description,
        qty: i.qty,
        unitPrice: i.unitPrice,
        total: i.total,
      })),
      subtotal: quotation.subtotal,
      taxType: quotation.taxType,
      cgst: quotation.cgst,
      sgst: quotation.sgst,
      igst: quotation.igst,
      taxAmount: quotation.taxAmount,
      discount: quotation.discount,
      totalAmount: quotation.totalAmount,
      balanceDue: quotation.totalAmount,
      status: 'draft',
      dueDate,
      notes: `Generated from Quotation ${quotation.quotationNumber}`,
    });

    quotation.status = 'accepted';
    quotation.convertedOrder = order._id;
    await quotation.save();

    await logActivity({
      type: 'order',
      description: `Quotation ${quotation.quotationNumber} converted to Order & GST Invoice ${invoice.invoiceNumber}`,
      model: 'Customer',
      id: quotation.customer,
      performedBy: req.user?.id,
    });
    await notifyUser({ userId: req.user?.id, message: `Quotation ${quotation.quotationNumber} converted to Order & Invoice`, type: 'success' });
    await recordAudit({ action: 'UPDATE', entity: 'Quotation', entityId: quotation._id, details: `Converted ${quotation.quotationNumber} to Order ${order._id}`, req });

    res.json({ quotation, order, invoice });
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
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
    doc.fontSize(10).text(`Quotation #: ${quotation.quotationNumber}`, { align: 'right' });
    doc.text(`Status: ${quotation.status.toUpperCase()}`, { align: 'right' });
    if (quotation.validUntil) {
      doc.text(`Valid Until: ${new Date(quotation.validUntil).toLocaleDateString()}`, { align: 'right' });
    }
    doc.moveDown();

    doc.fontSize(12).text('Prepared For:');
    doc.fontSize(10).text(quotation.customer?.name || 'Customer');
    if (quotation.account?.name) doc.text(`Company: ${quotation.account.name}`);
    if (quotation.account?.gstin) doc.text(`GSTIN: ${quotation.account.gstin}`);
    if (quotation.customer?.email) doc.text(quotation.customer.email);
    doc.moveDown();

    quotation.items.forEach((item) => {
      doc.text(`${item.description} | Qty: ${item.qty} x ${item.unitPrice.toFixed(2)} (Tax ${item.taxRate}%) = ${item.total.toFixed(2)}`);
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
    res.status(500).send('Server error generating PDF');
  }
});

// Soft-delete quotation
router.delete('/:id', [auth, authorizePermissions('quotations.delete')], async (req, res) => {
  try {
    const quotation = await Quotation.findOneAndUpdate(
      scopeToOrg(req, { _id: req.params.id }),
      { isDeleted: true, deletedAt: new Date() },
      { new: true }
    );
    if (!quotation) return res.status(404).json({ msg: 'Quotation not found' });
    await recordAudit({ action: 'DELETE', entity: 'Quotation', entityId: quotation._id, details: `Archived quotation ${quotation.quotationNumber}`, req });
    res.json({ msg: 'Quotation archived' });
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

module.exports = router;
