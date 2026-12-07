const mongoose = require('mongoose');

const supplierSchema = new mongoose.Schema({
  organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', index: true, default: null },
  name: { type: String, required: true, trim: true },
  contactPerson: { type: String, default: '' },
  email: { type: String, default: '', lowercase: true, trim: true },
  phone: { type: String, default: '' },
  address: { type: String, default: '' },
  paymentTerms: { type: String, default: 'Net 30' },
  leadTimeDays: { type: Number, default: 7, min: 0 },
  status: { type: String, enum: ['active', 'inactive'], default: 'active' },
  notes: { type: String, default: '' },
}, { timestamps: true });

supplierSchema.index({ organizationId: 1, name: 1 });

module.exports = mongoose.model('Supplier', supplierSchema);
