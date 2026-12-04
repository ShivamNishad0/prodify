const mongoose = require('mongoose');

const webhookSchema = new mongoose.Schema({
  organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', index: true, default: null },
  name: { type: String, required: true, trim: true },
  url: { type: String, required: true, trim: true },
  events: [{
    type: String,
    enum: ['lead.created', 'deal.won', 'order.created', 'invoice.paid', 'ticket.created', '*'],
  }],
  secret: { type: String, default: '' },
  isActive: { type: Boolean, default: true },
  lastStatus: { type: Number, default: null },
  lastTriggeredAt: { type: Date, default: null },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
}, { timestamps: true });

module.exports = mongoose.model('Webhook', webhookSchema);
