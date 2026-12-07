const mongoose = require('mongoose');

const workflowVersionSchema = new mongoose.Schema({
  version: { type: Number, required: true },
  trigger: { type: String, required: true },
  conditionLogic: { type: String, default: 'AND' },
  conditions: { type: Array, default: [] },
  actions: { type: Array, default: [] },
  changeNote: { type: String, default: '' },
  editedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  editedAt: { type: Date, default: Date.now },
}, { _id: false });

const workflowSchema = new mongoose.Schema({
  organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', index: true, default: null },
  name: { type: String, required: true, trim: true },
  description: { type: String, default: '' },
  isActive: { type: Boolean, default: true },
  trigger: {
    type: String,
    enum: [
      'lead.created',
      'lead.updated',
      'deal.won',
      'deal.lost',
      'order.created',
      'invoice.overdue',
      'invoice.paid',
      'ticket.created',
      'ticket.sla_breached',
      'customer.inactive',
      'scheduled.daily',
    ],
    required: true,
  },
  conditionLogic: { type: String, enum: ['AND', 'OR'], default: 'AND' },
  conditions: [{
    field: String,
    operator: {
      type: String,
      enum: ['equals', 'not_equals', 'contains', 'gt', 'lt', 'gte', 'lte', 'in', 'exists'],
      default: 'equals',
    },
    value: mongoose.Schema.Types.Mixed,
  }],
  actions: [{
    type: {
      type: String,
      enum: [
        'notify_user',
        'create_task',
        'assign_owner',
        'send_email',
        'create_order',
        'escalate_ticket',
        'enroll_campaign',
        'webhook',
      ],
      required: true,
    },
    config: { type: mongoose.Schema.Types.Mixed, default: {} },
  }],
  schedule: {
    enabled: { type: Boolean, default: false },
    intervalMinutes: { type: Number, default: 1440 },
    nextRunAt: { type: Date, default: null },
  },
  version: { type: Number, default: 1 },
  versions: [workflowVersionSchema],
  executionCount: { type: Number, default: 0 },
  failedCount: { type: Number, default: 0 },
  lastExecutedAt: { type: Date, default: null },
  lastError: { type: String, default: '' },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
}, { timestamps: true });

workflowSchema.index({ organizationId: 1, trigger: 1, isActive: 1 });

module.exports = mongoose.model('Workflow', workflowSchema);
