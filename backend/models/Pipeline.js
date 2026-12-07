const mongoose = require('mongoose');

const stageSchema = new mongoose.Schema({
  key: { type: String, required: true },
  label: { type: String, required: true },
  probability: { type: Number, min: 0, max: 100, default: 10 },
  order: { type: Number, default: 0 },
  color: { type: String, default: 'bg-blue-50 border-blue-200' },
}, { _id: false });

const pipelineSchema = new mongoose.Schema({
  organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', index: true, default: null },
  name: { type: String, required: true, trim: true },
  description: { type: String, default: '' },
  isDefault: { type: Boolean, default: false },
  stages: {
    type: [stageSchema],
    default: [
      { key: 'prospecting', label: 'Prospecting', probability: 10, order: 1, color: 'bg-blue-50 border-blue-200' },
      { key: 'qualification', label: 'Qualification', probability: 25, order: 2, color: 'bg-indigo-50 border-indigo-200' },
      { key: 'proposal', label: 'Proposal', probability: 50, order: 3, color: 'bg-purple-50 border-purple-200' },
      { key: 'negotiation', label: 'Negotiation', probability: 75, order: 4, color: 'bg-orange-50 border-orange-200' },
      { key: 'closed_won', label: 'Closed Won', probability: 100, order: 5, color: 'bg-green-50 border-green-200' },
      { key: 'closed_lost', label: 'Closed Lost', probability: 0, order: 6, color: 'bg-red-50 border-red-200' },
    ],
  },
}, { timestamps: true });

module.exports = mongoose.model('Pipeline', pipelineSchema);
