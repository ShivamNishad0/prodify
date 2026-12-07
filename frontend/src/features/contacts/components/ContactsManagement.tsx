'use client';

import React, { useEffect, useRef, useState } from 'react';
import apiClient, { downloadAuthenticatedFile } from '@/core/api/client';
import {
    FiSearch, FiPlus, FiEdit2, FiTrash2, FiStar, FiUpload,
    FiDownload, FiMessageSquare, FiX, FiUsers
} from 'react-icons/fi';

const EMPTY_FORM = {
    name: '',
    email: '',
    phone: '',
    designation: '',
    account: '',
    owner: '',
    isPrimary: false,
    doNotDisturb: false,
    status: 'active',
};

export default function ContactsManagement() {
    const [contacts, setContacts] = useState<any[]>([]);
    const [accounts, setAccounts] = useState<any[]>([]);
    const [users, setUsers] = useState<any[]>([]);
    const [search, setSearch] = useState('');
    const [accountFilter, setAccountFilter] = useState('');
    const [loading, setLoading] = useState(true);

    const [showModal, setShowModal] = useState(false);
    const [editing, setEditing] = useState<any>(null);
    const [form, setForm] = useState({ ...EMPTY_FORM });
    const [formError, setFormError] = useState('');

    const [detailContact, setDetailContact] = useState<any>(null);
    const [activityType, setActivityType] = useState('call');
    const [activityDesc, setActivityDesc] = useState('');
    const [bannerMsg, setBannerMsg] = useState('');
    const csvRef = useRef<HTMLInputElement>(null);

    const fetchContacts = async () => {
        setLoading(true);
        try {
            const params = new URLSearchParams();
            if (accountFilter) params.set('account', accountFilter);
            const qs = params.toString();
            const res = await apiClient.get(`/contacts${qs ? `?${qs}` : ''}`);
            setContacts(Array.isArray(res.data) ? res.data : res.data?.data || []);
        } catch (err) {
            console.error('Failed to load contacts', err);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchContacts();
    }, [accountFilter]);

    useEffect(() => {
        Promise.all([
            apiClient.get('/accounts').catch(() => ({ data: [] })),
            apiClient.get('/auth/users').catch(() => ({ data: [] })),
        ]).then(([accRes, usrRes]) => {
            setAccounts(Array.isArray(accRes.data) ? accRes.data : accRes.data?.data || []);
            setUsers(Array.isArray(usrRes.data) ? usrRes.data : []);
        });
    }, []);

    const openCreate = () => {
        setEditing(null);
        setForm({ ...EMPTY_FORM });
        setFormError('');
        setShowModal(true);
    };

    const openEdit = (c: any) => {
        setEditing(c);
        setForm({
            name: c.name || '',
            email: c.email || '',
            phone: c.phone || '',
            designation: c.designation || '',
            account: c.account?._id || c.account || '',
            owner: c.owner?._id || c.owner || '',
            isPrimary: Boolean(c.isPrimary),
            doNotDisturb: Boolean(c.doNotDisturb),
            status: c.status || 'active',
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
                account: form.account || null,
                owner: form.owner || null,
            };
            if (editing) {
                await apiClient.put(`/contacts/${editing._id}`, payload);
                setBannerMsg('Contact updated.');
            } else {
                await apiClient.post('/contacts', payload);
                setBannerMsg('Contact created.');
            }
            setShowModal(false);
            fetchContacts();
        } catch (err: any) {
            setFormError(err.response?.data?.msg || 'Failed to save contact');
        }
    };

    const handleDelete = async (id: string) => {
        if (!confirm('Archive this contact?')) return;
        try {
            await apiClient.delete(`/contacts/${id}`);
            fetchContacts();
        } catch (err) {
            console.error('Failed to delete contact', err);
        }
    };

    const openDetails = async (id: string) => {
        try {
            const res = await apiClient.get(`/contacts/${id}`);
            setDetailContact(res.data);
        } catch (err) {
            console.error('Failed to load contact details', err);
        }
    };

    const handleLogActivity = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!detailContact || !activityDesc.trim()) return;
        try {
            await apiClient.post(`/contacts/${detailContact._id}/activities`, {
                type: activityType,
                description: activityDesc,
            });
            setActivityDesc('');
            openDetails(detailContact._id);
        } catch (err) {
            console.error('Failed to log activity', err);
        }
    };

    const handleCsvImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;
        try {
            const text = await file.text();
            const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
            if (lines.length < 2) return;
            const headers = lines[0].split(',').map((h) => h.trim().toLowerCase());
            const parsed = lines.slice(1).map((line) => {
                const cols = line.split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
                const row: Record<string, string> = {};
                headers.forEach((h, i) => { row[h] = cols[i] || ''; });
                return row;
            });
            const res = await apiClient.post('/contacts/import', { contacts: parsed });
            setBannerMsg(`Imported ${res.data.importedCount} contacts (${res.data.skippedDuplicates} duplicates skipped).`);
            fetchContacts();
        } catch (err) {
            console.error('CSV import failed', err);
        } finally {
            if (csvRef.current) csvRef.current.value = '';
        }
    };

    const filtered = contacts.filter((c) =>
        c.name?.toLowerCase().includes(search.toLowerCase()) ||
        c.email?.toLowerCase().includes(search.toLowerCase()) ||
        c.designation?.toLowerCase().includes(search.toLowerCase())
    );

    return (
        <div className="p-7.5 max-w-[1400px] mx-auto min-h-[85vh]">
            <div className="bg-gradient-to-r from-brand-primary to-brand-primary-dark text-white p-6.25 rounded-[15px] shadow-lg mb-6 flex flex-wrap justify-between items-center gap-4">
                <div>
                    <h1 className="m-0 mb-2 text-[30px] font-bold flex items-center gap-2"><FiUsers /> Contacts</h1>
                    <p className="m-0 opacity-90 text-sm">Manage individual contacts, company links, primary roles, and communication history</p>
                </div>
                <div className="flex flex-wrap gap-2.5">
                    <input type="file" ref={csvRef} accept=".csv" onChange={handleCsvImport} className="hidden" />
                    <button onClick={() => csvRef.current?.click()} className="bg-white/15 text-white px-3.5 py-2 rounded-lg text-sm font-semibold flex items-center gap-1.5 hover:bg-white/25">
                        <FiUpload /> Import CSV
                    </button>
                    <button onClick={() => downloadAuthenticatedFile('/contacts/export', 'contacts_export.csv')} className="bg-white/15 text-white px-3.5 py-2 rounded-lg text-sm font-semibold flex items-center gap-1.5 hover:bg-white/25">
                        <FiDownload /> Export CSV
                    </button>
                    <button onClick={openCreate} className="bg-white text-brand-primary px-4 py-2 rounded-lg font-bold flex items-center gap-1.5 hover:bg-gray-100">
                        <FiPlus /> Add Contact
                    </button>
                </div>
            </div>

            {bannerMsg && (
                <div className="mb-4 px-4 py-2.5 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl text-sm flex justify-between items-center">
                    <span>{bannerMsg}</span>
                    <button onClick={() => setBannerMsg('')}><FiX /></button>
                </div>
            )}

            <div className="bg-white rounded-2xl p-4 shadow-sm border border-gray-200 flex flex-wrap gap-3 mb-5">
                <div className="relative flex-1 min-w-[240px]">
                    <FiSearch className="absolute left-3.5 top-3 text-gray-400" />
                    <input
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="Search contacts by name, email, or designation..."
                        className="w-full pl-10 pr-4 py-2 border border-gray-200 rounded-lg text-sm outline-none focus:border-brand-primary"
                    />
                </div>
                <select value={accountFilter} onChange={(e) => setAccountFilter(e.target.value)} className="p-2 border border-gray-200 rounded-lg text-sm">
                    <option value="">All Accounts</option>
                    {accounts.map((a) => <option key={a._id} value={a._id}>{a.name}</option>)}
                </select>
            </div>

            <div className="bg-white rounded-2xl shadow-sm border border-gray-200 overflow-x-auto">
                <table className="w-full text-left text-sm">
                    <thead className="bg-gray-50 text-gray-500 text-xs uppercase">
                        <tr>
                            <th className="p-4">Contact</th>
                            <th className="p-4">Designation</th>
                            <th className="p-4">Account (Company)</th>
                            <th className="p-4">Owner</th>
                            <th className="p-4">Status</th>
                            <th className="p-4 text-right">Actions</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                        {loading ? (
                            <tr><td colSpan={6} className="p-6 text-center text-gray-400">Loading contacts...</td></tr>
                        ) : filtered.length === 0 ? (
                            <tr><td colSpan={6} className="p-6 text-center text-gray-400">No contacts found.</td></tr>
                        ) : filtered.map((c) => (
                            <tr key={c._id} className="hover:bg-gray-50/50">
                                <td className="p-4">
                                    <button onClick={() => openDetails(c._id)} className="font-bold text-gray-800 hover:text-brand-primary flex items-center gap-1.5 text-left">
                                        {c.name}
                                        {c.isPrimary && <FiStar className="text-amber-500 fill-amber-400" title="Primary Contact" />}
                                    </button>
                                    <div className="text-xs text-gray-400">{c.email} {c.phone ? `• ${c.phone}` : ''}</div>
                                </td>
                                <td className="p-4 text-gray-600">{c.designation || '—'}</td>
                                <td className="p-4 text-gray-700 font-medium">{c.account?.name || '—'}</td>
                                <td className="p-4 text-xs text-gray-500">{c.owner?.name || 'Unassigned'}</td>
                                <td className="p-4">
                                    <span className={`px-2.5 py-0.5 rounded-full text-xs font-bold capitalize ${c.status === 'active' ? 'bg-emerald-100 text-emerald-700' : 'bg-gray-100 text-gray-600'}`}>
                                        {c.status}
                                    </span>
                                </td>
                                <td className="p-4 text-right space-x-1.5 whitespace-nowrap">
                                    <button onClick={() => openDetails(c._id)} className="p-1.5 text-gray-500 hover:text-blue-600 rounded" title="Timeline & History"><FiMessageSquare /></button>
                                    <button onClick={() => openEdit(c)} className="p-1.5 text-gray-500 hover:text-brand-primary rounded" title="Edit"><FiEdit2 /></button>
                                    <button onClick={() => handleDelete(c._id)} className="p-1.5 text-gray-400 hover:text-red-500 rounded" title="Archive"><FiTrash2 /></button>
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>

            {showModal && (
                <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
                    <form onSubmit={handleSave} className="bg-white rounded-2xl p-6 w-full max-w-lg space-y-3 shadow-xl">
                        <div className="flex justify-between items-center">
                            <h2 className="text-lg font-bold text-gray-800 m-0">{editing ? 'Edit Contact' : 'Add New Contact'}</h2>
                            <button type="button" onClick={() => setShowModal(false)}><FiX /></button>
                        </div>
                        {formError && <div className="p-2.5 bg-red-50 text-red-700 text-xs rounded-lg font-semibold">{formError}</div>}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <input required placeholder="Full Name *" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="p-2.5 border border-gray-200 rounded-lg text-sm" />
                            <input required type="email" placeholder="Email *" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="p-2.5 border border-gray-200 rounded-lg text-sm" />
                            <input placeholder="Phone" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="p-2.5 border border-gray-200 rounded-lg text-sm" />
                            <input placeholder="Designation (e.g. VP Sales)" value={form.designation} onChange={(e) => setForm({ ...form, designation: e.target.value })} className="p-2.5 border border-gray-200 rounded-lg text-sm" />
                            <select value={form.account} onChange={(e) => setForm({ ...form, account: e.target.value })} className="p-2.5 border border-gray-200 rounded-lg text-sm">
                                <option value="">Link Account (Optional)</option>
                                {accounts.map((a) => <option key={a._id} value={a._id}>{a.name}</option>)}
                            </select>
                            <select value={form.owner} onChange={(e) => setForm({ ...form, owner: e.target.value })} className="p-2.5 border border-gray-200 rounded-lg text-sm">
                                <option value="">Assign Owner</option>
                                {users.map((u) => <option key={u._id} value={u._id}>{u.name}</option>)}
                            </select>
                        </div>
                        <div className="flex flex-wrap gap-4 text-xs font-semibold text-gray-700 pt-1">
                            <label className="inline-flex items-center gap-2">
                                <input type="checkbox" checked={form.isPrimary} onChange={(e) => setForm({ ...form, isPrimary: e.target.checked })} />
                                Primary Contact for Account
                            </label>
                            <label className="inline-flex items-center gap-2">
                                <input type="checkbox" checked={form.doNotDisturb} onChange={(e) => setForm({ ...form, doNotDisturb: e.target.checked })} />
                                Do Not Disturb
                            </label>
                        </div>
                        <div className="flex justify-end gap-2 pt-2">
                            <button type="button" onClick={() => setShowModal(false)} className="px-4 py-2 text-sm text-gray-600 rounded-lg">Cancel</button>
                            <button type="submit" className="px-4 py-2 text-sm font-bold text-white bg-brand-primary rounded-lg">{editing ? 'Update' : 'Create'}</button>
                        </div>
                    </form>
                </div>
            )}

            {detailContact && (
                <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
                    <div className="bg-white rounded-2xl p-6 w-full max-w-xl max-h-[85vh] overflow-y-auto space-y-4 shadow-xl">
                        <div className="flex justify-between items-center">
                            <div>
                                <h3 className="text-lg font-bold text-gray-800 m-0">{detailContact.name}</h3>
                                <p className="text-xs text-gray-500 m-0">{detailContact.designation || 'Contact'} • {detailContact.account?.name || 'No Account'}</p>
                            </div>
                            <button onClick={() => setDetailContact(null)}><FiX /></button>
                        </div>

                        <form onSubmit={handleLogActivity} className="flex gap-2">
                            <select value={activityType} onChange={(e) => setActivityType(e.target.value)} className="p-2 border border-gray-200 rounded-lg text-xs">
                                <option value="call">Call</option>
                                <option value="email">Email</option>
                                <option value="meeting">Meeting</option>
                                <option value="note">Note</option>
                            </select>
                            <input required value={activityDesc} onChange={(e) => setActivityDesc(e.target.value)} placeholder="Log communication..." className="flex-1 p-2 border border-gray-200 rounded-lg text-xs" />
                            <button type="submit" className="px-3 py-2 bg-brand-primary text-white rounded-lg text-xs font-bold">Log</button>
                        </form>

                        <div>
                            <h4 className="text-xs font-bold uppercase text-gray-400 mb-2">Communication History</h4>
                            <div className="space-y-1.5 text-xs">
                                {(detailContact.activities || []).length === 0 ? (
                                    <p className="text-gray-400">No communication logged yet.</p>
                                ) : detailContact.activities.map((a: any) => (
                                    <div key={a._id} className="p-2.5 bg-gray-50 rounded-lg flex justify-between gap-2">
                                        <span><b className="uppercase">{a.type}:</b> {a.description}</span>
                                        <span className="text-gray-400 whitespace-nowrap">{new Date(a.createdAt).toLocaleDateString()}</span>
                                    </div>
                                ))}
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
