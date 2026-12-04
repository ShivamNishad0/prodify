const mongoose = require('mongoose');

const workflowSchema = new mongoose.Schema({
  organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', index: true, default: null },
  name: { type: String, required: true, trim: true },
  isActive: { type: Boolean, default: true },
  trigger: {
    type: String,
    enum: ['lead.created', 'deal.won', 'order.created', 'invoice.paid', 'ticket.created'],
    required: true,
  },
  conditions: [{
    field: String,
    operator: { type: String, enum: ['equals', 'contains', 'gt', 'lt'], default: 'equals' },
    value: mongoose.Schema.Types.Mixed,
  }],
  actions: [{
    type: { type: String, enum: ['notify_user', 'create_task', 'webhook'], required: true },
    config: { type: mongoose.Schema.Types.Mixed, default: {} },
  }],
  executionCount: { type: Number, default: 0 },
  lastExecutedAt: { type: Date, default: null },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
}, { timestamps: true });

module.exports = mongoose.model('Workflow', workflowSchema);
