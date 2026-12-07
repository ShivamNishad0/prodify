const mongoose = require('mongoose');

const slaPolicySchema = new mongoose.Schema({
  organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', index: true, default: null },
  name: { type: String, required: true, trim: true },
  priority: {
    type: String,
    enum: ['low', 'medium', 'high', 'urgent'],
    required: true,
  },
  firstResponseMinutes: { type: Number, required: true, min: 1, default: 240 },
  resolutionMinutes: { type: Number, required: true, min: 1, default: 1440 },
  escalationEnabled: { type: Boolean, default: true },
  escalateAfterMinutes: { type: Number, default: 120 },
  escalateToUser: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  businessHoursOnly: { type: Boolean, default: false },
  isActive: { type: Boolean, default: true },
}, { timestamps: true });

slaPolicySchema.index({ organizationId: 1, priority: 1 });

module.exports = mongoose.model('SlaPolicy', slaPolicySchema);
