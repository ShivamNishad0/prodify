'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { FiShoppingBag, FiTruck, FiPlus, FiRotateCcw, FiSearch } from 'react-icons/fi';
import apiClient from '@/core/api/client';

const ORDER_STATUSES = [
  'all',
  'pending',
  'confirmed',
  'processing',
  'packed',
  'shipped',
  'out_for_delivery',
  'delivered',
  'cancelled',
  'returned',
  'refunded',
];

export default function OrderManagement() {
  const [activeTab, setActiveTab] = useState('all');
  const [search, setSearch] = useState('');
  const [orders, setOrders] = useState<any[]>([]);
  const [customers, setCustomers] = useState<any[]>([]);
  const [products, setProducts] = useState<any[]>([]);
  const [warehouses, setWarehouses] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [orderForm, setOrderForm] = useState({
    customer: '',
    warehouse: '',
    product: '',
    quantity: '1',
    discountType: 'none',
    discountValue: '0',
    taxRate: '0',
    shippingFee: '0',
    paymentStatus: 'unpaid',
  });

  const [shippingModal, setShippingModal] = useState<{ open: boolean; order: any | null }>({ open: false, order: null });
  const [shippingForm, setShippingForm] = useState({ carrier: '', trackingNumber: '', trackingUrl: '', status: 'shipped' });

  const [returnModal, setReturnModal] = useState<{ open: boolean; order: any | null }>({ open: false, order: null });
  const [returnForm, setReturnForm] = useState({ reason: '', refundAmount: '', restockOnReturn: true });

  const fetchOrders = useCallback(async () => {
    setLoading(true);
    try {
      const params: any = {};
      if (activeTab !== 'all') params.status = activeTab;
      if (search.trim()) params.search = search.trim();
      const res = await apiClient.get('/orders', { params });
      setOrders(Array.isArray(res.data) ? res.data : res.data?.data || []);
    } catch (err) {
      console.error('Failed to fetch orders', err);
    } finally {
      setLoading(false);
    }
  }, [activeTab, search]);

  useEffect(() => {
    fetchOrders();
  }, [fetchOrders]);

  useEffect(() => {
    Promise.all([
      apiClient.get('/customers').catch(() => ({ data: [] })),
      apiClient.get('/products', { params: { limit: 100 } }).catch(() => ({ data: { products: [] } })),
      apiClient.get('/inventory/warehouses').catch(() => ({ data: [] })),
    ]).then(([cRes, pRes, wRes]) => {
      setCustomers(Array.isArray(cRes.data) ? cRes.data : cRes.data?.customers || []);
      setProducts(Array.isArray(pRes.data?.products) ? pRes.data.products : []);
      setWarehouses(Array.isArray(wRes.data) ? wRes.data : []);
    });
  }, []);

  const handleCreateOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiClient.post('/orders', {
        customer: orderForm.customer,
        warehouse: orderForm.warehouse || undefined,
        items: [{ product: orderForm.product, quantity: Number(orderForm.quantity) }],
        discountType: orderForm.discountType,
        discountValue: Number(orderForm.discountValue),
        taxRate: Number(orderForm.taxRate),
        shippingFee: Number(orderForm.shippingFee),
        paymentStatus: orderForm.paymentStatus,
      });
      setShowCreateModal(false);
      fetchOrders();
    } catch (err) {
      console.error('Failed to create order', err);
    }
  };

  const handleStatusChange = async (orderId: string, status: string) => {
    try {
      await apiClient.put(`/orders/${orderId}`, { status });
      fetchOrders();
    } catch (err) {
      console.error('Failed to update order status', err);
    }
  };

  const handleSaveShipping = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shippingModal.order) return;
    try {
      await apiClient.put(`/orders/${shippingModal.order._id}/shipping`, shippingForm);
      setShippingModal({ open: false, order: null });
      fetchOrders();
    } catch (err) {
      console.error('Failed to update shipping', err);
    }
  };

  const handleProcessReturn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!returnModal.order) return;
    try {
      await apiClient.post(`/orders/${returnModal.order._id}/return`, {
        reason: returnForm.reason,
        refundAmount: returnForm.refundAmount ? Number(returnForm.refundAmount) : undefined,
        restockOnReturn: returnForm.restockOnReturn,
      });
      setReturnModal({ open: false, order: null });
      fetchOrders();
    } catch (err) {
      console.error('Failed to process return', err);
    }
  };

  return (
    <div className="p-6 max-w-[1440px] mx-auto min-h-[90vh]">
      <div className="bg-gradient-to-r from-brand-primary to-brand-primary-dark text-white p-6 rounded-2xl shadow-lg mb-5 flex flex-wrap justify-between items-center gap-4">
        <div>
          <h1 className="m-0 mb-1 text-2xl font-bold flex items-center gap-2"><FiShoppingBag /> Orders & Fulfillment</h1>
          <p className="m-0 text-sm opacity-90">Atomic stock allocation, discounts & taxes, shipping tracking & returns</p>
        </div>
        <button
          onClick={() => setShowCreateModal(true)}
          className="bg-white text-brand-primary px-4 py-2.5 rounded-xl text-sm font-bold flex items-center gap-2 hover:bg-gray-100"
        >
          <FiPlus /> New Order
        </button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
        <div className="flex gap-2 overflow-x-auto pb-1">
          {ORDER_STATUSES.map((tab) => (
            <button
              key={tab}
              onClick={() => setActiveTab(tab)}
              className={`px-3.5 py-1.5 rounded-full text-xs font-bold capitalize whitespace-nowrap border ${
                activeTab === tab ? 'bg-brand-primary text-white border-brand-primary' : 'bg-white text-gray-600 border-gray-200'
              }`}
            >
              {tab.replace(/_/g, ' ')}
            </button>
          ))}
        </div>
        <div className="relative w-64">
          <FiSearch className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search order # or tracking..."
            className="w-full pl-9 pr-3 py-2 bg-white border border-gray-200 rounded-xl text-sm outline-none"
          />
        </div>
      </div>

      <div className="bg-white rounded-2xl shadow-sm border border-gray-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-gray-200 bg-gray-50 text-gray-500 text-xs uppercase">
                <th className="p-4">Order #</th>
                <th className="p-4">Customer</th>
                <th className="p-4">Date</th>
                <th className="p-4">Status</th>
                <th className="p-4">Items</th>
                <th className="p-4">Total</th>
                <th className="p-4">Tracking</th>
                <th className="p-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={8} className="p-8 text-center text-gray-400">Loading orders...</td></tr>
              ) : orders.length === 0 ? (
                <tr><td colSpan={8} className="p-8 text-center text-gray-400">No orders found.</td></tr>
              ) : (
                orders.map((order) => (
                  <tr key={order._id} className="border-b border-gray-100 hover:bg-gray-50/50">
                    <td className="p-4 font-bold text-brand-primary text-sm">{order.orderNumber || order._id.slice(-6)}</td>
                    <td className="p-4 text-sm font-medium text-gray-800">{order.customer?.name || 'Customer'}</td>
                    <td className="p-4 text-xs text-gray-500">{new Date(order.orderDate || order.createdAt).toLocaleDateString()}</td>
                    <td className="p-4">
                      <select
                        value={order.status}
                        onChange={(e) => handleStatusChange(order._id, e.target.value)}
                        className="text-xs font-bold border border-gray-200 rounded-lg px-2 py-1 bg-white capitalize"
                      >
                        {ORDER_STATUSES.filter((s) => s !== 'all').map((s) => (
                          <option key={s} value={s}>{s.replace(/_/g, ' ')}</option>
                        ))}
                      </select>
                    </td>
                    <td className="p-4 text-xs text-gray-600">{order.items?.length || 0} items</td>
                    <td className="p-4 text-sm font-bold text-gray-800">₹{Number(order.totalAmount || 0).toFixed(2)}</td>
                    <td className="p-4 text-xs text-gray-500">
                      {order.shipping?.trackingNumber ? `${order.shipping.carrier}: ${order.shipping.trackingNumber}` : '—'}
                    </td>
                    <td className="p-4 text-right space-x-2 whitespace-nowrap">
                      <button
                        onClick={() => {
                          setShippingForm({
                            carrier: order.shipping?.carrier || '',
                            trackingNumber: order.shipping?.trackingNumber || '',
                            trackingUrl: order.shipping?.trackingUrl || '',
                            status: 'shipped',
                          });
                          setShippingModal({ open: true, order });
                        }}
                        className="px-2.5 py-1 text-xs bg-blue-50 text-blue-700 font-bold rounded hover:bg-blue-100 inline-flex items-center gap-1"
                      >
                        <FiTruck size={11} /> Ship
                      </button>
                      <button
                        onClick={() => {
                          setReturnForm({ reason: '', refundAmount: String(order.totalAmount || 0), restockOnReturn: true });
                          setReturnModal({ open: true, order });
                        }}
                        className="px-2.5 py-1 text-xs bg-amber-50 text-amber-700 font-bold rounded hover:bg-amber-100 inline-flex items-center gap-1"
                      >
                        <FiRotateCcw size={11} /> Return
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create Order Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
          <form onSubmit={handleCreateOrder} className="bg-white rounded-2xl p-6 w-full max-w-lg space-y-3 shadow-xl">
            <h3 className="text-lg font-bold m-0">Create Order</h3>
            <select required value={orderForm.customer} onChange={(e) => setOrderForm({ ...orderForm, customer: e.target.value })} className="w-full p-2.5 border border-gray-200 rounded-lg text-sm">
              <option value="">Select Customer *</option>
              {customers.map((c) => <option key={c._id} value={c._id}>{c.name} ({c.email})</option>)}
            </select>
            <select value={orderForm.warehouse} onChange={(e) => setOrderForm({ ...orderForm, warehouse: e.target.value })} className="w-full p-2.5 border border-gray-200 rounded-lg text-sm">
              <option value="">Default Warehouse</option>
              {warehouses.map((w) => <option key={w._id} value={w._id}>{w.name}</option>)}
            </select>
            <div className="grid grid-cols-3 gap-2">
              <select required value={orderForm.product} onChange={(e) => setOrderForm({ ...orderForm, product: e.target.value })} className="col-span-2 p-2.5 border border-gray-200 rounded-lg text-sm">
                <option value="">Select Product *</option>
                {products.map((p) => <option key={p._id} value={p._id}>{p.title} (Stock: {p.quantity})</option>)}
              </select>
              <input type="number" min={1} required value={orderForm.quantity} onChange={(e) => setOrderForm({ ...orderForm, quantity: e.target.value })} className="p-2.5 border border-gray-200 rounded-lg text-sm" placeholder="Qty" />
            </div>
            <div className="grid grid-cols-3 gap-2">
              <select value={orderForm.discountType} onChange={(e) => setOrderForm({ ...orderForm, discountType: e.target.value })} className="p-2.5 border border-gray-200 rounded-lg text-sm">
                <option value="none">No Discount</option>
                <option value="percentage">% Discount</option>
                <option value="fixed">Fixed Discount</option>
              </select>
              <input type="number" min={0} placeholder="Discount Val" value={orderForm.discountValue} onChange={(e) => setOrderForm({ ...orderForm, discountValue: e.target.value })} className="p-2.5 border border-gray-200 rounded-lg text-sm" />
              <input type="number" min={0} placeholder="Tax %" value={orderForm.taxRate} onChange={(e) => setOrderForm({ ...orderForm, taxRate: e.target.value })} className="p-2.5 border border-gray-200 rounded-lg text-sm" />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowCreateModal(false)} className="px-4 py-2 text-sm text-gray-600 rounded-lg">Cancel</button>
              <button type="submit" className="px-4 py-2 text-sm font-bold text-white bg-brand-primary rounded-lg">Place Order</button>
            </div>
          </form>
        </div>
      )}

      {/* Shipping Modal */}
      {shippingModal.open && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
          <form onSubmit={handleSaveShipping} className="bg-white rounded-2xl p-6 w-full max-w-md space-y-3 shadow-xl">
            <h3 className="text-lg font-bold m-0">Update Shipping & Tracking</h3>
            <input required placeholder="Carrier (e.g. BlueDart, FedEx)" value={shippingForm.carrier} onChange={(e) => setShippingForm({ ...shippingForm, carrier: e.target.value })} className="w-full p-2.5 border border-gray-200 rounded-lg text-sm" />
            <input required placeholder="Tracking Number" value={shippingForm.trackingNumber} onChange={(e) => setShippingForm({ ...shippingForm, trackingNumber: e.target.value })} className="w-full p-2.5 border border-gray-200 rounded-lg text-sm" />
            <input placeholder="Tracking URL" value={shippingForm.trackingUrl} onChange={(e) => setShippingForm({ ...shippingForm, trackingUrl: e.target.value })} className="w-full p-2.5 border border-gray-200 rounded-lg text-sm" />
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShippingModal({ open: false, order: null })} className="px-4 py-2 text-sm text-gray-600 rounded-lg">Cancel</button>
              <button type="submit" className="px-4 py-2 text-sm font-bold text-white bg-brand-primary rounded-lg">Save Tracking</button>
            </div>
          </form>
        </div>
      )}

      {/* Return & Refund Modal */}
      {returnModal.open && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
          <form onSubmit={handleProcessReturn} className="bg-white rounded-2xl p-6 w-full max-w-md space-y-3 shadow-xl">
            <h3 className="text-lg font-bold m-0">Process Return & Refund</h3>
            <input required placeholder="Return Reason *" value={returnForm.reason} onChange={(e) => setReturnForm({ ...returnForm, reason: e.target.value })} className="w-full p-2.5 border border-gray-200 rounded-lg text-sm" />
            <input type="number" min={0} step="0.01" placeholder="Refund Amount" value={returnForm.refundAmount} onChange={(e) => setReturnForm({ ...returnForm, refundAmount: e.target.value })} className="w-full p-2.5 border border-gray-200 rounded-lg text-sm" />
            <label className="flex items-center gap-2 text-sm text-gray-700">
              <input type="checkbox" checked={returnForm.restockOnReturn} onChange={(e) => setReturnForm({ ...returnForm, restockOnReturn: e.target.checked })} />
              Atomically restock returned items into inventory
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setReturnModal({ open: false, order: null })} className="px-4 py-2 text-sm text-gray-600 rounded-lg">Cancel</button>
              <button type="submit" className="px-4 py-2 text-sm font-bold text-white bg-amber-600 rounded-lg">Process Return</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
