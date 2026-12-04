const mongoose = require('mongoose');

const articleSchema = new mongoose.Schema({
  organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', index: true, default: null },
  title: { type: String, required: true, trim: true },
  slug: { type: String, required: true, trim: true },
  category: { type: String, default: 'General' },
  content: { type: String, required: true },
  isPublished: { type: Boolean, default: true },
  views: { type: Number, default: 0 },
  author: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
}, { timestamps: true });

module.exports = mongoose.model('Article', articleSchema);
