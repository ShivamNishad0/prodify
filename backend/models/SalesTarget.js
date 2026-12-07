const mongoose = require('mongoose');

const salesTargetSchema = new mongoose.Schema({
  organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', index: true, default: null },
  name: { type: String, required: true, trim: true },
  period: { type: String, enum: ['monthly', 'quarterly', 'yearly'], default: 'monthly' },
  targetType: { type: String, enum: ['individual', 'team'], default: 'individual' },
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  teamId: { type: mongoose.Schema.Types.ObjectId, default: null },
  targetAmount: { type: Number, required: true, min: 0 },
  commissionRate: { type: Number, min: 0, max: 100, default: 5 },
  startDate: { type: Date, required: true },
  endDate: { type: Date, required: true },
}, { timestamps: true });

module.exports = mongoose.model('SalesTarget', salesTargetSchema);
