const mongoose = require('mongoose');

const paymentSchema = new mongoose.Schema({
  organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', index: true, default: null },
  invoice: { type: mongoose.Schema.Types.ObjectId, ref: 'Invoice', required: true, index: true },
  customer: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer', required: true },
  amount: { type: Number, required: true, min: 0.01 },
  method: {
    type: String,
    enum: ['upi', 'net_banking', 'bank_transfer', 'card', 'cash', 'razorpay', 'stripe', 'other'],
    default: 'bank_transfer',
  },
  gateway: { type: String, enum: ['manual', 'razorpay', 'stripe', 'upi_intent'], default: 'manual' },
  gatewayOrderId: { type: String, default: '' },
  gatewayPaymentId: { type: String, default: '' },
  webhookEventId: { type: String, default: null, index: { unique: true, sparse: true } },
  referenceId: { type: String, default: '' },
  status: {
    type: String,
    enum: ['completed', 'pending', 'failed', 'refunded'],
    default: 'completed',
  },
  reconciled: { type: Boolean, default: false },
  reconciledAt: { type: Date, default: null },
  reconciledBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  refundAmount: { type: Number, default: 0 },
  refundReason: { type: String, default: '' },
  refundedAt: { type: Date, default: null },
  paidAt: { type: Date, default: Date.now },
  notes: { type: String, default: '' },
  recordedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
}, { timestamps: true });

module.exports = mongoose.model('Payment', paymentSchema);
