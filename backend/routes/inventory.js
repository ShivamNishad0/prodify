const express = require('express');
const auth = require('../middleware/auth');
const { authorizePermissions } = require('../middleware/roleAuth');
const Inventory = require('../models/Inventory');
const Product = require('../models/Product');
const Warehouse = require('../models/Warehouse');
const Supplier = require('../models/Supplier');
const PurchaseOrder = require('../models/PurchaseOrder');
const { scopeToOrg, sanitizeTenantBody, assertSameTenant, notifyUser } = require('../utils/crmAutomation');

const router = express.Router();

// ==========================================
// Warehouses CRUD
// ==========================================
router.get('/warehouses', [auth, authorizePermissions('inventory.read')], async (req, res) => {
  try {
    const warehouses = await Warehouse.find(scopeToOrg(req, {})).sort({ isDefault: -1, name: 1 });
    res.json(warehouses);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

router.post('/warehouses', [auth, authorizePermissions('inventory.create')], async (req, res) => {
  try {
    const clean = sanitizeTenantBody(req.body);
    if (!clean.name || !clean.code) {
      return res.status(400).json({ msg: 'Warehouse name and code are required' });
    }
    const warehouse = await Warehouse.create({
      ...clean,
      organizationId: req.organizationId || null,
    });
    res.status(201).json(warehouse);
  } catch (err) {
    console.error(err.message);
    if (err.code === 11000) return res.status(400).json({ msg: 'Warehouse code already exists' });
    res.status(500).json({ msg: 'Server error' });
  }
});

router.put('/warehouses/:wId', [auth, authorizePermissions('inventory.update')], async (req, res) => {
  try {
    const clean = sanitizeTenantBody(req.body);
    const warehouse = await Warehouse.findOneAndUpdate(
      scopeToOrg(req, { _id: req.params.wId }),
      { $set: clean },
      { returnDocument: 'after' }
    );
    if (!warehouse) return res.status(404).json({ msg: 'Warehouse not found' });
    res.json(warehouse);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

router.delete('/warehouses/:wId', [auth, authorizePermissions('inventory.delete')], async (req, res) => {
  try {
    const warehouse = await Warehouse.findOneAndDelete(scopeToOrg(req, { _id: req.params.wId }));
    if (!warehouse) return res.status(404).json({ msg: 'Warehouse not found' });
    res.json({ msg: 'Warehouse deleted' });
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

// ==========================================
// Suppliers CRUD
// ==========================================
router.get('/suppliers', [auth, authorizePermissions('inventory.read')], async (req, res) => {
  try {
    const suppliers = await Supplier.find(scopeToOrg(req, {})).sort({ name: 1 });
    res.json(suppliers);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

router.post('/suppliers', [auth, authorizePermissions('inventory.create')], async (req, res) => {
  try {
    const clean = sanitizeTenantBody(req.body);
    if (!clean.name) return res.status(400).json({ msg: 'Supplier name is required' });
    const supplier = await Supplier.create({
      ...clean,
      organizationId: req.organizationId || null,
    });
    res.status(201).json(supplier);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

router.put('/suppliers/:sId', [auth, authorizePermissions('inventory.update')], async (req, res) => {
  try {
    const clean = sanitizeTenantBody(req.body);
    const supplier = await Supplier.findOneAndUpdate(
      scopeToOrg(req, { _id: req.params.sId }),
      { $set: clean },
      { returnDocument: 'after' }
    );
    if (!supplier) return res.status(404).json({ msg: 'Supplier not found' });
    res.json(supplier);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

router.delete('/suppliers/:sId', [auth, authorizePermissions('inventory.delete')], async (req, res) => {
  try {
    const supplier = await Supplier.findOneAndDelete(scopeToOrg(req, { _id: req.params.sId }));
    if (!supplier) return res.status(404).json({ msg: 'Supplier not found' });
    res.json({ msg: 'Supplier deleted' });
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

// ==========================================
// Purchase Orders CRUD & Atomic Receive
// ==========================================
router.get('/purchase-orders', [auth, authorizePermissions('inventory.read')], async (req, res) => {
  try {
    const pos = await PurchaseOrder.find(scopeToOrg(req, {}))
      .populate('supplier', 'name email phone')
      .populate('warehouse', 'name code')
      .populate('items.product', 'title sku')
      .sort({ createdAt: -1 });
    res.json(pos);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

router.post('/purchase-orders', [auth, authorizePermissions('inventory.create')], async (req, res) => {
  try {
    const clean = sanitizeTenantBody(req.body);
    if (!clean.supplier || !Array.isArray(clean.items) || clean.items.length === 0) {
      return res.status(400).json({ msg: 'supplier and at least one item are required' });
    }
    await assertSameTenant(req, Supplier, clean.supplier, 'Supplier');
    if (clean.warehouse) await assertSameTenant(req, Warehouse, clean.warehouse, 'Warehouse');

    let subtotal = 0;
    for (const item of clean.items) {
      await assertSameTenant(req, Product, item.product, 'Product');
      subtotal += Number(item.orderedQuantity || 0) * Number(item.unitCost || 0);
    }
    const taxAmount = Number(clean.taxAmount || 0);
    const totalAmount = subtotal + taxAmount;

    const po = await PurchaseOrder.create({
      ...clean,
      organizationId: req.organizationId || null,
      subtotal,
      taxAmount,
      totalAmount,
      status: clean.status || 'ordered',
      createdBy: req.user.id,
    });
    const populated = await PurchaseOrder.findById(po._id)
      .populate('supplier', 'name')
      .populate('warehouse', 'name code')
      .populate('items.product', 'title sku');
    res.status(201).json(populated);
  } catch (err) {
    console.error(err.message);
    if (err.status) return res.status(err.status).json({ msg: err.message });
    res.status(500).json({ msg: 'Server error' });
  }
});

router.post('/purchase-orders/:poId/receive', [auth, authorizePermissions('inventory.update')], async (req, res) => {
  try {
    const po = await PurchaseOrder.findOne(scopeToOrg(req, { _id: req.params.poId }));
    if (!po) return res.status(404).json({ msg: 'Purchase order not found' });
    if (po.status === 'received' || po.status === 'cancelled') {
      return res.status(400).json({ msg: `Purchase order is already ${po.status}` });
    }

    const receivedMap = new Map(
      Array.isArray(req.body.items) ? req.body.items.map((i) => [String(i.product), Number(i.receivedQuantity || 0)]) : []
    );

    let allReceived = true;
    for (const item of po.items) {
      const remaining = item.orderedQuantity - item.receivedQuantity;
      const toReceive = receivedMap.size > 0
        ? Math.min(remaining, Math.max(0, receivedMap.get(String(item.product)) || 0))
        : remaining;

      if (toReceive > 0) {
        item.receivedQuantity += toReceive;
        // Atomic Product stock increment
        await Product.findOneAndUpdate(
          scopeToOrg(req, { _id: item.product }),
          { $inc: { quantity: toReceive } }
        );

        // Atomic Inventory upsert/increment for PO warehouse
        const invQuery = scopeToOrg(req, {
          product: item.product,
          warehouse: po.warehouse || null,
          variantSku: item.variantSku || '',
        });
        await Inventory.findOneAndUpdate(
          invQuery,
          {
            $inc: { quantity: toReceive },
            $setOnInsert: {
              organizationId: req.organizationId || null,
              product: item.product,
              warehouse: po.warehouse || null,
              variantSku: item.variantSku || '',
              supplierRef: po.supplier,
            },
            $push: {
              history: {
                type: 'in',
                quantity: toReceive,
                reason: `Received from ${po.poNumber}`,
                referenceId: po.poNumber,
                performedBy: req.user.id,
              },
            },
          },
          { upsert: true, returnDocument: 'after' }
        );
      }

      if (item.receivedQuantity < item.orderedQuantity) {
        allReceived = false;
      }
    }

    po.status = allReceived ? 'received' : 'partially_received';
    if (allReceived) po.receivedAt = new Date();
    await po.save();

    const populated = await PurchaseOrder.findById(po._id)
      .populate('supplier', 'name')
      .populate('warehouse', 'name code')
      .populate('items.product', 'title sku');
    res.json(populated);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

// ==========================================
// Atomic Warehouse Transfer
// ==========================================
router.post('/transfer', [auth, authorizePermissions('inventory.update')], async (req, res) => {
  try {
    const { fromInventoryId, toWarehouseId, quantity, reason } = req.body;
    const qty = Number(quantity);
    if (!fromInventoryId || !toWarehouseId || !Number.isFinite(qty) || qty <= 0) {
      return res.status(400).json({ msg: 'fromInventoryId, toWarehouseId, and positive quantity are required' });
    }

    await assertSameTenant(req, Warehouse, toWarehouseId, 'Target warehouse');

    // Atomic deduction from source ensuring available stock (quantity - reservedQuantity >= qty)
    const source = await Inventory.findOneAndUpdate(
      scopeToOrg(req, {
        _id: fromInventoryId,
        $expr: { $gte: [{ $subtract: ['$quantity', '$reservedQuantity'] }, qty] },
      }),
      {
        $inc: { quantity: -qty },
        $push: {
          history: {
            type: 'transfer_out',
            quantity: qty,
            reason: reason || `Transferred to warehouse ${toWarehouseId}`,
            performedBy: req.user.id,
          },
        },
      },
      { returnDocument: 'after' }
    );

    if (!source) {
      return res.status(400).json({ msg: 'Source inventory not found or insufficient available stock for transfer' });
    }

    // Atomic increment into target warehouse
    const target = await Inventory.findOneAndUpdate(
      scopeToOrg(req, {
        product: source.product,
        warehouse: toWarehouseId,
        variantSku: source.variantSku || '',
      }),
      {
        $inc: { quantity: qty },
        $setOnInsert: {
          organizationId: req.organizationId || null,
          product: source.product,
          warehouse: toWarehouseId,
          variantSku: source.variantSku || '',
          sku: source.sku,
          reorderPoint: source.reorderPoint,
          reorderQuantity: source.reorderQuantity,
        },
        $push: {
          history: {
            type: 'transfer_in',
            quantity: qty,
            reason: reason || `Transferred from warehouse ${source.warehouse || 'default'}`,
            performedBy: req.user.id,
          },
        },
      },
      { upsert: true, returnDocument: 'after' }
    );

    res.json({ source, target });
  } catch (err) {
    console.error(err.message);
    if (err.status) return res.status(err.status).json({ msg: err.message });
    res.status(500).json({ msg: 'Server error' });
  }
});

// ==========================================
// Inventory List, Low Stock & CRUD
// ==========================================
router.get('/low-stock', [auth, authorizePermissions('inventory.read')], async (req, res) => {
  try {
    const inventory = await Inventory.find(
      scopeToOrg(req, {
        $expr: { $lte: ['$quantity', '$reorderPoint'] },
      })
    )
      .populate('product', 'title name sku price')
      .populate('warehouse', 'name code')
      .populate('supplierRef', 'name');
    res.json(inventory);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

router.get('/', [auth, authorizePermissions('inventory.read')], async (req, res) => {
  try {
    const query = scopeToOrg(req, {});
    if (req.query.warehouse) query.warehouse = req.query.warehouse;
    const inventory = await Inventory.find(query)
      .populate('product', 'title name sku price')
      .populate('warehouse', 'name code')
      .populate('supplierRef', 'name')
      .sort({ updatedAt: -1 });
    res.json(inventory);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

router.get('/:id', [auth, authorizePermissions('inventory.read')], async (req, res) => {
  try {
    const item = await Inventory.findOne(scopeToOrg(req, { _id: req.params.id }))
      .populate('product', 'title name sku price')
      .populate('warehouse', 'name code')
      .populate('supplierRef', 'name');
    if (!item) return res.status(404).json({ msg: 'Inventory item not found' });
    res.json(item);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

router.post('/', [auth, authorizePermissions('inventory.create')], async (req, res) => {
  try {
    const clean = sanitizeTenantBody(req.body);
    const { product, warehouse, variantSku, quantity, location, reorderPoint, reorderQuantity, supplier, supplierRef, sku } = clean;
    await assertSameTenant(req, Product, product, 'Product');
    if (warehouse) await assertSameTenant(req, Warehouse, warehouse, 'Warehouse');
    if (supplierRef) await assertSameTenant(req, Supplier, supplierRef, 'Supplier');

    const qty = Math.max(0, Number(quantity || 0));
    const item = await Inventory.create({
      organizationId: req.organizationId || null,
      product,
      warehouse: warehouse || null,
      variantSku: variantSku || '',
      quantity: qty,
      location: location || '',
      reorderPoint: reorderPoint !== undefined ? Number(reorderPoint) : 10,
      reorderQuantity: reorderQuantity !== undefined ? Number(reorderQuantity) : 50,
      supplier: supplier || '',
      supplierRef: supplierRef || null,
      sku: sku || '',
      history: [{
        type: 'in',
        quantity: qty,
        reason: 'Initial stock',
        performedBy: req.user.id,
      }],
    });
    res.status(201).json(item);
  } catch (err) {
    console.error(err.message);
    if (err.status) return res.status(err.status).json({ msg: err.message });
    res.status(500).json({ msg: 'Server error' });
  }
});

// Atomic Restock
router.post('/:id/restock', [auth, authorizePermissions('inventory.update')], async (req, res) => {
  try {
    const qty = Number(req.body.quantity);
    if (!Number.isFinite(qty) || qty <= 0) {
      return res.status(400).json({ msg: 'Positive quantity is required' });
    }
    const item = await Inventory.findOneAndUpdate(
      scopeToOrg(req, { _id: req.params.id }),
      {
        $inc: { quantity: qty },
        $push: {
          history: {
            type: 'in',
            quantity: qty,
            reason: req.body.reason || 'Restock',
            performedBy: req.user.id,
          },
        },
      },
      { returnDocument: 'after' }
    );
    if (!item) return res.status(404).json({ msg: 'Item not found' });

    await Product.findOneAndUpdate(scopeToOrg(req, { _id: item.product }), { $inc: { quantity: qty } });
    res.json(item);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

// Atomic Adjust (prevents negative stock)
router.post('/:id/adjust', [auth, authorizePermissions('inventory.update')], async (req, res) => {
  try {
    const offset = Number(req.body.quantityOffset);
    if (!Number.isFinite(offset) || offset === 0) {
      return res.status(400).json({ msg: 'Non-zero quantityOffset is required' });
    }
    const filter = scopeToOrg(req, { _id: req.params.id });
    if (offset < 0) {
      filter.quantity = { $gte: Math.abs(offset) };
    }

    const item = await Inventory.findOneAndUpdate(
      filter,
      {
        $inc: { quantity: offset },
        $push: {
          history: {
            type: 'adjustment',
            quantity: offset,
            reason: req.body.reason || 'Manual adjustment',
            performedBy: req.user.id,
          },
        },
      },
      { returnDocument: 'after' }
    );
    if (!item) return res.status(400).json({ msg: 'Item not found or insufficient stock for negative adjustment' });

    if (offset > 0) {
      await Product.findOneAndUpdate(scopeToOrg(req, { _id: item.product }), { $inc: { quantity: offset } });
    } else {
      await Product.findOneAndUpdate(
        scopeToOrg(req, { _id: item.product, quantity: { $gte: Math.abs(offset) } }),
        { $inc: { quantity: offset } }
      );
    }

    if (item.quantity <= item.reorderPoint) {
      await notifyUser({
        organizationId: item.organizationId || null,
        userId: req.user.id,
        type: 'warning',
        message: `Low stock alert: SKU ${item.sku || item.variantSku || item.product} is at ${item.quantity} (reorder point: ${item.reorderPoint})`,
      });
    }

    res.json(item);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

// Atomic Stock Reservation
router.post('/:id/reserve', [auth, authorizePermissions('inventory.update')], async (req, res) => {
  try {
    const qty = Number(req.body.quantity);
    if (!Number.isFinite(qty) || qty <= 0) return res.status(400).json({ msg: 'Positive quantity is required' });

    const item = await Inventory.findOneAndUpdate(
      scopeToOrg(req, {
        _id: req.params.id,
        $expr: { $gte: [{ $subtract: ['$quantity', '$reservedQuantity'] }, qty] },
      }),
      {
        $inc: { reservedQuantity: qty },
        $push: {
          history: {
            type: 'reserve',
            quantity: qty,
            reason: req.body.reason || 'Stock reserved',
            referenceId: req.body.referenceId || '',
            performedBy: req.user.id,
          },
        },
      },
      { returnDocument: 'after' }
    );
    if (!item) return res.status(400).json({ msg: 'Item not found or insufficient available stock to reserve' });
    res.json(item);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

// Atomic Release Reservation
router.post('/:id/release', [auth, authorizePermissions('inventory.update')], async (req, res) => {
  try {
    const qty = Number(req.body.quantity);
    if (!Number.isFinite(qty) || qty <= 0) return res.status(400).json({ msg: 'Positive quantity is required' });

    const item = await Inventory.findOneAndUpdate(
      scopeToOrg(req, { _id: req.params.id, reservedQuantity: { $gte: qty } }),
      {
        $inc: { reservedQuantity: -qty },
        $push: {
          history: {
            type: 'release',
            quantity: qty,
            reason: req.body.reason || 'Reservation released',
            referenceId: req.body.referenceId || '',
            performedBy: req.user.id,
          },
        },
      },
      { returnDocument: 'after' }
    );
    if (!item) return res.status(400).json({ msg: 'Item not found or insufficient reserved stock to release' });
    res.json(item);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

// Movement History
router.get('/:id/history', [auth, authorizePermissions('inventory.read')], async (req, res) => {
  try {
    const item = await Inventory.findOne(scopeToOrg(req, { _id: req.params.id })).populate('history.performedBy', 'name');
    if (!item) return res.status(404).json({ msg: 'Item not found' });
    res.json(item.history);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

module.exports = router;
