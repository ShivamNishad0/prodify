'use client';

import React, { useEffect, useState } from 'react';
import apiClient from '@/core/api/client';
import { FiPlus, FiSearch, FiTrash2, FiGlobe, FiBriefcase } from 'react-icons/fi';

interface Account {
    _id: string;
    name: string;
    gstin?: string;
    industry?: string;
    website?: string;
    phone?: string;
    annualRevenue?: number;
    healthScore?: number;
}

export default function AccountsManagement() {
    const [accounts, setAccounts] = useState<Account[]>([]);
    const [search, setSearch] = useState('');
    const [loading, setLoading] = useState(true);
    const [showModal, setShowModal] = useState(false);
    const [form, setForm] = useState({
        name: '',
        gstin: '',
        industry: '',
        website: '',
        phone: '',
        annualRevenue: '',
    });

    const fetchAccounts = async (q = '') => {
        setLoading(true);
        try {
            const res = await apiClient.get(`/accounts${q ? `?search=${encodeURIComponent(q)}` : ''}`);
            setAccounts(Array.isArray(res.data) ? res.data : res.data?.data || []);
        } catch (err) {
            console.error('Failed to load accounts', err);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchAccounts();
    }, []);

    const handleCreate = async (e: React.FormEvent) => {
        e.preventDefault();
        try {
            await apiClient.post('/accounts', {
                ...form,
                annualRevenue: Number(form.annualRevenue) || 0,
            });
            setForm({ name: '', gstin: '', industry: '', website: '', phone: '', annualRevenue: '' });
            setShowModal(false);
            fetchAccounts(search);
        } catch (err) {
            console.error('Failed to create account', err);
        }
    };

    const handleDelete = async (id: string) => {
        try {
            await apiClient.delete(`/accounts/${id}`);
            fetchAccounts(search);
        } catch (err) {
            console.error('Failed to archive account', err);
        }
    };

    return (
        <div className="p-7.5 max-w-[1200px] mx-auto min-h-[85vh]">
            <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
                <div>
                    <h1 className="text-2xl font-bold text-gray-800 m-0 flex items-center gap-2">
                        <FiBriefcase className="text-brand-primary" /> Accounts (Companies)
                    </h1>
                    <p className="text-sm text-gray-500 mt-1">Manage B2B organizations, GSTIN, revenue, and account health</p>
                </div>
                <button
                    onClick={() => setShowModal(true)}
                    className="inline-flex items-center gap-2 px-4 py-2.5 bg-brand-primary text-white rounded-xl text-sm font-bold shadow hover:opacity-90"
                >
                    <FiPlus /> New Account
                </button>
            </div>

            <div className="mb-5 flex gap-3">
                <div className="relative flex-1 max-w-md">
                    <FiSearch className="absolute left-3.5 top-3 text-gray-400" />
                    <input
                        type="text"
                        value={search}
                        onChange={(e) => {
                            setSearch(e.target.value);
                            fetchAccounts(e.target.value);
                        }}
                        placeholder="Search accounts by name, industry, or GSTIN..."
                        className="w-full pl-10 pr-4 py-2.5 bg-white border border-gray-200 rounded-xl text-sm outline-none focus:border-brand-primary"
                    />
                </div>
            </div>

            {loading ? (
                <div className="p-10 text-center text-gray-400 text-sm">Loading accounts...</div>
            ) : accounts.length === 0 ? (
                <div className="p-10 bg-white rounded-2xl border border-gray-100 text-center text-gray-400 text-sm">
                    No accounts found. Create your first B2B account or convert a lead with a company name.
                </div>
            ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    {accounts.map((acc) => (
                        <div key={acc._id} className="bg-white p-5 rounded-2xl border border-gray-100 shadow-sm flex flex-col justify-between gap-3">
                            <div>
                                <div className="flex items-start justify-between gap-2">
                                    <h3 className="font-bold text-gray-800 text-base m-0">{acc.name}</h3>
                                    <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700">
                                        Health: {acc.healthScore ?? 80}%
                                    </span>
                                </div>
                                {acc.industry && <p className="text-xs text-gray-500 mt-1">{acc.industry}</p>}
                                {acc.gstin && <p className="text-xs text-gray-500 mt-1">GSTIN: <span className="font-mono">{acc.gstin}</span></p>}
                                {acc.website && (
                                    <p className="text-xs text-brand-primary mt-1 flex items-center gap-1 truncate">
                                        <FiGlobe /> {acc.website}
                                    </p>
                                )}
                            </div>
                            <div className="pt-3 border-t border-gray-100 flex items-center justify-between text-xs text-gray-500">
                                <span>Revenue: ₹{(acc.annualRevenue || 0).toLocaleString()}</span>
                                <button
                                    onClick={() => handleDelete(acc._id)}
                                    className="p-1.5 text-gray-400 hover:text-red-500 rounded-lg"
                                    title="Archive Account"
                                >
                                    <FiTrash2 />
                                </button>
                            </div>
                        </div>
                    ))}
                </div>
            )}

            {showModal && (
                <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
                    <form onSubmit={handleCreate} className="bg-white rounded-2xl p-6 w-full max-w-md space-y-4 shadow-xl">
                        <h2 className="text-lg font-bold text-gray-800 m-0">Create New Account</h2>
                        <input required placeholder="Company Name *" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="w-full p-2.5 border border-gray-200 rounded-lg text-sm" />
                        <input placeholder="Industry (e.g. SaaS, Manufacturing)" value={form.industry} onChange={(e) => setForm({ ...form, industry: e.target.value })} className="w-full p-2.5 border border-gray-200 rounded-lg text-sm" />
                        <input placeholder="GSTIN" value={form.gstin} onChange={(e) => setForm({ ...form, gstin: e.target.value })} className="w-full p-2.5 border border-gray-200 rounded-lg text-sm" />
                        <input placeholder="Website (https://...)" value={form.website} onChange={(e) => setForm({ ...form, website: e.target.value })} className="w-full p-2.5 border border-gray-200 rounded-lg text-sm" />
                        <input placeholder="Phone" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="w-full p-2.5 border border-gray-200 rounded-lg text-sm" />
                        <input type="number" placeholder="Annual Revenue" value={form.annualRevenue} onChange={(e) => setForm({ ...form, annualRevenue: e.target.value })} className="w-full p-2.5 border border-gray-200 rounded-lg text-sm" />
                        <div className="flex justify-end gap-2 pt-2">
                            <button type="button" onClick={() => setShowModal(false)} className="px-4 py-2 text-sm text-gray-600 rounded-lg hover:bg-gray-100">Cancel</button>
                            <button type="submit" className="px-4 py-2 text-sm font-bold text-white bg-brand-primary rounded-lg">Save Account</button>
                        </div>
                    </form>
                </div>
            )}
        </div>
    );
}
