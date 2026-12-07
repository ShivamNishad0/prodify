const crypto = require('crypto');
const ApiKey = require('../models/ApiKey');

// Sliding window in-memory rate counter per tenant API key
const tenantWindowMap = new Map();

function checkTenantRateLimit(keyId, limitPerMinute = 120) {
  const now = Date.now();
  const windowMs = 60 * 1000;
  const entry = tenantWindowMap.get(keyId);
  if (!entry || now > entry.resetAt) {
    const fresh = { count: 1, resetAt: now + windowMs };
    tenantWindowMap.set(keyId, fresh);
    return { allowed: true, remaining: Math.max(0, limitPerMinute - 1), resetAt: fresh.resetAt };
  }
  if (entry.count >= limitPerMinute) {
    return { allowed: false, remaining: 0, resetAt: entry.resetAt };
  }
  entry.count += 1;
  return { allowed: true, remaining: Math.max(0, limitPerMinute - entry.count), resetAt: entry.resetAt };
}

async function apiKeyAuth(req, res, next) {
  try {
    const rawKey = req.header('x-api-key');
    if (!rawKey) return res.status(401).json({ msg: 'Missing x-api-key header' });

    const keyHash = crypto.createHash('sha256').update(String(rawKey)).digest('hex');
    const apiKey = await ApiKey.findOne({ keyHash, isActive: true });
    if (!apiKey) return res.status(401).json({ msg: 'Invalid or inactive API key' });

    if (apiKey.expiresAt && new Date() > apiKey.expiresAt) {
      return res.status(401).json({ msg: 'API key expired' });
    }

    const rate = checkTenantRateLimit(String(apiKey.organizationId), apiKey.rateLimitPerMinute || 120);
    res.setHeader('X-RateLimit-Limit', String(apiKey.rateLimitPerMinute || 120));
    res.setHeader('X-RateLimit-Remaining', String(rate.remaining));
    if (!rate.allowed) {
      return res.status(429).json({ msg: 'Tenant API rate limit exceeded. Please retry later.' });
    }

    req.organizationId = String(apiKey.organizationId);
    req.apiKey = apiKey;
    apiKey.lastUsedAt = new Date();
    apiKey.save().catch(() => {});

    next();
  } catch (err) {
    console.error('apiKeyAuth error:', err.message);
    res.status(500).json({ msg: 'Server error' });
  }
}

module.exports = {
  apiKeyAuth,
  checkTenantRateLimit,
};
