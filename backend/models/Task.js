const mongoose = require('mongoose');

const taskSchema = new mongoose.Schema({
  organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', index: true, default: null },
  title: { type: String, required: true },
  description: { type: String, default: '' },
  type: {
    type: String,
    enum: ['call', 'email', 'meeting', 'follow_up', 'demo', 'other'],
    default: 'follow_up',
  },
  status: {
    type: String,
    enum: ['pending', 'in_progress', 'completed', 'cancelled'],
    default: 'pending',
  },
  priority: {
    type: String,
    enum: ['low', 'medium', 'high', 'urgent'],
    default: 'medium',
  },
  dueDate: { type: Date },
  dueTime: { type: String, default: '' },
  reminderAt: { type: Date, default: null },
  assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  teamId: { type: mongoose.Schema.Types.ObjectId, default: null },
  relatedTo: {
    model: { type: String, enum: ['Customer', 'Contact', 'Account', 'Lead', 'Deal', 'Ticket'] },
    id: { type: mongoose.Schema.Types.ObjectId },
  },
  recurrence: {
    enabled: { type: Boolean, default: false },
    frequency: { type: String, enum: ['daily', 'weekly', 'monthly'], default: 'weekly' },
    interval: { type: Number, default: 1, min: 1 },
    endDate: { type: Date, default: null },
  },
  dependencies: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Task' }],
  meetingLink: { type: String, default: '' },
  callDurationSeconds: { type: Number, default: 0 },
  comments: [{
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    text: { type: String, required: true },
    createdAt: { type: Date, default: Date.now },
  }],
  attachments: [{
    name: String,
    url: String,
  }],
  escalatedAt: { type: Date, default: null },
  completedAt: { type: Date },
}, { timestamps: true });

module.exports = mongoose.model('Task', taskSchema);
