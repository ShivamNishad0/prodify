const mongoose = require('mongoose');
const Activity = require('../models/Activity');
const Notification = require('../models/Notification');
const AuditLog = require('../models/AuditLog');

/**
 * Scope a MongoDB query object to the authenticated user's organizationId (multi-tenant isolation).
 * Casts string IDs to ObjectId so it works identically in both .find() and .aggregate($match).
 */
function scopeToOrg(req, query = {}) {
  if (req && req.user && req.user.isPlatformAdmin && !req.organizationId) {
    return { ...query };
  }
  const rawOrgId = req && req.organizationId ? String(req.organizationId) : null;
  const orgValue = rawOrgId && mongoose.Types.ObjectId.isValid(rawOrgId)
    ? new mongoose.Types.ObjectId(rawOrgId)
    : rawOrgId;

  const tenantFilter = orgValue
    ? { organizationId: orgValue }
    : { $or: [{ organizationId: null }, { organizationId: { $exists: false } }] };

  if (query.$or && tenantFilter.$or) {
    const { $or, ...rest } = query;
    return {
      ...rest,
      $and: [...(rest.$and || []), { $or }, tenantFilter],
    };
  }
  return { ...query, ...tenantFilter };
}

/**
 * Strip client-supplied organizationId so tenants can never spoof ownership via request body.
 */
function sanitizeTenantBody(body = {}) {
  if (!body || typeof body !== 'object') return {};
  const { organizationId, ...clean } = body;
  return clean;
}

/**
 * Validate that a referenced document ID belongs to the caller's organization (cross-tenant check).
 */
async function assertSameTenant(req, Model, id, label = 'Resource') {
  if (!id) return null;
  const doc = await Model.findOne(scopeToOrg(req, { _id: id })).select('_id');
  if (!doc) {
    throw Object.assign(new Error(`${label} not found in your organization`), { status: 404 });
  }
  return doc;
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
async function logActivity({ organizationId = null, type, description, model, id, performedBy = null, metadata = {} }) {
  if (!model || !id) return null;
  try {
    return await Activity.create({
      organizationId,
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
async function notifyUser({ organizationId = null, userId, message, type = 'info' }) {
  if (!userId || !message) return null;
  try {
    return await Notification.create({
      organizationId,
      user: userId,
      message,
      type,
    });
  } catch (err) {
    console.warn('Notification warning:', err.message);
    return null;
  }
}

function scopeRecordAccess(req, query = {}, ownerField = 'assignedTo') {
  const orgScoped = scopeToOrg(req, query);
  const scope = req?.user?.recordScope || 'all';
  if (scope === 'own' && req?.user?.id) {
    const ownFilter = { $or: [{ [ownerField]: req.user.id }, { [ownerField]: null }] };
    if (orgScoped.$or) {
      const { $or, ...rest } = orgScoped;
      return { ...rest, $and: [...(rest.$and || []), { $or }, ownFilter] };
    }
    return { ...orgScoped, ...ownFilter };
  }
  return orgScoped;
}

module.exports = {
  logActivity,
  notifyUser,
  scopeToOrg,
  scopeRecordAccess,
  sanitizeTenantBody,
  assertSameTenant,
  recordAudit,
};
