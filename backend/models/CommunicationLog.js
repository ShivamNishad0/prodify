const mongoose = require('mongoose');

const communicationLogSchema = new mongoose.Schema({
  organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', index: true, default: null },
  channel: {
    type: String,
    enum: ['email', 'whatsapp', 'sms', 'call'],
    required: true,
  },
  direction: { type: String, enum: ['outbound', 'inbound'], default: 'outbound' },
  recipientModel: { type: String, enum: ['Customer', 'Lead', 'Contact', 'Other'], default: 'Other' },
  recipientId: { type: mongoose.Schema.Types.ObjectId, default: null },
  to: { type: String, required: true, trim: true },
  subject: { type: String, default: '' },
  body: { type: String, default: '' },
  durationSeconds: { type: Number, default: 0 },
  outcome: { type: String, default: '' },
  status: {
    type: String,
    enum: ['queued', 'sent', 'delivered', 'opened', 'clicked', 'bounced', 'failed', 'completed'],
    default: 'sent',
  },
  providerMessageId: { type: String, default: '' },
  campaign: { type: mongoose.Schema.Types.ObjectId, ref: 'Campaign', default: null },
  performedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
}, { timestamps: true });

communicationLogSchema.index({ organizationId: 1, channel: 1, createdAt: -1 });

module.exports = mongoose.model('CommunicationLog', communicationLogSchema);
