const mongoose = require('mongoose');

const workflowJobSchema = new mongoose.Schema({
  organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', index: true, default: null },
  workflow: { type: mongoose.Schema.Types.ObjectId, ref: 'Workflow', required: true, index: true },
  workflowVersion: { type: Number, default: 1 },
  trigger: { type: String, required: true },
  payload: { type: mongoose.Schema.Types.Mixed, default: {} },
  status: {
    type: String,
    enum: ['queued', 'processing', 'retrying', 'completed', 'failed'],
    default: 'queued',
    index: true,
  },
  attempts: { type: Number, default: 0 },
  maxAttempts: { type: Number, default: 3 },
  nextRunAt: { type: Date, default: Date.now, index: true },
  lastError: { type: String, default: '' },
  completedAt: { type: Date, default: null },
}, { timestamps: true });

workflowJobSchema.index({ status: 1, nextRunAt: 1 });

module.exports = mongoose.model('WorkflowJob', workflowJobSchema);
