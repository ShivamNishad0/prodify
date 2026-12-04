const Activity = require('../models/Activity');
const Notification = require('../models/Notification');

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
};
