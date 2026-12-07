const mongoose = require('mongoose');

const quotationItemSchema = new mongoose.Schema({
  product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', default: null },
  description: { type: String, required: true },
  hsnSac: { type: String, default: '' },
  qty: { type: Number, required: true, min: 1 },
  unitPrice: { type: Number, required: true, min: 0 },
  taxRate: { type: Number, default: 18 },
  taxAmount: { type: Number, default: 0 },
  total: { type: Number, required: true },
});

const quotationSchema = new mongoose.Schema({
  organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', index: true, default: null },
  quotationNumber: { type: String, unique: true },
  customer: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer', required: true },
  account: { type: mongoose.Schema.Types.ObjectId, ref: 'Account', default: null },
  deal: { type: mongoose.Schema.Types.ObjectId, ref: 'Deal', default: null },
  items: [quotationItemSchema],
  subtotal: { type: Number, default: 0 },
  taxType: { type: String, enum: ['cgst_sgst', 'igst', 'none'], default: 'cgst_sgst' },
  taxInclusive: { type: Boolean, default: false },
  placeOfSupply: { type: String, default: '' },
  customerGstin: { type: String, default: '' },
  cgst: { type: Number, default: 0 },
  sgst: { type: Number, default: 0 },
  igst: { type: Number, default: 0 },
  taxAmount: { type: Number, default: 0 },
  discount: { type: Number, default: 0 },
  shipping: { type: Number, default: 0 },
  totalAmount: { type: Number, default: 0 },
  status: {
    type: String,
    enum: ['draft', 'pending_approval', 'approved', 'sent', 'viewed', 'accepted', 'rejected', 'expired'],
    default: 'draft',
  },
  approval: {
    status: { type: String, enum: ['not_required', 'pending', 'approved', 'rejected'], default: 'not_required' },
    approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    approvedAt: { type: Date, default: null },
    note: { type: String, default: '' },
  },
  validUntil: { type: Date },
  sentAt: { type: Date, default: null },
  respondedAt: { type: Date, default: null },
  rejectionReason: { type: String, default: '' },
  revisionNumber: { type: Number, default: 1 },
  revisions: [{
    revisionNumber: Number,
    items: [quotationItemSchema],
    subtotal: Number,
    taxAmount: Number,
    totalAmount: Number,
    editedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    note: { type: String, default: '' },
    editedAt: { type: Date, default: Date.now },
  }],
  terms: { type: String, default: '' },
  notes: { type: String, default: '' },
  convertedOrder: { type: mongoose.Schema.Types.ObjectId, ref: 'Order', default: null },
  convertedInvoice: { type: mongoose.Schema.Types.ObjectId, ref: 'Invoice', default: null },
  isDeleted: { type: Boolean, default: false },
  deletedAt: { type: Date, default: null },
}, { timestamps: true });

quotationSchema.pre('save', async function () {
  if (this.isNew && !this.quotationNumber) {
    const Quotation = mongoose.model('Quotation');
    const year = new Date().getFullYear();
    const prefix = `QT-${year}-`;
    const count = await Quotation.countDocuments({ quotationNumber: new RegExp('^' + prefix) });
    this.quotationNumber = prefix + String(count + 1).padStart(4, '0');
  }
});

module.exports = mongoose.model('Quotation', quotationSchema);
