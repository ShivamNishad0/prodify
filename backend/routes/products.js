const express = require('express');
const auth = require('../middleware/auth');
const { authorizePermissions } = require('../middleware/roleAuth');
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
router.get('/', [auth, authorizePermissions('products.read')], async (req, res) => {
  try {
    const {
      page = 1,
      limit = 20,
      category,
      brand,
      status,
      search,
      sortBy = 'createdAt',
      sortOrder = 'desc'
    } = req.query;

    const query = {};

    if (category) query.category = category;
    if (brand) query.brand = brand;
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
router.post('/', [auth, authorizePermissions('products.create')], upload.single('photo'), async (req, res) => {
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
      taxRate,
      hsnCode,
      variants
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
      sku: sku || undefined,
      taxRate: taxRate ? parseFloat(taxRate) : 0,
      hsnCode: hsnCode || '',
      variants: variants ? (typeof variants === 'string' ? JSON.parse(variants) : variants) : [],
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
router.put('/:id', [auth, authorizePermissions('products.update')], upload.single('photo'), async (req, res) => {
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
      sku: sku || undefined,
      taxRate: taxRate ? parseFloat(taxRate) : 0,
      hsnCode: hsnCode || '',
      variants: variants ? (typeof variants === 'string' ? JSON.parse(variants) : variants) : [],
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
      { returnDocument: 'after', runValidators: true }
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
router.delete('/:id', [auth, authorizePermissions('products.delete')], async (req, res) => {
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

// Add product variant
router.post('/:id/variants', [auth, authorizePermissions('products.update')], async (req, res) => {
  try {
    const { sku, name, attributes, price, discountPrice, quantity, barcode } = req.body;
    if (!sku || !name) return res.status(400).json({ msg: 'Variant sku and name are required' });

    const product = await Product.findOne(scopeToOrg(req, { _id: req.params.id }));
    if (!product) return res.status(404).json({ msg: 'Product not found' });

    if (product.variants.some((v) => v.sku === sku)) {
      return res.status(400).json({ msg: 'Variant SKU already exists on this product' });
    }

    product.variants.push({
      sku,
      name,
      attributes: attributes || {},
      price: price !== undefined ? Number(price) : product.price,
      discountPrice: discountPrice !== undefined ? Number(discountPrice) : 0,
      quantity: quantity !== undefined ? Number(quantity) : 0,
      barcode: barcode || '',
    });
    await product.save();
    res.status(201).json(product);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Delete product variant
router.delete('/:id/variants/:variantId', [auth, authorizePermissions('products.update')], async (req, res) => {
  try {
    const product = await Product.findOne(scopeToOrg(req, { _id: req.params.id }));
    if (!product) return res.status(404).json({ msg: 'Product not found' });

    product.variants = product.variants.filter((v) => String(v._id) !== req.params.variantId);
    await product.save();
    res.json(product);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Get product categories (tenant-scoped)
router.get('/meta/categories', [auth, authorizePermissions('products.read')], async (req, res) => {
  try {
    const categories = await Product.distinct('category', scopeToOrg(req, {}));
    res.json(categories.filter(Boolean));
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Get product brands (tenant-scoped)
router.get('/meta/brands', [auth, authorizePermissions('products.read')], async (req, res) => {
  try {
    const brands = await Product.distinct('brand', scopeToOrg(req, {}));
    res.json(brands.filter(Boolean));
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Get low stock products (tenant-scoped)
router.get('/meta/low-stock', [auth, authorizePermissions('products.read')], async (req, res) => {
  try {
    const products = await Product.find(
      scopeToOrg(req, {
        $expr: { $lte: ['$quantity', 10] }
      })
    ).sort({ quantity: 1 });
    res.json(products);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Bulk update stock (tenant-scoped)
router.post('/bulk/stock', [auth, authorizePermissions('products.update')], async (req, res) => {
  try {
    const { updates } = req.body; // Array of { id, quantity }
    if (!Array.isArray(updates) || updates.length === 0) {
      return res.status(400).json({ msg: 'updates array is required' });
    }

    const bulkOps = updates.map(update => ({
      updateOne: {
        filter: scopeToOrg(req, { _id: update.id }),
        update: {
          $set: {
            quantity: Math.max(0, Number(update.quantity) || 0),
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

