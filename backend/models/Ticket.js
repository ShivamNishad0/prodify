const mongoose = require('mongoose');

const attachmentSchema = new mongoose.Schema({
  name: { type: String, required: true },
  url: { type: String, required: true },
  mimeType: { type: String, default: '' },
  size: { type: Number, default: 0 },
  uploadedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  uploadedAt: { type: Date, default: Date.now },
}, { _id: true });

const ticketSchema = new mongoose.Schema({
  organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', index: true, default: null },
  ticketNumber: { type: String, unique: true },
  subject: { type: String, required: true, trim: true },
  description: { type: String, required: true },
  customer: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer', required: true },
  requesterName: { type: String, default: '' },
  requesterEmail: { type: String, default: '' },
  channel: {
    type: String,
    enum: ['web_portal', 'email', 'agent', 'api', 'chat'],
    default: 'web_portal',
  },
  category: {
    type: String,
    default: 'General',
    trim: true,
  },
  queue: {
    type: String,
    default: 'General',
    trim: true,
  },
  teamId: { type: mongoose.Schema.Types.ObjectId, default: null },
  status: {
    type: String,
    enum: ['open', 'in_progress', 'waiting_on_customer', 'escalated', 'resolved', 'closed', 'reopened'],
    default: 'open',
  },
  priority: {
    type: String,
    enum: ['low', 'medium', 'high', 'urgent'],
    default: 'medium',
  },
  tags: [{ type: String, trim: true }],
  assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  attachments: [attachmentSchema],
  messages: [{
    sender: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    senderName: { type: String },
    senderType: { type: String, enum: ['agent', 'customer', 'system', 'email'], default: 'agent' },
    message: { type: String, required: true },
    isInternal: { type: Boolean, default: false },
    attachments: [attachmentSchema],
    createdAt: { type: Date, default: Date.now },
  }],
  sla: {
    policyId: { type: mongoose.Schema.Types.ObjectId, ref: 'SlaPolicy', default: null },
    firstResponseMinutesTarget: { type: Number, default: 240 },
    resolutionMinutesTarget: { type: Number, default: 1440 },
    firstResponseDueAt: { type: Date, default: null },
    resolutionDueAt: { type: Date, default: null },
    firstResponseBreached: { type: Boolean, default: false },
    resolutionBreached: { type: Boolean, default: false },
  },
  firstResponseAt: { type: Date, default: null },
  firstResponseMinutes: { type: Number, default: null },
  resolvedAt: { type: Date, default: null },
  resolutionMinutes: { type: Number, default: null },
  closedAt: { type: Date, default: null },
  reopenedAt: { type: Date, default: null },
  reopenCount: { type: Number, default: 0 },
  escalatedAt: { type: Date, default: null },
  escalationReason: { type: String, default: '' },
  statusHistory: [{
    from: { type: String },
    to: { type: String },
    changedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    reason: { type: String, default: '' },
    changedAt: { type: Date, default: Date.now },
  }],
  csat: {
    rating: { type: Number, min: 1, max: 5, default: null },
    comment: { type: String, default: '' },
    submittedAt: { type: Date, default: null },
  },
}, { timestamps: true });

ticketSchema.index({ organizationId: 1, status: 1, priority: 1 });
ticketSchema.index({ organizationId: 1, assignedTo: 1 });

ticketSchema.pre('save', async function (next) {
  if (this.isNew && !this.ticketNumber) {
    const Ticket = mongoose.model('Ticket');
    const today = new Date();
    const prefix = `TK-${today.getFullYear()}${String(today.getMonth() + 1).padStart(2, '0')}-`;
    const count = await Ticket.countDocuments({ ticketNumber: new RegExp('^' + prefix) });
    this.ticketNumber = prefix + String(count + 1).padStart(4, '0');
  }
  next();
});

module.exports = mongoose.model('Ticket', ticketSchema);
