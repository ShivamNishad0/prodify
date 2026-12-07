'use client';

import React, { useState, useEffect, useCallback } from 'react';
import {
  FiSearch,
  FiDownload,
  FiPlus,
  FiDollarSign,
  FiFileText,
  FiCheckCircle,
  FiBell,
  FiRepeat,
  FiTruck,
  FiShield,
  FiXCircle,
} from 'react-icons/fi';
import apiClient, { downloadAuthenticatedFile } from '@/core/api/client';

export default function InvoicesManagement() {
  const [activeTab, setActiveTab] = useState<'invoices' | 'payments' | 'gst'>('invoices');
  const [invoices, setInvoices] = useState<any[]>([]);
  const [payments, setPayments] = useState<any[]>([]);
  const [reconciliation, setReconciliation] = useState<any | null>(null);
  const [gstReport, setGstReport] = useState<any | null>(null);
  const [customers, setCustomers] = useState<any[]>([]);

  const [searchTerm, setSearchTerm] = useState('');
  const [loading, setLoading] = useState(true);

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [invForm, setInvForm] = useState({
    customer: '',
    customerGstin: '',
    placeOfSupply: '',
    taxType: 'cgst_sgst',
    taxInclusive: false,
    dueDate: '',
    recurringEnabled: false,
    recurringFrequency: 'monthly',
    items: [{ description: '', hsnSac: '', qty: 1, unitPrice: 0, taxRate: 18 }],
  });

  const [paymentModal, setPaymentModal] = useState<{ open: boolean; invoice: any | null }>({ open: false, invoice: null });
  const [payForm, setPayForm] = useState({ amount: '', method: 'upi', gateway: 'manual', referenceId: '', notes: '' });

  const [ewayModal, setEwayModal] = useState<{ open: boolean; invoiceId: string | null }>({ open: false, invoiceId: null });
  const [ewayForm, setEwayForm] = useState({ transporterName: '', vehicleNumber: '', distanceKm: '50' });

  const fetchAll = useCallback(async () => {
    setLoading(true);
    try {
      const [invRes, custRes] = await Promise.all([
        apiClient.get('/invoices'),
        apiClient.get('/customers').catch(() => ({ data: [] })),
      ]);
      setInvoices(Array.isArray(invRes.data) ? invRes.data : []);
      setCustomers(Array.isArray(custRes.data) ? custRes.data : custRes.data?.customers || []);
    } catch (err) {
      console.error('Failed to fetch invoices', err);
    } finally {
      setLoading(false);
    }
  }, []);

  const fetchPaymentsAndRecon = async () => {
    try {
      const [pRes, rRes] = await Promise.all([
        apiClient.get('/payments'),
        apiClient.get('/payments/reconciliation/summary'),
      ]);
      setPayments(Array.isArray(pRes.data) ? pRes.data : []);
      setReconciliation(rRes.data);
    } catch (err) {
      console.error('Failed to fetch payments', err);
    }
  };

  const fetchGstReport = async () => {
    try {
      const res = await apiClient.get('/invoices/reports/gst');
      setGstReport(res.data);
    } catch (err) {
      console.error('Failed to fetch GST report', err);
    }
  };

  useEffect(() => {
    if (activeTab === 'invoices') fetchAll();
    if (activeTab === 'payments') fetchPaymentsAndRecon();
    if (activeTab === 'gst') fetchGstReport();
  }, [activeTab, fetchAll]);

  const handleCreateInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const nextRunDate = invForm.recurringEnabled ? new Date(Date.now() + 30 * 24 * 60 * 60 * 1000) : null;
      await apiClient.post('/invoices', {
        customer: invForm.customer,
        customerGstin: invForm.customerGstin,
        placeOfSupply: invForm.placeOfSupply,
        taxType: invForm.taxType,
        taxInclusive: invForm.taxInclusive,
        dueDate: invForm.dueDate || undefined,
        recurring: {
          enabled: invForm.recurringEnabled,
          frequency: invForm.recurringFrequency,
          nextRunDate,
        },
        items: invForm.items.map((i) => ({
          description: i.description || 'Item',
          hsnSac: i.hsnSac,
          qty: Number(i.qty) || 1,
          unitPrice: Number(i.unitPrice) || 0,
          taxRate: Number(i.taxRate) || 0,
        })),
      });
      setShowCreateModal(false);
      fetchAll();
    } catch (err) {
      console.error('Failed to create invoice', err);
    }
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!paymentModal.invoice) return;
    try {
      await apiClient.post('/payments', {
        invoice: paymentModal.invoice._id,
        amount: Number(payForm.amount),
        method: payForm.method,
        gateway: payForm.gateway,
        referenceId: payForm.referenceId,
        notes: payForm.notes,
      });
      setPaymentModal({ open: false, invoice: null });
      fetchAll();
    } catch (err) {
      console.error('Failed to record payment', err);
    }
  };

  const handleCreateNote = async (invoiceId: string, documentType: 'credit_note' | 'debit_note') => {
    try {
      await apiClient.post(`/invoices/${invoiceId}/note`, { documentType });
      fetchAll();
    } catch (err) {
      console.error('Failed to create note', err);
    }
  };

  const handleGenerateEInvoice = async (invoiceId: string) => {
    try {
      await apiClient.post(`/invoices/${invoiceId}/e-invoice`);
      fetchAll();
    } catch (err) {
      console.error('Failed to generate E-Invoice', err);
    }
  };

  const handleGenerateEWayBill = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ewayModal.invoiceId) return;
    try {
      await apiClient.post(`/invoices/${ewayModal.invoiceId}/e-way-bill`, {
        transporterName: ewayForm.transporterName,
        vehicleNumber: ewayForm.vehicleNumber,
        distanceKm: Number(ewayForm.distanceKm),
      });
      setEwayModal({ open: false, invoiceId: null });
      fetchAll();
    } catch (err) {
      console.error('Failed to generate E-Way Bill', err);
    }
  };

  const handleCancelInvoice = async (invoiceId: string) => {
    try {
      await apiClient.post(`/invoices/${invoiceId}/cancel`, { reason: 'Cancelled from Billing Console' });
      fetchAll();
    } catch (err) {
      console.error('Failed to cancel invoice', err);
    }
  };

  const downloadPDF = async (id: string, num: string) => {
    try {
      await downloadAuthenticatedFile(`/invoices/${id}/pdf`, `${num || id}.pdf`);
    } catch (err) {
      console.error('Failed to download invoice PDF', err);
    }
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'draft': return 'bg-gray-100 text-gray-800';
      case 'sent': return 'bg-blue-100 text-blue-800';
      case 'partially_paid': return 'bg-amber-100 text-amber-800';
      case 'paid': return 'bg-green-100 text-green-800';
      case 'overdue': return 'bg-red-100 text-red-800';
      case 'cancelled': return 'bg-gray-300 text-gray-800';
      default: return 'bg-gray-100 text-gray-800';
    }
  };

  const filteredInvoices = invoices.filter(
    (inv) =>
      inv.invoiceNumber?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      inv.customer?.name?.toLowerCase().includes(searchTerm.toLowerCase())
  );

  return (
    <div className="p-6 max-w-[1440px] mx-auto min-h-[90vh]">
      <div className="bg-gradient-to-r from-brand-primary to-brand-primary-dark text-white p-6 rounded-2xl shadow-lg mb-5 flex flex-wrap justify-between items-center gap-4">
        <div>
          <h1 className="m-0 mb-1 text-2xl font-bold">Invoices, GST & Payments</h1>
          <p className="m-0 text-sm opacity-90">Tax invoices, credit/debit notes, E-Invoice, E-Way Bill, partial payments & reconciliation</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={async () => { await apiClient.post('/invoices/send-overdue-reminders'); fetchAll(); }}
            className="bg-white/15 hover:bg-white/25 text-white px-3.5 py-2.5 rounded-xl text-sm font-semibold flex items-center gap-1.5"
          >
            <FiBell /> Overdue Reminders
          </button>
          <button
            onClick={async () => { await apiClient.post('/invoices/run-recurring'); fetchAll(); }}
            className="bg-white/15 hover:bg-white/25 text-white px-3.5 py-2.5 rounded-xl text-sm font-semibold flex items-center gap-1.5"
          >
            <FiRepeat /> Run Recurring
          </button>
          <button
            onClick={() => setShowCreateModal(true)}
            className="bg-white text-brand-primary px-4 py-2.5 rounded-xl text-sm font-bold flex items-center gap-2 hover:bg-gray-100"
          >
            <FiPlus /> Create Invoice
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-4 mb-5">
        <div className="flex gap-2 bg-white p-1.5 rounded-xl border border-gray-200 shadow-sm">
          <button onClick={() => setActiveTab('invoices')} className={`px-4 py-2 rounded-lg text-sm font-bold flex items-center gap-2 ${activeTab === 'invoices' ? 'bg-brand-primary text-white' : 'text-gray-600'}`}>
            <FiFileText /> Invoices & Notes
          </button>
          <button onClick={() => setActiveTab('payments')} className={`px-4 py-2 rounded-lg text-sm font-bold flex items-center gap-2 ${activeTab === 'payments' ? 'bg-brand-primary text-white' : 'text-gray-600'}`}>
            <FiDollarSign /> Payments & Reconciliation
          </button>
          <button onClick={() => setActiveTab('gst')} className={`px-4 py-2 rounded-lg text-sm font-bold flex items-center gap-2 ${activeTab === 'gst' ? 'bg-brand-primary text-white' : 'text-gray-600'}`}>
            <FiShield /> GST Report (GSTR-1)
          </button>
        </div>

        {activeTab === 'invoices' && (
          <div className="relative w-72">
            <FiSearch className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              className="w-full pl-9 pr-4 py-2 bg-white border border-gray-200 rounded-xl text-sm outline-none"
              placeholder="Search invoice # or customer..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>
        )}
      </div>

      {/* TAB 1: INVOICES */}
      {activeTab === 'invoices' && (
        <div className="bg-white rounded-2xl shadow-sm border border-gray-200 overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-gray-200 bg-gray-50 text-gray-500 text-xs uppercase">
                <th className="p-4">Number</th>
                <th className="p-4">Customer</th>
                <th className="p-4">GST</th>
                <th className="p-4">Total / Due</th>
                <th className="p-4">Status</th>
                <th className="p-4">Compliance</th>
                <th className="p-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={7} className="p-8 text-center text-gray-400">Loading invoices...</td></tr>
              ) : filteredInvoices.length === 0 ? (
                <tr><td colSpan={7} className="p-8 text-center text-gray-400">No invoices found.</td></tr>
              ) : (
                filteredInvoices.map((inv) => (
                  <tr key={inv._id} className="border-b border-gray-100 hover:bg-gray-50/50">
                    <td className="p-4 font-bold text-brand-primary text-sm">
                      {inv.invoiceNumber}
                      {inv.documentType !== 'invoice' && (
                        <div className="text-[10px] uppercase text-purple-600">{inv.documentType.replace(/_/g, ' ')}</div>
                      )}
                    </td>
                    <td className="p-4 text-sm font-medium text-gray-800">{inv.customer?.name || 'Customer'}</td>
                    <td className="p-4 text-xs text-gray-600">
                      {inv.taxType === 'cgst_sgst'
                        ? `CGST ₹${inv.cgst || 0} + SGST ₹${inv.sgst || 0}`
                        : inv.taxType === 'igst'
                        ? `IGST ₹${inv.igst || 0}`
                        : `₹${inv.taxAmount || 0}`}
                    </td>
                    <td className="p-4 text-sm">
                      <div className="font-bold text-gray-800">₹{Number(inv.totalAmount || 0).toFixed(2)}</div>
                      <div className="text-xs text-gray-500">Due: ₹{Number(inv.balanceDue ?? inv.totalAmount ?? 0).toFixed(2)}</div>
                    </td>
                    <td className="p-4">
                      <span className={`px-2.5 py-0.5 rounded-full text-xs font-bold capitalize ${getStatusBadge(inv.status)}`}>
                        {inv.status?.replace(/_/g, ' ')}
                      </span>
                    </td>
                    <td className="p-4 text-[11px] space-y-1">
                      {inv.eInvoice?.irn && <div className="text-emerald-700 font-semibold">IRN: {inv.eInvoice.irn.slice(0, 12)}...</div>}
                      {inv.eWayBill?.ewayBillNo && <div className="text-blue-700 font-semibold">EWB: {inv.eWayBill.ewayBillNo}</div>}
                      {!inv.eInvoice?.irn && !inv.eWayBill?.ewayBillNo && <span className="text-gray-400">—</span>}
                    </td>
                    <td className="p-4 text-right space-x-1 whitespace-nowrap">
                      {inv.status !== 'paid' && inv.status !== 'cancelled' && inv.documentType === 'invoice' && (
                        <button
                          onClick={() => {
                            setPayForm({ amount: String(inv.balanceDue ?? inv.totalAmount ?? 0), method: 'upi', gateway: 'manual', referenceId: '', notes: '' });
                            setPaymentModal({ open: true, invoice: inv });
                          }}
                          className="px-2 py-1 text-xs bg-emerald-50 text-emerald-700 font-bold rounded hover:bg-emerald-100"
                        >
                          Pay
                        </button>
                      )}
                      {inv.documentType === 'invoice' && (
                        <>
                          <button onClick={() => handleCreateNote(inv._id, 'credit_note')} className="px-2 py-1 text-xs bg-purple-50 text-purple-700 font-bold rounded hover:bg-purple-100">
                            +CN
                          </button>
                          <button onClick={() => handleCreateNote(inv._id, 'debit_note')} className="px-2 py-1 text-xs bg-indigo-50 text-indigo-700 font-bold rounded hover:bg-indigo-100">
                            +DN
                          </button>
                        </>
                      )}
                      {!inv.eInvoice?.irn && (
                        <button onClick={() => handleGenerateEInvoice(inv._id)} className="px-2 py-1 text-xs bg-blue-50 text-blue-700 font-bold rounded hover:bg-blue-100">
                          IRN
                        </button>
                      )}
                      {!inv.eWayBill?.ewayBillNo && (
                        <button onClick={() => setEwayModal({ open: true, invoiceId: inv._id })} className="px-2 py-1 text-xs bg-amber-50 text-amber-700 font-bold rounded hover:bg-amber-100 inline-flex items-center gap-0.5">
                          <FiTruck size={11} /> EWB
                        </button>
                      )}
                      <button onClick={() => downloadPDF(inv._id, inv.invoiceNumber)} className="px-2 py-1 text-xs bg-gray-100 text-gray-700 font-bold rounded hover:bg-gray-200 inline-flex items-center gap-1">
                        <FiDownload size={11} /> PDF
                      </button>
                      {inv.status !== 'cancelled' && (
                        <button onClick={() => handleCancelInvoice(inv._id)} className="p-1 text-gray-400 hover:text-red-500" title="Cancel">
                          <FiXCircle size={14} />
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* TAB 2: PAYMENTS & RECONCILIATION */}
      {activeTab === 'payments' && (
        <div className="space-y-5">
          {reconciliation && (
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              <div className="bg-white p-4 rounded-2xl border border-gray-200 shadow-sm">
                <div className="text-xs text-gray-500">Completed Payments</div>
                <div className="text-2xl font-bold text-emerald-600 mt-1">₹{reconciliation.totalCompleted}</div>
              </div>
              <div className="bg-white p-4 rounded-2xl border border-gray-200 shadow-sm">
                <div className="text-xs text-gray-500">Reconciled Amount</div>
                <div className="text-2xl font-bold text-blue-600 mt-1">₹{reconciliation.reconciledAmount}</div>
              </div>
              <div className="bg-white p-4 rounded-2xl border border-gray-200 shadow-sm">
                <div className="text-xs text-gray-500">Unreconciled Count</div>
                <div className="text-2xl font-bold text-amber-600 mt-1">{reconciliation.unreconciledCount}</div>
              </div>
              <div className="bg-white p-4 rounded-2xl border border-gray-200 shadow-sm">
                <div className="text-xs text-gray-500">Total Refunded</div>
                <div className="text-2xl font-bold text-red-600 mt-1">₹{reconciliation.totalRefunded}</div>
              </div>
            </div>
          )}

          <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-gray-50 border-b border-gray-200 text-xs uppercase text-gray-500">
                  <th className="p-4">Invoice</th>
                  <th className="p-4">Customer</th>
                  <th className="p-4">Method / Gateway</th>
                  <th className="p-4">Amount</th>
                  <th className="p-4">Status</th>
                  <th className="p-4">Reconciled</th>
                  <th className="p-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {payments.map((p) => (
                  <tr key={p._id} className="border-b border-gray-100">
                    <td className="p-4 font-bold text-sm text-brand-primary">{p.invoice?.invoiceNumber || '—'}</td>
                    <td className="p-4 text-sm text-gray-800">{p.customer?.name || 'Customer'}</td>
                    <td className="p-4 text-xs uppercase text-gray-600">{p.method} ({p.gateway})</td>
                    <td className="p-4 font-bold text-sm">₹{p.amount}</td>
                    <td className="p-4 text-xs capitalize">{p.status}</td>
                    <td className="p-4 text-xs">{p.reconciled ? <span className="text-emerald-600 font-bold">Yes</span> : 'Pending'}</td>
                    <td className="p-4 text-right space-x-2">
                      {!p.reconciled && p.status === 'completed' && (
                        <button
                          onClick={async () => { await apiClient.post(`/payments/${p._id}/reconcile`); fetchPaymentsAndRecon(); }}
                          className="px-2.5 py-1 bg-blue-50 text-blue-700 text-xs font-bold rounded hover:bg-blue-100 inline-flex items-center gap-1"
                        >
                          <FiCheckCircle size={11} /> Reconcile
                        </button>
                      )}
                      {p.status === 'completed' && (
                        <button
                          onClick={async () => { await apiClient.post(`/payments/${p._id}/refund`, { reason: 'Refunded from Finance' }); fetchPaymentsAndRecon(); }}
                          className="px-2.5 py-1 bg-red-50 text-red-700 text-xs font-bold rounded hover:bg-red-100"
                        >
                          Refund
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: GST REPORT */}
      {activeTab === 'gst' && gstReport && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
            <div className="bg-white p-4 rounded-2xl border border-gray-200 shadow-sm">
              <div className="text-xs text-gray-500">Taxable Value</div>
              <div className="text-2xl font-bold text-gray-800 mt-1">₹{gstReport.totalTaxable}</div>
            </div>
            <div className="bg-white p-4 rounded-2xl border border-gray-200 shadow-sm">
              <div className="text-xs text-gray-500">CGST</div>
              <div className="text-2xl font-bold text-blue-600 mt-1">₹{gstReport.totalCgst}</div>
            </div>
            <div className="bg-white p-4 rounded-2xl border border-gray-200 shadow-sm">
              <div className="text-xs text-gray-500">SGST</div>
              <div className="text-2xl font-bold text-indigo-600 mt-1">₹{gstReport.totalSgst}</div>
            </div>
            <div className="bg-white p-4 rounded-2xl border border-gray-200 shadow-sm">
              <div className="text-xs text-gray-500">IGST</div>
              <div className="text-2xl font-bold text-purple-600 mt-1">₹{gstReport.totalIgst}</div>
            </div>
            <div className="bg-white p-4 rounded-2xl border border-gray-200 shadow-sm">
              <div className="text-xs text-gray-500">B2B / B2C</div>
              <div className="text-2xl font-bold text-emerald-600 mt-1">{gstReport.b2bCount} / {gstReport.b2cCount}</div>
            </div>
          </div>

          <div className="bg-white p-5 rounded-2xl border border-gray-200 shadow-sm">
            <h3 className="text-base font-bold text-gray-800 mt-0 mb-3">HSN / SAC Summary</h3>
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-gray-200 text-xs uppercase text-gray-500">
                  <th className="py-2">HSN/SAC</th>
                  <th className="py-2">Qty</th>
                  <th className="py-2">Taxable Value</th>
                  <th className="py-2">Tax Amount</th>
                </tr>
              </thead>
              <tbody>
                {gstReport.hsnSummary?.map((h: any) => (
                  <tr key={h.hsnSac} className="border-b border-gray-100">
                    <td className="py-2 font-bold">{h.hsnSac}</td>
                    <td className="py-2">{h.qty}</td>
                    <td className="py-2">₹{Number(h.taxableValue || 0).toFixed(2)}</td>
                    <td className="py-2">₹{Number(h.taxAmount || 0).toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* CREATE INVOICE MODAL */}
      {showCreateModal && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
          <form onSubmit={handleCreateInvoice} className="bg-white rounded-2xl p-6 w-full max-w-xl space-y-3 shadow-xl">
            <h3 className="text-lg font-bold m-0">Create GST Tax Invoice</h3>
            <div className="grid grid-cols-2 gap-2">
              <select required value={invForm.customer} onChange={(e) => setInvForm({ ...invForm, customer: e.target.value })} className="p-2.5 border border-gray-200 rounded-lg text-sm">
                <option value="">Select Customer *</option>
                {customers.map((c) => <option key={c._id} value={c._id}>{c.name}</option>)}
              </select>
              <input placeholder="Customer GSTIN" value={invForm.customerGstin} onChange={(e) => setInvForm({ ...invForm, customerGstin: e.target.value.toUpperCase() })} className="p-2.5 border border-gray-200 rounded-lg text-sm uppercase" />
            </div>
            <div className="grid grid-cols-3 gap-2">
              <select value={invForm.taxType} onChange={(e) => setInvForm({ ...invForm, taxType: e.target.value })} className="p-2.5 border border-gray-200 rounded-lg text-sm">
                <option value="cgst_sgst">CGST + SGST</option>
                <option value="igst">IGST</option>
                <option value="none">No GST</option>
              </select>
              <input placeholder="Place of Supply Code" value={invForm.placeOfSupply} onChange={(e) => setInvForm({ ...invForm, placeOfSupply: e.target.value })} className="p-2.5 border border-gray-200 rounded-lg text-sm" />
              <input type="date" value={invForm.dueDate} onChange={(e) => setInvForm({ ...invForm, dueDate: e.target.value })} className="p-2.5 border border-gray-200 rounded-lg text-sm" />
            </div>
            <div className="grid grid-cols-12 gap-2">
              <input required placeholder="Item Description *" value={invForm.items[0].description} onChange={(e) => setInvForm({ ...invForm, items: [{ ...invForm.items[0], description: e.target.value }] })} className="col-span-5 p-2 border border-gray-200 rounded-lg text-xs" />
              <input placeholder="HSN/SAC" value={invForm.items[0].hsnSac} onChange={(e) => setInvForm({ ...invForm, items: [{ ...invForm.items[0], hsnSac: e.target.value }] })} className="col-span-2 p-2 border border-gray-200 rounded-lg text-xs" />
              <input type="number" min={1} value={invForm.items[0].qty} onChange={(e) => setInvForm({ ...invForm, items: [{ ...invForm.items[0], qty: Number(e.target.value) }] })} className="col-span-1 p-2 border border-gray-200 rounded-lg text-xs" />
              <input type="number" min={0} placeholder="Price" value={invForm.items[0].unitPrice} onChange={(e) => setInvForm({ ...invForm, items: [{ ...invForm.items[0], unitPrice: Number(e.target.value) }] })} className="col-span-2 p-2 border border-gray-200 rounded-lg text-xs" />
              <input type="number" min={0} placeholder="GST %" value={invForm.items[0].taxRate} onChange={(e) => setInvForm({ ...invForm, items: [{ ...invForm.items[0], taxRate: Number(e.target.value) }] })} className="col-span-2 p-2 border border-gray-200 rounded-lg text-xs" />
            </div>
            <div className="flex flex-wrap gap-4 text-xs text-gray-700">
              <label className="flex items-center gap-1.5">
                <input type="checkbox" checked={invForm.taxInclusive} onChange={(e) => setInvForm({ ...invForm, taxInclusive: e.target.checked })} />
                GST-Inclusive Pricing
              </label>
              <label className="flex items-center gap-1.5">
                <input type="checkbox" checked={invForm.recurringEnabled} onChange={(e) => setInvForm({ ...invForm, recurringEnabled: e.target.checked })} />
                Recurring Invoice
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowCreateModal(false)} className="px-4 py-2 text-sm text-gray-600 rounded-lg">Cancel</button>
              <button type="submit" className="px-4 py-2 text-sm font-bold text-white bg-brand-primary rounded-lg">Create Invoice</button>
            </div>
          </form>
        </div>
      )}

      {/* RECORD PAYMENT MODAL */}
      {paymentModal.open && paymentModal.invoice && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
          <form onSubmit={handleRecordPayment} className="bg-white rounded-2xl p-6 w-full max-w-md space-y-3 shadow-xl">
            <h3 className="text-lg font-bold m-0">Record Payment — {paymentModal.invoice.invoiceNumber}</h3>
            <input type="number" step="0.01" min="0.01" required placeholder="Amount *" value={payForm.amount} onChange={(e) => setPayForm({ ...payForm, amount: e.target.value })} className="w-full p-2.5 border border-gray-200 rounded-lg text-sm" />
            <div className="grid grid-cols-2 gap-2">
              <select value={payForm.method} onChange={(e) => setPayForm({ ...payForm, method: e.target.value })} className="p-2.5 border border-gray-200 rounded-lg text-sm">
                <option value="upi">UPI</option>
                <option value="card">Card</option>
                <option value="net_banking">Net Banking</option>
                <option value="bank_transfer">Bank Transfer</option>
                <option value="cash">Cash</option>
              </select>
              <select value={payForm.gateway} onChange={(e) => setPayForm({ ...payForm, gateway: e.target.value })} className="p-2.5 border border-gray-200 rounded-lg text-sm">
                <option value="manual">Manual</option>
                <option value="razorpay">Razorpay</option>
                <option value="stripe">Stripe</option>
                <option value="upi_intent">UPI Intent</option>
              </select>
            </div>
            <input placeholder="UTR / Transaction Reference ID" value={payForm.referenceId} onChange={(e) => setPayForm({ ...payForm, referenceId: e.target.value })} className="w-full p-2.5 border border-gray-200 rounded-lg text-sm" />
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setPaymentModal({ open: false, invoice: null })} className="px-4 py-2 text-sm text-gray-600 rounded-lg">Cancel</button>
              <button type="submit" className="px-4 py-2 text-sm font-bold text-white bg-emerald-600 rounded-lg">Record Payment</button>
            </div>
          </form>
        </div>
      )}

      {/* E-WAY BILL MODAL */}
      {ewayModal.open && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
          <form onSubmit={handleGenerateEWayBill} className="bg-white rounded-2xl p-6 w-full max-w-md space-y-3 shadow-xl">
            <h3 className="text-lg font-bold m-0">Generate E-Way Bill</h3>
            <input required placeholder="Transporter Name *" value={ewayForm.transporterName} onChange={(e) => setEwayForm({ ...ewayForm, transporterName: e.target.value })} className="w-full p-2.5 border border-gray-200 rounded-lg text-sm" />
            <input required placeholder="Vehicle Number (e.g. MH12AB1234) *" value={ewayForm.vehicleNumber} onChange={(e) => setEwayForm({ ...ewayForm, vehicleNumber: e.target.value.toUpperCase() })} className="w-full p-2.5 border border-gray-200 rounded-lg text-sm uppercase" />
            <input type="number" min={1} required placeholder="Distance (km)" value={ewayForm.distanceKm} onChange={(e) => setEwayForm({ ...ewayForm, distanceKm: e.target.value })} className="w-full p-2.5 border border-gray-200 rounded-lg text-sm" />
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setEwayModal({ open: false, invoiceId: null })} className="px-4 py-2 text-sm text-gray-600 rounded-lg">Cancel</button>
              <button type="submit" className="px-4 py-2 text-sm font-bold text-white bg-brand-primary rounded-lg">Generate E-Way Bill</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
