const mongoose = require('mongoose');

const invoiceSchema = new mongoose.Schema({
  organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', index: true, default: null },
  invoiceNumber: { type: String, unique: true },
  customer: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer', required: true },
  order: { type: mongoose.Schema.Types.ObjectId, ref: 'Order' },
  items: [{
    description: String,
    qty: Number,
    unitPrice: Number,
    total: Number
  }],
  subtotal: { type: Number, default: 0 },
  taxType: { type: String, enum: ['cgst_sgst', 'igst', 'none'], default: 'none' },
  taxRate: { type: Number, default: 0 },
  cgst: { type: Number, default: 0 },
  sgst: { type: Number, default: 0 },
  igst: { type: Number, default: 0 },
  taxAmount: { type: Number, default: 0 },
  discount: { type: Number, default: 0 },
  totalAmount: { type: Number, default: 0 },
  paidAmount: { type: Number, default: 0 },
  balanceDue: { type: Number, default: 0 },
  status: { 
    type: String, 
    enum: ['draft','sent','partially_paid','paid','overdue','cancelled'],
    default: 'draft'
  },
  dueDate: { type: Date },
  paidAt: { type: Date },
  sentAt: { type: Date },
  notes: { type: String },
  isDeleted: { type: Boolean, default: false },
  deletedAt: { type: Date, default: null }
}, { timestamps: true });

invoiceSchema.pre('save', async function(next) {
  if (this.isNew) {
    const Invoice = mongoose.model('Invoice');
    const today = new Date();
    const prefix = `INV-${today.getFullYear()}-`;
    const count = await Invoice.countDocuments({ invoiceNumber: new RegExp('^' + prefix) });
    this.invoiceNumber = prefix + String(count + 1).padStart(4, '0');
  }
  next();
});

module.exports = mongoose.model('Invoice', invoiceSchema);
