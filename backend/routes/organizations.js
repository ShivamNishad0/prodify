const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const nodemailer = require('nodemailer');
const Organization = require('../models/Organization');
const User = require('../models/User');
const AuditLog = require('../models/AuditLog');
const Invite = require('../models/Invite');
const Role = require('../models/Role');
const Document = require('../models/Document');
const SubscriptionInvoice = require('../models/SubscriptionInvoice');
const Department = require('../models/Department');
const Branch = require('../models/Branch');
const auth = require('../middleware/auth');
const { authorizeRoles, authorizePlatformAdmin, ROLE_PERMISSIONS } = require('../middleware/roleAuth');
const { z, validateBody } = require('../middleware/validate');
const { PLAN_CATALOG, getPlanConfig } = require('../utils/plans');
const { validateGSTIN } = require('../utils/gst');
const { scopeToOrg, sanitizeTenantBody, recordAudit, notifyUser } = require('../utils/crmAutomation');

const registerOrgSchema = z.object({
  organizationName: z.string().min(2, 'organizationName is required'),
  name: z.string().min(2, 'name is required'),
  email: z.string().email('Valid email is required'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
  phone: z.string().optional(),
  gstin: z.string().optional(),
});

const router = express.Router();

/**
 * @route   POST /api/organizations/register
 * @desc    Self-serve SaaS onboarding: creates a new Organization and its initial Admin user
 * @access  Public
 */
router.post('/register', validateBody(registerOrgSchema), async (req, res) => {
  try {
    const { organizationName, name, email, password, phone, gstin } = req.body;
    if (!organizationName || !name || !email || !password) {
      return res.status(400).json({ msg: 'organizationName, name, email, and password are required' });
    }

    const existingUser = await User.findOne({ email });
    if (existingUser) {
      return res.status(400).json({ msg: 'A user with this email already exists' });
    }

    const baseSlug = organizationName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '') || 'org';
    const slug = `${baseSlug}-${Math.floor(1000 + Math.random() * 9000)}`;

    const organization = await Organization.create({
      name: organizationName,
      slug,
      phone: phone || '',
      gstin: gstin || '',
    });

    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(password, salt);

    const user = await User.create({
      name,
      email,
      password: hashedPassword,
      role: 'Organization Owner',
      organizationId: organization._id,
      company: organizationName,
    });

    organization.owner = user._id;
    await organization.save();

    await recordAudit({
      organizationId: organization._id,
      userId: user._id,
      action: 'CREATE',
      entity: 'Organization',
      entityId: organization._id,
      details: `Organization "${organization.name}" registered`,
      req,
    });

    const payload = {
      user: {
        id: user.id,
        role: user.role,
        organizationId: organization._id,
        permissions: [],
      },
    };

    const token = jwt.sign(payload, process.env.JWT_SECRET, {
      expiresIn: process.env.JWT_EXPIRE || '7d',
    });

    res.status(201).json({
      token,
      organization,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        organizationId: organization._id,
      },
    });
  } catch (err) {
    console.error('Organization register error:', err.message);
    res.status(500).send('Server error');
  }
});

/**
 * @route   GET /api/organizations/current
 * @desc    Get current user's organization details
 * @access  Private
 */
router.get('/current', auth, async (req, res) => {
  try {
    if (!req.organizationId) {
      return res.status(404).json({ msg: 'User is not linked to an organization' });
    }
    const organization = await Organization.findById(req.organizationId).populate('owner', 'name email');
    if (!organization) {
      return res.status(404).json({ msg: 'Organization not found' });
    }
    res.json(organization);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

/**
 * @route   PUT /api/organizations/current
 * @desc    Update current organization profile & settings
 * @access  Private (Admin / CEO)
 */
router.put('/current', [auth, authorizeRoles('admin', 'CEO')], async (req, res) => {
  try {
    if (!req.organizationId) {
      return res.status(404).json({ msg: 'User is not linked to an organization' });
    }
    const allowedFields = ['name', 'logo', 'gstin', 'pan', 'phone', 'website', 'address', 'settings'];
    const updateData = {};
    for (const key of allowedFields) {
      if (req.body[key] !== undefined) updateData[key] = req.body[key];
    }

    const organization = await Organization.findByIdAndUpdate(
      req.organizationId,
      { $set: updateData },
      { returnDocument: 'after' }
    );
    if (!organization) {
      return res.status(404).json({ msg: 'Organization not found' });
    }

    await recordAudit({
      organizationId: req.organizationId,
      userId: req.user.id,
      action: 'UPDATE',
      entity: 'Organization',
      entityId: organization._id,
      details: 'Updated organization profile/settings',
      changes: updateData,
      req,
    });

    res.json(organization);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

/**
 * @route   GET /api/organizations/audit-logs
 * @desc    Get paginated audit logs for the current organization
 * @access  Private (Admin / CEO / Manager)
 */
router.get('/audit-logs', [auth, authorizeRoles('admin', 'CEO', 'Manager')], async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 25));
    const query = req.organizationId
      ? { organizationId: req.organizationId }
      : { $or: [{ organizationId: null }, { organizationId: { $exists: false } }] };

    if (req.query.entity) query.entity = req.query.entity;
    if (req.query.action) query.action = req.query.action;

    const [logs, total] = await Promise.all([
      AuditLog.find(query)
        .populate('user', 'name email role')
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit),
      AuditLog.countDocuments(query),
    ]);

    res.json({
      data: logs,
      pagination: { total, page, limit, pages: Math.ceil(total / limit) },
    });
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

/**
 * @route   GET /api/organizations/invites
 * @desc    List team invitations for current organization
 * @access  Private (Admin / CEO / Manager)
 */
router.get('/invites', [auth, authorizeRoles('admin', 'CEO', 'Manager')], async (req, res) => {
  try {
    if (!req.organizationId) {
      return res.json([]);
    }
    const invites = await Invite.find({ organizationId: req.organizationId })
      .populate('invitedBy', 'name email')
      .sort({ createdAt: -1 });
    res.json(invites);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

/**
 * @route   POST /api/organizations/invites
 * @desc    Invite a team member via email
 * @access  Private (Admin / CEO / Manager)
 */
router.post('/invites', [auth, authorizeRoles('admin', 'CEO', 'Manager')], async (req, res) => {
  try {
    if (!req.organizationId) {
      return res.status(400).json({ msg: 'You must belong to an organization to invite members' });
    }
    const { email, role } = req.body;
    if (!email) {
      return res.status(400).json({ msg: 'Email is required' });
    }

    const existingUser = await User.findOne({ email: email.toLowerCase().trim() });
    if (existingUser) {
      return res.status(400).json({ msg: 'A user with this email already exists' });
    }

    // Enforce plan user seat limit
    const org = await Organization.findById(req.organizationId);
    const maxUsers = org?.limits?.maxUsers || getPlanConfig(org?.subscription?.plan || 'free').maxUsers;
    const [activeUsers, pendingInvites] = await Promise.all([
      User.countDocuments({ organizationId: req.organizationId, isActive: true }),
      Invite.countDocuments({ organizationId: req.organizationId, status: 'pending' }),
    ]);
    if (activeUsers + pendingInvites >= maxUsers) {
      return res.status(403).json({
        msg: `User seat limit reached (${activeUsers + pendingInvites}/${maxUsers}). Upgrade your subscription plan to invite more users.`,
      });
    }

    const token = crypto.randomBytes(24).toString('hex');
    const invite = await Invite.create({
      organizationId: req.organizationId,
      email: email.toLowerCase().trim(),
      role: role || 'Sales',
      token,
      invitedBy: req.user.id,
    });

    const inviteUrl = `${process.env.FRONTEND_URL || 'http://localhost:3000'}/signup?invite=${token}`;

    if (process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS) {
      try {
        const transporter = nodemailer.createTransport({
          host: process.env.SMTP_HOST,
          port: Number(process.env.SMTP_PORT) || 587,
          secure: Number(process.env.SMTP_PORT) === 465,
          auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
        });
        await transporter.sendMail({
          from: process.env.SMTP_USER,
          to: invite.email,
          subject: 'You are invited to join Prodify CRM',
          html: `<p>You have been invited as <b>${invite.role}</b>. Click <a href="${inviteUrl}">here</a> to accept your invitation.</p>`,
        });
      } catch (mailErr) {
        console.warn('Invite email failed:', mailErr.message);
      }
    }

    await recordAudit({
      organizationId: req.organizationId,
      userId: req.user.id,
      action: 'CREATE',
      entity: 'Invite',
      entityId: invite._id,
      details: `Invited ${invite.email} as ${invite.role}`,
      req,
    });

    res.status(201).json({ invite, inviteUrl });
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

/**
 * @route   POST /api/organizations/invites/accept
 * @desc    Accept an organization invite and create user account
 * @access  Public
 */
router.post('/invites/accept', async (req, res) => {
  try {
    const { token, name, password } = req.body;
    if (!token || !name || !password) {
      return res.status(400).json({ msg: 'token, name, and password are required' });
    }

    const invite = await Invite.findOne({ token, status: 'pending' });
    if (!invite || invite.expiresAt < new Date()) {
      return res.status(400).json({ msg: 'Invalid or expired invitation token' });
    }

    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(password, salt);

    const user = await User.create({
      name,
      email: invite.email,
      password: hashedPassword,
      role: invite.role,
      organizationId: invite.organizationId,
    });

    invite.status = 'accepted';
    await invite.save();

    await recordAudit({
      organizationId: invite.organizationId,
      userId: user._id,
      action: 'CREATE',
      entity: 'User',
      entityId: user._id,
      details: `Accepted invite for ${user.email} (${user.role})`,
      req,
    });

    const authToken = jwt.sign(
      { user: { id: user.id, role: user.role, organizationId: invite.organizationId, permissions: [] } },
      process.env.JWT_SECRET,
      { expiresIn: process.env.JWT_EXPIRE || '7d' }
    );

    res.status(201).json({
      token: authToken,
      user: { id: user.id, name: user.name, email: user.email, role: user.role, organizationId: invite.organizationId },
    });
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

/**
 * @route   GET /api/organizations/platform/tenants
 * @desc    Platform Super Admin: list all organizations across the platform
 * @access  Private (Super Admin only)
 */
router.get('/platform/tenants', [auth, authorizePlatformAdmin], async (req, res) => {
  try {
    const orgs = await Organization.find().populate('owner', 'name email').sort({ createdAt: -1 });
    res.json(orgs);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

/**
 * @route   GET /api/organizations/roles
 * @desc    List default system roles & custom organization roles
 * @access  Private (Admin / Organization Owner / CEO / Manager)
 */
router.get('/roles', [auth, authorizeRoles('Organization Owner', 'admin', 'CEO', 'Manager')], async (req, res) => {
  try {
    const customRoles = req.organizationId
      ? await Role.find({ organizationId: req.organizationId }).sort({ createdAt: -1 })
      : [];
    res.json({ systemRoles: ROLE_PERMISSIONS, customRoles });
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

/**
 * @route   POST /api/organizations/roles
 * @desc    Create a custom role for the current organization
 * @access  Private (Organization Owner / Admin)
 */
router.post('/roles', [auth, authorizeRoles('Organization Owner', 'admin')], async (req, res) => {
  try {
    const { name, description, permissions, recordScope } = req.body;
    if (!name) return res.status(400).json({ msg: 'Role name is required' });

    const role = await Role.create({
      organizationId: req.organizationId || null,
      name,
      description: description || '',
      permissions: Array.isArray(permissions) ? permissions : [],
      recordScope: recordScope || 'all',
    });

    await recordAudit({ action: 'CREATE', entity: 'Role', entityId: role._id, details: `Created custom role "${name}"`, req });
    res.status(201).json(role);
  } catch (err) {
    console.error(err.message);
    if (err.code === 11000) return res.status(400).json({ msg: 'Role with this name already exists' });
    res.status(500).send('Server error');
  }
});

/**
 * @route   DELETE /api/organizations/roles/:id
 * @desc    Delete a custom role
 * @access  Private (Organization Owner / Admin)
 */
router.delete('/roles/:id', [auth, authorizeRoles('Organization Owner', 'admin')], async (req, res) => {
  try {
    const role = await Role.findOneAndDelete({ _id: req.params.id, organizationId: req.organizationId || null });
    if (!role) return res.status(404).json({ msg: 'Custom role not found' });
    res.json({ msg: 'Custom role deleted' });
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

/**
 * @route   PUT /api/organizations/members/:userId/permissions
 * @desc    Update a team member's role, customRoleId, or permissions
 * @access  Private (Organization Owner / Admin)
 */
router.put('/members/:userId/permissions', [auth, authorizeRoles('Organization Owner', 'admin')], async (req, res) => {
  try {
    const { role, customRoleId, permissions, teamId, isActive } = req.body;
    const query = req.organizationId
      ? { _id: req.params.userId, organizationId: req.organizationId }
      : { _id: req.params.userId };

    const updateData = {};
    if (role && role !== 'super_admin') updateData.role = role;
    if (customRoleId !== undefined) updateData.customRoleId = customRoleId || null;
    if (Array.isArray(permissions)) updateData.permissions = permissions;
    if (teamId !== undefined) updateData.teamId = teamId || null;
    if (typeof isActive === 'boolean') updateData.isActive = isActive;

    const member = await User.findOneAndUpdate(query, { $set: updateData }, { returnDocument: 'after' }).select('-password');
    if (!member) return res.status(404).json({ msg: 'Member not found in your organization' });

    await recordAudit({ action: 'UPDATE', entity: 'User', entityId: member._id, details: `Updated permissions/role for ${member.email}`, changes: updateData, req });
    res.json(member);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// ==========================================
// SaaS Subscription Plans, Billing & Verification
// ==========================================
router.get('/plans', (req, res) => {
  res.json(Object.values(PLAN_CATALOG));
});

router.post('/current/verify', [auth, authorizeRoles('Organization Owner', 'admin')], async (req, res) => {
  try {
    if (!req.organizationId) return res.status(400).json({ msg: 'No organization linked' });
    const org = await Organization.findById(req.organizationId);
    if (!org) return res.status(404).json({ msg: 'Organization not found' });

    const gstinToCheck = req.body.gstin || org.gstin || '';
    const gstCheck = validateGSTIN(gstinToCheck);
    if (gstinToCheck && !gstCheck.valid) {
      return res.status(400).json({ msg: 'Invalid GSTIN format' });
    }

    if (gstinToCheck) org.gstin = gstCheck.normalized;
    org.verification = {
      status: 'verified',
      verifiedAt: new Date(),
      gstinVerified: Boolean(gstinToCheck && gstCheck.valid),
    };
    await org.save();

    await recordAudit({ action: 'UPDATE', entity: 'Organization', entityId: org._id, details: 'Organization verified', req });
    res.json(org);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

router.get('/current/subscription', auth, async (req, res) => {
  try {
    if (!req.organizationId) return res.status(404).json({ msg: 'No organization linked' });
    const org = await Organization.findById(req.organizationId);
    if (!org) return res.status(404).json({ msg: 'Organization not found' });

    const planCfg = getPlanConfig(org.subscription?.plan || 'free');
    const [usedSeats, docs, invoices] = await Promise.all([
      User.countDocuments({ organizationId: org._id, isActive: true }),
      Document.find({ organizationId: org._id }).select('size').lean(),
      SubscriptionInvoice.find({ organizationId: org._id }).sort({ createdAt: -1 }).limit(20),
    ]);
    const usedStorageMB = Number((docs.reduce((s, d) => s + (d.size || 0), 0) / (1024 * 1024)).toFixed(2));

    res.json({
      organization: org,
      planConfig: planCfg,
      usage: {
        users: usedSeats,
        maxUsers: org.limits?.maxUsers || planCfg.maxUsers,
        storageMB: usedStorageMB,
        maxStorageMB: org.limits?.maxStorageMB || planCfg.maxStorageMB,
      },
      invoices,
    });
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

router.post('/current/subscribe', [auth, authorizeRoles('Organization Owner', 'admin')], async (req, res) => {
  try {
    if (!req.organizationId) return res.status(400).json({ msg: 'No organization linked' });
    const org = await Organization.findById(req.organizationId);
    if (!org) return res.status(404).json({ msg: 'Organization not found' });

    const { plan, billingCycle = 'monthly', paymentMethod = 'card', gateway = 'razorpay', simulateFailure = false } = req.body;
    const planCfg = PLAN_CATALOG[plan];
    if (!planCfg) return res.status(400).json({ msg: 'Invalid subscription plan' });

    const baseAmount = billingCycle === 'yearly' ? planCfg.yearlyPrice : planCfg.monthlyPrice;
    const taxAmount = Number(((baseAmount * 18) / 100).toFixed(2));
    const totalAmount = Number((baseAmount + taxAmount).toFixed(2));
    const now = new Date();
    const periodEnd = new Date(now);
    periodEnd.setDate(periodEnd.getDate() + (billingCycle === 'yearly' ? 365 : 30));

    if (simulateFailure && baseAmount > 0) {
      org.subscription.status = 'grace_period';
      org.subscription.gracePeriodEndsAt = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
      org.subscription.failedPaymentCount = (org.subscription.failedPaymentCount || 0) + 1;
      await org.save();

      const failedInv = await SubscriptionInvoice.create({
        organizationId: org._id,
        plan,
        billingCycle,
        amount: baseAmount,
        taxAmount,
        totalAmount,
        status: 'failed',
        gateway,
        paymentMethod,
        failureReason: 'Payment gateway declined transaction (7-day grace period active)',
        periodStart: now,
        periodEnd,
      });

      await notifyUser({
        organizationId: org._id,
        userId: org.owner || req.user.id,
        type: 'warning',
        message: `Subscription payment failed. A 7-day grace period is active until ${org.subscription.gracePeriodEndsAt.toLocaleDateString()}.`,
      });

      return res.status(402).json({ msg: 'Payment failed; grace period activated', organization: org, invoice: failedInv });
    }

    org.subscription.plan = plan;
    org.subscription.status = 'active';
    org.subscription.billingCycle = billingCycle;
    org.subscription.currentPeriodStart = now;
    org.subscription.currentPeriodEnd = periodEnd;
    org.subscription.gracePeriodEndsAt = null;
    org.subscription.paymentMethod = paymentMethod;
    org.subscription.lastPaymentAt = now;
    org.subscription.failedPaymentCount = 0;
    org.subscription.autoRenew = true;
    org.limits.maxUsers = planCfg.maxUsers;
    org.limits.maxStorageMB = planCfg.maxStorageMB;
    await org.save();

    const invoice = await SubscriptionInvoice.create({
      organizationId: org._id,
      plan,
      billingCycle,
      amount: baseAmount,
      taxAmount,
      totalAmount,
      status: 'paid',
      gateway,
      paymentMethod,
      paymentRef: `PAY-${Date.now()}`,
      periodStart: now,
      periodEnd,
      paidAt: now,
    });

    await recordAudit({ action: 'UPDATE', entity: 'Organization', entityId: org._id, details: `Subscribed to ${plan} (${billingCycle})`, req });
    res.json({ organization: org, invoice });
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

router.post('/current/cancel-subscription', [auth, authorizeRoles('Organization Owner', 'admin')], async (req, res) => {
  try {
    if (!req.organizationId) return res.status(400).json({ msg: 'No organization linked' });
    const org = await Organization.findById(req.organizationId);
    if (!org) return res.status(404).json({ msg: 'Organization not found' });

    org.subscription.status = 'cancelled';
    org.subscription.cancelledAt = new Date();
    org.subscription.cancelReason = req.body.reason || 'Cancelled by organization admin';
    org.subscription.autoRenew = false;
    await org.save();

    res.json(org);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

// ==========================================
// Platform Super Admin Tenant Console
// ==========================================
router.get('/admin/tenants', [auth, authorizePlatformAdmin], async (req, res) => {
  try {
    const orgs = await Organization.find({}).populate('owner', 'name email').sort({ createdAt: -1 }).lean();
    const userCounts = await User.aggregate([
      { $group: { _id: '$organizationId', count: { $sum: 1 } } },
    ]);
    const countMap = new Map(userCounts.map((u) => [String(u._id), u.count]));

    let mrr = 0;
    let activeCount = 0;
    let suspendedCount = 0;

    const tenants = orgs.map((o) => {
      const cfg = getPlanConfig(o.subscription?.plan || 'free');
      if (o.isActive && !o.suspension?.isSuspended) {
        activeCount += 1;
        if (o.subscription?.status === 'active') {
          mrr += o.subscription.billingCycle === 'yearly' ? Math.round(cfg.yearlyPrice / 12) : cfg.monthlyPrice;
        }
      } else {
        suspendedCount += 1;
      }
      return {
        ...o,
        userCount: countMap.get(String(o._id)) || 0,
      };
    });

    res.json({
      summary: {
        totalTenants: tenants.length,
        activeCount,
        suspendedCount,
        mrr,
      },
      tenants,
    });
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

router.post('/admin/tenants/:orgId/suspend', [auth, authorizePlatformAdmin], async (req, res) => {
  try {
    const org = await Organization.findByIdAndUpdate(
      req.params.orgId,
      {
        $set: {
          isActive: false,
          'subscription.status': 'suspended',
          suspension: {
            isSuspended: true,
            reason: req.body.reason || 'Suspended by Platform Super Admin',
            suspendedAt: new Date(),
            suspendedBy: req.user.id,
          },
        },
      },
      { returnDocument: 'after' }
    );
    if (!org) return res.status(404).json({ msg: 'Tenant organization not found' });
    res.json(org);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

router.post('/admin/tenants/:orgId/reactivate', [auth, authorizePlatformAdmin], async (req, res) => {
  try {
    const org = await Organization.findByIdAndUpdate(
      req.params.orgId,
      {
        $set: {
          isActive: true,
          'subscription.status': 'active',
          'suspension.isSuspended': false,
          'suspension.reason': '',
        },
      },
      { returnDocument: 'after' }
    );
    if (!org) return res.status(404).json({ msg: 'Tenant organization not found' });
    res.json(org);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

// ==========================================
// Departments, Branches & Multi-Org Switcher
// ==========================================
router.get('/departments', auth, async (req, res) => {
  try {
    const depts = await Department.find(scopeToOrg(req, {})).populate('manager', 'name email').sort({ name: 1 });
    res.json(depts);
  } catch (err) {
    res.status(500).json({ msg: 'Server error' });
  }
});

router.post('/departments', [auth, authorizeRoles('Organization Owner', 'admin', 'CEO')], async (req, res) => {
  try {
    if (!req.organizationId) return res.status(400).json({ msg: 'Organization required' });
    const clean = sanitizeTenantBody(req.body);
    if (!clean.name) return res.status(400).json({ msg: 'Department name is required' });
    const dept = await Department.create({ ...clean, organizationId: req.organizationId });
    res.status(201).json(dept);
  } catch (err) {
    if (err.code === 11000) return res.status(400).json({ msg: 'Department already exists' });
    res.status(500).json({ msg: 'Server error' });
  }
});

router.delete('/departments/:id', [auth, authorizeRoles('Organization Owner', 'admin')], async (req, res) => {
  try {
    const deleted = await Department.findOneAndDelete(scopeToOrg(req, { _id: req.params.id }));
    if (!deleted) return res.status(404).json({ msg: 'Department not found' });
    res.json({ msg: 'Department deleted' });
  } catch (err) {
    res.status(500).json({ msg: 'Server error' });
  }
});

router.get('/branches', auth, async (req, res) => {
  try {
    const branches = await Branch.find(scopeToOrg(req, {})).populate('manager', 'name email').sort({ isDefault: -1, name: 1 });
    res.json(branches);
  } catch (err) {
    res.status(500).json({ msg: 'Server error' });
  }
});

router.post('/branches', [auth, authorizeRoles('Organization Owner', 'admin', 'CEO')], async (req, res) => {
  try {
    if (!req.organizationId) return res.status(400).json({ msg: 'Organization required' });
    const clean = sanitizeTenantBody(req.body);
    if (!clean.name || !clean.code) return res.status(400).json({ msg: 'Branch name and code are required' });
    const branch = await Branch.create({ ...clean, organizationId: req.organizationId });
    res.status(201).json(branch);
  } catch (err) {
    if (err.code === 11000) return res.status(400).json({ msg: 'Branch code already exists' });
    res.status(500).json({ msg: 'Server error' });
  }
});

router.delete('/branches/:id', [auth, authorizeRoles('Organization Owner', 'admin')], async (req, res) => {
  try {
    const deleted = await Branch.findOneAndDelete(scopeToOrg(req, { _id: req.params.id }));
    if (!deleted) return res.status(404).json({ msg: 'Branch not found' });
    res.json({ msg: 'Branch deleted' });
  } catch (err) {
    res.status(500).json({ msg: 'Server error' });
  }
});

router.post('/switch', auth, async (req, res) => {
  try {
    const { organizationId } = req.body;
    if (!organizationId) return res.status(400).json({ msg: 'organizationId is required' });

    const user = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ msg: 'User not found' });

    const membership = (user.memberships || []).find((m) => String(m.organizationId) === String(organizationId));
    const isCurrent = String(user.organizationId || '') === String(organizationId);
    if (!membership && !isCurrent) {
      return res.status(403).json({ msg: 'You do not belong to the requested organization' });
    }

    user.organizationId = organizationId;
    if (membership?.role) user.role = membership.role;
    if (membership?.departmentId !== undefined) user.departmentId = membership.departmentId;
    if (membership?.branchId !== undefined) user.branchId = membership.branchId;
    await user.save();

    const token = jwt.sign(
      { user: { id: user.id, role: user.role, organizationId: user.organizationId } },
      process.env.JWT_SECRET,
      { expiresIn: process.env.JWT_EXPIRE || '1h' }
    );
    res.json({ token, organizationId: user.organizationId, role: user.role });
  } catch (err) {
    res.status(500).json({ msg: 'Server error' });
  }
});

module.exports = router;
