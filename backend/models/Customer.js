const mongoose = require('mongoose');

const customerSchema = new mongoose.Schema({
  organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', index: true, default: null },
  account: { type: mongoose.Schema.Types.ObjectId, ref: 'Account', default: null },
  owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  name: { type: String, required: true },
  email: { type: String, required: true, unique: true },
  phone: { type: String },
  designation: { type: String, default: '' },
  isPrimary: { type: Boolean, default: false },
  secondaryEmails: [{ type: String }],
  secondaryPhones: [{ type: String }],
  doNotDisturb: { type: Boolean, default: false },
  address: {
    street: String,
    city: String,
    state: String,
    zipCode: String,
    country: String,
  },
  status: {
    type: String,
    enum: ['active', 'inactive', 'prospect'],
    default: 'active',
  },
  tags: [{ type: String }],
  segment: { type: String },
  industry: { type: String },
  companySize: {
    type: String,
    enum: ['1-10', '11-50', '51-200', '201-1000', '1000+']
  },
  annualRevenue: { type: Number },
  region: { type: String },
  source: { type: String },
  customFields: { type: mongoose.Schema.Types.Mixed, default: {} },
  isDeleted: { type: Boolean, default: false },
  deletedAt: { type: Date, default: null },
}, { timestamps: true });

module.exports = mongoose.model('Customer', customerSchema);
