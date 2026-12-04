const mongoose = require('mongoose');

const sessionSchema = new mongoose.Schema({
  organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', index: true, default: null },
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  refreshTokenHash: { type: String, required: true, index: true },
  userAgent: { type: String, default: '' },
  ip: { type: String, default: '' },
  isRevoked: { type: Boolean, default: false },
  lastUsedAt: { type: Date, default: Date.now },
  expiresAt: { type: Date, required: true, index: true },
}, { timestamps: true });

module.exports = mongoose.model('Session', sessionSchema);
