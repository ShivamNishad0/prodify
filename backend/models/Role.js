const mongoose = require('mongoose');

const roleSchema = new mongoose.Schema({
  organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', index: true, default: null },
  name: { type: String, required: true, trim: true },
  description: { type: String, default: '' },
  permissions: [{ type: String }],
  recordScope: {
    type: String,
    enum: ['own', 'team', 'all'],
    default: 'all',
  },
  isSystem: { type: Boolean, default: false },
}, { timestamps: true });

roleSchema.index({ organizationId: 1, name: 1 }, { unique: true });

module.exports = mongoose.model('Role', roleSchema);
