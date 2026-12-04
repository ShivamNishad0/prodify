const mongoose = require('mongoose');

const inviteSchema = new mongoose.Schema({
  organizationId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Organization',
    required: true,
    index: true,
  },
  email: { type: String, required: true, lowercase: true, trim: true },
  role: {
    type: String,
    enum: ['CEO', 'Sales', 'Manager', 'Support', 'Accountant', 'Marketing', 'Viewer', 'admin'],
    default: 'Sales',
  },
  token: { type: String, required: true, unique: true },
  invitedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  status: {
    type: String,
    enum: ['pending', 'accepted', 'expired'],
    default: 'pending',
  },
  expiresAt: {
    type: Date,
    default: () => new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
  },
}, { timestamps: true });

module.exports = mongoose.model('Invite', inviteSchema);
