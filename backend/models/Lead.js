const mongoose = require('mongoose');

const leadSchema = new mongoose.Schema({
  organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', index: true, default: null },
  name: { type: String, required: true, trim: true },
  email: { type: String, required: true, lowercase: true, trim: true },
  phone: { type: String, default: '' },
  company: { type: String, default: '' },
  designation: { type: String, default: '' },
  industry: { type: String, default: '' },
  location: { type: String, default: '' },
  priority: { type: String, enum: ['low', 'medium', 'high'], default: 'medium' },
  source: {
    type: String,
    enum: ['website', 'landing_page', 'referral', 'cold_call', 'social_media', 'email_campaign', 'whatsapp', 'ads', 'other'],
    default: 'website',
  },
  status: {
    type: String,
    enum: ['new', 'attempted', 'contacted', 'qualified', 'nurturing', 'unqualified', 'converted', 'lost'],
    default: 'new',
  },
  score: { type: Number, min: 0, max: 100, default: 0 },
  assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  notes: { type: String, default: '' },
  qualification: {
    budget: { type: Number, default: 0 },
    timeline: { type: String, default: '' },
    decisionMaker: { type: Boolean, default: false },
    need: { type: String, default: '' },
  },
  nextFollowUpAt: { type: Date, default: null },
  statusHistory: [{
    status: String,
    changedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    changedAt: { type: Date, default: Date.now },
    note: String,
  }],
  assignmentHistory: [{
    from: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    to: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    changedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    changedAt: { type: Date, default: Date.now },
  }],
  convertedToCustomer: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer', default: null },
  convertedAt: { type: Date, default: null },
  convertedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  customFields: { type: mongoose.Schema.Types.Mixed, default: {} },
}, { timestamps: true });

module.exports = mongoose.model('Lead', leadSchema);
