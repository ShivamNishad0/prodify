'use client';

import React, { useEffect, useState } from 'react';
import apiClient, { downloadAuthenticatedFile } from '@/core/api/client';
import { FiPlus, FiDownload, FiArrowRight, FiFileText, FiTrash2 } from 'react-icons/fi';

export default function QuotationsManagement() {
    const [quotations, setQuotations] = useState<any[]>([]);
    const [customers, setCustomers] = useState<any[]>([]);
    const [loading, setLoading] = useState(true);
    const [showModal, setShowModal] = useState(false);
    const [form, setForm] = useState({
        customer: '',
        description: '',
        qty: 1,
        unitPrice: 0,
        taxRate: 18,
        taxType: 'cgst_sgst',
        discount: 0,
        terms: 'Payment due within 14 days.',
    });

    const fetchData = async () => {
        setLoading(true);
        try {
            const [qRes, cRes] = await Promise.all([
                apiClient.get('/quotations'),
                apiClient.get('/customers'),
            ]);
            setQuotations(Array.isArray(qRes.data) ? qRes.data : qRes.data?.data || []);
            setCustomers(Array.isArray(cRes.data) ? cRes.data : []);
        } catch (err) {
            console.error('Failed to load quotations', err);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchData();
    }, []);

    const handleCreate = async (e: React.FormEvent) => {
        e.preventDefault();
        try {
            await apiClient.post('/quotations', {
                customer: form.customer,
                taxType: form.taxType,
                discount: Number(form.discount) || 0,
                terms: form.terms,
                items: [{
                    description: form.description || 'CRM Service / Product',
                    qty: Number(form.qty) || 1,
                    unitPrice: Number(form.unitPrice) || 0,
                    taxRate: Number(form.taxRate) || 0,
                }],
            });
            setShowModal(false);
            fetchData();
        } catch (err) {
            console.error('Failed to create quotation', err);
        }
    };

    const handleConvert = async (id: string) => {
        try {
            await apiClient.post(`/quotations/${id}/convert-to-order`);
            fetchData();
        } catch (err) {
            console.error('Failed to convert quotation', err);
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
            console.error('Failed to archive quotation', err);
        }
    };

    return (
        <div className="p-7.5 max-w-[1200px] mx-auto min-h-[85vh]">
            <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
                <div>
                    <h1 className="text-2xl font-bold text-gray-800 m-0 flex items-center gap-2">
                        <FiFileText className="text-brand-primary" /> Quotations & Proposals
                    </h1>
                    <p className="text-sm text-gray-500 mt-1">Create GST-ready quotes, export PDFs, and convert to orders in one click</p>
                </div>
                <button
                    onClick={() => setShowModal(true)}
                    className="inline-flex items-center gap-2 px-4 py-2.5 bg-brand-primary text-white rounded-xl text-sm font-bold shadow hover:opacity-90"
                >
                    <FiPlus /> New Quotation
                </button>
            </div>

            <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-x-auto">
                {loading ? (
                    <div className="p-10 text-center text-gray-400 text-sm">Loading quotations...</div>
                ) : quotations.length === 0 ? (
                    <div className="p-10 text-center text-gray-400 text-sm">No quotations yet. Create your first proposal!</div>
                ) : (
                    <table className="w-full text-left text-sm">
                        <thead className="bg-gray-50 text-gray-500 text-xs uppercase">
                            <tr>
                                <th className="p-4">Quote #</th>
                                <th className="p-4">Customer</th>
                                <th className="p-4">Tax Type</th>
                                <th className="p-4">Total</th>
                                <th className="p-4">Status</th>
                                <th className="p-4 text-right">Actions</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-100">
                            {quotations.map((q) => (
                                <tr key={q._id} className="hover:bg-gray-50/50">
                                    <td className="p-4 font-bold text-gray-800">{q.quotationNumber}</td>
                                    <td className="p-4 text-gray-700">{q.customer?.name || '—'}</td>
                                    <td className="p-4 text-xs uppercase text-gray-500">{q.taxType}</td>
                                    <td className="p-4 font-semibold text-gray-800">₹{(q.totalAmount || 0).toLocaleString()}</td>
                                    <td className="p-4">
                                        <span className={`px-2.5 py-1 rounded-full text-xs font-bold uppercase ${q.status === 'accepted' ? 'bg-emerald-100 text-emerald-700' : 'bg-blue-50 text-blue-700'}`}>
                                            {q.status}
                                        </span>
                                    </td>
                                    <td className="p-4 text-right space-x-2 whitespace-nowrap">
                                        <button
                                            onClick={() => handleDownloadPdf(q._id, q.quotationNumber)}
                                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold border border-gray-200 rounded-lg hover:bg-gray-100"
                                        >
                                            <FiDownload /> PDF
                                        </button>
                                        {!q.convertedOrder && (
                                            <button
                                                onClick={() => handleConvert(q._id)}
                                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold text-white bg-emerald-600 rounded-lg hover:bg-emerald-700"
                                            >
                                                Convert to Order <FiArrowRight />
                                            </button>
                                        )}
                                        <button
                                            onClick={() => handleDelete(q._id)}
                                            className="p-1.5 text-gray-400 hover:text-red-500 rounded-lg"
                                            title="Archive"
                                        >
                                            <FiTrash2 />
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
                    <form onSubmit={handleCreate} className="bg-white rounded-2xl p-6 w-full max-w-md space-y-3 shadow-xl">
                        <h2 className="text-lg font-bold text-gray-800 m-0">New Quotation</h2>
                        <select required value={form.customer} onChange={(e) => setForm({ ...form, customer: e.target.value })} className="w-full p-2.5 border border-gray-200 rounded-lg text-sm">
                            <option value="">Select Customer *</option>
                            {customers.map((c) => <option key={c._id} value={c._id}>{c.name} ({c.email})</option>)}
                        </select>
                        <input required placeholder="Line Item Description *" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className="w-full p-2.5 border border-gray-200 rounded-lg text-sm" />
                        <div className="grid grid-cols-3 gap-2">
                            <input type="number" min={1} placeholder="Qty" value={form.qty} onChange={(e) => setForm({ ...form, qty: Number(e.target.value) })} className="p-2.5 border border-gray-200 rounded-lg text-sm" />
                            <input type="number" min={0} placeholder="Unit Price" value={form.unitPrice} onChange={(e) => setForm({ ...form, unitPrice: Number(e.target.value) })} className="p-2.5 border border-gray-200 rounded-lg text-sm" />
                            <input type="number" min={0} placeholder="GST %" value={form.taxRate} onChange={(e) => setForm({ ...form, taxRate: Number(e.target.value) })} className="p-2.5 border border-gray-200 rounded-lg text-sm" />
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                            <select value={form.taxType} onChange={(e) => setForm({ ...form, taxType: e.target.value })} className="p-2.5 border border-gray-200 rounded-lg text-sm">
                                <option value="cgst_sgst">CGST + SGST</option>
                                <option value="igst">IGST</option>
                                <option value="none">No Tax</option>
                            </select>
                            <input type="number" min={0} placeholder="Discount" value={form.discount} onChange={(e) => setForm({ ...form, discount: Number(e.target.value) })} className="p-2.5 border border-gray-200 rounded-lg text-sm" />
                        </div>
                        <textarea placeholder="Terms & Conditions" value={form.terms} onChange={(e) => setForm({ ...form, terms: e.target.value })} className="w-full p-2.5 border border-gray-200 rounded-lg text-sm h-20" />
                        <div className="flex justify-end gap-2 pt-2">
                            <button type="button" onClick={() => setShowModal(false)} className="px-4 py-2 text-sm text-gray-600 rounded-lg hover:bg-gray-100">Cancel</button>
                            <button type="submit" className="px-4 py-2 text-sm font-bold text-white bg-brand-primary rounded-lg">Create Quote</button>
                        </div>
                    </form>
                </div>
            )}
        </div>
    );
}
