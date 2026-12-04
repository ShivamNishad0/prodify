const mongoose = require('mongoose');

const accountSchema = new mongoose.Schema({
  organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', index: true, default: null },
  name: { type: String, required: true, trim: true },
  gstin: { type: String, default: '' },
  industry: { type: String, default: '' },
  website: { type: String, default: '' },
  phone: { type: String, default: '' },
  annualRevenue: { type: Number, default: 0 },
  employeeCount: { type: String, default: '' },
  address: {
    street: { type: String, default: '' },
    city: { type: String, default: '' },
    state: { type: String, default: '' },
    zipCode: { type: String, default: '' },
    country: { type: String, default: '' },
  },
  parentAccount: { type: mongoose.Schema.Types.ObjectId, ref: 'Account', default: null },
  owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  healthScore: { type: Number, min: 0, max: 100, default: 80 },
  notes: { type: String, default: '' },
  customFields: { type: mongoose.Schema.Types.Mixed, default: {} },
  isDeleted: { type: Boolean, default: false },
  deletedAt: { type: Date, default: null },
}, { timestamps: true });

module.exports = mongoose.model('Account', accountSchema);
