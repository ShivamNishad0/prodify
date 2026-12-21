const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const mongoose = require('mongoose');

const { scopeToOrg, scopeRecordAccess, sanitizeTenantBody } = require('../utils/crmAutomation');
const { authorizePermissions, authorizePlatformAdmin, ROLE_PERMISSIONS } = require('../middleware/roleAuth');

test('All tenant-owned Mongoose models define organizationId field', () => {
  const modelsDir = path.join(__dirname, '..', 'models');
  const modelFiles = fs.readdirSync(modelsDir).filter((f) => f.endsWith('.js') && f !== 'Organization.js');

  for (const file of modelFiles) {
    const Model = require(path.join(modelsDir, file));
    assert.ok(
      Model.schema.path('organizationId'),
      `Model ${file} is missing organizationId in its schema`
    );
  }
});

test('scopeToOrg isolates tenant queries and casts valid ObjectId', () => {
  const orgA = new mongoose.Types.ObjectId().toString();
  const scoped = scopeToOrg({ organizationId: orgA }, { status: 'active' });

  assert.equal(scoped.status, 'active');
  assert.ok(scoped.organizationId instanceof mongoose.Types.ObjectId);
  assert.equal(scoped.organizationId.toString(), orgA);
});

test('scopeToOrg preserves $or search filters when legacy user has no organizationId', () => {
  const scoped = scopeToOrg({ organizationId: null }, {
    $or: [{ name: /acme/i }, { email: /acme/i }],
  });

  assert.ok(Array.isArray(scoped.$and), 'Expected $and array when merging $or');
  assert.equal(scoped.$and.length, 2);
});

test('sanitizeTenantBody strips client-supplied organizationId', () => {
  const clean = sanitizeTenantBody({
    name: 'Acme',
    organizationId: 'spoofed-org-id',
    status: 'active',
  });

  assert.equal(clean.name, 'Acme');
  assert.equal(clean.status, 'active');
  assert.equal('organizationId' in clean, false);
});

test('All backend route files load without syntax or module errors', () => {
  const routesDir = path.join(__dirname, '..', 'routes');
  const routeFiles = fs.readdirSync(routesDir).filter((f) => f.endsWith('.js'));

  for (const file of routeFiles) {
    const router = require(path.join(routesDir, file));
    assert.ok(router, `Failed to load route ${file}`);
  }
});

test('RBAC authorizePermissions enforces module and action permissions', () => {
  const createRes = () => {
    const res = { statusCode: 200, body: null };
    res.status = (code) => { res.statusCode = code; return res; };
    res.json = (data) => { res.body = data; return res; };
    return res;
  };

  let nextCalled = false;
  const viewerReq = { user: { id: 'u1', role: 'Viewer', effectivePermissions: ROLE_PERMISSIONS.Viewer } };
  const res1 = createRes();
  authorizePermissions('leads.read')(viewerReq, res1, () => { nextCalled = true; });
  assert.equal(nextCalled, true);

  nextCalled = false;
  const res2 = createRes();
  authorizePermissions('leads.delete')(viewerReq, res2, () => { nextCalled = true; });
  assert.equal(nextCalled, false);
  assert.equal(res2.statusCode, 403);
});

test('Platform Super Admin is strictly separated from Tenant Admin', () => {
  const createRes = () => {
    const res = { statusCode: 200, body: null };
    res.status = (code) => { res.statusCode = code; return res; };
    res.json = (data) => { res.body = data; return res; };
    return res;
  };

  let nextCalled = false;
  const tenantAdminReq = { user: { id: 'a1', role: 'admin' } };
  const res1 = createRes();
  authorizePlatformAdmin(tenantAdminReq, res1, () => { nextCalled = true; });
  assert.equal(nextCalled, false);
  assert.equal(res1.statusCode, 403);

  nextCalled = false;
  const superAdminReq = { user: { id: 'sa1', role: 'super_admin' } };
  const res2 = createRes();
  authorizePlatformAdmin(superAdminReq, res2, () => { nextCalled = true; });
  assert.equal(nextCalled, true);
});

test('scopeRecordAccess restricts own-scoped roles to their own or unassigned records', () => {
  const orgId = new mongoose.Types.ObjectId().toString();
  const salesReq = {
    organizationId: orgId,
    user: { id: 'sales-1', role: 'Sales', recordScope: 'own' },
  };
  const scoped = scopeRecordAccess(salesReq, {}, 'assignedTo');
  assert.equal(scoped.organizationId.toString(), orgId);
  assert.ok(Array.isArray(scoped.$or));
});

test('Webhook HMAC-SHA256 signature verification rejects tampered payloads', () => {
  const crypto = require('node:crypto');
  const { verifyWebhookSignature } = require('../routes/webhooks');
  const secret = 'whsec_test_secret';
  const payload = JSON.stringify({ event: 'deal.won', value: 1000 });
  const validSig = crypto.createHmac('sha256', secret).update(payload).digest('hex');

  assert.equal(verifyWebhookSignature(payload, validSig, secret), true);
  assert.equal(verifyWebhookSignature(payload, 'invalid_sig', secret), false);
});

test('Per-tenant API rate limiter enforces limitPerMinute', () => {
  const { checkTenantRateLimit } = require('../middleware/apiKeyAuth');
  const tenantKey = `tenant-test-${Date.now()}`;
  const r1 = checkTenantRateLimit(tenantKey, 2);
  const r2 = checkTenantRateLimit(tenantKey, 2);
  const r3 = checkTenantRateLimit(tenantKey, 2);

  assert.equal(r1.allowed, true);
  assert.equal(r2.allowed, true);
  assert.equal(r3.allowed, false);
});

test('Payment webhook HMAC-SHA256 verification rejects tampered or missing signatures', () => {
  const crypto = require('node:crypto');
  const { verifyPaymentWebhookSignature } = require('../routes/payments');
  const secret = 'rzp_webhook_secret';
  const rawBuf = Buffer.from(JSON.stringify({ gatewayOrderId: 'ORD-1', status: 'captured' }));
  const validSig = crypto.createHmac('sha256', secret).update(rawBuf).digest('hex');

  assert.equal(verifyPaymentWebhookSignature(rawBuf, validSig, secret), true);
  assert.equal(verifyPaymentWebhookSignature(rawBuf, 'wrong_sig', secret), false);
  assert.equal(verifyPaymentWebhookSignature(rawBuf, validSig, ''), false);
});

test('MFA TOTP and hashed recovery code verification work and consume recovery codes', async () => {
  const { generateSecret, generateSync } = require('otplib');
  const { verifyUserMfaCode, hashRecoveryCode } = require('../routes/enterprise');

  const secret = generateSecret();
  const validTotp = generateSync({ secret });
  let saved = false;
  const fakeUser = {
    mfa: { enabled: true, secret, recoveryCodes: [hashRecoveryCode('REC-ABCD-1234')] },
    save: async () => { saved = true; },
  };

  assert.equal(await verifyUserMfaCode(fakeUser, validTotp), true);
  assert.equal(await verifyUserMfaCode(fakeUser, '000000'), false);
  assert.equal(await verifyUserMfaCode(fakeUser, 'REC-ABCD-1234'), true);
  assert.equal(saved, true);
  assert.equal(fakeUser.mfa.recoveryCodes.length, 0);
});

test('Zod validateBody middleware rejects invalid payloads and strips unknown fields', () => {
  const { z, validateBody } = require('../middleware/validate');
  const schema = z.object({ email: z.string().email(), name: z.string().min(2) });
  const mw = validateBody(schema);

  const createRes = () => {
    const res = { statusCode: 200, body: null };
    res.status = (code) => { res.statusCode = code; return res; };
    res.json = (data) => { res.body = data; return res; };
    return res;
  };

  let nextCalled = false;
  const badReq = { body: { email: 'not-an-email', name: 'A' } };
  const badRes = createRes();
  mw(badReq, badRes, () => { nextCalled = true; });
  assert.equal(nextCalled, false);
  assert.equal(badRes.statusCode, 400);

  nextCalled = false;
  const goodReq = { body: { email: 'a@b.com', name: 'Alice', organizationId: 'spoofed' } };
  const goodRes = createRes();
  mw(goodReq, goodRes, () => { nextCalled = true; });
  assert.equal(nextCalled, true);
  assert.equal('organizationId' in goodReq.body, false);
});
