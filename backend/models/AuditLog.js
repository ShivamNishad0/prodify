const mongoose = require('mongoose');

const auditLogSchema = new mongoose.Schema({
  organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', index: true, default: null },
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true, default: null },
  action: {
    type: String,
    enum: ['CREATE', 'UPDATE', 'DELETE', 'RESTORE', 'LOGIN', 'EXPORT'],
    required: true,
  },
  entity: { type: String, required: true, index: true },
  entityId: { type: mongoose.Schema.Types.ObjectId, default: null },
  details: { type: String, default: '' },
  changes: { type: mongoose.Schema.Types.Mixed, default: null },
  ip: { type: String, default: '' },
}, { timestamps: true });

auditLogSchema.index({ organizationId: 1, createdAt: -1 });

module.exports = mongoose.model('AuditLog', auditLogSchema);
