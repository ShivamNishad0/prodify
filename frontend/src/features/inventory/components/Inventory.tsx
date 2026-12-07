'use client';

import React, { useState, useEffect, useCallback } from 'react';
import {
  FiPackage,
  FiAlertTriangle,
  FiDownload,
  FiPlus,
  FiClock,
  FiTruck,
  FiRepeat,
  FiLayers,
  FiUsers,
  FiShoppingCart,
  FiCheck,
  FiTrash2,
} from 'react-icons/fi';
import apiClient from '@/core/api/client';

export default function Inventory() {
  const [activeTab, setActiveTab] = useState<'stock' | 'warehouses' | 'suppliers' | 'pos'>('stock');
  const [items, setItems] = useState<any[]>([]);
  const [lowStockItems, setLowStockItems] = useState<any[]>([]);
  const [warehouses, setWarehouses] = useState<any[]>([]);
  const [suppliers, setSuppliers] = useState<any[]>([]);
  const [purchaseOrders, setPurchaseOrders] = useState<any[]>([]);
  const [products, setProducts] = useState<any[]>([]);
  const [selectedWarehouse, setSelectedWarehouse] = useState('all');
  const [loading, setLoading] = useState(true);

  const [adjustModal, setAdjustModal] = useState<{ isOpen: boolean; itemId: string | null; type: 'adjust' | 'restock' | 'reserve' }>({
    isOpen: false,
    itemId: null,
    type: 'adjust',
  });
  const [adjustQty, setAdjustQty] = useState('');
  const [adjustReason, setAdjustReason] = useState('');

  const [transferModal, setTransferModal] = useState<{ isOpen: boolean; fromId: string | null }>({ isOpen: false, fromId: null });
  const [transferForm, setTransferForm] = useState({ toWarehouseId: '', quantity: '', reason: '' });

  const [historyModal, setHistoryModal] = useState<{ isOpen: boolean; history: any[]; itemName: string }>({
    isOpen: false,
    history: [],
    itemName: '',
  });

  const [showAddStockModal, setShowAddStockModal] = useState(false);
  const [stockForm, setStockForm] = useState({
    product: '',
    warehouse: '',
    quantity: '0',
    reorderPoint: '10',
    reorderQuantity: '50',
    sku: '',
    supplierRef: '',
  });

  const [warehouseForm, setWarehouseForm] = useState({ name: '', code: '', city: '', country: '', isDefault: false });
  const [supplierForm, setSupplierForm] = useState({ name: '', contactPerson: '', email: '', phone: '', paymentTerms: 'Net 30', leadTimeDays: 7 });
  const [poForm, setPoForm] = useState({ supplier: '', warehouse: '', product: '', orderedQuantity: '10', unitCost: '0', notes: '' });

  const fetchAll = useCallback(async () => {
    setLoading(true);
    try {
      const [allRes, lowRes, whRes, supRes, poRes, prodRes] = await Promise.all([
        apiClient.get('/inventory', { params: selectedWarehouse !== 'all' ? { warehouse: selectedWarehouse } : {} }),
        apiClient.get('/inventory/low-stock'),
        apiClient.get('/inventory/warehouses').catch(() => ({ data: [] })),
        apiClient.get('/inventory/suppliers').catch(() => ({ data: [] })),
        apiClient.get('/inventory/purchase-orders').catch(() => ({ data: [] })),
        apiClient.get('/products', { params: { limit: 100 } }).catch(() => ({ data: { products: [] } })),
      ]);
      setItems(Array.isArray(allRes.data) ? allRes.data : []);
      setLowStockItems(Array.isArray(lowRes.data) ? lowRes.data : []);
      setWarehouses(Array.isArray(whRes.data) ? whRes.data : []);
      setSuppliers(Array.isArray(supRes.data) ? supRes.data : []);
      setPurchaseOrders(Array.isArray(poRes.data) ? poRes.data : []);
      setProducts(Array.isArray(prodRes.data?.products) ? prodRes.data.products : []);
    } catch (err) {
      console.error('Failed to fetch inventory data', err);
    } finally {
      setLoading(false);
    }
  }, [selectedWarehouse]);

  useEffect(() => {
    fetchAll();
  }, [fetchAll]);

  const handleAdjustSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (adjustModal.type === 'restock') {
        await apiClient.post(`/inventory/${adjustModal.itemId}/restock`, { quantity: Number(adjustQty), reason: adjustReason });
      } else if (adjustModal.type === 'reserve') {
        await apiClient.post(`/inventory/${adjustModal.itemId}/reserve`, { quantity: Number(adjustQty), reason: adjustReason });
      } else {
        await apiClient.post(`/inventory/${adjustModal.itemId}/adjust`, { quantityOffset: Number(adjustQty), reason: adjustReason });
      }
      setAdjustModal({ isOpen: false, itemId: null, type: 'adjust' });
      setAdjustQty('');
      setAdjustReason('');
      fetchAll();
    } catch (err) {
      console.error(err);
    }
  };

  const handleTransferSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiClient.post('/inventory/transfer', {
        fromInventoryId: transferModal.fromId,
        toWarehouseId: transferForm.toWarehouseId,
        quantity: Number(transferForm.quantity),
        reason: transferForm.reason,
      });
      setTransferModal({ isOpen: false, fromId: null });
      setTransferForm({ toWarehouseId: '', quantity: '', reason: '' });
      fetchAll();
    } catch (err) {
      console.error('Transfer failed', err);
    }
  };

  const handleCreateStock = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiClient.post('/inventory', {
        ...stockForm,
        warehouse: stockForm.warehouse || undefined,
        supplierRef: stockForm.supplierRef || undefined,
        quantity: Number(stockForm.quantity),
        reorderPoint: Number(stockForm.reorderPoint),
        reorderQuantity: Number(stockForm.reorderQuantity),
      });
      setShowAddStockModal(false);
      fetchAll();
    } catch (err) {
      console.error('Failed to add stock record', err);
    }
  };

  const handleCreateWarehouse = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiClient.post('/inventory/warehouses', {
        name: warehouseForm.name,
        code: warehouseForm.code,
        isDefault: warehouseForm.isDefault,
        address: { city: warehouseForm.city, country: warehouseForm.country },
      });
      setWarehouseForm({ name: '', code: '', city: '', country: '', isDefault: false });
      fetchAll();
    } catch (err) {
      console.error('Failed to create warehouse', err);
    }
  };

  const handleCreateSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiClient.post('/inventory/suppliers', supplierForm);
      setSupplierForm({ name: '', contactPerson: '', email: '', phone: '', paymentTerms: 'Net 30', leadTimeDays: 7 });
      fetchAll();
    } catch (err) {
      console.error('Failed to create supplier', err);
    }
  };

  const handleCreatePo = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiClient.post('/inventory/purchase-orders', {
        supplier: poForm.supplier,
        warehouse: poForm.warehouse || undefined,
        notes: poForm.notes,
        items: [
          {
            product: poForm.product,
            orderedQuantity: Number(poForm.orderedQuantity),
            unitCost: Number(poForm.unitCost),
          },
        ],
      });
      setPoForm({ supplier: '', warehouse: '', product: '', orderedQuantity: '10', unitCost: '0', notes: '' });
      fetchAll();
    } catch (err) {
      console.error('Failed to create purchase order', err);
    }
  };

  const handleReceivePo = async (poId: string) => {
    try {
      await apiClient.post(`/inventory/purchase-orders/${poId}/receive`, {});
      fetchAll();
    } catch (err) {
      console.error('Failed to receive PO', err);
    }
  };

  const handleViewHistory = async (itemId: string, itemName: string) => {
    try {
      const res = await apiClient.get(`/inventory/${itemId}/history`);
      setHistoryModal({ isOpen: true, history: res.data, itemName });
    } catch (err) {
      console.error(err);
    }
  };

  const downloadCSV = () => {
    const headers = ['Product', 'SKU', 'Warehouse', 'Quantity', 'Reserved', 'Reorder Point'];
    const csvContent =
      'data:text/csv;charset=utf-8,' +
      headers.join(',') +
      '\n' +
      items
        .map((item) =>
          [
            `"${item.product?.title || item.product?.name || ''}"`,
            `"${item.sku || item.product?.sku || ''}"`,
            `"${item.warehouse?.name || item.location || 'Default'}"`,
            item.quantity,
            item.reservedQuantity || 0,
            item.reorderPoint,
          ].join(',')
        )
        .join('\n');

    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `inventory_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div className="p-6 max-w-[1440px] mx-auto min-h-[90vh]">
      <div className="bg-gradient-to-r from-brand-primary to-brand-primary-dark text-white p-6 rounded-2xl shadow-lg mb-5 flex flex-wrap justify-between items-center gap-4">
        <div>
          <h1 className="m-0 mb-1 text-2xl font-bold">Inventory, Warehouses & Procurement</h1>
          <p className="m-0 text-sm opacity-90">Multi-warehouse stock, atomic reservations, transfers, suppliers & purchase orders</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={downloadCSV}
            className="bg-white/20 hover:bg-white/30 text-white px-4 py-2.5 rounded-xl text-sm font-bold flex items-center gap-2 transition"
          >
            <FiDownload /> Export CSV
          </button>
          <button
            onClick={() => setShowAddStockModal(true)}
            className="bg-white text-brand-primary px-4 py-2.5 rounded-xl text-sm font-bold flex items-center gap-2 hover:bg-gray-100 transition"
          >
            <FiPlus /> Add Stock Record
          </button>
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-4 mb-5">
        <div className="flex flex-wrap gap-2 bg-white p-1.5 rounded-xl border border-gray-200 shadow-sm">
          <button
            onClick={() => setActiveTab('stock')}
            className={`px-4 py-2 rounded-lg text-sm font-bold flex items-center gap-2 ${activeTab === 'stock' ? 'bg-brand-primary text-white' : 'text-gray-600'}`}
          >
            <FiPackage /> Stock & Movements
          </button>
          <button
            onClick={() => setActiveTab('warehouses')}
            className={`px-4 py-2 rounded-lg text-sm font-bold flex items-center gap-2 ${activeTab === 'warehouses' ? 'bg-brand-primary text-white' : 'text-gray-600'}`}
          >
            <FiLayers /> Warehouses ({warehouses.length})
          </button>
          <button
            onClick={() => setActiveTab('suppliers')}
            className={`px-4 py-2 rounded-lg text-sm font-bold flex items-center gap-2 ${activeTab === 'suppliers' ? 'bg-brand-primary text-white' : 'text-gray-600'}`}
          >
            <FiUsers /> Suppliers ({suppliers.length})
          </button>
          <button
            onClick={() => setActiveTab('pos')}
            className={`px-4 py-2 rounded-lg text-sm font-bold flex items-center gap-2 ${activeTab === 'pos' ? 'bg-brand-primary text-white' : 'text-gray-600'}`}
          >
            <FiShoppingCart /> Purchase Orders ({purchaseOrders.length})
          </button>
        </div>

        {activeTab === 'stock' && (
          <select
            value={selectedWarehouse}
            onChange={(e) => setSelectedWarehouse(e.target.value)}
            className="px-3 py-2 bg-white border border-gray-200 rounded-xl text-sm"
          >
            <option value="all">All Warehouses</option>
            {warehouses.map((w) => (
              <option key={w._id} value={w._id}>{w.name} ({w.code})</option>
            ))}
          </select>
        )}
      </div>

      {/* Low Stock Alert */}
      {activeTab === 'stock' && lowStockItems.length > 0 && (
        <div className="bg-red-50 border-l-4 border-red-500 p-4 rounded-xl mb-5 flex items-start gap-3">
          <FiAlertTriangle className="text-red-500 text-xl mt-0.5 shrink-0" />
          <div>
            <h3 className="text-red-800 font-bold m-0 text-sm">Low Stock Alert ({lowStockItems.length} items at or below reorder point)</h3>
            <p className="text-red-700 text-xs mt-1 mb-0">
              {lowStockItems.map((i) => `${i.product?.title || i.product?.name || 'Item'} (${i.quantity} left)`).join(' • ')}
            </p>
          </div>
        </div>
      )}

      {/* TAB 1: STOCK */}
      {activeTab === 'stock' && (
        <div className="bg-white rounded-2xl shadow-sm border border-gray-200 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-gray-50 border-b border-gray-200 text-gray-500 text-xs uppercase">
                  <th className="p-4">Product</th>
                  <th className="p-4">SKU</th>
                  <th className="p-4">Warehouse</th>
                  <th className="p-4">On Hand</th>
                  <th className="p-4">Reserved</th>
                  <th className="p-4">Available</th>
                  <th className="p-4">Reorder Pt</th>
                  <th className="p-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr><td colSpan={8} className="p-8 text-center text-gray-400">Loading inventory...</td></tr>
                ) : items.length === 0 ? (
                  <tr><td colSpan={8} className="p-8 text-center text-gray-400">No inventory records yet.</td></tr>
                ) : (
                  items.map((item) => {
                    const available = Math.max(0, (item.quantity || 0) - (item.reservedQuantity || 0));
                    const isLow = item.quantity <= item.reorderPoint;
                    return (
                      <tr key={item._id} className="border-b border-gray-100 hover:bg-gray-50/60">
                        <td className="p-4 font-bold text-gray-800 text-sm">{item.product?.title || item.product?.name || 'Product'}</td>
                        <td className="p-4 text-xs text-gray-500">{item.sku || item.variantSku || item.product?.sku || '—'}</td>
                        <td className="p-4 text-xs text-gray-600">{item.warehouse?.name || item.location || 'Default'}</td>
                        <td className="p-4">
                          <span className={`px-2 py-0.5 rounded-full text-xs font-bold ${isLow ? 'bg-red-100 text-red-700' : 'bg-green-100 text-green-700'}`}>
                            {item.quantity}
                          </span>
                        </td>
                        <td className="p-4 text-xs font-semibold text-amber-700">{item.reservedQuantity || 0}</td>
                        <td className="p-4 text-xs font-bold text-gray-800">{available}</td>
                        <td className="p-4 text-xs text-gray-500">{item.reorderPoint}</td>
                        <td className="p-4 text-right space-x-1.5 whitespace-nowrap">
                          <button
                            onClick={() => setAdjustModal({ isOpen: true, itemId: item._id, type: 'restock' })}
                            className="px-2.5 py-1 text-xs bg-blue-50 text-blue-700 font-bold rounded hover:bg-blue-100"
                          >
                            Restock
                          </button>
                          <button
                            onClick={() => setAdjustModal({ isOpen: true, itemId: item._id, type: 'adjust' })}
                            className="px-2.5 py-1 text-xs bg-gray-100 text-gray-700 font-bold rounded hover:bg-gray-200"
                          >
                            Adjust
                          </button>
                          <button
                            onClick={() => setAdjustModal({ isOpen: true, itemId: item._id, type: 'reserve' })}
                            className="px-2.5 py-1 text-xs bg-amber-50 text-amber-700 font-bold rounded hover:bg-amber-100"
                          >
                            Reserve
                          </button>
                          {warehouses.length > 1 && (
                            <button
                              onClick={() => setTransferModal({ isOpen: true, fromId: item._id })}
                              className="px-2.5 py-1 text-xs bg-indigo-50 text-indigo-700 font-bold rounded hover:bg-indigo-100 inline-flex items-center gap-1"
                            >
                              <FiRepeat size={11} /> Transfer
                            </button>
                          )}
                          <button
                            onClick={() => handleViewHistory(item._id, item.product?.title || item.product?.name || 'Item')}
                            className="px-2 py-1 text-xs text-gray-500 hover:text-brand-primary"
                            title="Movement History"
                          >
                            <FiClock />
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: WAREHOUSES */}
      {activeTab === 'warehouses' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <form onSubmit={handleCreateWarehouse} className="bg-white p-5 rounded-2xl border border-gray-200 shadow-sm space-y-3 h-fit">
            <h3 className="text-base font-bold text-gray-800 m-0">Add Warehouse</h3>
            <input required placeholder="Warehouse Name *" value={warehouseForm.name} onChange={(e) => setWarehouseForm({ ...warehouseForm, name: e.target.value })} className="w-full p-2.5 border border-gray-200 rounded-lg text-sm" />
            <input required placeholder="Code (e.g. WH-MUM) *" value={warehouseForm.code} onChange={(e) => setWarehouseForm({ ...warehouseForm, code: e.target.value })} className="w-full p-2.5 border border-gray-200 rounded-lg text-sm uppercase" />
            <div className="grid grid-cols-2 gap-2">
              <input placeholder="City" value={warehouseForm.city} onChange={(e) => setWarehouseForm({ ...warehouseForm, city: e.target.value })} className="p-2.5 border border-gray-200 rounded-lg text-sm" />
              <input placeholder="Country" value={warehouseForm.country} onChange={(e) => setWarehouseForm({ ...warehouseForm, country: e.target.value })} className="p-2.5 border border-gray-200 rounded-lg text-sm" />
            </div>
            <button type="submit" className="w-full py-2.5 bg-brand-primary text-white rounded-xl text-sm font-bold">Save Warehouse</button>
          </form>

          <div className="lg:col-span-2 bg-white p-5 rounded-2xl border border-gray-200 shadow-sm space-y-3">
            <h3 className="text-base font-bold text-gray-800 m-0">Warehouses</h3>
            {warehouses.map((w) => (
              <div key={w._id} className="p-3.5 rounded-xl border border-gray-100 bg-gray-50 flex justify-between items-center">
                <div>
                  <div className="font-bold text-gray-800 text-sm">{w.name} <span className="text-xs text-brand-primary font-mono">({w.code})</span></div>
                  <div className="text-xs text-gray-500">{[w.address?.city, w.address?.country].filter(Boolean).join(', ') || 'No address set'}</div>
                </div>
                <button
                  onClick={async () => { await apiClient.delete(`/inventory/warehouses/${w._id}`); fetchAll(); }}
                  className="text-gray-400 hover:text-red-500 p-1"
                >
                  <FiTrash2 />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 3: SUPPLIERS */}
      {activeTab === 'suppliers' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <form onSubmit={handleCreateSupplier} className="bg-white p-5 rounded-2xl border border-gray-200 shadow-sm space-y-3 h-fit">
            <h3 className="text-base font-bold text-gray-800 m-0">Add Supplier</h3>
            <input required placeholder="Supplier Name *" value={supplierForm.name} onChange={(e) => setSupplierForm({ ...supplierForm, name: e.target.value })} className="w-full p-2.5 border border-gray-200 rounded-lg text-sm" />
            <input placeholder="Contact Person" value={supplierForm.contactPerson} onChange={(e) => setSupplierForm({ ...supplierForm, contactPerson: e.target.value })} className="w-full p-2.5 border border-gray-200 rounded-lg text-sm" />
            <input type="email" placeholder="Email" value={supplierForm.email} onChange={(e) => setSupplierForm({ ...supplierForm, email: e.target.value })} className="w-full p-2.5 border border-gray-200 rounded-lg text-sm" />
            <input placeholder="Phone" value={supplierForm.phone} onChange={(e) => setSupplierForm({ ...supplierForm, phone: e.target.value })} className="w-full p-2.5 border border-gray-200 rounded-lg text-sm" />
            <button type="submit" className="w-full py-2.5 bg-brand-primary text-white rounded-xl text-sm font-bold">Save Supplier</button>
          </form>

          <div className="lg:col-span-2 bg-white p-5 rounded-2xl border border-gray-200 shadow-sm space-y-3">
            <h3 className="text-base font-bold text-gray-800 m-0">Suppliers</h3>
            {suppliers.map((s) => (
              <div key={s._id} className="p-3.5 rounded-xl border border-gray-100 bg-gray-50 flex justify-between items-center">
                <div>
                  <div className="font-bold text-gray-800 text-sm">{s.name}</div>
                  <div className="text-xs text-gray-500">{s.contactPerson} • {s.email} • {s.paymentTerms}</div>
                </div>
                <button
                  onClick={async () => { await apiClient.delete(`/inventory/suppliers/${s._id}`); fetchAll(); }}
                  className="text-gray-400 hover:text-red-500 p-1"
                >
                  <FiTrash2 />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 4: PURCHASE ORDERS */}
      {activeTab === 'pos' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <form onSubmit={handleCreatePo} className="bg-white p-5 rounded-2xl border border-gray-200 shadow-sm space-y-3 h-fit">
            <h3 className="text-base font-bold text-gray-800 m-0">Create Purchase Order</h3>
            <select required value={poForm.supplier} onChange={(e) => setPoForm({ ...poForm, supplier: e.target.value })} className="w-full p-2.5 border border-gray-200 rounded-lg text-sm">
              <option value="">Select Supplier *</option>
              {suppliers.map((s) => <option key={s._id} value={s._id}>{s.name}</option>)}
            </select>
            <select value={poForm.warehouse} onChange={(e) => setPoForm({ ...poForm, warehouse: e.target.value })} className="w-full p-2.5 border border-gray-200 rounded-lg text-sm">
              <option value="">Target Warehouse (Optional)</option>
              {warehouses.map((w) => <option key={w._id} value={w._id}>{w.name}</option>)}
            </select>
            <select required value={poForm.product} onChange={(e) => setPoForm({ ...poForm, product: e.target.value })} className="w-full p-2.5 border border-gray-200 rounded-lg text-sm">
              <option value="">Select Product *</option>
              {products.map((p) => <option key={p._id} value={p._id}>{p.title} ({p.sku || 'No SKU'})</option>)}
            </select>
            <div className="grid grid-cols-2 gap-2">
              <input type="number" min={1} required placeholder="Qty *" value={poForm.orderedQuantity} onChange={(e) => setPoForm({ ...poForm, orderedQuantity: e.target.value })} className="p-2.5 border border-gray-200 rounded-lg text-sm" />
              <input type="number" min={0} step="0.01" required placeholder="Unit Cost *" value={poForm.unitCost} onChange={(e) => setPoForm({ ...poForm, unitCost: e.target.value })} className="p-2.5 border border-gray-200 rounded-lg text-sm" />
            </div>
            <button type="submit" className="w-full py-2.5 bg-brand-primary text-white rounded-xl text-sm font-bold">Issue Purchase Order</button>
          </form>

          <div className="lg:col-span-2 bg-white p-5 rounded-2xl border border-gray-200 shadow-sm space-y-3">
            <h3 className="text-base font-bold text-gray-800 m-0">Purchase Orders</h3>
            {purchaseOrders.map((po) => (
              <div key={po._id} className="p-4 rounded-xl border border-gray-100 bg-gray-50 flex flex-wrap justify-between items-center gap-3">
                <div>
                  <div className="font-bold text-gray-800 text-sm flex items-center gap-2">
                    {po.poNumber}
                    <span className="px-2 py-0.5 rounded bg-indigo-100 text-indigo-700 text-[10px] uppercase font-bold">{po.status.replace(/_/g, ' ')}</span>
                  </div>
                  <div className="text-xs text-gray-500 mt-1">
                    Supplier: {po.supplier?.name} • Warehouse: {po.warehouse?.name || 'Default'} • Total: ₹{po.totalAmount}
                  </div>
                </div>
                {po.status !== 'received' && po.status !== 'cancelled' && (
                  <button
                    onClick={() => handleReceivePo(po._id)}
                    className="px-3 py-1.5 bg-emerald-600 text-white text-xs font-bold rounded-lg flex items-center gap-1 hover:bg-emerald-700"
                  >
                    <FiCheck /> Receive Stock
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Adjust / Restock / Reserve Modal */}
      {adjustModal.isOpen && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
          <form onSubmit={handleAdjustSubmit} className="bg-white rounded-2xl p-6 w-full max-w-md space-y-3 shadow-xl">
            <h3 className="text-lg font-bold capitalize m-0">{adjustModal.type} Stock</h3>
            <input
              type="number"
              required
              placeholder={adjustModal.type === 'adjust' ? 'Quantity Offset (e.g. -5 or 10)' : 'Quantity *'}
              value={adjustQty}
              onChange={(e) => setAdjustQty(e.target.value)}
              className="w-full p-2.5 border border-gray-200 rounded-lg text-sm"
            />
            <input
              placeholder="Reason / Reference"
              value={adjustReason}
              onChange={(e) => setAdjustReason(e.target.value)}
              className="w-full p-2.5 border border-gray-200 rounded-lg text-sm"
            />
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setAdjustModal({ isOpen: false, itemId: null, type: 'adjust' })} className="px-4 py-2 text-sm text-gray-600 rounded-lg">Cancel</button>
              <button type="submit" className="px-4 py-2 text-sm font-bold text-white bg-brand-primary rounded-lg">Confirm</button>
            </div>
          </form>
        </div>
      )}

      {/* Transfer Modal */}
      {transferModal.isOpen && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
          <form onSubmit={handleTransferSubmit} className="bg-white rounded-2xl p-6 w-full max-w-md space-y-3 shadow-xl">
            <h3 className="text-lg font-bold m-0 flex items-center gap-2"><FiTruck /> Transfer Between Warehouses</h3>
            <select required value={transferForm.toWarehouseId} onChange={(e) => setTransferForm({ ...transferForm, toWarehouseId: e.target.value })} className="w-full p-2.5 border border-gray-200 rounded-lg text-sm">
              <option value="">Select Target Warehouse *</option>
              {warehouses.map((w) => <option key={w._id} value={w._id}>{w.name} ({w.code})</option>)}
            </select>
            <input type="number" min={1} required placeholder="Quantity to Transfer *" value={transferForm.quantity} onChange={(e) => setTransferForm({ ...transferForm, quantity: e.target.value })} className="w-full p-2.5 border border-gray-200 rounded-lg text-sm" />
            <input placeholder="Transfer Note" value={transferForm.reason} onChange={(e) => setTransferForm({ ...transferForm, reason: e.target.value })} className="w-full p-2.5 border border-gray-200 rounded-lg text-sm" />
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setTransferModal({ isOpen: false, fromId: null })} className="px-4 py-2 text-sm text-gray-600 rounded-lg">Cancel</button>
              <button type="submit" className="px-4 py-2 text-sm font-bold text-white bg-brand-primary rounded-lg">Transfer</button>
            </div>
          </form>
        </div>
      )}

      {/* Add Stock Record Modal */}
      {showAddStockModal && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
          <form onSubmit={handleCreateStock} className="bg-white rounded-2xl p-6 w-full max-w-md space-y-3 shadow-xl">
            <h3 className="text-lg font-bold m-0">Add Inventory Record</h3>
            <select required value={stockForm.product} onChange={(e) => setStockForm({ ...stockForm, product: e.target.value })} className="w-full p-2.5 border border-gray-200 rounded-lg text-sm">
              <option value="">Select Product *</option>
              {products.map((p) => <option key={p._id} value={p._id}>{p.title}</option>)}
            </select>
            <select value={stockForm.warehouse} onChange={(e) => setStockForm({ ...stockForm, warehouse: e.target.value })} className="w-full p-2.5 border border-gray-200 rounded-lg text-sm">
              <option value="">Default Warehouse</option>
              {warehouses.map((w) => <option key={w._id} value={w._id}>{w.name}</option>)}
            </select>
            <div className="grid grid-cols-3 gap-2">
              <input type="number" min={0} placeholder="Qty" value={stockForm.quantity} onChange={(e) => setStockForm({ ...stockForm, quantity: e.target.value })} className="p-2.5 border border-gray-200 rounded-lg text-sm" />
              <input type="number" min={0} placeholder="Reorder Pt" value={stockForm.reorderPoint} onChange={(e) => setStockForm({ ...stockForm, reorderPoint: e.target.value })} className="p-2.5 border border-gray-200 rounded-lg text-sm" />
              <input type="number" min={1} placeholder="Reorder Qty" value={stockForm.reorderQuantity} onChange={(e) => setStockForm({ ...stockForm, reorderQuantity: e.target.value })} className="p-2.5 border border-gray-200 rounded-lg text-sm" />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowAddStockModal(false)} className="px-4 py-2 text-sm text-gray-600 rounded-lg">Cancel</button>
              <button type="submit" className="px-4 py-2 text-sm font-bold text-white bg-brand-primary rounded-lg">Create</button>
            </div>
          </form>
        </div>
      )}

      {/* History Modal */}
      {historyModal.isOpen && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl p-6 w-full max-w-lg space-y-3 shadow-xl max-h-[80vh] overflow-y-auto">
            <div className="flex justify-between items-center">
              <h3 className="text-lg font-bold m-0">Stock History — {historyModal.itemName}</h3>
              <button onClick={() => setHistoryModal({ isOpen: false, history: [], itemName: '' })} className="text-sm font-bold text-gray-500">✕</button>
            </div>
            <div className="space-y-2">
              {[...historyModal.history].reverse().map((h: any, idx: number) => (
                <div key={idx} className="p-3 rounded-xl bg-gray-50 border border-gray-100 flex justify-between text-xs">
                  <div>
                    <span className="font-bold uppercase text-brand-primary">{h.type}</span> • {h.reason || 'Movement'}
                    <div className="text-gray-400 mt-0.5">{new Date(h.date).toLocaleString()}</div>
                  </div>
                  <span className="font-bold text-gray-800 text-sm">{h.quantity > 0 ? `+${h.quantity}` : h.quantity}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
