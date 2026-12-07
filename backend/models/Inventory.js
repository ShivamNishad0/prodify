const mongoose = require('mongoose');

const inventorySchema = new mongoose.Schema({
  organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', index: true, default: null },
  product: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Product',
    required: true,
  },
  variantSku: { type: String, default: '', trim: true },
  warehouse: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Warehouse',
    default: null,
  },
  quantity: {
    type: Number,
    required: true,
    default: 0,
    min: 0,
  },
  reservedQuantity: {
    type: Number,
    default: 0,
    min: 0,
  },
  location: { type: String, default: '' },
  reorderPoint: { type: Number, default: 10, min: 0 },
  reorderQuantity: { type: Number, default: 50, min: 1 },
  supplier: { type: String, default: '' },
  supplierRef: { type: mongoose.Schema.Types.ObjectId, ref: 'Supplier', default: null },
  sku: { type: String, default: '' },
  history: [{
    type: {
      type: String,
      enum: ['in', 'out', 'adjustment', 'transfer_in', 'transfer_out', 'reserve', 'release', 'return'],
    },
    quantity: Number,
    reason: String,
    referenceId: { type: String, default: '' },
    performedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    date: { type: Date, default: Date.now },
  }],
}, { timestamps: true });

inventorySchema.index({ organizationId: 1, product: 1, warehouse: 1, variantSku: 1 });

module.exports = mongoose.model('Inventory', inventorySchema);
