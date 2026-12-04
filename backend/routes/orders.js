const express = require('express');
const auth = require('../middleware/auth');
const { authorizePermissions } = require('../middleware/roleAuth');
const Order = require('../models/Order');
const Product = require('../models/Product');
const Inventory = require('../models/Inventory');
const Invoice = require('../models/Invoice');
const Customer = require('../models/Customer');
const { logActivity, notifyUser, scopeToOrg, assertSameTenant } = require('../utils/crmAutomation');

const router = express.Router();

/**
 * Resolve product prices from DB and compute authoritative order items & totalAmount.
 */
async function calculateOrderTotals(req, rawItems, { checkStock = false } = {}) {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    throw Object.assign(new Error('Order must contain at least one item'), { status: 400 });
  }

  const productIds = rawItems.map((item) => item.product);
  const products = await Product.find(scopeToOrg(req, { _id: { $in: productIds } }));
  const productMap = new Map(products.map((p) => [p._id.toString(), p]));

  let totalAmount = 0;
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
    if (checkStock && product.quantity < qty) {
      throw Object.assign(
        new Error(`Insufficient stock for "${product.title}" (available: ${product.quantity}, requested: ${qty})`),
        { status: 400 }
      );
    }
    const unitPrice = product.discountPrice > 0 ? product.discountPrice : product.price;
    totalAmount += unitPrice * qty;
    normalizedItems.push({
      product: product._id,
      title: product.title,
      quantity: qty,
      price: unitPrice,
    });
  }

  return { normalizedItems, totalAmount };
}

/**
 * Adjust Product and Inventory stock levels when an order is created or cancelled.
 */
async function adjustStockForOrder(items, direction, reason, userId) {
  const deltaSign = direction === 'out' ? -1 : 1;
  for (const item of items) {
    await Product.findByIdAndUpdate(item.product, {
      $inc: { quantity: deltaSign * item.quantity },
    });
    const inv = await Inventory.findOne({ product: item.product });
    if (inv) {
      inv.quantity = Math.max(0, inv.quantity + deltaSign * item.quantity);
      inv.history.push({
        type: direction === 'out' ? 'out' : 'in',
        quantity: item.quantity,
        reason,
        performedBy: userId || undefined,
      });
      await inv.save();
    }
  }
}

// Get all orders (supports optional ?page=&limit=&status=)
router.get('/', [auth, authorizePermissions('orders.read')], async (req, res) => {
  try {
    const { status, customer, page, limit } = req.query;
    const query = scopeToOrg(req, {});
    if (status) query.status = status;
    if (customer) query.customer = customer;

    const baseQuery = Order.find(query)
      .populate('customer', 'name email phone address status')
      .populate('items.product', 'name title price category')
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
    res.status(500).send('Server error');
  }
});

// Get order by ID
router.get('/:id', [auth, authorizePermissions('orders.read')], async (req, res) => {
  try {
    const order = await Order.findOne(scopeToOrg(req, { _id: req.params.id }))
      .populate('customer', 'name email')
      .populate('items.product', 'name price');
    if (!order) {
      return res.status(404).json({ msg: 'Order not found' });
    }
    res.json(order);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Create order
router.post('/', [auth, authorizePermissions('orders.create')], async (req, res) => {
  try {
    const { customer, items, shippingAddress } = req.body;
    await assertSameTenant(req, Customer, customer, 'Customer');
    const { normalizedItems, totalAmount } = await calculateOrderTotals(req, items, { checkStock: true });

    const orderItems = normalizedItems.map(({ product, quantity, price }) => ({ product, quantity, price }));

    const order = new Order({
      organizationId: req.organizationId || null,
      customer,
      items: orderItems,
      totalAmount,
      shippingAddress,
    });
    await order.save();

    // Deduct stock from Product & Inventory
    await adjustStockForOrder(orderItems, 'out', `Order ${order._id}`, req.user?.id);

    // Auto-generate draft Invoice for the order
    const dueDate = new Date();
    dueDate.setDate(dueDate.getDate() + 14);
    await Invoice.create({
      organizationId: req.organizationId || null,
      customer,
      order: order._id,
      items: normalizedItems.map((i) => ({
        description: i.title || 'Product item',
        qty: i.quantity,
        unitPrice: i.price,
        total: i.price * i.quantity,
      })),
      subtotal: totalAmount,
      totalAmount,
      status: 'draft',
      dueDate,
      notes: `Auto-generated for Order ${order._id}`,
    });

    await logActivity({
      type: 'order',
      description: `Order created ($${totalAmount.toFixed(2)}) with auto-generated draft invoice`,
      model: 'Customer',
      id: customer,
      performedBy: req.user?.id,
      metadata: { orderId: order._id },
    });

    await notifyUser({
      userId: req.user?.id,
      message: `Order created ($${totalAmount.toFixed(2)}) and draft invoice generated`,
      type: 'success',
    });

    res.json(order);
  } catch (err) {
    console.error(err.message);
    if (err.status) return res.status(err.status).json({ msg: err.message });
    res.status(500).send('Server error');
  }
});

// Update order
router.put('/:id', [auth, authorizePermissions('orders.update')], async (req, res) => {
  try {
    const existingOrder = await Order.findOne(scopeToOrg(req, { _id: req.params.id }));
    if (!existingOrder) {
      return res.status(404).json({ msg: 'Order not found' });
    }

    const { customer, items, status, shippingAddress } = req.body;
    if (customer) await assertSameTenant(req, Customer, customer, 'Customer');
    const updateData = { customer, status, shippingAddress, updatedAt: Date.now() };

    if (items !== undefined) {
      const { normalizedItems, totalAmount } = await calculateOrderTotals(req, items);
      updateData.items = normalizedItems.map(({ product, quantity, price }) => ({ product, quantity, price }));
      updateData.totalAmount = totalAmount;
    }

    const order = await Order.findOneAndUpdate(
      scopeToOrg(req, { _id: req.params.id }),
      updateData,
      { new: true }
    );

    if (status && status !== existingOrder.status) {
      if (status === 'cancelled' && existingOrder.status !== 'cancelled') {
        await adjustStockForOrder(existingOrder.items, 'in', `Order ${existingOrder._id} cancelled`, req.user?.id);
      } else if (existingOrder.status === 'cancelled' && status !== 'cancelled') {
        await adjustStockForOrder(order.items, 'out', `Order ${order._id} reopened`, req.user?.id);
      }

      await logActivity({
        type: 'status_change',
        description: `Order status changed from ${existingOrder.status} to ${status}`,
        model: 'Customer',
        id: order.customer,
        performedBy: req.user?.id,
        metadata: { orderId: order._id },
      });
    }

    res.json(order);
  } catch (err) {
    console.error(err.message);
    if (err.status) return res.status(err.status).json({ msg: err.message });
    res.status(500).send('Server error');
  }
});

// Delete order
router.delete('/:id', [auth, authorizePermissions('orders.delete')], async (req, res) => {
  try {
    const order = await Order.findOneAndDelete(scopeToOrg(req, { _id: req.params.id }));
    if (!order) {
      return res.status(404).json({ msg: 'Order not found' });
    }
    res.json({ msg: 'Order deleted' });
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

module.exports = router;
