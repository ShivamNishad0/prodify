const express = require('express');
const auth = require('../middleware/auth');
const { authorizePermissions } = require('../middleware/roleAuth');
const Payment = require('../models/Payment');
const Invoice = require('../models/Invoice');
const { scopeToOrg, logActivity, notifyUser, recordAudit } = require('../utils/crmAutomation');

const router = express.Router();

async function syncInvoicePaymentState(invoiceId) {
  const invoice = await Invoice.findById(invoiceId);
  if (!invoice) return null;

  const completedPayments = await Payment.find({ invoice: invoiceId, status: 'completed' });
  const paidAmount = completedPayments.reduce((sum, p) => sum + p.amount, 0);
  const balanceDue = Math.max(0, Number((invoice.totalAmount - paidAmount).toFixed(2)));

  invoice.paidAmount = paidAmount;
  invoice.balanceDue = balanceDue;

  if (paidAmount >= invoice.totalAmount && invoice.totalAmount > 0) {
    invoice.status = 'paid';
    invoice.paidAt = invoice.paidAt || new Date();
  } else if (paidAmount > 0) {
    invoice.status = 'partially_paid';
  } else if (invoice.status === 'paid' || invoice.status === 'partially_paid') {
    invoice.status = 'sent';
    invoice.paidAt = null;
  }

  await invoice.save();
  return invoice;
}

// Get payments
router.get('/', [auth, authorizePermissions('payments.read')], async (req, res) => {
  try {
    const { invoice, customer } = req.query;
    const query = scopeToOrg(req, {});
    if (invoice) query.invoice = invoice;
    if (customer) query.customer = customer;

    const payments = await Payment.find(query)
      .populate('invoice', 'invoiceNumber totalAmount status')
      .populate('customer', 'name email')
      .populate('recordedBy', 'name')
      .sort({ paidAt: -1 });
    res.json(payments);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Record payment (full or partial) against an invoice
router.post('/', [auth, authorizePermissions('payments.create')], async (req, res) => {
  try {
    const { invoice: invoiceId, amount, method, referenceId, notes } = req.body;
    if (!invoiceId || !amount || Number(amount) <= 0) {
      return res.status(400).json({ msg: 'Valid invoice and positive amount are required' });
    }

    const invoice = await Invoice.findOne(scopeToOrg(req, { _id: invoiceId }));
    if (!invoice) return res.status(404).json({ msg: 'Invoice not found' });

    const payment = await Payment.create({
      organizationId: req.organizationId || invoice.organizationId || null,
      invoice: invoice._id,
      customer: invoice.customer,
      amount: Number(amount),
      method: method || 'bank_transfer',
      referenceId: referenceId || '',
      notes: notes || '',
      recordedBy: req.user?.id,
    });

    const updatedInvoice = await syncInvoicePaymentState(invoice._id);

    await logActivity({
      type: 'order',
      description: `Payment of ${Number(amount).toFixed(2)} recorded for ${invoice.invoiceNumber} (${method || 'bank_transfer'})`,
      model: 'Customer',
      id: invoice.customer,
      performedBy: req.user?.id,
    });
    await notifyUser({
      userId: req.user?.id,
      message: `Payment received for ${invoice.invoiceNumber}: ${Number(amount).toFixed(2)}`,
      type: 'success',
    });
    await recordAudit({ action: 'CREATE', entity: 'Payment', entityId: payment._id, details: `Recorded payment ${amount} for ${invoice.invoiceNumber}`, req });

    res.status(201).json({ payment, invoice: updatedInvoice });
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Refund a payment
router.post('/:id/refund', [auth, authorizePermissions('payments.update')], async (req, res) => {
  try {
    const payment = await Payment.findOne(scopeToOrg(req, { _id: req.params.id }));
    if (!payment) return res.status(404).json({ msg: 'Payment not found' });
    if (payment.status === 'refunded') return res.status(400).json({ msg: 'Payment is already refunded' });

    payment.status = 'refunded';
    await payment.save();

    const updatedInvoice = await syncInvoicePaymentState(payment.invoice);
    await recordAudit({ action: 'UPDATE', entity: 'Payment', entityId: payment._id, details: `Refunded payment ${payment.amount}`, req });

    res.json({ payment, invoice: updatedInvoice });
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

module.exports = router;
