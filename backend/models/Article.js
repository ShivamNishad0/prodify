const mongoose = require('mongoose');

const articleVersionSchema = new mongoose.Schema({
  version: { type: Number, required: true },
  title: { type: String, required: true },
  content: { type: String, required: true },
  category: { type: String, default: 'General' },
  tags: [{ type: String }],
  changeNote: { type: String, default: '' },
  editedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  editedAt: { type: Date, default: Date.now },
}, { _id: false });

const articleSchema = new mongoose.Schema({
  organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', index: true, default: null },
  title: { type: String, required: true, trim: true },
  slug: { type: String, required: true, trim: true },
  category: { type: String, default: 'General', trim: true },
  tags: [{ type: String, trim: true, lowercase: true }],
  content: { type: String, required: true },
  visibility: { type: String, enum: ['public', 'internal'], default: 'public' },
  isPublished: { type: Boolean, default: true },
  views: { type: Number, default: 0 },
  helpfulCount: { type: Number, default: 0 },
  notHelpfulCount: { type: Number, default: 0 },
  feedback: [{
    helpful: { type: Boolean, required: true },
    comment: { type: String, default: '' },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    createdAt: { type: Date, default: Date.now },
  }],
  version: { type: Number, default: 1 },
  versions: [articleVersionSchema],
  relatedArticles: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Article' }],
  author: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  lastEditedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
}, { timestamps: true });

articleSchema.index({ organizationId: 1, visibility: 1, isPublished: 1 });
articleSchema.index({ organizationId: 1, category: 1, tags: 1 });

module.exports = mongoose.model('Article', articleSchema);
