const mongoose = require('mongoose');

const subscriptionInvoiceSchema = new mongoose.Schema({
  organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
  invoiceNumber: { type: String, unique: true },
  plan: { type: String, enum: ['free', 'starter', 'pro', 'enterprise'], required: true },
  billingCycle: { type: String, enum: ['monthly', 'yearly'], default: 'monthly' },
  amount: { type: Number, required: true, min: 0 },
  taxAmount: { type: Number, default: 0 },
  totalAmount: { type: Number, required: true, min: 0 },
  currency: { type: String, default: 'INR' },
  status: {
    type: String,
    enum: ['paid', 'pending', 'failed', 'refunded'],
    default: 'paid',
  },
  gateway: { type: String, default: 'razorpay' },
  paymentMethod: { type: String, default: 'card' },
  paymentRef: { type: String, default: '' },
  failureReason: { type: String, default: '' },
  periodStart: { type: Date, default: Date.now },
  periodEnd: { type: Date, default: null },
  paidAt: { type: Date, default: null },
}, { timestamps: true });

subscriptionInvoiceSchema.pre('save', async function (next) {
  if (this.isNew && !this.invoiceNumber) {
    const SubInv = mongoose.model('SubscriptionInvoice');
    const prefix = `SUB-${new Date().getFullYear()}-`;
    const count = await SubInv.countDocuments({ invoiceNumber: new RegExp('^' + prefix) });
    this.invoiceNumber = prefix + String(count + 1).padStart(4, '0');
  }
  next();
});

module.exports = mongoose.model('SubscriptionInvoice', subscriptionInvoiceSchema);
