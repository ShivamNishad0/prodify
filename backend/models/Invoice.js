const mongoose = require('mongoose');

const invoiceSchema = new mongoose.Schema({
  organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', index: true, default: null },
  invoiceNumber: { type: String, unique: true },
  documentType: {
    type: String,
    enum: ['invoice', 'credit_note', 'debit_note'],
    default: 'invoice',
  },
  parentInvoice: { type: mongoose.Schema.Types.ObjectId, ref: 'Invoice', default: null },
  customer: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer', required: true },
  order: { type: mongoose.Schema.Types.ObjectId, ref: 'Order', default: null },
  items: [{
    description: String,
    hsnSac: { type: String, default: '' },
    qty: Number,
    unitPrice: Number,
    taxRate: { type: Number, default: 18 },
    taxAmount: { type: Number, default: 0 },
    total: Number,
  }],
  subtotal: { type: Number, default: 0 },
  taxType: { type: String, enum: ['cgst_sgst', 'igst', 'none'], default: 'cgst_sgst' },
  taxInclusive: { type: Boolean, default: false },
  placeOfSupply: { type: String, default: '' },
  customerGstin: { type: String, default: '' },
  taxRate: { type: Number, default: 0 },
  cgst: { type: Number, default: 0 },
  sgst: { type: Number, default: 0 },
  igst: { type: Number, default: 0 },
  taxAmount: { type: Number, default: 0 },
  discount: { type: Number, default: 0 },
  shipping: { type: Number, default: 0 },
  totalAmount: { type: Number, default: 0 },
  paidAmount: { type: Number, default: 0 },
  balanceDue: { type: Number, default: 0 },
  status: {
    type: String,
    enum: ['draft', 'sent', 'partially_paid', 'paid', 'overdue', 'cancelled'],
    default: 'draft',
  },
  dueDate: { type: Date },
  paidAt: { type: Date },
  sentAt: { type: Date },
  lastReminderAt: { type: Date, default: null },
  reminderCount: { type: Number, default: 0 },
  recurring: {
    enabled: { type: Boolean, default: false },
    frequency: { type: String, enum: ['weekly', 'monthly', 'quarterly', 'yearly'], default: 'monthly' },
    nextRunDate: { type: Date, default: null },
  },
  eInvoice: {
    irn: { type: String, default: '' },
    ackNo: { type: String, default: '' },
    ackDate: { type: Date, default: null },
    qrCodeData: { type: String, default: '' },
    status: { type: String, enum: ['none', 'generated', 'cancelled'], default: 'none' },
  },
  eWayBill: {
    ewayBillNo: { type: String, default: '' },
    transporterName: { type: String, default: '' },
    vehicleNumber: { type: String, default: '' },
    distanceKm: { type: Number, default: 0 },
    validUpto: { type: Date, default: null },
    status: { type: String, enum: ['none', 'generated', 'cancelled'], default: 'none' },
  },
  cancellationHistory: [{
    cancelledBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    reason: { type: String, default: '' },
    cancelledAt: { type: Date, default: Date.now },
  }],
  notes: { type: String },
  isDeleted: { type: Boolean, default: false },
  deletedAt: { type: Date, default: null },
}, { timestamps: true });

invoiceSchema.pre('save', async function (next) {
  if (this.isNew && !this.invoiceNumber) {
    const Invoice = mongoose.model('Invoice');
    const today = new Date();
    const code = this.documentType === 'credit_note' ? 'CN' : this.documentType === 'debit_note' ? 'DN' : 'INV';
    const prefix = `${code}-${today.getFullYear()}-`;
    const count = await Invoice.countDocuments({ invoiceNumber: new RegExp('^' + prefix) });
    this.invoiceNumber = prefix + String(count + 1).padStart(4, '0');
  }
  next();
});

module.exports = mongoose.model('Invoice', invoiceSchema);
