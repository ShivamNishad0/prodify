const express = require('express');
const path = require('path');
const Document = require('../models/Document');
const auth = require('../middleware/auth');
const { scopeToOrg } = require('../utils/crmAutomation');
const {
  createUploader,
  saveUploadedFile,
  cleanupLocalTempFile,
  deleteUploadedFile,
} = require('../config/upload');

const router = express.Router();

// --- 1. MULTER / CLOUDINARY CONFIGURATION ---
const upload = createUploader({
  subfolder: 'documents',
  maxSizeMB: 5,
  allowedTypes: /pdf|jpeg|jpg|png|doc|docx|webp/,
  errorMessage: 'Only PDF, images, and Word documents are allowed!',
});

// --- 2. ROUTES ---

/**
 * @route   POST /api/documents/upload
 * @desc    Upload a new document
 * @access  Private
 */
router.post('/upload', [auth, upload.single('file')], async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ msg: 'Please upload a file' });
    }

    const { relatedTo, relatedId, name } = req.body;

    if (!relatedTo || !relatedId) {
      // Cleanup the uploaded temp file if metadata is missing
      cleanupLocalTempFile(req.file);
      return res.status(400).json({ msg: 'relatedTo and relatedId are required' });
    }

    const fileUrl = await saveUploadedFile(req.file, 'documents', 'auto');

    const newDocument = new Document({
      organizationId: req.organizationId || null,
      name: name || req.file.originalname,
      fileUrl,
      fileType: path.extname(req.file.originalname).substring(1),
      relatedTo,
      relatedId,
      uploadedBy: req.user.id,
      size: req.file.size
    });

    const document = await newDocument.save();
    res.json(document);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

/**
 * @route   GET /api/documents/:relatedId
 * @desc    Get all documents for a specific entity
 * @access  Private
 */
router.get('/:relatedId', auth, async (req, res) => {
  try {
    const documents = await Document.find(scopeToOrg(req, { relatedId: req.params.relatedId }))
      .populate('uploadedBy', 'name email')
      .sort({ createdAt: -1 });
    res.json(documents);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

/**
 * @route   DELETE /api/documents/:id
 * @desc    Delete a document
 * @access  Private
 */
router.delete('/:id', auth, async (req, res) => {
  try {
    const document = await Document.findOne(scopeToOrg(req, { _id: req.params.id }));

    if (!document) {
      return res.status(404).json({ msg: 'Document not found' });
    }

    // Delete file from Cloudinary or disk
    await deleteUploadedFile(document.fileUrl);

    await Document.findOneAndDelete(scopeToOrg(req, { _id: req.params.id }));

    res.json({ msg: 'Document removed' });
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

module.exports = router;
