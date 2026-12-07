const PLAN_CATALOG = {
  free: {
    key: 'free',
    name: 'Free',
    monthlyPrice: 0,
    yearlyPrice: 0,
    maxUsers: 3,
    maxStorageMB: 250,
    crmTier: 'Basic',
    automationTier: 'None',
    reportsTier: 'Basic',
    integrationsTier: 'None',
    features: ['leads', 'customers', 'deals', 'tasks', 'tickets'],
  },
  starter: {
    key: 'starter',
    name: 'Starter',
    monthlyPrice: 1499,
    yearlyPrice: 14990,
    maxUsers: 15,
    maxStorageMB: 2048,
    crmTier: 'Standard',
    automationTier: 'Basic',
    reportsTier: 'Standard',
    integrationsTier: 'Limited',
    features: ['leads', 'customers', 'deals', 'tasks', 'tickets', 'quotations', 'invoices', 'payments', 'kb'],
  },
  pro: {
    key: 'pro',
    name: 'Pro',
    monthlyPrice: 4999,
    yearlyPrice: 49990,
    maxUsers: 50,
    maxStorageMB: 10240,
    crmTier: 'Advanced',
    automationTier: 'Advanced',
    reportsTier: 'Advanced',
    integrationsTier: 'More',
    features: [
      'leads', 'customers', 'deals', 'tasks', 'tickets', 'quotations', 'invoices',
      'payments', 'kb', 'products', 'inventory', 'orders', 'workflows', 'campaigns', 'gst_einvoice', 'custom_roles',
    ],
  },
  enterprise: {
    key: 'enterprise',
    name: 'Enterprise',
    monthlyPrice: 14999,
    yearlyPrice: 149990,
    maxUsers: 500,
    maxStorageMB: 102400,
    crmTier: 'All',
    automationTier: 'Custom',
    reportsTier: 'Custom',
    integrationsTier: 'Custom',
    features: ['*'],
  },
};

function getPlanConfig(planKey = 'free') {
  return PLAN_CATALOG[planKey] || PLAN_CATALOG.free;
}

function hasFeatureEntitlement(org, featureKey) {
  if (!org) return true;
  const custom = org.limits?.customFeatures || [];
  if (custom.includes('*') || custom.includes(featureKey)) return true;
  const planCfg = getPlanConfig(org.subscription?.plan || 'free');
  return planCfg.features.includes('*') || planCfg.features.includes(featureKey);
}

module.exports = {
  PLAN_CATALOG,
  getPlanConfig,
  hasFeatureEntitlement,
};
