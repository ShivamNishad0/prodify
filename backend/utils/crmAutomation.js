const Activity = require('../models/Activity');
const Notification = require('../models/Notification');
const AuditLog = require('../models/AuditLog');

/**
 * Scope a MongoDB query object to the authenticated user's organizationId (multi-tenant isolation).
 * Legacy users without an organizationId only see legacy records without an organizationId.
 */
function scopeToOrg(req, query = {}) {
  if (req && req.organizationId) {
    return { ...query, organizationId: req.organizationId };
  }
  return { ...query, $or: [{ organizationId: null }, { organizationId: { $exists: false } }] };
}

/**
 * Safely record an AuditLog entry for compliance and admin visibility.
 */
async function recordAudit({ organizationId = null, userId = null, action, entity, entityId = null, details = '', changes = null, req = null }) {
  if (!action || !entity) return null;
  try {
    return await AuditLog.create({
      organizationId: organizationId || req?.organizationId || null,
      user: userId || req?.user?.id || null,
      action,
      entity,
      entityId,
      details,
      changes,
      ip: req ? (req.ip || req.headers['x-forwarded-for'] || '') : '',
    });
  } catch (err) {
    console.warn('AuditLog warning:', err.message);
    return null;
  }
}

/**
 * Safely log a CRM timeline activity without failing the caller on logging errors.
 */
async function logActivity({ type, description, model, id, performedBy = null, metadata = {} }) {
  if (!model || !id) return null;
  try {
    return await Activity.create({
      type,
      description,
      relatedTo: { model, id },
      performedBy,
      metadata,
    });
  } catch (err) {
    console.warn('Activity log warning:', err.message);
    return null;
  }
}

/**
 * Safely create an in-app notification for a user.
 */
async function notifyUser({ userId, message, type = 'info' }) {
  if (!userId || !message) return null;
  try {
    return await Notification.create({
      user: userId,
      message,
      type,
    });
  } catch (err) {
    console.warn('Notification warning:', err.message);
    return null;
  }
}

module.exports = {
  logActivity,
  notifyUser,
  scopeToOrg,
  recordAudit,
};
