const mongoose = require('mongoose');

const consentPreferenceSchema = new mongoose.Schema({
  organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', index: true, default: null },
  email: { type: String, default: '', lowercase: true, trim: true },
  phone: { type: String, default: '', trim: true },
  channels: {
    email: { type: Boolean, default: true },
    whatsapp: { type: Boolean, default: true },
    sms: { type: Boolean, default: true },
    call: { type: Boolean, default: true },
  },
  bounced: { type: Boolean, default: false },
  bounceReason: { type: String, default: '' },
  bounceCount: { type: Number, default: 0 },
  optOutReason: { type: String, default: '' },
  unsubscribedAt: { type: Date, default: null },
  source: { type: String, default: 'manual' },
}, { timestamps: true });

consentPreferenceSchema.index({ organizationId: 1, email: 1 });
consentPreferenceSchema.index({ organizationId: 1, phone: 1 });

module.exports = mongoose.model('ConsentPreference', consentPreferenceSchema);
