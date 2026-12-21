const express = require('express');
const crypto = require('crypto');
const auth = require('../middleware/auth');
const { authorizePermissions } = require('../middleware/roleAuth');
const Payment = require('../models/Payment');
const Invoice = require('../models/Invoice');
const { scopeToOrg, sanitizeTenantBody, logActivity, notifyUser, recordAudit } = require('../utils/crmAutomation');
const { emitWorkflowEvent } = require('../utils/workflowEngine');

const router = express.Router();

async function syncInvoicePaymentState(invoiceId) {
  const invoice = await Invoice.findById(invoiceId);
  if (!invoice) return null;

  const completedPayments = await Payment.find({ invoice: invoiceId, status: 'completed' });
  const paidAmount = completedPayments.reduce((sum, p) => sum + Math.max(0, p.amount - (p.refundAmount || 0)), 0);
  const balanceDue = Math.max(0, Number((invoice.totalAmount - paidAmount).toFixed(2)));

  invoice.paidAmount = Number(paidAmount.toFixed(2));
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

// Reconciliation summary
router.get('/reconciliation/summary', [auth, authorizePermissions('payments.read')], async (req, res) => {
  try {
    const payments = await Payment.find(scopeToOrg(req, {})).lean();
    let totalCompleted = 0;
    let totalRefunded = 0;
    let reconciledAmount = 0;
    let unreconciledCount = 0;

    for (const p of payments) {
      if (p.status === 'completed') {
        totalCompleted += p.amount;
        if (p.reconciled) reconciledAmount += p.amount;
        else unreconciledCount += 1;
      } else if (p.status === 'refunded') {
        totalRefunded += p.refundAmount || p.amount;
      }
    }

    res.json({
      totalTransactions: payments.length,
      totalCompleted: Number(totalCompleted.toFixed(2)),
      totalRefunded: Number(totalRefunded.toFixed(2)),
      reconciledAmount: Number(reconciledAmount.toFixed(2)),
      unreconciledCount,
    });
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

// Get payments
router.get('/', [auth, authorizePermissions('payments.read')], async (req, res) => {
  try {
    const { invoice, customer, status, reconciled } = req.query;
    const query = scopeToOrg(req, {});
    if (invoice) query.invoice = invoice;
    if (customer) query.customer = customer;
    if (status) query.status = status;
    if (reconciled === 'true') query.reconciled = true;
    if (reconciled === 'false') query.reconciled = false;

    const payments = await Payment.find(query)
      .populate('invoice', 'invoiceNumber totalAmount balanceDue status')
      .populate('customer', 'name email')
      .populate('recordedBy', 'name')
      .sort({ paidAt: -1 });
    res.json(payments);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

// Initiate gateway payment intent (Razorpay / Stripe / UPI)
router.post('/gateway/initiate', [auth, authorizePermissions('payments.create')], async (req, res) => {
  try {
    const { invoice: invoiceId, amount, gateway = 'razorpay', method = 'upi' } = req.body;
    const invoice = await Invoice.findOne(scopeToOrg(req, { _id: invoiceId }));
    if (!invoice) return res.status(404).json({ msg: 'Invoice not found' });

    const payAmount = Number(amount || invoice.balanceDue || invoice.totalAmount);
    if (!Number.isFinite(payAmount) || payAmount <= 0) {
      return res.status(400).json({ msg: 'Positive payment amount is required' });
    }

    const gatewayOrderId = `${gateway.toUpperCase()}-ORD-${Date.now()}`;
    const payment = await Payment.create({
      organizationId: req.organizationId || invoice.organizationId || null,
      invoice: invoice._id,
      customer: invoice.customer,
      amount: payAmount,
      method,
      gateway,
      gatewayOrderId,
      status: 'pending',
      recordedBy: req.user.id,
    });

    res.status(201).json({
      payment,
      gatewayOrderId,
      upiLink: method === 'upi' ? `upi://pay?pa=prodify@upi&pn=Prodify&tr=${gatewayOrderId}&am=${payAmount.toFixed(2)}&cu=INR` : null,
    });
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

function verifyPaymentWebhookSignature(rawBody, signature, secret) {
  if (!rawBody || !signature || !secret) return false;
  const payloadStr = Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : typeof rawBody === 'string' ? rawBody : JSON.stringify(rawBody);
  const expected = crypto.createHmac('sha256', secret).update(payloadStr).digest('hex');
  const sigBuf = Buffer.from(String(signature), 'utf8');
  const expBuf = Buffer.from(expected, 'utf8');
  if (sigBuf.length !== expBuf.length) return false;
  return crypto.timingSafeEqual(sigBuf, expBuf);
}

// Payment gateway status webhook (HMAC-SHA256 verified + idempotent + amount checked)
router.post('/webhook', async (req, res) => {
  try {
    const webhookSecret = process.env.PAYMENT_WEBHOOK_SECRET || process.env.RAZORPAY_WEBHOOK_SECRET;
    if (!webhookSecret) {
      return res.status(503).json({ msg: 'Payment webhook secret is not configured' });
    }

    const signature = req.header('x-razorpay-signature') || req.header('x-webhook-signature') || '';
    const rawPayload = req.rawBody || (Buffer.isBuffer(req.body) ? req.body : JSON.stringify(req.body || {}));
    if (!verifyPaymentWebhookSignature(rawPayload, signature, webhookSecret)) {
      return res.status(401).json({ msg: 'Invalid payment webhook signature' });
    }

    const body = Buffer.isBuffer(req.body) ? JSON.parse(req.body.toString('utf8')) : req.body;
    const { gatewayOrderId, gatewayPaymentId, status, eventId, amount } = body;
    if (!gatewayOrderId || !status) {
      return res.status(400).json({ msg: 'gatewayOrderId and status are required' });
    }

    if (eventId) {
      const duplicate = await Payment.findOne({ webhookEventId: String(eventId) }).select('_id');
      if (duplicate) {
        return res.json({ msg: 'Duplicate webhook event ignored', idempotent: true });
      }
    }

    const payment = await Payment.findOne({ gatewayOrderId });
    if (!payment) return res.status(404).json({ msg: 'Payment record not found' });

    if (amount !== undefined && Math.abs(Number(amount) - payment.amount) > 0.01) {
      return res.status(400).json({ msg: 'Webhook amount mismatch' });
    }

    if (eventId) payment.webhookEventId = String(eventId);
    payment.gatewayPaymentId = gatewayPaymentId || payment.gatewayPaymentId;
    payment.status = status === 'captured' || status === 'succeeded' || status === 'completed' ? 'completed' : 'failed';
    if (payment.status === 'completed') payment.paidAt = new Date();
    await payment.save();

    const updatedInvoice = await syncInvoicePaymentState(payment.invoice);
    if (updatedInvoice && updatedInvoice.status === 'paid') {
      await emitWorkflowEvent({ organizationId: updatedInvoice.organizationId, trigger: 'invoice.paid', payload: updatedInvoice });
    }
    res.json({ payment, invoice: updatedInvoice });
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

// Record payment (full or partial) against an invoice
router.post('/', [auth, authorizePermissions('payments.create')], async (req, res) => {
  try {
    const clean = sanitizeTenantBody(req.body);
    const { invoice: invoiceId, amount, method, gateway, referenceId, notes } = clean;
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
      gateway: gateway || 'manual',
      referenceId: referenceId || '',
      notes: notes || '',
      recordedBy: req.user?.id,
    });

    const updatedInvoice = await syncInvoicePaymentState(invoice._id);
    if (updatedInvoice && updatedInvoice.status === 'paid') {
      await emitWorkflowEvent({ organizationId: updatedInvoice.organizationId, trigger: 'invoice.paid', payload: updatedInvoice });
    }

    await logActivity({
      organizationId: invoice.organizationId,
      type: 'order',
      description: `Payment of ${Number(amount).toFixed(2)} recorded for ${invoice.invoiceNumber} (${method || 'bank_transfer'})`,
      model: 'Customer',
      id: invoice.customer,
      performedBy: req.user?.id,
    });
    await notifyUser({
      organizationId: invoice.organizationId,
      userId: req.user?.id,
      message: `Payment received for ${invoice.invoiceNumber}: ${Number(amount).toFixed(2)}`,
      type: 'success',
    });
    await recordAudit({ action: 'CREATE', entity: 'Payment', entityId: payment._id, details: `Recorded payment ${amount} for ${invoice.invoiceNumber}`, req });

    res.status(201).json({ payment, invoice: updatedInvoice });
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

// Reconcile a payment
router.post('/:id/reconcile', [auth, authorizePermissions('payments.update')], async (req, res) => {
  try {
    const payment = await Payment.findOneAndUpdate(
      scopeToOrg(req, { _id: req.params.id }),
      {
        reconciled: true,
        reconciledAt: new Date(),
        reconciledBy: req.user.id,
      },
      { returnDocument: 'after' }
    );
    if (!payment) return res.status(404).json({ msg: 'Payment not found' });
    res.json(payment);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

// Refund a payment (full or partial)
router.post('/:id/refund', [auth, authorizePermissions('payments.update')], async (req, res) => {
  try {
    const payment = await Payment.findOne(scopeToOrg(req, { _id: req.params.id }));
    if (!payment) return res.status(404).json({ msg: 'Payment not found' });
    if (payment.status === 'refunded') return res.status(400).json({ msg: 'Payment is already refunded' });

    const refundAmt = req.body.amount !== undefined
      ? Math.min(payment.amount, Math.max(0.01, Number(req.body.amount)))
      : payment.amount;

    payment.refundAmount = refundAmt;
    payment.refundReason = req.body.reason || 'Refunded';
    payment.refundedAt = new Date();
    if (refundAmt >= payment.amount) {
      payment.status = 'refunded';
    }
    await payment.save();

    const updatedInvoice = await syncInvoicePaymentState(payment.invoice);
    await recordAudit({ action: 'UPDATE', entity: 'Payment', entityId: payment._id, details: `Refunded ${refundAmt} on payment ${payment._id}`, req });

    res.json({ payment, invoice: updatedInvoice });
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

module.exports = router;
module.exports.verifyPaymentWebhookSignature = verifyPaymentWebhookSignature;
