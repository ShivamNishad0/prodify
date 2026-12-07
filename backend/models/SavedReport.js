const mongoose = require('mongoose');

const savedReportSchema = new mongoose.Schema({
  organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', index: true, default: null },
  name: { type: String, required: true, trim: true },
  entity: {
    type: String,
    enum: ['leads', 'deals', 'customers', 'orders', 'invoices', 'payments', 'tickets', 'inventory', 'campaigns'],
    required: true,
  },
  filters: {
    startDate: { type: Date, default: null },
    endDate: { type: Date, default: null },
    status: { type: String, default: '' },
    groupBy: { type: String, default: '' },
  },
  columns: [{ type: String }],
  schedule: {
    enabled: { type: Boolean, default: false },
    frequency: { type: String, enum: ['daily', 'weekly', 'monthly'], default: 'weekly' },
    recipients: [{ type: String }],
    nextRunAt: { type: Date, default: null },
    lastSentAt: { type: Date, default: null },
  },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
}, { timestamps: true });

module.exports = mongoose.model('SavedReport', savedReportSchema);
