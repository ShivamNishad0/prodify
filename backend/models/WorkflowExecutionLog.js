const mongoose = require('mongoose');

const workflowExecutionLogSchema = new mongoose.Schema({
  organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', index: true, default: null },
  workflow: { type: mongoose.Schema.Types.ObjectId, ref: 'Workflow', required: true, index: true },
  job: { type: mongoose.Schema.Types.ObjectId, ref: 'WorkflowJob', default: null },
  workflowVersion: { type: Number, default: 1 },
  trigger: { type: String, required: true },
  status: {
    type: String,
    enum: ['success', 'partial', 'failed', 'skipped'],
    default: 'success',
  },
  conditionMatched: { type: Boolean, default: true },
  actionsExecuted: [{
    type: { type: String },
    status: { type: String, enum: ['success', 'failed'] },
    result: { type: mongoose.Schema.Types.Mixed, default: null },
    error: { type: String, default: '' },
  }],
  durationMs: { type: Number, default: 0 },
  error: { type: String, default: '' },
}, { timestamps: true });

workflowExecutionLogSchema.index({ organizationId: 1, createdAt: -1 });

module.exports = mongoose.model('WorkflowExecutionLog', workflowExecutionLogSchema);
