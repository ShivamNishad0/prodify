'use client';

import React, { useEffect, useState } from 'react';
import apiClient from '@/core/api/client';
import {
    FiPlus, FiSearch, FiTrash2, FiGlobe, FiBriefcase,
    FiEdit2, FiX, FiStar, FiActivity
} from 'react-icons/fi';

const EMPTY_FORM = {
    name: '',
    gstin: '',
    industry: '',
    website: '',
    phone: '',
    annualRevenue: '',
    employeeCount: '',
    parentAccount: '',
    owner: '',
    healthScore: '80',
};

export default function AccountsManagement() {
    const [accounts, setAccounts] = useState<any[]>([]);
    const [users, setUsers] = useState<any[]>([]);
    const [search, setSearch] = useState('');
    const [loading, setLoading] = useState(true);

    const [showModal, setShowModal] = useState(false);
    const [editing, setEditing] = useState<any>(null);
    const [form, setForm] = useState({ ...EMPTY_FORM });
    const [formError, setFormError] = useState('');

    // Account 360° Modal
    const [detailAccount, setDetailAccount] = useState<any>(null);
    const [activeTab, setActiveTab] = useState<'hierarchy' | 'contacts' | 'deals' | 'activity'>('hierarchy');
    const [activityType, setActivityType] = useState('meeting');
    const [activityDesc, setActivityDesc] = useState('');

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
        apiClient.get('/auth/users')
            .then((res) => setUsers(Array.isArray(res.data) ? res.data : []))
            .catch(() => setUsers([]));
    }, []);

    const openCreate = () => {
        setEditing(null);
        setForm({ ...EMPTY_FORM });
        setFormError('');
        setShowModal(true);
    };

    const openEdit = (acc: any) => {
        setEditing(acc);
        setForm({
            name: acc.name || '',
            gstin: acc.gstin || '',
            industry: acc.industry || '',
            website: acc.website || '',
            phone: acc.phone || '',
            annualRevenue: acc.annualRevenue ? String(acc.annualRevenue) : '',
            employeeCount: acc.employeeCount || '',
            parentAccount: acc.parentAccount?._id || acc.parentAccount || '',
            owner: acc.owner?._id || acc.owner || '',
            healthScore: String(acc.healthScore ?? 80),
        });
        setFormError('');
        setShowModal(true);
    };

    const handleSave = async (e: React.FormEvent) => {
        e.preventDefault();
        setFormError('');
        try {
            const payload = {
                ...form,
                annualRevenue: Number(form.annualRevenue) || 0,
                healthScore: Math.max(0, Math.min(100, Number(form.healthScore) || 80)),
                parentAccount: form.parentAccount || null,
                owner: form.owner || null,
            };
            if (editing) {
                await apiClient.put(`/accounts/${editing._id}`, payload);
            } else {
                await apiClient.post('/accounts', payload);
            }
            setShowModal(false);
            fetchAccounts(search);
        } catch (err: any) {
            setFormError(err.response?.data?.msg || 'Failed to save account');
        }
    };

    const handleDelete = async (id: string) => {
        if (!confirm('Archive this account?')) return;
        try {
            await apiClient.delete(`/accounts/${id}`);
            fetchAccounts(search);
        } catch (err) {
            console.error('Failed to archive account', err);
        }
    };

    const openDetails = async (id: string) => {
        try {
            const res = await apiClient.get(`/accounts/${id}`);
            setDetailAccount(res.data);
            setActiveTab('hierarchy');
        } catch (err) {
            console.error('Failed to load account details', err);
        }
    };

    const handleLogActivity = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!detailAccount || !activityDesc.trim()) return;
        try {
            await apiClient.post(`/accounts/${detailAccount._id}/activities`, {
                type: activityType,
                description: activityDesc.trim(),
            });
            setActivityDesc('');
            openDetails(detailAccount._id);
        } catch (err) {
            console.error('Failed to log account activity', err);
        }
    };

    return (
        <div className="p-7.5 max-w-[1200px] mx-auto min-h-[85vh]">
            <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
                <div>
                    <h1 className="text-2xl font-bold text-gray-800 m-0 flex items-center gap-2">
                        <FiBriefcase className="text-brand-primary" /> Accounts (Companies)
                    </h1>
                    <p className="text-sm text-gray-500 mt-1">Manage B2B hierarchies, parent/child companies, contacts, opportunities, and LTV</p>
                </div>
                <button
                    onClick={openCreate}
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
                                    <button onClick={() => openDetails(acc._id)} className="font-bold text-gray-800 hover:text-brand-primary text-base text-left">
                                        {acc.name}
                                    </button>
                                    <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 whitespace-nowrap">
                                        Health: {acc.healthScore ?? 80}%
                                    </span>
                                </div>
                                {acc.parentAccount?.name && (
                                    <p className="text-[11px] text-indigo-600 font-semibold mt-1">Parent: {acc.parentAccount.name}</p>
                                )}
                                {acc.industry && <p className="text-xs text-gray-500 mt-1">{acc.industry}</p>}
                                {acc.gstin && <p className="text-xs text-gray-500 mt-1">GSTIN: <span className="font-mono">{acc.gstin}</span></p>}
                                {acc.owner?.name && <p className="text-xs text-gray-400 mt-1">Owner: {acc.owner.name}</p>}
                                {acc.website && (
                                    <p className="text-xs text-brand-primary mt-1 flex items-center gap-1 truncate">
                                        <FiGlobe /> {acc.website}
                                    </p>
                                )}
                            </div>
                            <div className="pt-3 border-t border-gray-100 flex items-center justify-between text-xs text-gray-500">
                                <span>Annual Rev: ₹{(acc.annualRevenue || 0).toLocaleString()}</span>
                                <div className="flex items-center gap-1">
                                    <button onClick={() => openDetails(acc._id)} className="px-2 py-1 text-brand-primary font-bold hover:bg-brand-primary/5 rounded">
                                        360°
                                    </button>
                                    <button onClick={() => openEdit(acc)} className="p-1.5 text-gray-400 hover:text-brand-primary rounded-lg" title="Edit">
                                        <FiEdit2 />
                                    </button>
                                    <button onClick={() => handleDelete(acc._id)} className="p-1.5 text-gray-400 hover:text-red-500 rounded-lg" title="Archive">
                                        <FiTrash2 />
                                    </button>
                                </div>
                            </div>
                        </div>
                    ))}
                </div>
            )}

            {/* Create / Edit Account Modal */}
            {showModal && (
                <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
                    <form onSubmit={handleSave} className="bg-white rounded-2xl p-6 w-full max-w-lg space-y-3 shadow-xl">
                        <div className="flex justify-between items-center">
                            <h2 className="text-lg font-bold text-gray-800 m-0">{editing ? 'Edit Account' : 'Create New Account'}</h2>
                            <button type="button" onClick={() => setShowModal(false)}><FiX /></button>
                        </div>
                        {formError && <div className="p-2 bg-red-50 text-red-700 text-xs rounded">{formError}</div>}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <input required placeholder="Company Name *" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="p-2.5 border border-gray-200 rounded-lg text-sm" />
                            <input placeholder="Industry" value={form.industry} onChange={(e) => setForm({ ...form, industry: e.target.value })} className="p-2.5 border border-gray-200 rounded-lg text-sm" />
                            <input placeholder="GSTIN" value={form.gstin} onChange={(e) => setForm({ ...form, gstin: e.target.value })} className="p-2.5 border border-gray-200 rounded-lg text-sm" />
                            <input placeholder="Website" value={form.website} onChange={(e) => setForm({ ...form, website: e.target.value })} className="p-2.5 border border-gray-200 rounded-lg text-sm" />
                            <input placeholder="Phone" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="p-2.5 border border-gray-200 rounded-lg text-sm" />
                            <input type="number" placeholder="Annual Revenue (₹)" value={form.annualRevenue} onChange={(e) => setForm({ ...form, annualRevenue: e.target.value })} className="p-2.5 border border-gray-200 rounded-lg text-sm" />
                            <select value={form.parentAccount} onChange={(e) => setForm({ ...form, parentAccount: e.target.value })} className="p-2.5 border border-gray-200 rounded-lg text-sm">
                                <option value="">Parent Account (None)</option>
                                {accounts.filter((a) => a._id !== editing?._id).map((a) => (
                                    <option key={a._id} value={a._id}>{a.name}</option>
                                ))}
                            </select>
                            <select value={form.owner} onChange={(e) => setForm({ ...form, owner: e.target.value })} className="p-2.5 border border-gray-200 rounded-lg text-sm">
                                <option value="">Account Owner</option>
                                {users.map((u) => <option key={u._id} value={u._id}>{u.name}</option>)}
                            </select>
                        </div>
                        <div className="flex justify-end gap-2 pt-2">
                            <button type="button" onClick={() => setShowModal(false)} className="px-4 py-2 text-sm text-gray-600 rounded-lg hover:bg-gray-100">Cancel</button>
                            <button type="submit" className="px-4 py-2 text-sm font-bold text-white bg-brand-primary rounded-lg">{editing ? 'Update' : 'Save Account'}</button>
                        </div>
                    </form>
                </div>
            )}

            {/* Account 360° Detail Modal */}
            {detailAccount && (
                <div className="fixed inset-0 bg-black/40 backdrop-blur-sm z-50 flex items-center justify-center p-4">
                    <div className="bg-white w-full max-w-4xl max-h-[88vh] rounded-2xl shadow-2xl overflow-hidden flex flex-col">
                        <div className="p-6 bg-brand-primary text-white flex justify-between items-center">
                            <div>
                                <h2 className="text-2xl font-bold m-0">{detailAccount.name}</h2>
                                <p className="text-xs opacity-85 m-0">
                                    {detailAccount.industry || 'Account'} {detailAccount.owner?.name ? `• Owner: ${detailAccount.owner.name}` : ''}
                                </p>
                            </div>
                            <button onClick={() => setDetailAccount(null)} className="p-2 bg-white/10 rounded-full hover:bg-white/20"><FiX /></button>
                        </div>

                        {/* LTV & Revenue KPIs */}
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-4 bg-gray-50 border-b border-gray-200 text-center">
                            <div className="bg-white p-2.5 rounded-xl border border-gray-100">
                                <div className="text-[10px] uppercase font-bold text-gray-400">Lifetime Value (LTV)</div>
                                <div className="text-base font-black text-emerald-700">₹{(detailAccount.metrics?.lifetimeValue || 0).toLocaleString()}</div>
                            </div>
                            <div className="bg-white p-2.5 rounded-xl border border-gray-100">
                                <div className="text-[10px] uppercase font-bold text-gray-400">Open Pipeline</div>
                                <div className="text-base font-black text-gray-800">₹{(detailAccount.metrics?.openPipelineValue || 0).toLocaleString()}</div>
                            </div>
                            <div className="bg-white p-2.5 rounded-xl border border-gray-100">
                                <div className="text-[10px] uppercase font-bold text-gray-400">Contacts</div>
                                <div className="text-base font-black text-gray-800">{detailAccount.metrics?.contactCount || 0}</div>
                            </div>
                            <div className="bg-white p-2.5 rounded-xl border border-gray-100">
                                <div className="text-[10px] uppercase font-bold text-gray-400">Opportunities</div>
                                <div className="text-base font-black text-gray-800">{detailAccount.metrics?.dealCount || 0}</div>
                            </div>
                        </div>

                        <div className="flex gap-3 px-6 pt-3 border-b border-gray-200 text-xs font-bold">
                            {[
                                { id: 'hierarchy', label: 'Hierarchy' },
                                { id: 'contacts', label: `Contacts (${(detailAccount.contacts || []).length})` },
                                { id: 'deals', label: `Opportunities (${(detailAccount.deals || []).length})` },
                                { id: 'activity', label: 'Account Activity' },
                            ].map((t) => (
                                <button
                                    key={t.id}
                                    onClick={() => setActiveTab(t.id as any)}
                                    className={`px-3 py-2 border-b-2 ${activeTab === t.id ? 'border-brand-primary text-brand-primary' : 'border-transparent text-gray-500'}`}
                                >
                                    {t.label}
                                </button>
                            ))}
                        </div>

                        <div className="flex-1 overflow-y-auto p-6 text-sm space-y-4">
                            {activeTab === 'hierarchy' && (
                                <div className="space-y-4">
                                    <div>
                                        <div className="text-xs font-bold uppercase text-gray-400 mb-1">Parent Account</div>
                                        {detailAccount.parentAccount ? (
                                            <button onClick={() => openDetails(detailAccount.parentAccount._id)} className="px-3 py-2 bg-indigo-50 text-indigo-700 rounded-lg font-semibold text-xs">
                                                {detailAccount.parentAccount.name}
                                            </button>
                                        ) : <p className="text-xs text-gray-400">Top-level organization (no parent)</p>}
                                    </div>
                                    <div>
                                        <div className="text-xs font-bold uppercase text-gray-400 mb-2">Subsidiaries / Child Accounts ({(detailAccount.childAccounts || []).length})</div>
                                        {(detailAccount.childAccounts || []).length === 0 ? (
                                            <p className="text-xs text-gray-400">No child accounts linked.</p>
                                        ) : (
                                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                                {detailAccount.childAccounts.map((child: any) => (
                                                    <button key={child._id} onClick={() => openDetails(child._id)} className="p-3 border border-gray-100 rounded-xl text-left hover:border-brand-primary">
                                                        <div className="font-bold text-gray-800">{child.name}</div>
                                                        <div className="text-xs text-gray-400">{child.industry || '—'} • Health: {child.healthScore ?? 80}%</div>
                                                    </button>
                                                ))}
                                            </div>
                                        )}
                                    </div>
                                </div>
                            )}

                            {activeTab === 'contacts' && (
                                <div className="space-y-2 text-xs">
                                    {(detailAccount.contacts || []).length === 0 ? (
                                        <p className="text-gray-400">No contacts linked to this account.</p>
                                    ) : detailAccount.contacts.map((c: any) => (
                                        <div key={c._id} className="p-3 border border-gray-100 rounded-xl flex justify-between items-center">
                                            <div>
                                                <div className="font-bold text-gray-800 flex items-center gap-1.5">
                                                    {c.name} {c.isPrimary && <FiStar className="text-amber-500 fill-amber-400" />}
                                                </div>
                                                <div className="text-gray-400">{c.designation || 'Contact'} • {c.email}</div>
                                            </div>
                                            <span className="px-2 py-0.5 rounded bg-gray-100 capitalize">{c.status}</span>
                                        </div>
                                    ))}
                                </div>
                            )}

                            {activeTab === 'deals' && (
                                <div className="space-y-2 text-xs">
                                    {(detailAccount.deals || []).length === 0 ? (
                                        <p className="text-gray-400">No opportunities linked to this account.</p>
                                    ) : detailAccount.deals.map((d: any) => (
                                        <div key={d._id} className="p-3 border border-gray-100 rounded-xl flex justify-between">
                                            <span className="font-bold text-gray-800">{d.title}</span>
                                            <span>{d.stage} ({d.probability ?? 10}%) • ₹{(d.value || 0).toLocaleString()}</span>
                                        </div>
                                    ))}
                                </div>
                            )}

                            {activeTab === 'activity' && (
                                <div className="space-y-4">
                                    <form onSubmit={handleLogActivity} className="flex gap-2">
                                        <select value={activityType} onChange={(e) => setActivityType(e.target.value)} className="p-2 border border-gray-200 rounded-lg text-xs">
                                            <option value="meeting">Meeting</option>
                                            <option value="call">Call</option>
                                            <option value="email">Email</option>
                                            <option value="note">Note</option>
                                        </select>
                                        <input required value={activityDesc} onChange={(e) => setActivityDesc(e.target.value)} placeholder="Log account-level activity..." className="flex-1 p-2 border border-gray-200 rounded-lg text-xs" />
                                        <button type="submit" className="px-3 py-2 bg-brand-primary text-white rounded-lg text-xs font-bold flex items-center gap-1"><FiActivity /> Log</button>
                                    </form>
                                    <div className="space-y-2 text-xs">
                                        {(detailAccount.activities || []).length === 0 ? (
                                            <p className="text-gray-400">No activity recorded for this account yet.</p>
                                        ) : detailAccount.activities.map((a: any) => (
                                            <div key={a._id} className="p-3 bg-gray-50 rounded-xl flex justify-between">
                                                <span><b className="uppercase">{a.type}:</b> {a.description}</span>
                                                <span className="text-gray-400">{new Date(a.createdAt).toLocaleDateString()}</span>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
