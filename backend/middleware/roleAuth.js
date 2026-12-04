const ROLE_PERMISSIONS = {
  super_admin: ['*'],
  'Organization Owner': ['*'],
  admin: ['*'],
  CEO: [
    'leads.*', 'customers.*', 'accounts.*', 'deals.*', 'quotations.*',
    'orders.*', 'invoices.*', 'payments.*', 'contracts.*', 'tenders.*',
    'products.*', 'inventory.*', 'tickets.*', 'tasks.*', 'documents.*',
    'email_templates.*', 'reports.*', 'workflows.*', 'webhooks.*', 'kb.*',
    'custom_fields.*', 'ai.*', 'audit.read', 'roles.read', 'users.read'
  ],
  Manager: [
    'leads.*', 'customers.*', 'accounts.*', 'deals.*', 'quotations.*',
    'orders.*', 'invoices.read', 'payments.read', 'contracts.*', 'tenders.*',
    'products.read', 'inventory.read', 'tickets.*', 'tasks.*', 'documents.*',
    'email_templates.*', 'reports.*', 'kb.*', 'ai.*', 'audit.read'
  ],
  Sales: [
    'leads.*', 'customers.read', 'customers.create', 'customers.update',
    'accounts.read', 'accounts.create', 'accounts.update',
    'deals.*', 'quotations.*', 'orders.read', 'orders.create',
    'contracts.read', 'products.read', 'tasks.*', 'documents.*',
    'email_templates.read', 'email_templates.send', 'kb.read', 'ai.*'
  ],
  Support: [
    'tickets.*', 'customers.read', 'accounts.read', 'tasks.*',
    'documents.read', 'documents.create', 'kb.*'
  ],
  Accountant: [
    'invoices.*', 'payments.*', 'quotations.read', 'orders.read',
    'contracts.read', 'customers.read', 'accounts.read', 'reports.read', 'reports.export'
  ],
  Marketing: [
    'leads.*', 'customers.read', 'accounts.read', 'email_templates.*',
    'kb.read', 'reports.read'
  ],
  Employee: [
    'tasks.*', 'tickets.read', 'tickets.update', 'leads.read',
    'customers.read', 'documents.read', 'kb.read'
  ],
  Viewer: [
    '*.read'
  ],
};

const ROLE_RECORD_SCOPE = {
  super_admin: 'all',
  'Organization Owner': 'all',
  admin: 'all',
  CEO: 'all',
  Manager: 'team',
  Sales: 'own',
  Support: 'all',
  Accountant: 'all',
  Marketing: 'all',
  Employee: 'own',
  Viewer: 'all',
};

function hasPermission(userPermissions, required) {
  if (userPermissions.includes('*')) return true;
  if (userPermissions.includes(required)) return true;
  const [mod, action] = required.split('.');
  return userPermissions.includes(`${mod}.*`) || userPermissions.includes(`*.${action}`);
}

/**
 * Middleware to authorize users based on their roles.
 * Platform super_admin is distinct from tenant admin / Organization Owner.
 */
exports.authorizeRoles = (...roles) => {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ msg: 'No user data found, authorization denied' });
    }

    const role = req.user.role;
    if (role === 'super_admin' || role === 'Organization Owner' || role === 'admin' || roles.includes(role)) {
      return next();
    }

    return res.status(403).json({
      msg: `Role (${role}) is not authorized to access this resource`
    });
  };
};

/**
 * Middleware strictly for platform-level Super Admin operations.
 */
exports.authorizePlatformAdmin = (req, res, next) => {
  if (!req.user || req.user.role !== 'super_admin') {
    return res.status(403).json({ msg: 'Platform Super Admin access required' });
  }
  next();
};

/**
 * Granular RBAC permission middleware (supports wildcard module.*, *.action, custom Role, and user overrides).
 */
exports.authorizePermissions = (...permissions) => {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ msg: 'No user data found, authorization denied' });
    }

    const effective = Array.isArray(req.user.effectivePermissions)
      ? req.user.effectivePermissions
      : [...(ROLE_PERMISSIONS[req.user.role] || []), ...(req.user.permissions || [])];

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
exports.ROLE_RECORD_SCOPE = ROLE_RECORD_SCOPE;
exports.hasPermission = hasPermission;
