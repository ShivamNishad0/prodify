const mongoose = require('mongoose');

const customFieldSchema = new mongoose.Schema({
  organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', index: true, default: null },
  entity: {
    type: String,
    enum: ['Lead', 'Customer', 'Account', 'Deal', 'Ticket'],
    required: true,
  },
  name: { type: String, required: true, trim: true },
  key: { type: String, required: true, trim: true },
  fieldType: {
    type: String,
    enum: ['text', 'number', 'date', 'select', 'boolean'],
    default: 'text',
  },
  options: [{ type: String }],
  required: { type: Boolean, default: false },
}, { timestamps: true });

customFieldSchema.index({ organizationId: 1, entity: 1, key: 1 }, { unique: true });

module.exports = mongoose.model('CustomField', customFieldSchema);
