const express = require('express');
const auth = require('../middleware/auth');
const adminAuth = require('../middleware/adminAuth');
const Product = require('../models/Product');
const { scopeToOrg } = require('../utils/crmAutomation');
const {
  createUploader,
  saveUploadedFile,
  deleteUploadedFile,
} = require('../config/upload');

const router = express.Router();

// Configure upload for product photos (Cloudinary or local disk fallback)
const upload = createUploader({
  subfolder: 'products',
  maxSizeMB: 5,
  allowedTypes: /jpeg|jpg|png|gif|webp/,
  errorMessage: 'Only image files are allowed!',
});

// Get all products
router.get('/', auth, async (req, res) => {
  try {
    const {
      page = 1,
      limit = 20,
      category,
      status,
      search,
      sortBy = 'createdAt',
      sortOrder = 'desc'
    } = req.query;

    const query = {};

    if (category) query.category = category;
    if (status) query.status = status;
    if (search) {
      query.$or = [
        { title: { $regex: search, $options: 'i' } },
        { description: { $regex: search, $options: 'i' } },
        { sku: { $regex: search, $options: 'i' } },
        { brand: { $regex: search, $options: 'i' } }
      ];
    }

    const sortOptions = {};
    sortOptions[sortBy] = sortOrder === 'asc' ? 1 : -1;

    const scopedQuery = scopeToOrg(req, query);
    const products = await Product.find(scopedQuery)
      .sort(sortOptions)
      .limit(parseInt(limit))
      .skip((parseInt(page) - 1) * parseInt(limit))
      .populate('createdBy', 'name email');

    const total = await Product.countDocuments(scopedQuery);

    res.json({
      products,
      currentPage: parseInt(page),
      totalPages: Math.ceil(total / parseInt(limit)),
      totalProducts: total
    });
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Get product by ID
router.get('/:id', auth, async (req, res) => {
  try {
    const product = await Product.findOne(scopeToOrg(req, { _id: req.params.id }))
      .populate('createdBy', 'name email');

    if (!product) {
      return res.status(404).json({ msg: 'Product not found' });
    }

    // Increment view count
    product.viewCount += 1;
    await product.save();

    res.json(product);
  } catch (err) {
    console.error(err.message);
    if (err.kind === 'ObjectId') {
      return res.status(404).json({ msg: 'Product not found' });
    }
    res.status(500).send('Server error');
  }
});

// Create product
router.post('/', adminAuth, upload.single('photo'), async (req, res) => {
  try {
    const {
      title,
      description,
      price,
      discountPrice,
      quantity,
      category,
      subcategory,
      sku,
      barcode,
      brand,
      color,
      size,
      material,
      weightValue,
      weightUnit,
      length,
      width,
      height,
      dimensionUnit,
      status,
      tags,
      vendorName,
      vendorEmail,
      vendorPhone,
      specifications
    } = req.body;

    // Check for duplicate SKU
    if (sku) {
      const existingProduct = await Product.findOne(scopeToOrg(req, { sku }));
      if (existingProduct) {
        return res.status(400).json({ msg: 'Product with this SKU already exists' });
      }
    }

    const product = new Product({
      organizationId: req.organizationId || null,
      title,
      description,
      price: parseFloat(price),
      discountPrice: discountPrice ? parseFloat(discountPrice) : 0,
      quantity: parseInt(quantity),
      category,
      subcategory: subcategory || '',
      sku: sku || '',
      barcode: barcode || '',
      brand: brand || '',
      color: color || '',
      size: size || '',
      material: material || '',
      weight: {
        value: weightValue ? parseFloat(weightValue) : 0,
        unit: weightUnit || 'kg'
      },
      dimensions: {
        length: length ? parseFloat(length) : 0,
        width: width ? parseFloat(width) : 0,
        height: height ? parseFloat(height) : 0,
        unit: dimensionUnit || 'cm'
      },
      status: status || 'active',
      tags: tags ? (Array.isArray(tags) ? tags : tags.split(',').map(t => t.trim())) : [],
      vendor: {
        name: vendorName || '',
        email: vendorEmail || '',
        phone: vendorPhone || ''
      },
      specifications: specifications ? JSON.parse(specifications) : [],
      createdBy: req.user.id
    });

    // Add photo if uploaded
    if (req.file) {
      product.photo = await saveUploadedFile(req.file, 'products', 'image');
    }

    await product.save();
    res.status(201).json(product);
  } catch (err) {
    console.error(err.message);
    if (err.name === 'ValidationError') {
      return res.status(400).json({ msg: err.message });
    }
    res.status(500).send('Server error');
  }
});

// Update product
router.put('/:id', adminAuth, upload.single('photo'), async (req, res) => {
  try {
    const {
      title,
      description,
      price,
      discountPrice,
      quantity,
      category,
      subcategory,
      sku,
      barcode,
      brand,
      color,
      size,
      material,
      weightValue,
      weightUnit,
      length,
      width,
      height,
      dimensionUnit,
      status,
      tags,
      vendorName,
      vendorEmail,
      vendorPhone,
      specifications,
      existingPhoto
    } = req.body;

    // Check for duplicate SKU (excluding current product)
    if (sku) {
      const existingProduct = await Product.findOne(scopeToOrg(req, { sku, _id: { $ne: req.params.id } }));
      if (existingProduct) {
        return res.status(400).json({ msg: 'Product with this SKU already exists' });
      }
    }

    const updateData = {
      title,
      description,
      price: parseFloat(price),
      discountPrice: discountPrice ? parseFloat(discountPrice) : 0,
      quantity: parseInt(quantity),
      category,
      subcategory: subcategory || '',
      sku: sku || '',
      barcode: barcode || '',
      brand: brand || '',
      color: color || '',
      size: size || '',
      material: material || '',
      weight: {
        value: weightValue ? parseFloat(weightValue) : 0,
        unit: weightUnit || 'kg'
      },
      dimensions: {
        length: length ? parseFloat(length) : 0,
        width: width ? parseFloat(width) : 0,
        height: height ? parseFloat(height) : 0,
        unit: dimensionUnit || 'cm'
      },
      status: status || 'active',
      tags: tags ? (Array.isArray(tags) ? tags : tags.split(',').map(t => t.trim())) : [],
      vendor: {
        name: vendorName || '',
        email: vendorEmail || '',
        phone: vendorPhone || ''
      },
      specifications: specifications ? JSON.parse(specifications) : [],
      updatedAt: Date.now()
    };

    // Handle photo update
    if (req.file) {
      updateData.photo = await saveUploadedFile(req.file, 'products', 'image');
    } else if (existingPhoto !== undefined) {
      updateData.photo = existingPhoto;
    }

    const product = await Product.findOneAndUpdate(
      scopeToOrg(req, { _id: req.params.id }),
      updateData,
      { new: true, runValidators: true }
    );

    if (!product) {
      return res.status(404).json({ msg: 'Product not found' });
    }

    res.json(product);
  } catch (err) {
    console.error(err.message);
    if (err.name === 'ValidationError') {
      return res.status(400).json({ msg: err.message });
    }
    res.status(500).send('Server error');
  }
});

// Delete product
router.delete('/:id', adminAuth, async (req, res) => {
  try {
    const product = await Product.findOne(scopeToOrg(req, { _id: req.params.id }));

    if (!product) {
      return res.status(404).json({ msg: 'Product not found' });
    }

    // Delete associated photo file from Cloudinary or disk
    if (product.photo) {
      await deleteUploadedFile(product.photo);
    }

    await Product.findOneAndDelete(scopeToOrg(req, { _id: req.params.id }));
    res.json({ msg: 'Product deleted successfully' });
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Get product categories
router.get('/meta/categories', auth, async (req, res) => {
  try {
    const categories = await Product.distinct('category');
    res.json(categories);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Get low stock products
router.get('/meta/low-stock', auth, async (req, res) => {
  try {
    const products = await Product.find({
      $expr: { $lte: ['$quantity', 10] }
    }).sort({ quantity: 1 });
    res.json(products);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Bulk update stock
router.post('/bulk/stock', adminAuth, async (req, res) => {
  try {
    const { updates } = req.body; // Array of { id, quantity }

    const bulkOps = updates.map(update => ({
      updateOne: {
        filter: { _id: update.id },
        update: { 
          $set: { 
            quantity: update.quantity,
            updatedAt: Date.now()
          }
        }
      }
    }));

    await Product.bulkWrite(bulkOps);
    res.json({ msg: 'Stock updated successfully' });
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

module.exports = router;

