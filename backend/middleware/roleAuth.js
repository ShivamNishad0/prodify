const ROLE_PERMISSIONS = {
  super_admin: ['*'],
  admin: ['*'],
  CEO: ['*'],
  Manager: [
    'leads.*', 'customers.*', 'deals.*', 'orders.*', 'invoices.read',
    'contracts.*', 'tickets.*', 'tasks.*', 'reports.*', 'audit.read'
  ],
  Sales: [
    'leads.*', 'customers.read', 'customers.create', 'customers.update',
    'deals.*', 'orders.read', 'orders.create', 'contracts.read', 'tasks.*'
  ],
  Support: [
    'tickets.*', 'customers.read', 'tasks.*'
  ],
  Accountant: [
    'invoices.*', 'orders.read', 'contracts.read', 'customers.read', 'reports.read'
  ],
  Marketing: [
    'leads.*', 'customers.read', 'email_templates.*', 'reports.read'
  ],
  Viewer: [
    '*.read'
  ],
};

function hasPermission(userPermissions, required) {
  if (userPermissions.includes('*')) return true;
  if (userPermissions.includes(required)) return true;
  const [mod, action] = required.split('.');
  return userPermissions.includes(`${mod}.*`) || userPermissions.includes(`*.${action}`);
}

/**
 * Middleware to authorize users based on their roles
 * @param {...string} roles - Allowed roles
 */
exports.authorizeRoles = (...roles) => {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ msg: 'No user data found, authorization denied' });
    }

    if (req.user.role !== 'admin' && req.user.role !== 'super_admin' && !roles.includes(req.user.role)) {
      return res.status(403).json({
        msg: `Role (${req.user.role}) is not authorized to access this resource`
      });
    }

    next();
  };
};

/**
 * Granular RBAC permission middleware (supports wildcard module.* and custom user permissions)
 * @param {...string} permissions - Required permissions (e.g. 'invoices.create')
 */
exports.authorizePermissions = (...permissions) => {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ msg: 'No user data found, authorization denied' });
    }

    const rolePerms = ROLE_PERMISSIONS[req.user.role] || [];
    const customPerms = Array.isArray(req.user.permissions) ? req.user.permissions : [];
    const effective = [...rolePerms, ...customPerms];

    const allowed = permissions.every((perm) => hasPermission(effective, perm));
    if (!allowed) {
      return res.status(403).json({
        msg: `Missing required permission(s): ${permissions.join(', ')}`
      });
    }

    next();
  };
};

exports.ROLE_PERMISSIONS = ROLE_PERMISSIONS;
