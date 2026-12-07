const mongoose = require('mongoose');

const dripStepSchema = new mongoose.Schema({
  stepOrder: { type: Number, required: true },
  delayDays: { type: Number, default: 0, min: 0 },
  channel: { type: String, enum: ['email', 'whatsapp', 'sms'], default: 'email' },
  subject: { type: String, default: '' },
  body: { type: String, required: true },
  condition: { type: String, enum: ['always', 'if_not_opened', 'if_opened', 'if_not_clicked'], default: 'always' },
}, { _id: true });

const campaignSchema = new mongoose.Schema({
  organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', index: true, default: null },
  name: { type: String, required: true, trim: true },
  type: {
    type: String,
    enum: ['email', 'drip', 'whatsapp', 'sms', 'multi_channel'],
    default: 'email',
  },
  status: {
    type: String,
    enum: ['draft', 'scheduled', 'running', 'paused', 'completed'],
    default: 'draft',
  },
  scheduledAt: { type: Date, default: null },
  executedAt: { type: Date, default: null },
  audience: {
    targetModel: { type: String, enum: ['Customer', 'Lead', 'Contact'], default: 'Customer' },
    segment: { type: String, default: '' },
    tags: [{ type: String, trim: true }],
    statusFilter: { type: String, default: '' },
  },
  trigger: {
    type: { type: String, enum: ['manual', 'scheduled', 'on_lead_created', 'on_segment_join', 'on_deal_won'], default: 'manual' },
    conditionField: { type: String, default: '' },
    conditionValue: { type: String, default: '' },
  },
  template: { type: mongoose.Schema.Types.ObjectId, ref: 'EmailTemplate', default: null },
  subject: { type: String, default: '' },
  body: { type: String, default: '' },
  dripSteps: [dripStepSchema],
  stats: {
    totalRecipients: { type: Number, default: 0 },
    sent: { type: Number, default: 0 },
    delivered: { type: Number, default: 0 },
    opened: { type: Number, default: 0 },
    clicked: { type: Number, default: 0 },
    bounced: { type: Number, default: 0 },
    unsubscribed: { type: Number, default: 0 },
  },
  recipients: [{
    recipientId: { type: mongoose.Schema.Types.ObjectId },
    name: { type: String, default: '' },
    email: { type: String, default: '' },
    phone: { type: String, default: '' },
    status: { type: String, enum: ['pending', 'sent', 'opened', 'clicked', 'bounced', 'unsubscribed', 'skipped'], default: 'pending' },
    currentStep: { type: Number, default: 1 },
    sentAt: { type: Date, default: null },
    openedAt: { type: Date, default: null },
    clickedAt: { type: Date, default: null },
  }],
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
}, { timestamps: true });

campaignSchema.index({ organizationId: 1, status: 1, scheduledAt: 1 });

module.exports = mongoose.model('Campaign', campaignSchema);
