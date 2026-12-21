const express = require('express');
const auth = require('../middleware/auth');
const { authorizePermissions } = require('../middleware/roleAuth');
const Order = require('../models/Order');
const Product = require('../models/Product');
const Inventory = require('../models/Inventory');
const Warehouse = require('../models/Warehouse');
const Invoice = require('../models/Invoice');
const Customer = require('../models/Customer');
const { logActivity, notifyUser, scopeToOrg, sanitizeTenantBody, assertSameTenant } = require('../utils/crmAutomation');
const { emitWorkflowEvent } = require('../utils/workflowEngine');

const router = express.Router();

/**
 * Resolve product prices from DB and compute authoritative subtotal, discount, tax, and totalAmount.
 */
async function calculateOrderTotals(req, rawItems, options = {}) {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    throw Object.assign(new Error('Order must contain at least one item'), { status: 400 });
  }

  const productIds = rawItems.map((item) => item.product);
  const products = await Product.find(scopeToOrg(req, { _id: { $in: productIds } }));
  const productMap = new Map(products.map((p) => [p._id.toString(), p]));

  let subtotal = 0;
  let itemTaxTotal = 0;
  const normalizedItems = [];

  for (const item of rawItems) {
    const qty = Number(item.quantity);
    if (!Number.isFinite(qty) || qty <= 0) {
      throw Object.assign(new Error('Item quantity must be a positive number'), { status: 400 });
    }
    const product = productMap.get(String(item.product));
    if (!product) {
      throw Object.assign(new Error(`Product not found: ${item.product}`), { status: 404 });
    }

    let unitPrice = product.discountPrice > 0 ? product.discountPrice : product.price;
    if (item.variantSku && Array.isArray(product.variants)) {
      const variant = product.variants.find((v) => v.sku === item.variantSku);
      if (variant) {
        unitPrice = variant.discountPrice > 0 ? variant.discountPrice : (variant.price ?? unitPrice);
      }
    }

    const lineSubtotal = unitPrice * qty;
    const itemTaxRate = Number(product.taxRate || 0);
    subtotal += lineSubtotal;
    itemTaxTotal += (lineSubtotal * itemTaxRate) / 100;

    normalizedItems.push({
      product: product._id,
      variantSku: item.variantSku || '',
      title: product.title,
      quantity: qty,
      price: unitPrice,
      taxRate: itemTaxRate,
      discountAmount: 0,
    });
  }

  const discountType = options.discountType || 'none';
  const discountValue = Math.max(0, Number(options.discountValue || 0));
  let discountAmount = 0;
  if (discountType === 'percentage') {
    discountAmount = Math.min(subtotal, (subtotal * Math.min(100, discountValue)) / 100);
  } else if (discountType === 'fixed') {
    discountAmount = Math.min(subtotal, discountValue);
  }

  const taxableBase = Math.max(0, subtotal - discountAmount);
  const explicitTaxRate = options.taxRate !== undefined && options.taxRate !== '' ? Math.max(0, Number(options.taxRate)) : null;
  const taxAmount = explicitTaxRate !== null
    ? (taxableBase * explicitTaxRate) / 100
    : itemTaxTotal * (subtotal > 0 ? taxableBase / subtotal : 1);

  const shippingFee = Math.max(0, Number(options.shippingFee || 0));
  const totalAmount = Number((taxableBase + taxAmount + shippingFee).toFixed(2));

  return {
    normalizedItems,
    subtotal: Number(subtotal.toFixed(2)),
    discountType,
    discountValue,
    discountAmount: Number(discountAmount.toFixed(2)),
    taxRate: explicitTaxRate !== null ? explicitTaxRate : 0,
    taxAmount: Number(taxAmount.toFixed(2)),
    shippingFee: Number(shippingFee.toFixed(2)),
    totalAmount,
  };
}

/**
 * Atomically deduct stock for every item using $gte guard so concurrent orders cannot oversell.
 * Rolls back previously deducted items if any item lacks stock.
 */
async function deductStockAtomically(req, items, warehouseId, reason) {
  const deducted = [];
  try {
    for (const item of items) {
      const updated = await Product.findOneAndUpdate(
        scopeToOrg(req, { _id: item.product, quantity: { $gte: item.quantity } }),
        { $inc: { quantity: -item.quantity, salesCount: item.quantity } },
        { returnDocument: 'after' }
      );
      if (!updated) {
        throw Object.assign(
          new Error(`Insufficient stock for "${item.title || item.product}" (requested: ${item.quantity})`),
          { status: 409 }
        );
      }
      deducted.push(item);

      const invFilter = scopeToOrg(req, {
        product: item.product,
        ...(warehouseId ? { warehouse: warehouseId } : {}),
        quantity: { $gte: item.quantity },
      });
      await Inventory.findOneAndUpdate(
        invFilter,
        {
          $inc: { quantity: -item.quantity },
          $push: {
            history: {
              type: 'out',
              quantity: item.quantity,
              reason,
              performedBy: req.user?.id || undefined,
            },
          },
        }
      );
    }
  } catch (err) {
    // Rollback any items already deducted in this order
    for (const prev of deducted) {
      await Product.findOneAndUpdate(
        scopeToOrg(req, { _id: prev.product }),
        { $inc: { quantity: prev.quantity, salesCount: -prev.quantity } }
      );
      await Inventory.findOneAndUpdate(
        scopeToOrg(req, { product: prev.product, ...(warehouseId ? { warehouse: warehouseId } : {}) }),
        {
          $inc: { quantity: prev.quantity },
          $push: {
            history: {
              type: 'in',
              quantity: prev.quantity,
              reason: `Rollback: ${reason}`,
              performedBy: req.user?.id || undefined,
            },
          },
        }
      );
    }
    throw err;
  }
}

/**
 * Atomically restore stock on order cancellation or return.
 */
async function restoreStockAtomically(req, items, warehouseId, reason, historyType = 'in') {
  for (const item of items) {
    await Product.findOneAndUpdate(
      scopeToOrg(req, { _id: item.product }),
      { $inc: { quantity: item.quantity, salesCount: -item.quantity } }
    );
    await Inventory.findOneAndUpdate(
      scopeToOrg(req, { product: item.product, ...(warehouseId ? { warehouse: warehouseId } : {}) }),
      {
        $inc: { quantity: item.quantity },
        $push: {
          history: {
            type: historyType,
            quantity: item.quantity,
            reason,
            performedBy: req.user?.id || undefined,
          },
        },
      }
    );
  }
}

// Get all orders (supports optional ?page=&limit=&status=&search=)
router.get('/', [auth, authorizePermissions('orders.read')], async (req, res) => {
  try {
    const { status, customer, page, limit, search } = req.query;
    const query = scopeToOrg(req, {});
    if (status && status !== 'all') query.status = status;
    if (customer) query.customer = customer;
    if (search) {
      const regex = { $regex: search, $options: 'i' };
      query.$and = [...(query.$and || []), { $or: [{ orderNumber: regex }, { 'shipping.trackingNumber': regex }] }];
    }

    const baseQuery = Order.find(query)
      .populate('customer', 'name email phone address status')
      .populate('warehouse', 'name code')
      .populate('items.product', 'title name price sku category')
      .sort({ orderDate: -1 });

    if (page !== undefined) {
      const pageNum = Math.max(1, parseInt(page, 10) || 1);
      const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));
      const [data, total] = await Promise.all([
        baseQuery.skip((pageNum - 1) * limitNum).limit(limitNum),
        Order.countDocuments(query),
      ]);
      return res.json({ data, pagination: { total, page: pageNum, limit: limitNum, pages: Math.ceil(total / limitNum) } });
    }

    const orders = await baseQuery;
    res.json(orders);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

// Get order by ID
router.get('/:id', [auth, authorizePermissions('orders.read')], async (req, res) => {
  try {
    const order = await Order.findOne(scopeToOrg(req, { _id: req.params.id }))
      .populate('customer', 'name email phone')
      .populate('warehouse', 'name code')
      .populate('items.product', 'title name price sku');
    if (!order) return res.status(404).json({ msg: 'Order not found' });
    res.json(order);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

// Create order with atomic stock deduction
router.post('/', [auth, authorizePermissions('orders.create')], async (req, res) => {
  try {
    const clean = sanitizeTenantBody(req.body);
    const {
      customer,
      warehouse,
      items,
      shippingAddress,
      discountCode,
      discountType,
      discountValue,
      taxRate,
      shippingFee,
      paymentStatus,
    } = clean;

    await assertSameTenant(req, Customer, customer, 'Customer');
    if (warehouse) await assertSameTenant(req, Warehouse, warehouse, 'Warehouse');

    const totals = await calculateOrderTotals(req, items, {
      discountType,
      discountValue,
      taxRate,
      shippingFee,
    });

    // Atomically reserve/deduct stock before finalizing order
    await deductStockAtomically(req, totals.normalizedItems, warehouse || null, 'New Order');

    let order;
    try {
      order = await Order.create({
        organizationId: req.organizationId || null,
        customer,
        warehouse: warehouse || null,
        items: totals.normalizedItems,
        subtotal: totals.subtotal,
        discountCode: discountCode || '',
        discountType: totals.discountType,
        discountValue: totals.discountValue,
        discountAmount: totals.discountAmount,
        taxRate: totals.taxRate,
        taxAmount: totals.taxAmount,
        shippingFee: totals.shippingFee,
        totalAmount: totals.totalAmount,
        paymentStatus: paymentStatus || 'unpaid',
        stockReserved: true,
        shippingAddress,
        statusHistory: [{ from: null, to: 'pending', changedBy: req.user.id, note: 'Order placed' }],
      });
    } catch (saveErr) {
      await restoreStockAtomically(req, totals.normalizedItems, warehouse || null, 'Order creation failed');
      throw saveErr;
    }

    const dueDate = new Date();
    dueDate.setDate(dueDate.getDate() + 14);
    await Invoice.create({
      organizationId: req.organizationId || null,
      customer,
      order: order._id,
      items: totals.normalizedItems.map((i) => ({
        description: i.title || 'Product item',
        qty: i.quantity,
        unitPrice: i.price,
        total: i.price * i.quantity,
      })),
      subtotal: totals.subtotal,
      taxAmount: totals.taxAmount,
      discountAmount: totals.discountAmount,
      totalAmount: totals.totalAmount,
      status: 'draft',
      dueDate,
      notes: `Auto-generated for Order ${order.orderNumber || order._id}`,
    });

    await logActivity({
      organizationId: req.organizationId || null,
      type: 'order',
      description: `Order ${order.orderNumber} created (${totals.totalAmount.toFixed(2)})`,
      model: 'Customer',
      id: customer,
      performedBy: req.user?.id,
      metadata: { orderId: order._id },
    });

    await notifyUser({
      organizationId: req.organizationId || null,
      userId: req.user?.id,
      message: `Order ${order.orderNumber} created (${totals.totalAmount.toFixed(2)})`,
      type: 'success',
    });
    await emitWorkflowEvent({ organizationId: order.organizationId, trigger: 'order.created', payload: order });

    const populated = await Order.findById(order._id)
      .populate('customer', 'name email')
      .populate('warehouse', 'name code')
      .populate('items.product', 'title name price sku');
    res.status(201).json(populated);
  } catch (err) {
    console.error(err.message);
    if (err.status) return res.status(err.status).json({ msg: err.message });
    res.status(500).json({ msg: 'Server error' });
  }
});

// Update order lifecycle / details
router.put('/:id', [auth, authorizePermissions('orders.update')], async (req, res) => {
  try {
    const existingOrder = await Order.findOne(scopeToOrg(req, { _id: req.params.id }));
    if (!existingOrder) return res.status(404).json({ msg: 'Order not found' });

    const clean = sanitizeTenantBody(req.body);
    const { customer, items, status, shippingAddress, paymentStatus, note } = clean;
    if (customer) await assertSameTenant(req, Customer, customer, 'Customer');

    const prevStatus = existingOrder.status;
    if (status && status !== prevStatus) {
      if (status === 'cancelled' && prevStatus !== 'cancelled' && prevStatus !== 'returned' && prevStatus !== 'refunded') {
        await restoreStockAtomically(req, existingOrder.items, existingOrder.warehouse, `Order ${existingOrder.orderNumber || existingOrder._id} cancelled`);
        existingOrder.stockReserved = false;
      } else if (prevStatus === 'cancelled' && status !== 'cancelled') {
        await deductStockAtomically(req, existingOrder.items, existingOrder.warehouse, `Order ${existingOrder.orderNumber || existingOrder._id} reopened`);
        existingOrder.stockReserved = true;
      }

      if (status === 'shipped' && !existingOrder.shipping?.shippedAt) {
        existingOrder.shipping.shippedAt = new Date();
      }
      if (status === 'delivered' && !existingOrder.shipping?.deliveredAt) {
        existingOrder.shipping.deliveredAt = new Date();
      }

      existingOrder.statusHistory.push({
        from: prevStatus,
        to: status,
        changedBy: req.user.id,
        note: note || '',
        changedAt: new Date(),
      });
      existingOrder.status = status;
    }

    if (customer) existingOrder.customer = customer;
    if (shippingAddress) existingOrder.shippingAddress = shippingAddress;
    if (paymentStatus) existingOrder.paymentStatus = paymentStatus;

    if (items !== undefined) {
      const totals = await calculateOrderTotals(req, items, {
        discountType: clean.discountType ?? existingOrder.discountType,
        discountValue: clean.discountValue ?? existingOrder.discountValue,
        taxRate: clean.taxRate ?? existingOrder.taxRate,
        shippingFee: clean.shippingFee ?? existingOrder.shippingFee,
      });
      existingOrder.items = totals.normalizedItems;
      existingOrder.subtotal = totals.subtotal;
      existingOrder.discountAmount = totals.discountAmount;
      existingOrder.taxAmount = totals.taxAmount;
      existingOrder.totalAmount = totals.totalAmount;
    }

    await existingOrder.save();

    if (status && status !== prevStatus) {
      await logActivity({
        organizationId: existingOrder.organizationId || null,
        type: 'status_change',
        description: `Order ${existingOrder.orderNumber || existingOrder._id} status changed from ${prevStatus} to ${status}`,
        model: 'Customer',
        id: existingOrder.customer,
        performedBy: req.user?.id,
        metadata: { orderId: existingOrder._id },
      });
    }

    const populated = await Order.findById(existingOrder._id)
      .populate('customer', 'name email')
      .populate('warehouse', 'name code')
      .populate('items.product', 'title name price sku');
    res.json(populated);
  } catch (err) {
    console.error(err.message);
    if (err.status) return res.status(err.status).json({ msg: err.message });
    res.status(500).json({ msg: 'Server error' });
  }
});

// Update shipping & delivery tracking
router.put('/:id/shipping', [auth, authorizePermissions('orders.update')], async (req, res) => {
  try {
    const order = await Order.findOne(scopeToOrg(req, { _id: req.params.id }));
    if (!order) return res.status(404).json({ msg: 'Order not found' });

    const { carrier, trackingNumber, trackingUrl, estimatedDelivery, status } = req.body;
    order.shipping = {
      ...order.shipping,
      carrier: carrier ?? order.shipping?.carrier ?? '',
      trackingNumber: trackingNumber ?? order.shipping?.trackingNumber ?? '',
      trackingUrl: trackingUrl ?? order.shipping?.trackingUrl ?? '',
      estimatedDelivery: estimatedDelivery ? new Date(estimatedDelivery) : order.shipping?.estimatedDelivery,
      shippedAt: status === 'shipped' ? (order.shipping?.shippedAt || new Date()) : order.shipping?.shippedAt,
      deliveredAt: status === 'delivered' ? (order.shipping?.deliveredAt || new Date()) : order.shipping?.deliveredAt,
    };

    if (status && status !== order.status) {
      order.statusHistory.push({
        from: order.status,
        to: status,
        changedBy: req.user.id,
        note: `Shipping updated (${carrier || 'carrier'}: ${trackingNumber || 'N/A'})`,
      });
      order.status = status;
    }

    await order.save();
    res.json(order);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

// Process return & refund (with optional atomic restock)
router.post('/:id/return', [auth, authorizePermissions('orders.update')], async (req, res) => {
  try {
    const order = await Order.findOne(scopeToOrg(req, { _id: req.params.id }));
    if (!order) return res.status(404).json({ msg: 'Order not found' });

    const { reason, refundAmount, restockOnReturn = true } = req.body;
    const prevStatus = order.status;
    const finalRefund = refundAmount !== undefined ? Math.min(order.totalAmount, Math.max(0, Number(refundAmount))) : order.totalAmount;

    if (restockOnReturn && order.stockReserved) {
      await restoreStockAtomically(
        req,
        order.items,
        order.warehouse,
        `Return for Order ${order.orderNumber || order._id}`,
        'return'
      );
      order.stockReserved = false;
    }

    order.returnInfo = {
      status: finalRefund > 0 ? 'refunded' : 'received',
      reason: reason || 'Customer return',
      refundAmount: finalRefund,
      restockOnReturn: Boolean(restockOnReturn),
      requestedAt: order.returnInfo?.requestedAt || new Date(),
      refundedAt: finalRefund > 0 ? new Date() : null,
    };
    order.status = finalRefund > 0 ? 'refunded' : 'returned';
    if (finalRefund > 0) {
      order.paymentStatus = finalRefund >= order.totalAmount ? 'refunded' : 'partially_refunded';
    }
    order.statusHistory.push({
      from: prevStatus,
      to: order.status,
      changedBy: req.user.id,
      note: `Return/Refund: ${reason || 'Processed'} (${finalRefund})`,
    });

    await order.save();
    res.json(order);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

// Delete order
router.delete('/:id', [auth, authorizePermissions('orders.delete')], async (req, res) => {
  try {
    const order = await Order.findOneAndDelete(scopeToOrg(req, { _id: req.params.id }));
    if (!order) return res.status(404).json({ msg: 'Order not found' });
    res.json({ msg: 'Order deleted' });
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

module.exports = router;
