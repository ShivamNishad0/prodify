const mongoose = require('mongoose');

const organizationSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
  logo: { type: String, default: '' },
  gstin: { type: String, default: '' },
  pan: { type: String, default: '' },
  phone: { type: String, default: '' },
  website: { type: String, default: '' },
  address: {
    street: { type: String, default: '' },
    city: { type: String, default: '' },
    state: { type: String, default: '' },
    zipCode: { type: String, default: '' },
    country: { type: String, default: '' },
  },
  settings: {
    timezone: { type: String, default: 'Asia/Kolkata' },
    currency: { type: String, default: 'INR' },
    fiscalYearStart: { type: String, default: 'April' },
    workingHours: { type: String, default: '09:00-18:00' },
  },
  verification: {
    status: { type: String, enum: ['unverified', 'pending', 'verified'], default: 'unverified' },
    verifiedAt: { type: Date, default: null },
    gstinVerified: { type: Boolean, default: false },
  },
  subscription: {
    plan: { type: String, enum: ['free', 'starter', 'pro', 'enterprise'], default: 'free' },
    status: {
      type: String,
      enum: ['active', 'trialing', 'past_due', 'grace_period', 'cancelled', 'suspended'],
      default: 'trialing',
    },
    billingCycle: { type: String, enum: ['monthly', 'yearly'], default: 'monthly' },
    trialEndsAt: { type: Date, default: () => new Date(Date.now() + 14 * 24 * 60 * 60 * 1000) },
    currentPeriodStart: { type: Date, default: Date.now },
    currentPeriodEnd: { type: Date, default: () => new Date(Date.now() + 30 * 24 * 60 * 60 * 1000) },
    gracePeriodEndsAt: { type: Date, default: null },
    cancelledAt: { type: Date, default: null },
    cancelReason: { type: String, default: '' },
    paymentMethod: { type: String, default: '' },
    lastPaymentAt: { type: Date, default: null },
    failedPaymentCount: { type: Number, default: 0 },
    autoRenew: { type: Boolean, default: true },
  },
  limits: {
    maxUsers: { type: Number, default: 3 },
    maxStorageMB: { type: Number, default: 250 },
    customFeatures: [{ type: String }],
  },
  suspension: {
    isSuspended: { type: Boolean, default: false },
    reason: { type: String, default: '' },
    suspendedAt: { type: Date, default: null },
    suspendedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  isActive: { type: Boolean, default: true },
}, { timestamps: true });

module.exports = mongoose.model('Organization', organizationSchema);
