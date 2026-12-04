const jwt = require('jsonwebtoken');
const User = require('../models/User');
const Session = require('../models/Session');
const Role = require('../models/Role');
const { ROLE_PERMISSIONS, ROLE_RECORD_SCOPE } = require('./roleAuth');

module.exports = async function (req, res, next) {
  const token = req.header('Authorization');

  if (!token) {
    return res.status(401).json({ msg: 'No token, authorization denied' });
  }

  try {
    const tokenWithoutBearer = token.replace('Bearer ', '');
    const decoded = jwt.verify(tokenWithoutBearer, process.env.JWT_SECRET);

    const user = await User.findById(decoded.user.id).select(
      'isActive role organizationId teamId customRoleId permissions'
    );
    if (!user || user.isActive === false) {
      return res.status(401).json({ msg: 'Account is deactivated or does not exist' });
    }

    if (decoded.user.sessionId) {
      const session = await Session.findById(decoded.user.sessionId).select('isRevoked expiresAt');
      if (!session || session.isRevoked || session.expiresAt < new Date()) {
        return res.status(401).json({ msg: 'Session has been revoked or expired' });
      }
    }

    const isPlatformAdmin = user.role === 'super_admin';
    let rolePerms = ROLE_PERMISSIONS[user.role] || [];
    let recordScope = ROLE_RECORD_SCOPE[user.role] || 'all';

    if (user.customRoleId) {
      const customRole = await Role.findById(user.customRoleId).select('permissions recordScope');
      if (customRole) {
        rolePerms = customRole.permissions || [];
        recordScope = customRole.recordScope || recordScope;
      }
    }

    const effectivePermissions = Array.from(new Set([...rolePerms, ...(user.permissions || [])]));

    // Only platform super_admin may optionally scope into a tenant via x-organization-id header
    const headerOrgId = isPlatformAdmin ? req.header('x-organization-id') : null;
    const organizationId = headerOrgId || user.organizationId || decoded.user.organizationId || null;

    req.user = {
      id: user.id,
      role: user.role,
      isPlatformAdmin,
      organizationId,
      teamId: user.teamId || null,
      permissions: user.permissions || [],
      effectivePermissions,
      recordScope,
      sessionId: decoded.user.sessionId || null,
    };
    req.organizationId = organizationId;
    next();
  } catch (err) {
    res.status(401).json({ msg: 'Token is not valid' });
  }
};
