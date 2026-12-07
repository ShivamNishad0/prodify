const mongoose = require('mongoose');

const dealSchema = new mongoose.Schema({
  organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', index: true, default: null },
  title: { type: String, required: true },
  value: { type: Number, default: 0 },
  customer: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer' },
  account: { type: mongoose.Schema.Types.ObjectId, ref: 'Account', default: null },
  lead: { type: mongoose.Schema.Types.ObjectId, ref: 'Lead' },
  pipeline: { type: mongoose.Schema.Types.ObjectId, ref: 'Pipeline', default: null },
  stage: {
    type: String,
    default: 'prospecting',
  },
  probability: { type: Number, min: 0, max: 100, default: 10 },
  expectedCloseDate: { type: Date },
  assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  teamId: { type: mongoose.Schema.Types.ObjectId, default: null },
  products: [{
    product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product' },
    qty: { type: Number, default: 1 },
    price: { type: Number, default: 0 },
  }],
  discountPercent: { type: Number, min: 0, max: 100, default: 0 },
  approvalStatus: {
    type: String,
    enum: ['not_required', 'pending', 'approved', 'rejected'],
    default: 'not_required',
  },
  approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  approvedAt: { type: Date, default: null },
  approvalNotes: { type: String, default: '' },
  commissionRate: { type: Number, min: 0, max: 100, default: 0 },
  commissionAmount: { type: Number, default: 0 },
  competitors: [{
    name: String,
    strength: String,
    weakness: String,
  }],
  stageHistory: [{
    from: String,
    to: String,
    changedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    changedAt: { type: Date, default: Date.now },
  }],
  valueHistory: [{
    from: Number,
    to: Number,
    changedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    changedAt: { type: Date, default: Date.now },
  }],
  notes: { type: String },
  lostCategory: {
    type: String,
    enum: ['', 'price', 'competitor', 'timing', 'no_budget', 'feature_gap', 'other'],
    default: '',
  },
  lostReason: { type: String },
  wonAt: { type: Date, default: null },
  lostAt: { type: Date, default: null },
  customFields: { type: mongoose.Schema.Types.Mixed, default: {} },
  isDeleted: { type: Boolean, default: false },
  deletedAt: { type: Date, default: null },
}, { timestamps: true });

module.exports = mongoose.model('Deal', dealSchema);
