const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const nodemailer = require('nodemailer');
const crypto = require('crypto');
const User = require('../models/User');
const Session = require('../models/Session');
const { recordAudit } = require('../utils/crmAutomation');
const { z, validateBody } = require('../middleware/validate');

const loginSchema = z.object({
  email: z.string().email('Valid email is required'),
  password: z.string().min(1, 'Password is required'),
});

function hashToken(rawToken) {
  return crypto.createHash('sha256').update(String(rawToken)).digest('hex');
}

async function issueSessionTokens(user, req) {
  const refreshToken = crypto.randomBytes(32).toString('hex');
  const session = await Session.create({
    organizationId: user.organizationId || null,
    user: user._id,
    refreshTokenHash: hashToken(refreshToken),
    userAgent: req.headers['user-agent'] || '',
    ip: req.ip || req.headers['x-forwarded-for'] || '',
    expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
  });

  const payload = {
    user: {
      id: user.id,
      role: user.role,
      organizationId: user.organizationId || null,
      permissions: user.permissions || [],
      sessionId: session._id,
    },
  };

  const token = jwt.sign(payload, process.env.JWT_SECRET, {
    expiresIn: process.env.JWT_ACCESS_EXPIRE || '15m',
  });

  return { token, refreshToken, sessionId: session._id };
}
const {
  createUploader,
  saveUploadedFile,
  deleteUploadedFile,
} = require('../config/upload');

const auth = require('../middleware/auth');

const router = express.Router();

// @route   GET /api/auth/users
// @desc    Get all users for assignment (Authenticated only)
router.get('/users', auth, async (req, res) => {
  try {
    const users = await User.find().select('name email role');
    res.json(users);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Configure upload for avatar uploads (Cloudinary or local disk fallback)
const avatarUpload = createUploader({
  subfolder: 'avatars',
  maxSizeMB: 2,
  allowedTypes: /jpeg|jpg|png|gif|webp/,
  errorMessage: 'Only image files are allowed!',
});


// Configure nodemailer transporter
const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST,
  port: process.env.SMTP_PORT,
  secure: false, // true for 465, false for other ports
  auth: {
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
  },
});

// Function to send password reset email
const sendPasswordResetEmail = async (email, resetToken) => {
  const resetUrl = `${process.env.FRONTEND_URL}/reset-password/${resetToken}`;
  const user = await User.findOne({ email });
  const name = user.name;

  const mailOptions = {
    from: process.env.SMTP_USER,
    to: email,
    subject: 'Password Reset Request - prodify CRM',
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
        <div style="background-color: #3cb2a8; color: white; padding: 20px; text-align: center; border-radius: 10px 10px 0 0;">
          <h1>Password Reset Request</h1>
        </div>
        <div style="background-color: #f9f9f9; padding: 20px; border-radius: 0 0 10px 10px;">
          <p>Hello, ${name}</p>
          <p>You have requested to reset your password for your prodify CRM account.</p>
          <p>Click the button below to reset your password:</p>
          <div style="text-align: center; margin: 30px 0;">
            <a href="${resetUrl}" style="background-color: #3cb2a8; color: white; padding: 15px 30px; text-decoration: none; border-radius: 8px; font-weight: bold; display: inline-block;">
              Reset Password
            </a>
          </div>
          <p>This link will expire in 10 minutes for security reasons.</p>
          <p>If you didn't request this password reset, please ignore this email.</p>
          <p>Best regards,<br>The prodify CRM Team</p>
        </div>
      </div>
    `,
  };

  try {
    await transporter.sendMail(mailOptions);
    console.log('Password reset email sent successfully');
  } catch (error) {
    console.error('Error sending password reset email:', error);
    throw error;
  }
};

// Register user - RESTRICTED TO ADMIN ONLY
router.post('/register', async (req, res) => {
  return res.status(403).json({
    msg: 'Public registration is disabled. Please contact an administrator to create your account.'
  });
});

// Login user - Supports both local and Keycloak-linked accounts
router.post('/login', validateBody(loginSchema), async (req, res) => {
  try {
    const { email, password } = req.body;

    // Check if user exists
    let user = await User.findOne({ email });
    if (!user) {
      return res.status(400).json({ msg: 'Invalid credentials' });
    }

    // Check if user is Keycloak-linked (cannot login with password)
    if (user.authProvider === 'keycloak') {
      return res.status(400).json({
        msg: 'This account uses Keycloak for authentication. Please login with Keycloak.',
        requiresKeycloak: true,
        authProvider: 'keycloak'
      });
    }

    // Check if user has a password (legacy accounts might not)
    if (!user.password) {
      return res.status(400).json({
        msg: 'This account does not have a password set. Please login with Keycloak or contact admin.',
        requiresKeycloak: true
      });
    }

    if (user.isActive === false) {
      return res.status(403).json({ msg: 'Account is deactivated. Contact your organization admin.' });
    }

    if (user.lockUntil && user.lockUntil > new Date()) {
      const retryMinutes = Math.ceil((user.lockUntil.getTime() - Date.now()) / 60000);
      return res.status(423).json({
        msg: `Account temporarily locked due to multiple failed login attempts. Try again in ${retryMinutes} minute(s).`,
      });
    }

    // Check password
    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      const attempts = (user.failedLoginAttempts || 0) + 1;
      user.failedLoginAttempts = attempts;
      if (attempts >= 5) {
        user.lockUntil = new Date(Date.now() + 15 * 60 * 1000);
      }
      await user.save();
      return res.status(400).json({ msg: 'Invalid credentials' });
    }

    if (user.failedLoginAttempts > 0 || user.lockUntil) {
      user.failedLoginAttempts = 0;
      user.lockUntil = null;
    }

    // Enforce MFA if enabled on account
    if (user.mfa?.enabled) {
      const mfaToken = jwt.sign(
        { user: { id: user.id, scope: 'mfa_pending' } },
        process.env.JWT_SECRET,
        { expiresIn: '5m' }
      );
      return res.json({ mfaRequired: true, mfaToken });
    }

    user.lastLoginAt = new Date();
    await user.save();

    await recordAudit({
      organizationId: user.organizationId,
      userId: user.id,
      action: 'LOGIN',
      entity: 'User',
      entityId: user.id,
      details: `User logged in (${user.email})`,
      req,
    });

    // Issue short-lived access token + rotating refresh token
    const { token, refreshToken } = await issueSessionTokens(user, req);

    res.json({
      token,
      refreshToken,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        organizationId: user.organizationId || null,
        isEmailVerified: Boolean(user.isEmailVerified),
        authProvider: user.authProvider || 'local'
      }
    });
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');

  }
});

// Verify MFA TOTP / recovery code and complete login
router.post('/mfa/verify-login', async (req, res) => {
  try {
    const { mfaToken, code } = req.body;
    if (!mfaToken || !code) {
      return res.status(400).json({ msg: 'mfaToken and code are required' });
    }

    const decoded = jwt.verify(mfaToken, process.env.JWT_SECRET);
    if (!decoded?.user?.id || decoded.user.scope !== 'mfa_pending') {
      return res.status(401).json({ msg: 'Invalid or expired MFA token' });
    }

    const user = await User.findById(decoded.user.id);
    if (!user || user.isActive === false || !user.mfa?.enabled) {
      return res.status(401).json({ msg: 'Account unavailable or MFA not enabled' });
    }

    const { verifyUserMfaCode } = require('./enterprise');
    const valid = await verifyUserMfaCode(user, code);
    if (!valid) {
      return res.status(401).json({ msg: 'Invalid MFA code' });
    }

    user.lastLoginAt = new Date();
    await user.save();

    await recordAudit({
      organizationId: user.organizationId,
      userId: user.id,
      action: 'LOGIN',
      entity: 'User',
      entityId: user.id,
      details: `User completed MFA login (${user.email})`,
      req,
    });

    const { token, refreshToken } = await issueSessionTokens(user, req);
    res.json({
      token,
      refreshToken,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        organizationId: user.organizationId || null,
        isEmailVerified: Boolean(user.isEmailVerified),
        authProvider: user.authProvider || 'local',
      },
    });
  } catch (err) {
    console.error('MFA verify-login error:', err.message);
    res.status(401).json({ msg: 'Invalid or expired MFA session' });
  }
});

// Forgot password - send reset email
router.post('/forgot-password', async (req, res) => {
  try {
    const { email } = req.body;

    // Check if user exists
    const user = await User.findOne({ email });
    if (!user) {
      // Don't reveal whether email exists or not for security
      return res.status(200).json({
        msg: 'If an account with that email exists, we have sent a password reset link.'
      });
    }

    // Check if user is Keycloak-linked (cannot reset password)
    if (user.authProvider === 'keycloak') {
      return res.status(400).json({
        msg: 'This account uses Keycloak for authentication. Please reset your password through Keycloak.',
        requiresKeycloak: true
      });
    }

    // Generate reset token
    const resetToken = crypto.randomBytes(32).toString('hex');
    const resetTokenExpiry = new Date(Date.now() + 600000); // 10 minutes from now

    // Save reset token and expiry to user
    user.resetToken = resetToken;
    user.resetTokenExpiry = resetTokenExpiry;
    await user.save();

    // Send reset email
    await sendPasswordResetEmail(email, resetToken);

    res.status(200).json({
      msg: 'If an account with that email exists, we have sent a password reset link.'
    });

  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Reset password - validate token and update password
router.post('/reset-password/:token', async (req, res) => {
  try {
    const { token } = req.params;
    const { password } = req.body;

    // Find user with valid reset token
    const user = await User.findOne({
      resetToken: token,
      resetTokenExpiry: { $gt: Date.now() }
    });

    if (!user) {
      return res.status(400).json({ msg: 'Invalid or expired reset token' });
    }

    // Check if user is Keycloak-linked (cannot reset password)
    if (user.authProvider === 'keycloak') {
      return res.status(400).json({
        msg: 'This account uses Keycloak for authentication. Please reset your password through Keycloak.',
        requiresKeycloak: true
      });
    }

    // Hash new password
    const salt = await bcrypt.genSalt(10);
    user.password = await bcrypt.hash(password, salt);

    // Clear reset token and expiry
    user.resetToken = null;
    user.resetTokenExpiry = null;

    await user.save();

    // Revoke all active sessions on password reset
    await Session.updateMany({ user: user._id, isRevoked: false }, { $set: { isRevoked: true } });

    res.status(200).json({ msg: 'Password reset successful' });

  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Verify token
router.get('/verify', async (req, res) => {
  try {
    // Get token from header
    const token = req.header('Authorization')?.replace('Bearer ', '');

    if (!token) {
      return res.status(401).json({ msg: 'No token, authorization denied' });
    }

    // Verify token
    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    // Get user from token
    const user = await User.findById(decoded.user.id).select('-password');
    if (!user) {
      return res.status(401).json({ msg: 'Token is not valid' });
    }

    res.json({
      user,
      authProvider: user.authProvider || 'local'
    });
  } catch (err) {
    console.error(err.message);
    res.status(401).json({ msg: 'Token is not valid' });
  }
});

// Get current user profile
router.get('/me', async (req, res) => {
  try {
    const token = req.header('Authorization')?.replace('Bearer ', '');

    if (!token) {
      return res.status(401).json({ msg: 'No token, authorization denied' });
    }

    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    const user = await User.findById(decoded.user.id).select('-password');

    if (!user) {
      return res.status(404).json({ msg: 'User not found' });
    }

    res.json(user);
  } catch (err) {
    console.error(err.message);
    res.status(401).json({ msg: 'Token is not valid' });
  }
});

// Update user profile
router.put('/profile', async (req, res) => {
  try {
    const token = req.header('Authorization')?.replace('Bearer ', '');

    if (!token) {
      return res.status(401).json({ msg: 'No token, authorization denied' });
    }

    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    const {
      name,
      phone,
      address,
      city,
      country,
      bio,
      dateOfBirth,
      gender,
      company,
      website,
      socialMedia
    } = req.body;

    const updateData = {
      name,
      phone,
      address,
      city,
      country,
      bio,
      dateOfBirth,
      gender,
      company,
      website,
      socialMedia
    };

    // Remove undefined fields
    Object.keys(updateData).forEach(key =>
      updateData[key] === undefined && delete updateData[key]
    );

    const user = await User.findByIdAndUpdate(
      decoded.user.id,
      updateData,
      { returnDocument: 'after', runValidators: true }
    ).select('-password');

    res.json(user);
  } catch (err) {
    console.error(err.message);
    if (err.name === 'ValidationError') {
      return res.status(400).json({ msg: err.message });
    }
    res.status(500).send('Server error');
  }
});

// Update user avatar
router.put('/avatar', avatarUpload.single('avatar'), async (req, res) => {
  try {
    const token = req.header('Authorization')?.replace('Bearer ', '');

    if (!token) {
      return res.status(401).json({ msg: 'No token, authorization denied' });
    }

    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    if (!req.file) {
      return res.status(400).json({ msg: 'Please upload an image' });
    }

    // Delete old avatar if exists
    const oldUser = await User.findById(decoded.user.id);
    if (oldUser && oldUser.avatar) {
      await deleteUploadedFile(oldUser.avatar);
    }

    const avatarUrl = await saveUploadedFile(req.file, 'avatars', 'image');

    const user = await User.findByIdAndUpdate(
      decoded.user.id,
      { avatar: avatarUrl },
      { returnDocument: 'after' }
    ).select('-password');

    res.json(user);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Change password
router.put('/password', async (req, res) => {
  try {
    const token = req.header('Authorization')?.replace('Bearer ', '');

    if (!token) {
      return res.status(401).json({ msg: 'No token, authorization denied' });
    }

    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    const { currentPassword, newPassword } = req.body;

    // Get user with password
    const user = await User.findById(decoded.user.id);

    // Check if user is Keycloak-linked (cannot change password here)
    if (user.authProvider === 'keycloak') {
      return res.status(400).json({
        msg: 'This account uses Keycloak for authentication. Please change your password through Keycloak.',
        requiresKeycloak: true
      });
    }

    // Check current password
    const isMatch = await bcrypt.compare(currentPassword, user.password);
    if (!isMatch) {
      return res.status(400).json({ msg: 'Current password is incorrect' });
    }

    // Hash new password
    const salt = await bcrypt.genSalt(10);
    user.password = await bcrypt.hash(newPassword, salt);

    await user.save();

    // Revoke all active sessions on password change
    await Session.updateMany({ user: user._id, isRevoked: false }, { $set: { isRevoked: true } });

    res.json({ msg: 'Password updated successfully' });
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Refresh access token using rotating refresh token
router.post('/refresh', async (req, res) => {
  try {
    const { refreshToken } = req.body;
    if (!refreshToken) {
      return res.status(400).json({ msg: 'Refresh token is required' });
    }

    const session = await Session.findOne({
      refreshTokenHash: hashToken(refreshToken),
      isRevoked: false,
      expiresAt: { $gt: new Date() },
    });

    if (!session) {
      return res.status(401).json({ msg: 'Invalid or expired refresh token' });
    }

    const user = await User.findById(session.user);
    if (!user || user.isActive === false) {
      return res.status(401).json({ msg: 'Account is deactivated' });
    }

    // Rotate refresh token
    const newRefreshToken = crypto.randomBytes(32).toString('hex');
    session.refreshTokenHash = hashToken(newRefreshToken);
    session.lastUsedAt = new Date();
    await session.save();

    const accessToken = jwt.sign(
      {
        user: {
          id: user.id,
          role: user.role,
          organizationId: user.organizationId || null,
          permissions: user.permissions || [],
          sessionId: session._id,
        },
      },
      process.env.JWT_SECRET,
      { expiresIn: process.env.JWT_ACCESS_EXPIRE || '15m' }
    );

    res.json({ token: accessToken, refreshToken: newRefreshToken });
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Logout & revoke current session
router.post('/logout', auth, async (req, res) => {
  try {
    if (req.user.sessionId) {
      await Session.findByIdAndUpdate(req.user.sessionId, { $set: { isRevoked: true } });
    } else if (req.body?.refreshToken) {
      await Session.findOneAndUpdate(
        { refreshTokenHash: hashToken(req.body.refreshToken), user: req.user.id },
        { $set: { isRevoked: true } }
      );
    }
    res.json({ msg: 'Logged out successfully' });
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// List active sessions/devices for current user
router.get('/sessions', auth, async (req, res) => {
  try {
    const sessions = await Session.find({
      user: req.user.id,
      isRevoked: false,
      expiresAt: { $gt: new Date() },
    })
      .select('userAgent ip lastUsedAt createdAt expiresAt')
      .sort({ lastUsedAt: -1 });
    res.json(sessions);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Revoke a specific session/device
router.delete('/sessions/:id', auth, async (req, res) => {
  try {
    const session = await Session.findOneAndUpdate(
      { _id: req.params.id, user: req.user.id },
      { $set: { isRevoked: true } },
      { returnDocument: 'after' }
    );
    if (!session) return res.status(404).json({ msg: 'Session not found' });
    res.json({ msg: 'Session revoked' });
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Send / resend email verification link
router.post('/resend-verification', auth, async (req, res) => {
  try {
    const user = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ msg: 'User not found' });
    if (user.isEmailVerified) return res.status(400).json({ msg: 'Email is already verified' });

    const rawToken = crypto.randomBytes(24).toString('hex');
    user.emailVerificationToken = hashToken(rawToken);
    user.emailVerificationExpiry = new Date(Date.now() + 24 * 60 * 60 * 1000);
    await user.save();

    const verifyUrl = `${process.env.FRONTEND_URL || 'http://localhost:3000'}/verify-email?token=${rawToken}`;
    if (process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS) {
      await transporter.sendMail({
        from: process.env.SMTP_USER,
        to: user.email,
        subject: 'Verify your Prodify CRM email',
        html: `<p>Click <a href="${verifyUrl}">here</a> to verify your email address.</p>`,
      });
    }

    res.json({ msg: 'Verification email sent' });
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Verify email token
router.get('/verify-email/:token', async (req, res) => {
  try {
    const user = await User.findOne({
      emailVerificationToken: hashToken(req.params.token),
      emailVerificationExpiry: { $gt: new Date() },
    });
    if (!user) {
      return res.status(400).json({ msg: 'Invalid or expired verification token' });
    }

    user.isEmailVerified = true;
    user.emailVerificationToken = null;
    user.emailVerificationExpiry = null;
    await user.save();

    res.json({ msg: 'Email verified successfully' });
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

module.exports = router;

