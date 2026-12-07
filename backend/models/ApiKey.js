const mongoose = require('mongoose');

const apiKeySchema = new mongoose.Schema({
  organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
  name: { type: String, required: true, trim: true },
  keyPrefix: { type: String, required: true },
  keyHash: { type: String, required: true, unique: true },
  scopes: [{ type: String, enum: ['read', 'write', 'webhooks'] }],
  rateLimitPerMinute: { type: Number, default: 120, min: 10, max: 5000 },
  isActive: { type: Boolean, default: true },
  lastUsedAt: { type: Date, default: null },
  expiresAt: { type: Date, default: null },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
}, { timestamps: true });

module.exports = mongoose.model('ApiKey', apiKeySchema);
