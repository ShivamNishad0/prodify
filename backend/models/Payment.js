const mongoose = require('mongoose');

const paymentSchema = new mongoose.Schema({
  organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', index: true, default: null },
  invoice: { type: mongoose.Schema.Types.ObjectId, ref: 'Invoice', required: true, index: true },
  customer: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer', required: true },
  amount: { type: Number, required: true, min: 0.01 },
  method: {
    type: String,
    enum: ['upi', 'bank_transfer', 'card', 'cash', 'razorpay', 'stripe', 'other'],
    default: 'bank_transfer',
  },
  referenceId: { type: String, default: '' },
  status: {
    type: String,
    enum: ['completed', 'pending', 'failed', 'refunded'],
    default: 'completed',
  },
  paidAt: { type: Date, default: Date.now },
  notes: { type: String, default: '' },
  recordedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
}, { timestamps: true });

module.exports = mongoose.model('Payment', paymentSchema);
