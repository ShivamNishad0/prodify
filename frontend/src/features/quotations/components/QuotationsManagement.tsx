'use client';

import React, { useEffect, useState } from 'react';
import apiClient, { downloadAuthenticatedFile } from '@/core/api/client';
import {
  FiPlus,
  FiDownload,
  FiArrowRight,
  FiFileText,
  FiTrash2,
  FiSend,
  FiCheck,
  FiX,
  FiCheckCircle,
} from 'react-icons/fi';

export default function QuotationsManagement() {
  const [quotations, setQuotations] = useState<any[]>([]);
  const [customers, setCustomers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);

  const [form, setForm] = useState({
    customer: '',
    customerGstin: '',
    placeOfSupply: '',
    taxType: 'cgst_sgst',
    taxInclusive: false,
    discount: 0,
    shipping: 0,
    validUntil: '',
    requireApproval: false,
    terms: 'Payment due within 14 days.',
    items: [{ description: '', hsnSac: '', qty: 1, unitPrice: 0, taxRate: 18 }],
  });

  const fetchData = async () => {
    setLoading(true);
    try {
      const [qRes, cRes] = await Promise.all([apiClient.get('/quotations'), apiClient.get('/customers')]);
      setQuotations(Array.isArray(qRes.data) ? qRes.data : qRes.data?.data || []);
      setCustomers(Array.isArray(cRes.data) ? cRes.data : cRes.data?.customers || []);
    } catch (err) {
      console.error('Failed to load quotations', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  const addLineItem = () => {
    setForm((prev) => ({
      ...prev,
      items: [...prev.items, { description: '', hsnSac: '', qty: 1, unitPrice: 0, taxRate: 18 }],
    }));
  };

  const updateLineItem = (idx: number, key: string, value: any) => {
    setForm((prev) => {
      const next = [...prev.items];
      next[idx] = { ...next[idx], [key]: value };
      return { ...prev, items: next };
    });
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiClient.post('/quotations', {
        ...form,
        discount: Number(form.discount) || 0,
        shipping: Number(form.shipping) || 0,
        validUntil: form.validUntil || undefined,
        items: form.items.map((i) => ({
          description: i.description || 'Item',
          hsnSac: i.hsnSac,
          qty: Number(i.qty) || 1,
          unitPrice: Number(i.unitPrice) || 0,
          taxRate: Number(i.taxRate) || 0,
        })),
      });
      setShowModal(false);
      fetchData();
    } catch (err) {
      console.error('Failed to create quotation', err);
    }
  };

  const handleAction = async (id: string, endpoint: string) => {
    try {
      await apiClient.post(`/quotations/${id}/${endpoint}`);
      fetchData();
    } catch (err) {
      console.error(`Quotation action ${endpoint} failed`, err);
    }
  };

  const handleDownloadPdf = async (id: string, num: string) => {
    try {
      await downloadAuthenticatedFile(`/quotations/${id}/pdf`, `${num || 'quotation'}.pdf`);
    } catch (err) {
      console.error('Failed to download quotation PDF', err);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await apiClient.delete(`/quotations/${id}`);
      fetchData();
    } catch (err) {
      console.error('Failed to delete quotation', err);
    }
  };

  return (
    <div className="p-6 max-w-[1400px] mx-auto min-h-[85vh]">
      <div className="bg-gradient-to-r from-brand-primary to-brand-primary-dark text-white p-6 rounded-2xl shadow-lg mb-6 flex flex-wrap justify-between items-center gap-4">
        <div>
          <h1 className="m-0 mb-1 text-2xl font-bold flex items-center gap-2">
            <FiFileText /> Quotations & GST Estimates
          </h1>
          <p className="m-0 text-sm opacity-90">Line-item GST, approvals, PDF sharing, acceptance & order/invoice conversion</p>
        </div>
        <button
          onClick={() => setShowModal(true)}
          className="inline-flex items-center gap-2 px-4 py-2.5 bg-white text-brand-primary rounded-xl text-sm font-bold shadow hover:bg-gray-100"
        >
          <FiPlus /> New Quotation
        </button>
      </div>

      <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-x-auto">
        {loading ? (
          <div className="p-10 text-center text-gray-400 text-sm">Loading quotations...</div>
        ) : quotations.length === 0 ? (
          <div className="p-10 text-center text-gray-400 text-sm">No quotations yet. Create one to get started.</div>
        ) : (
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-gray-50 border-b border-gray-200 text-xs uppercase text-gray-500">
                <th className="p-4">Quote #</th>
                <th className="p-4">Customer</th>
                <th className="p-4">GST</th>
                <th className="p-4">Total</th>
                <th className="p-4">Status</th>
                <th className="p-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {quotations.map((q) => (
                <tr key={q._id} className="border-b border-gray-100 hover:bg-gray-50/50">
                  <td className="p-4 font-bold text-brand-primary text-sm">
                    {q.quotationNumber}
                    <div className="text-[10px] text-gray-400">Rev {q.revisionNumber || 1}</div>
                  </td>
                  <td className="p-4 text-sm font-medium text-gray-800">
                    {q.customer?.name || 'Customer'}
                    {q.customerGstin && <div className="text-[10px] text-gray-400">GSTIN: {q.customerGstin}</div>}
                  </td>
                  <td className="p-4 text-xs text-gray-600">
                    {q.taxType === 'cgst_sgst'
                      ? `CGST ₹${q.cgst || 0} + SGST ₹${q.sgst || 0}`
                      : q.taxType === 'igst'
                      ? `IGST ₹${q.igst || 0}`
                      : 'No Tax'}
                  </td>
                  <td className="p-4 font-bold text-gray-800 text-sm">₹{Number(q.totalAmount || 0).toFixed(2)}</td>
                  <td className="p-4">
                    <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-gray-100 text-gray-700 capitalize">
                      {q.status?.replace(/_/g, ' ')}
                    </span>
                  </td>
                  <td className="p-4 text-right space-x-1.5 whitespace-nowrap">
                    {q.status === 'pending_approval' && (
                      <button onClick={() => handleAction(q._id, 'approve')} className="px-2.5 py-1 text-xs bg-indigo-50 text-indigo-700 font-bold rounded hover:bg-indigo-100 inline-flex items-center gap-1">
                        <FiCheckCircle size={11} /> Approve
                      </button>
                    )}
                    {(q.status === 'draft' || q.status === 'approved') && (
                      <button onClick={() => handleAction(q._id, 'send')} className="px-2.5 py-1 text-xs bg-blue-50 text-blue-700 font-bold rounded hover:bg-blue-100 inline-flex items-center gap-1">
                        <FiSend size={11} /> Send
                      </button>
                    )}
                    {q.status === 'sent' && (
                      <>
                        <button onClick={() => handleAction(q._id, 'accept')} className="px-2 py-1 text-xs bg-emerald-50 text-emerald-700 font-bold rounded hover:bg-emerald-100 inline-flex items-center gap-1">
                          <FiCheck size={11} /> Accept
                        </button>
                        <button onClick={() => handleAction(q._id, 'reject')} className="px-2 py-1 text-xs bg-red-50 text-red-700 font-bold rounded hover:bg-red-100 inline-flex items-center gap-1">
                          <FiX size={11} /> Reject
                        </button>
                      </>
                    )}
                    {!q.convertedOrder && (
                      <button onClick={() => handleAction(q._id, 'convert-to-order')} className="px-2.5 py-1 text-xs bg-purple-50 text-purple-700 font-bold rounded hover:bg-purple-100 inline-flex items-center gap-1">
                        <FiArrowRight size={11} /> Order
                      </button>
                    )}
                    {!q.convertedInvoice && (
                      <button onClick={() => handleAction(q._id, 'convert-to-invoice')} className="px-2.5 py-1 text-xs bg-amber-50 text-amber-700 font-bold rounded hover:bg-amber-100 inline-flex items-center gap-1">
                        <FiArrowRight size={11} /> Invoice
                      </button>
                    )}
                    <button onClick={() => handleDownloadPdf(q._id, q.quotationNumber)} className="px-2.5 py-1 text-xs bg-gray-100 text-gray-700 font-bold rounded hover:bg-gray-200 inline-flex items-center gap-1">
                      <FiDownload size={11} /> PDF
                    </button>
                    <button onClick={() => handleDelete(q._id)} className="p-1 text-gray-400 hover:text-red-500">
                      <FiTrash2 size={14} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {showModal && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
          <form onSubmit={handleCreate} className="bg-white rounded-2xl p-6 w-full max-w-2xl space-y-3 shadow-xl max-h-[88vh] overflow-y-auto">
            <h2 className="text-lg font-bold text-gray-800 m-0">Create GST Quotation</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              <select required value={form.customer} onChange={(e) => setForm({ ...form, customer: e.target.value })} className="p-2.5 border border-gray-200 rounded-lg text-sm">
                <option value="">Select Customer *</option>
                {customers.map((c) => <option key={c._id} value={c._id}>{c.name}</option>)}
              </select>
              <input placeholder="Customer GSTIN (optional)" value={form.customerGstin} onChange={(e) => setForm({ ...form, customerGstin: e.target.value.toUpperCase() })} className="p-2.5 border border-gray-200 rounded-lg text-sm uppercase" />
            </div>

            <div className="grid grid-cols-3 gap-2">
              <select value={form.taxType} onChange={(e) => setForm({ ...form, taxType: e.target.value })} className="p-2.5 border border-gray-200 rounded-lg text-sm">
                <option value="cgst_sgst">CGST + SGST (Intra-State)</option>
                <option value="igst">IGST (Inter-State)</option>
                <option value="none">No GST</option>
              </select>
              <input placeholder="Place of Supply Code (e.g. 27)" value={form.placeOfSupply} onChange={(e) => setForm({ ...form, placeOfSupply: e.target.value })} className="p-2.5 border border-gray-200 rounded-lg text-sm" />
              <input type="date" value={form.validUntil} onChange={(e) => setForm({ ...form, validUntil: e.target.value })} className="p-2.5 border border-gray-200 rounded-lg text-sm" />
            </div>

            <div className="space-y-2">
              <div className="flex justify-between items-center">
                <span className="text-xs font-bold text-gray-600 uppercase">Line Items</span>
                <button type="button" onClick={addLineItem} className="text-xs font-bold text-brand-primary">+ Add Item</button>
              </div>
              {form.items.map((item, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-2">
                  <input required placeholder="Description *" value={item.description} onChange={(e) => updateLineItem(idx, 'description', e.target.value)} className="col-span-5 p-2 border border-gray-200 rounded-lg text-xs" />
                  <input placeholder="HSN/SAC" value={item.hsnSac} onChange={(e) => updateLineItem(idx, 'hsnSac', e.target.value)} className="col-span-2 p-2 border border-gray-200 rounded-lg text-xs" />
                  <input type="number" min={1} placeholder="Qty" value={item.qty} onChange={(e) => updateLineItem(idx, 'qty', e.target.value)} className="col-span-1 p-2 border border-gray-200 rounded-lg text-xs" />
                  <input type="number" min={0} placeholder="Price" value={item.unitPrice} onChange={(e) => updateLineItem(idx, 'unitPrice', e.target.value)} className="col-span-2 p-2 border border-gray-200 rounded-lg text-xs" />
                  <input type="number" min={0} placeholder="GST %" value={item.taxRate} onChange={(e) => updateLineItem(idx, 'taxRate', e.target.value)} className="col-span-2 p-2 border border-gray-200 rounded-lg text-xs" />
                </div>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <input type="number" min={0} placeholder="Discount ₹" value={form.discount} onChange={(e) => setForm({ ...form, discount: Number(e.target.value) })} className="p-2.5 border border-gray-200 rounded-lg text-sm" />
              <input type="number" min={0} placeholder="Shipping ₹" value={form.shipping} onChange={(e) => setForm({ ...form, shipping: Number(e.target.value) })} className="p-2.5 border border-gray-200 rounded-lg text-sm" />
            </div>

            <div className="flex flex-wrap gap-4 text-xs text-gray-700">
              <label className="flex items-center gap-1.5">
                <input type="checkbox" checked={form.taxInclusive} onChange={(e) => setForm({ ...form, taxInclusive: e.target.checked })} />
                Prices are GST-Inclusive
              </label>
              <label className="flex items-center gap-1.5">
                <input type="checkbox" checked={form.requireApproval} onChange={(e) => setForm({ ...form, requireApproval: e.target.checked })} />
                Require Manager Approval
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowModal(false)} className="px-4 py-2 text-sm text-gray-600 rounded-lg hover:bg-gray-100">Cancel</button>
              <button type="submit" className="px-4 py-2 text-sm font-bold text-white bg-brand-primary rounded-lg">Create Quotation</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
