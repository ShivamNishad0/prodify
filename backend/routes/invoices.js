const express = require('express');
const crypto = require('crypto');
const auth = require('../middleware/auth');
const { authorizePermissions } = require('../middleware/roleAuth');
const Invoice = require('../models/Invoice');
const Customer = require('../models/Customer');
const Organization = require('../models/Organization');
const PDFDocument = require('pdfkit');
const { validateGSTIN, determineTaxType, computeGstTotals } = require('../utils/gst');
const { scopeToOrg, sanitizeTenantBody, assertSameTenant, logActivity, notifyUser, recordAudit } = require('../utils/crmAutomation');

const router = express.Router();

// ==========================================
// Indian GST Summary Report (GSTR-1 & HSN)
// ==========================================
router.get('/reports/gst', [auth, authorizePermissions('invoices.read')], async (req, res) => {
  try {
    const invoices = await Invoice.find(
      scopeToOrg(req, { isDeleted: { $ne: true }, status: { $ne: 'cancelled' } })
    ).lean();

    let totalTaxable = 0;
    let totalCgst = 0;
    let totalSgst = 0;
    let totalIgst = 0;
    let b2bCount = 0;
    let b2cCount = 0;
    const hsnMap = {};

    for (const inv of invoices) {
      const sign = inv.documentType === 'credit_note' ? -1 : 1;
      totalTaxable += sign * (inv.subtotal || 0);
      totalCgst += sign * (inv.cgst || 0);
      totalSgst += sign * (inv.sgst || 0);
      totalIgst += sign * (inv.igst || 0);

      if (inv.customerGstin) b2bCount += 1;
      else b2cCount += 1;

      for (const item of inv.items || []) {
        const hsn = item.hsnSac || 'UNCLASSIFIED';
        if (!hsnMap[hsn]) {
          hsnMap[hsn] = { hsnSac: hsn, qty: 0, taxableValue: 0, taxAmount: 0 };
        }
        hsnMap[hsn].qty += sign * (item.qty || 0);
        hsnMap[hsn].taxableValue += sign * (item.total || 0);
        hsnMap[hsn].taxAmount += sign * (item.taxAmount || 0);
      }
    }

    res.json({
      invoiceCount: invoices.length,
      b2bCount,
      b2cCount,
      totalTaxable: Number(totalTaxable.toFixed(2)),
      totalCgst: Number(totalCgst.toFixed(2)),
      totalSgst: Number(totalSgst.toFixed(2)),
      totalIgst: Number(totalIgst.toFixed(2)),
      totalGst: Number((totalCgst + totalSgst + totalIgst).toFixed(2)),
      hsnSummary: Object.values(hsnMap),
    });
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

// ==========================================
// Overdue Reminders & Recurring Invoices
// ==========================================
router.post('/send-overdue-reminders', [auth, authorizePermissions('invoices.update')], async (req, res) => {
  try {
    const now = new Date();
    const overdue = await Invoice.find(
      scopeToOrg(req, {
        isDeleted: { $ne: true },
        documentType: 'invoice',
        status: { $in: ['sent', 'partially_paid', 'overdue'] },
        dueDate: { $lt: now },
        balanceDue: { $gt: 0 },
      })
    ).populate('customer', 'name email');

    for (const inv of overdue) {
      inv.status = 'overdue';
      inv.lastReminderAt = now;
      inv.reminderCount = (inv.reminderCount || 0) + 1;
      await inv.save();

      await logActivity({
        organizationId: inv.organizationId,
        type: 'email',
        description: `Overdue reminder #${inv.reminderCount} sent for ${inv.invoiceNumber} (Balance: ${inv.balanceDue})`,
        model: 'Customer',
        id: inv.customer?._id || inv.customer,
        performedBy: req.user.id,
      });
    }

    res.json({ remindedCount: overdue.length });
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

router.post('/run-recurring', [auth, authorizePermissions('invoices.create')], async (req, res) => {
  try {
    const now = new Date();
    const templates = await Invoice.find(
      scopeToOrg(req, {
        isDeleted: { $ne: true },
        'recurring.enabled': true,
        'recurring.nextRunDate': { $lte: now },
      })
    );

    const created = [];
    for (const tpl of templates) {
      const dueDate = new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000);
      const nextInv = await Invoice.create({
        organizationId: tpl.organizationId,
        documentType: 'invoice',
        customer: tpl.customer,
        items: tpl.items,
        subtotal: tpl.subtotal,
        taxType: tpl.taxType,
        taxInclusive: tpl.taxInclusive,
        placeOfSupply: tpl.placeOfSupply,
        customerGstin: tpl.customerGstin,
        cgst: tpl.cgst,
        sgst: tpl.sgst,
        igst: tpl.igst,
        taxAmount: tpl.taxAmount,
        discount: tpl.discount,
        shipping: tpl.shipping,
        totalAmount: tpl.totalAmount,
        balanceDue: tpl.totalAmount,
        status: 'sent',
        sentAt: now,
        dueDate,
        notes: `Recurring invoice generated from ${tpl.invoiceNumber}`,
      });
      created.push(nextInv._id);

      const nextDate = new Date(tpl.recurring.nextRunDate || now);
      if (tpl.recurring.frequency === 'weekly') nextDate.setDate(nextDate.getDate() + 7);
      else if (tpl.recurring.frequency === 'quarterly') nextDate.setMonth(nextDate.getMonth() + 3);
      else if (tpl.recurring.frequency === 'yearly') nextDate.setFullYear(nextDate.getFullYear() + 1);
      else nextDate.setMonth(nextDate.getMonth() + 1);

      tpl.recurring.nextRunDate = nextDate;
      await tpl.save();
    }

    res.json({ generatedCount: created.length, generatedIds: created });
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

// ==========================================
// CRUD & Credit/Debit Notes
// ==========================================
router.get('/', [auth, authorizePermissions('invoices.read')], async (req, res) => {
  try {
    const { status, customer, documentType, startDate, endDate, includeDeleted } = req.query;
    let query = scopeToOrg(req, includeDeleted === 'true' ? {} : { isDeleted: { $ne: true } });
    if (status) query.status = status;
    if (customer) query.customer = customer;
    if (documentType) query.documentType = documentType;
    if (startDate && endDate) query.createdAt = { $gte: new Date(startDate), $lte: new Date(endDate) };

    const invoices = await Invoice.find(query)
      .populate('customer', 'name email address')
      .populate('parentInvoice', 'invoiceNumber')
      .sort({ createdAt: -1 });
    res.json(invoices);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

router.get('/:id', [auth, authorizePermissions('invoices.read')], async (req, res) => {
  try {
    const invoice = await Invoice.findOne(scopeToOrg(req, { _id: req.params.id }))
      .populate('customer', 'name email address phone')
      .populate('parentInvoice', 'invoiceNumber');
    if (!invoice) return res.status(404).json({ msg: 'Invoice not found' });
    res.json(invoice);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

router.post('/', [auth, authorizePermissions('invoices.create')], async (req, res) => {
  try {
    const cleanBody = sanitizeTenantBody(req.body);
    if (cleanBody.customer) await assertSameTenant(req, Customer, cleanBody.customer, 'Customer');
    if (cleanBody.parentInvoice) await assertSameTenant(req, Invoice, cleanBody.parentInvoice, 'Parent Invoice');

    if (cleanBody.customerGstin) {
      const gstCheck = validateGSTIN(cleanBody.customerGstin);
      if (!gstCheck.valid) return res.status(400).json({ msg: 'Invalid Customer GSTIN format' });
    }

    const org = req.organizationId ? await Organization.findById(req.organizationId).select('gstin') : null;
    const resolvedTaxType = determineTaxType({
      supplierGstin: org?.gstin || '',
      customerGstin: cleanBody.customerGstin || '',
      placeOfSupplyCode: cleanBody.placeOfSupply || '',
      requestedTaxType: cleanBody.taxType || 'cgst_sgst',
    });

    const totals = computeGstTotals({
      items: cleanBody.items || [],
      taxType: resolvedTaxType,
      taxInclusive: Boolean(cleanBody.taxInclusive),
      discount: cleanBody.discount || 0,
      shipping: cleanBody.shipping || 0,
    });

    const invoice = await Invoice.create({
      ...cleanBody,
      organizationId: req.organizationId || null,
      items: totals.normalizedItems,
      subtotal: totals.subtotal,
      taxType: resolvedTaxType,
      cgst: totals.cgst,
      sgst: totals.sgst,
      igst: totals.igst,
      taxAmount: totals.taxAmount,
      discount: totals.discount,
      shipping: totals.shipping,
      totalAmount: totals.totalAmount,
      balanceDue: totals.totalAmount,
    });

    res.status(201).json(invoice);
  } catch (err) {
    console.error(err.message);
    if (err.status) return res.status(err.status).json({ msg: err.message });
    res.status(500).json({ msg: 'Server error' });
  }
});

// Create Credit Note or Debit Note against an Invoice
router.post('/:id/note', [auth, authorizePermissions('invoices.create')], async (req, res) => {
  try {
    const parent = await Invoice.findOne(scopeToOrg(req, { _id: req.params.id }));
    if (!parent) return res.status(404).json({ msg: 'Parent invoice not found' });

    const { documentType, items, reason } = req.body;
    if (documentType !== 'credit_note' && documentType !== 'debit_note') {
      return res.status(400).json({ msg: 'documentType must be credit_note or debit_note' });
    }

    const totals = computeGstTotals({
      items: Array.isArray(items) && items.length > 0 ? items : parent.items,
      taxType: parent.taxType || 'cgst_sgst',
      taxInclusive: parent.taxInclusive,
    });

    const noteDoc = await Invoice.create({
      organizationId: parent.organizationId,
      documentType,
      parentInvoice: parent._id,
      customer: parent.customer,
      items: totals.normalizedItems,
      subtotal: totals.subtotal,
      taxType: parent.taxType,
      cgst: totals.cgst,
      sgst: totals.sgst,
      igst: totals.igst,
      taxAmount: totals.taxAmount,
      totalAmount: totals.totalAmount,
      balanceDue: totals.totalAmount,
      status: 'sent',
      sentAt: new Date(),
      notes: reason || `${documentType === 'credit_note' ? 'Credit' : 'Debit'} note for ${parent.invoiceNumber}`,
    });

    res.status(201).json(noteDoc);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

router.put('/:id', [auth, authorizePermissions('invoices.update')], async (req, res) => {
  try {
    const updates = sanitizeTenantBody(req.body);
    if (updates.items) {
      const totals = computeGstTotals({
        items: updates.items,
        taxType: updates.taxType || 'cgst_sgst',
        taxInclusive: Boolean(updates.taxInclusive),
        discount: updates.discount || 0,
        shipping: updates.shipping || 0,
      });
      updates.items = totals.normalizedItems;
      updates.subtotal = totals.subtotal;
      updates.cgst = totals.cgst;
      updates.sgst = totals.sgst;
      updates.igst = totals.igst;
      updates.taxAmount = totals.taxAmount;
      updates.totalAmount = totals.totalAmount;
    }
    const invoice = await Invoice.findOneAndUpdate(scopeToOrg(req, { _id: req.params.id }), updates, { returnDocument: 'after' });
    if (!invoice) return res.status(404).json({ msg: 'Invoice not found' });
    res.json(invoice);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

// Mark Sent
router.put('/:id/send', [auth, authorizePermissions('invoices.update')], async (req, res) => {
  try {
    const invoice = await Invoice.findOneAndUpdate(
      scopeToOrg(req, { _id: req.params.id }),
      { status: 'sent', sentAt: new Date() },
      { returnDocument: 'after' }
    );
    if (!invoice) return res.status(404).json({ msg: 'Invoice not found' });
    res.json(invoice);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

// Mark Paid
router.put('/:id/paid', [auth, authorizePermissions('invoices.update')], async (req, res) => {
  try {
    const existing = await Invoice.findOne(scopeToOrg(req, { _id: req.params.id }));
    if (!existing) return res.status(404).json({ msg: 'Invoice not found' });
    existing.status = 'paid';
    existing.paidAt = new Date();
    existing.paidAmount = existing.totalAmount;
    existing.balanceDue = 0;
    await existing.save();
    res.json(existing);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

// Cancel invoice with audit history
router.post('/:id/cancel', [auth, authorizePermissions('invoices.update')], async (req, res) => {
  try {
    const invoice = await Invoice.findOne(scopeToOrg(req, { _id: req.params.id }));
    if (!invoice) return res.status(404).json({ msg: 'Invoice not found' });

    invoice.status = 'cancelled';
    invoice.cancellationHistory.push({
      cancelledBy: req.user.id,
      reason: req.body.reason || 'Cancelled by user',
      cancelledAt: new Date(),
    });
    await invoice.save();

    await recordAudit({
      organizationId: invoice.organizationId,
      userId: req.user.id,
      action: 'CANCEL',
      entity: 'Invoice',
      entityId: invoice._id,
      details: `Cancelled ${invoice.invoiceNumber}: ${req.body.reason || ''}`,
      req,
    });
    res.json(invoice);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

// ==========================================
// E-Invoice (IRN) & E-Way Bill Generation
// ==========================================
router.post('/:id/e-invoice', [auth, authorizePermissions('invoices.update')], async (req, res) => {
  try {
    const invoice = await Invoice.findOne(scopeToOrg(req, { _id: req.params.id }));
    if (!invoice) return res.status(404).json({ msg: 'Invoice not found' });

    const irn = crypto
      .createHash('sha256')
      .update(`${invoice.organizationId || 'org'}-${invoice.invoiceNumber}-${invoice.totalAmount}`)
      .digest('hex');

    invoice.eInvoice = {
      irn,
      ackNo: String(Date.now()).slice(-12),
      ackDate: new Date(),
      qrCodeData: JSON.stringify({
        DocNo: invoice.invoiceNumber,
        TotInvVal: invoice.totalAmount,
        Irn: irn,
      }),
      status: 'generated',
    };
    await invoice.save();
    res.json(invoice);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

router.post('/:id/e-way-bill', [auth, authorizePermissions('invoices.update')], async (req, res) => {
  try {
    const invoice = await Invoice.findOne(scopeToOrg(req, { _id: req.params.id }));
    if (!invoice) return res.status(404).json({ msg: 'Invoice not found' });

    const distanceKm = Math.max(1, Number(req.body.distanceKm || 50));
    const validityDays = Math.max(1, Math.ceil(distanceKm / 200));
    const validUpto = new Date(Date.now() + validityDays * 24 * 60 * 60 * 1000);

    invoice.eWayBill = {
      ewayBillNo: `EWB-${Date.now().toString().slice(-10)}`,
      transporterName: req.body.transporterName || 'Standard Surface',
      vehicleNumber: (req.body.vehicleNumber || '').toUpperCase(),
      distanceKm,
      validUpto,
      status: 'generated',
    };
    await invoice.save();
    res.json(invoice);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

// Soft-delete Draft
router.delete('/:id', [auth, authorizePermissions('invoices.delete')], async (req, res) => {
  try {
    const invoice = await Invoice.findOne(scopeToOrg(req, { _id: req.params.id }));
    if (!invoice) return res.status(404).json({ msg: 'Invoice not found' });
    if (invoice.status !== 'draft') return res.status(400).json({ msg: 'Only draft invoices can be deleted' });

    invoice.isDeleted = true;
    invoice.deletedAt = new Date();
    await invoice.save();
    res.json({ msg: 'Invoice archived' });
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

router.put('/:id/restore', [auth, authorizePermissions('invoices.update')], async (req, res) => {
  try {
    const invoice = await Invoice.findOneAndUpdate(
      scopeToOrg(req, { _id: req.params.id }),
      { isDeleted: false, deletedAt: null },
      { returnDocument: 'after' }
    );
    if (!invoice) return res.status(404).json({ msg: 'Invoice not found' });
    res.json(invoice);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

// Generate PDF (with GST breakdown & IRN/EWB if present)
router.get('/:id/pdf', [auth, authorizePermissions('invoices.read')], async (req, res) => {
  try {
    const invoice = await Invoice.findOne(scopeToOrg(req, { _id: req.params.id })).populate('customer', 'name email address');
    if (!invoice) return res.status(404).json({ msg: 'Invoice not found' });

    const doc = new PDFDocument({ margin: 50 });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename=${invoice.invoiceNumber}.pdf`);
    doc.pipe(res);

    const heading = invoice.documentType === 'credit_note' ? 'CREDIT NOTE' : invoice.documentType === 'debit_note' ? 'DEBIT NOTE' : 'TAX INVOICE';
    doc.fontSize(22).text(heading, { align: 'center' });
    doc.moveDown();
    doc.fontSize(11).text(`Number: ${invoice.invoiceNumber}`);
    doc.text(`Date: ${invoice.createdAt.toLocaleDateString()}`);
    doc.text(`Due Date: ${invoice.dueDate ? new Date(invoice.dueDate).toLocaleDateString() : 'N/A'}`);
    if (invoice.customerGstin) doc.text(`Customer GSTIN: ${invoice.customerGstin}`);
    if (invoice.eInvoice?.irn) doc.fontSize(9).text(`IRN: ${invoice.eInvoice.irn}`);
    if (invoice.eWayBill?.ewayBillNo) doc.fontSize(9).text(`E-Way Bill: ${invoice.eWayBill.ewayBillNo}`);
    doc.moveDown();

    doc.fontSize(11).text('Bill To:');
    doc.text(`${invoice.customer?.name || 'Customer'}`);
    if (invoice.customer?.email) doc.text(`${invoice.customer.email}`);
    doc.moveDown();

    invoice.items.forEach((item) => {
      doc.fontSize(10).text(`${item.description}${item.hsnSac ? ` [HSN: ${item.hsnSac}]` : ''} | Qty: ${item.qty} x ${Number(item.unitPrice || 0).toFixed(2)} = ${Number(item.total || 0).toFixed(2)}`);
    });
    doc.moveDown();

    doc.text(`Subtotal: ${Number(invoice.subtotal || 0).toFixed(2)}`, { align: 'right' });
    if (invoice.cgst > 0) doc.text(`CGST: ${invoice.cgst.toFixed(2)}`, { align: 'right' });
    if (invoice.sgst > 0) doc.text(`SGST: ${invoice.sgst.toFixed(2)}`, { align: 'right' });
    if (invoice.igst > 0) doc.text(`IGST: ${invoice.igst.toFixed(2)}`, { align: 'right' });
    if (invoice.discount > 0) doc.text(`Discount: -${invoice.discount.toFixed(2)}`, { align: 'right' });
    doc.fontSize(13).text(`Total: ${Number(invoice.totalAmount || 0).toFixed(2)}`, { align: 'right' });
    doc.fontSize(10).text(`Paid: ${Number(invoice.paidAmount || 0).toFixed(2)} | Balance Due: ${Number(invoice.balanceDue ?? invoice.totalAmount ?? 0).toFixed(2)}`, { align: 'right' });

    doc.end();
  } catch (err) {
    console.error(err.message);
    if (!res.headersSent) res.status(500).send('Server error');
  }
});

module.exports = router;
