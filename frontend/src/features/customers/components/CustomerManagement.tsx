'use client';

import React, { useEffect, useState } from 'react';
import {
    FiSearch, FiUser, FiMail, FiPhone, FiMapPin, FiX,
    FiPlus, FiEdit2, FiTrash2, FiTag, FiShoppingBag, FiFileText, FiActivity
} from 'react-icons/fi';
import apiClient from '@/core/api/client';
import DocumentManager from '@/features/documents/components/DocumentManager';

const EMPTY_FORM = {
    name: '',
    email: '',
    phone: '',
    status: 'active',
    segment: '',
    industry: '',
    region: '',
    city: '',
    country: '',
    tags: '',
    customFields: {} as Record<string, string>,
};

export default function CustomerManagement() {
    const [customers, setCustomers] = useState<any[]>([]);
    const [customFieldDefs, setCustomFieldDefs] = useState<any[]>([]);
    const [loading, setLoading] = useState(true);
    const [searchTerm, setSearchTerm] = useState('');
    const [statusFilter, setStatusFilter] = useState('');
    const [segmentFilter, setSegmentFilter] = useState('');
    const [sortBy, setSortBy] = useState('createdAt');

    const [showForm, setShowForm] = useState(false);
    const [editing, setEditing] = useState<any>(null);
    const [form, setForm] = useState({ ...EMPTY_FORM });
    const [formError, setFormError] = useState('');

    // Customer 360° Modal
    const [profile360, setProfile360] = useState<any>(null);
    const [active360Tab, setActive360Tab] = useState<'overview' | 'timeline' | 'deals' | 'orders' | 'support' | 'documents'>('overview');
    const [newTag, setNewTag] = useState('');
    const [activityType, setActivityType] = useState<'call' | 'email' | 'meeting' | 'note'>('call');
    const [activityNote, setActivityNote] = useState('');

    const fetchCustomers = async () => {
        setLoading(true);
        try {
            const params = new URLSearchParams();
            if (statusFilter) params.set('status', statusFilter);
            if (segmentFilter) params.set('segment', segmentFilter);
            if (sortBy) params.set('sortBy', sortBy);
            if (sortBy === 'name') params.set('sortOrder', 'asc');
            const qs = params.toString();
            const res = await apiClient.get(`/customers${qs ? `?${qs}` : ''}`);
            setCustomers(Array.isArray(res.data) ? res.data : []);
        } catch (err) {
            console.error('Failed to load customers', err);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchCustomers();
    }, [statusFilter, segmentFilter, sortBy]);

    useEffect(() => {
        apiClient.get('/custom-fields?entity=Customer')
            .then((res) => setCustomFieldDefs(Array.isArray(res.data) ? res.data : []))
            .catch(() => setCustomFieldDefs([]));
    }, []);

    const openCreate = () => {
        setEditing(null);
        setForm({ ...EMPTY_FORM, customFields: {} });
        setFormError('');
        setShowForm(true);
    };

    const openEdit = (c: any) => {
        setEditing(c);
        setForm({
            name: c.name || '',
            email: c.email || '',
            phone: c.phone || '',
            status: c.status || 'active',
            segment: c.segment || '',
            industry: c.industry || '',
            region: c.region || '',
            city: c.address?.city || '',
            country: c.address?.country || '',
            tags: Array.isArray(c.tags) ? c.tags.join(', ') : '',
            customFields: c.customFields || {},
        });
        setFormError('');
        setShowForm(true);
    };

    const handleSave = async (e: React.FormEvent) => {
        e.preventDefault();
        setFormError('');
        const payload = {
            name: form.name,
            email: form.email,
            phone: form.phone,
            status: form.status,
            segment: form.segment,
            industry: form.industry,
            region: form.region,
            address: { city: form.city, country: form.country },
            tags: form.tags.split(',').map((t) => t.trim()).filter(Boolean),
            customFields: form.customFields,
        };
        try {
            if (editing) {
                await apiClient.put(`/customers/${editing._id}`, payload);
            } else {
                await apiClient.post('/customers', payload);
            }
            setShowForm(false);
            fetchCustomers();
        } catch (err: any) {
            setFormError(err.response?.data?.msg || 'Failed to save customer');
        }
    };

    const handleDelete = async (id: string) => {
        if (!confirm('Archive this customer?')) return;
        try {
            await apiClient.delete(`/customers/${id}`);
            fetchCustomers();
        } catch (err) {
            console.error('Failed to archive customer', err);
        }
    };

    const open360 = async (id: string) => {
        try {
            const res = await apiClient.get(`/customers/${id}/360`);
            setProfile360(res.data);
            setActive360Tab('overview');
        } catch (err) {
            console.error('Failed to load customer 360 profile', err);
        }
    };

    const handleAddTag = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!profile360 || !newTag.trim()) return;
        try {
            await apiClient.post(`/customers/${profile360.customer._id}/tags`, { tags: [newTag.trim()] });
            setNewTag('');
            open360(profile360.customer._id);
            fetchCustomers();
        } catch (err) {
            console.error('Failed to add tag', err);
        }
    };

    const handleRemoveTag = async (tag: string) => {
        if (!profile360) return;
        try {
            await apiClient.delete(`/customers/${profile360.customer._id}/tags/${encodeURIComponent(tag)}`);
            open360(profile360.customer._id);
            fetchCustomers();
        } catch (err) {
            console.error('Failed to remove tag', err);
        }
    };

    const handleLogActivity = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!profile360 || !activityNote.trim()) return;
        try {
            await apiClient.post('/activities', {
                type: activityType,
                description: activityNote.trim(),
                relatedTo: { model: 'Customer', id: profile360.customer._id },
            });
            setActivityNote('');
            open360(profile360.customer._id);
        } catch (err) {
            console.error('Failed to log activity', err);
        }
    };

    const segments = Array.from(new Set(customers.map((c) => c.segment).filter(Boolean)));
    const filtered = customers.filter((c) =>
        c.name?.toLowerCase().includes(searchTerm.toLowerCase()) ||
        c.email?.toLowerCase().includes(searchTerm.toLowerCase()) ||
        c.segment?.toLowerCase().includes(searchTerm.toLowerCase())
    );

    return (
        <div className="p-7.5 max-w-[1400px] mx-auto min-h-[90vh] font-sans">
            <div className="bg-gradient-to-r from-brand-primary to-brand-primary-dark text-white p-6.25 rounded-[15px] shadow-lg mb-6.25 flex flex-wrap justify-between items-center gap-4">
                <div>
                    <h1 className="m-0 mb-2 text-[32px] font-bold">Customer Management (360°)</h1>
                    <p className="m-0 opacity-90">Backend-connected customers, segmentation, purchase history, and 360° timelines</p>
                </div>
                <button onClick={openCreate} className="bg-white text-brand-primary px-4 py-2 rounded-lg font-bold flex items-center gap-2 hover:bg-gray-100">
                    <FiPlus /> Add Customer
                </button>
            </div>

            <div className="bg-white rounded-[15px] p-5 shadow-md border border-gray-200 flex justify-between items-center gap-4 flex-wrap mb-6">
                <div className="relative flex-1 min-w-[240px]">
                    <FiSearch className="absolute left-[15px] top-1/2 -translate-y-1/2 text-gray-400" />
                    <input
                        className="pl-10 pr-4 py-2.5 border border-gray-200 rounded-lg w-full text-sm outline-none focus:border-brand-primary"
                        placeholder="Search customers by name, email, or segment..."
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                    />
                </div>
                <div className="flex flex-wrap gap-2.5">
                    <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="p-2.5 border border-gray-200 rounded-lg text-sm">
                        <option value="">All Statuses</option>
                        <option value="active">Active</option>
                        <option value="prospect">Prospect</option>
                        <option value="inactive">Inactive</option>
                    </select>
                    <select value={segmentFilter} onChange={(e) => setSegmentFilter(e.target.value)} className="p-2.5 border border-gray-200 rounded-lg text-sm">
                        <option value="">All Segments</option>
                        {segments.map((s) => <option key={s} value={s}>{s}</option>)}
                    </select>
                    <select value={sortBy} onChange={(e) => setSortBy(e.target.value)} className="p-2.5 border border-gray-200 rounded-lg text-sm">
                        <option value="createdAt">Sort: Newest</option>
                        <option value="name">Sort: Name (A-Z)</option>
                        <option value="totalSpent">Sort: Highest Spend</option>
                    </select>
                </div>
            </div>

            <div className="bg-white rounded-[15px] shadow-md border border-gray-200 p-2.5 overflow-hidden">
                <div className="overflow-x-auto">
                    <table className="w-full border-collapse">
                        <thead>
                            <tr className="text-left border-b-2 border-gray-50 text-gray-400 text-sm">
                                <th className="p-[15px]">Customer</th>
                                <th className="p-[15px]">Contact Info</th>
                                <th className="p-[15px]">Segment & Tags</th>
                                <th className="p-[15px]">Status</th>
                                <th className="p-[15px]">Orders</th>
                                <th className="p-[15px]">Total Spent</th>
                                <th className="p-[15px] text-right">Actions</th>
                            </tr>
                        </thead>
                        <tbody>
                            {loading ? (
                                <tr><td colSpan={7} className="p-6 text-center text-gray-400">Loading customers...</td></tr>
                            ) : filtered.length === 0 ? (
                                <tr><td colSpan={7} className="p-6 text-center text-gray-400">No customers found.</td></tr>
                            ) : filtered.map((c) => (
                                <tr key={c._id} className="border-b border-gray-50 hover:bg-gray-50/50">
                                    <td className="p-[15px]">
                                        <div className="flex items-center gap-3">
                                            <div className="w-10 h-10 rounded-full bg-brand-primary/10 flex items-center justify-center text-brand-primary">
                                                <FiUser size={18} />
                                            </div>
                                            <div>
                                                <button onClick={() => open360(c._id)} className="font-bold text-gray-800 hover:text-brand-primary text-left">
                                                    {c.name}
                                                </button>
                                                <div className="text-[11px] text-gray-400">{c.account?.name || c.address?.city || '—'}</div>
                                            </div>
                                        </div>
                                    </td>
                                    <td className="p-[15px] text-xs text-gray-600 space-y-1">
                                        <div className="flex items-center gap-1.5"><FiMail className="text-gray-400" /> {c.email}</div>
                                        {c.phone && <div className="flex items-center gap-1.5"><FiPhone className="text-gray-400" /> {c.phone}</div>}
                                    </td>
                                    <td className="p-[15px] text-xs">
                                        {c.segment && <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 font-semibold mr-1">{c.segment}</span>}
                                        {(c.tags || []).slice(0, 2).map((t: string) => (
                                            <span key={t} className="px-2 py-0.5 rounded bg-gray-100 text-gray-600 mr-1">#{t}</span>
                                        ))}
                                    </td>
                                    <td className="p-[15px]">
                                        <span className={`px-2.5 py-1 rounded-full text-[10px] font-black uppercase ${c.status === 'active' ? 'bg-green-50 text-green-700' : 'bg-gray-100 text-gray-500'}`}>
                                            {c.status}
                                        </span>
                                    </td>
                                    <td className="p-[15px] font-bold text-gray-800">{c.metrics?.orderCount ?? 0}</td>
                                    <td className="p-[15px] font-black text-gray-800">₹{(c.metrics?.totalSpent ?? 0).toLocaleString()}</td>
                                    <td className="p-[15px] text-right space-x-1.5 whitespace-nowrap">
                                        <button onClick={() => open360(c._id)} className="px-3 py-1.5 bg-gray-50 border border-gray-200 text-brand-primary rounded-lg font-bold text-xs hover:bg-brand-primary hover:text-white">
                                            360° View
                                        </button>
                                        <button onClick={() => openEdit(c)} className="p-1.5 text-gray-500 hover:text-brand-primary rounded" title="Edit"><FiEdit2 /></button>
                                        <button onClick={() => handleDelete(c._id)} className="p-1.5 text-gray-400 hover:text-red-500 rounded" title="Archive"><FiTrash2 /></button>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </div>

            {/* Create / Edit Customer Modal */}
            {showForm && (
                <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
                    <form onSubmit={handleSave} className="bg-white rounded-2xl p-6 w-full max-w-lg max-h-[90vh] overflow-y-auto space-y-3 shadow-xl">
                        <div className="flex justify-between items-center">
                            <h2 className="text-lg font-bold text-gray-800 m-0">{editing ? 'Edit Customer' : 'Add Customer'}</h2>
                            <button type="button" onClick={() => setShowForm(false)}><FiX /></button>
                        </div>
                        {formError && <div className="p-2 bg-red-50 text-red-700 text-xs rounded">{formError}</div>}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <input required placeholder="Name *" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="p-2.5 border border-gray-200 rounded-lg text-sm" />
                            <input required type="email" placeholder="Email *" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="p-2.5 border border-gray-200 rounded-lg text-sm" />
                            <input placeholder="Phone" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="p-2.5 border border-gray-200 rounded-lg text-sm" />
                            <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })} className="p-2.5 border border-gray-200 rounded-lg text-sm">
                                <option value="active">Active</option>
                                <option value="prospect">Prospect</option>
                                <option value="inactive">Inactive</option>
                            </select>
                            <input placeholder="Segment (e.g. Enterprise, SMB)" value={form.segment} onChange={(e) => setForm({ ...form, segment: e.target.value })} className="p-2.5 border border-gray-200 rounded-lg text-sm" />
                            <input placeholder="Industry" value={form.industry} onChange={(e) => setForm({ ...form, industry: e.target.value })} className="p-2.5 border border-gray-200 rounded-lg text-sm" />
                            <input placeholder="City" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} className="p-2.5 border border-gray-200 rounded-lg text-sm" />
                            <input placeholder="Country" value={form.country} onChange={(e) => setForm({ ...form, country: e.target.value })} className="p-2.5 border border-gray-200 rounded-lg text-sm" />
                        </div>
                        <input placeholder="Tags (comma-separated, e.g. vip, renewal)" value={form.tags} onChange={(e) => setForm({ ...form, tags: e.target.value })} className="w-full p-2.5 border border-gray-200 rounded-lg text-sm" />
                        {customFieldDefs.length > 0 && (
                            <div className="p-3 bg-gray-50 rounded-xl space-y-2">
                                <div className="text-xs font-bold uppercase text-gray-500">Custom Fields</div>
                                {customFieldDefs.map((cf) => (
                                    <input
                                        key={cf._id}
                                        placeholder={cf.name}
                                        value={form.customFields[cf.key] || ''}
                                        onChange={(e) => setForm({ ...form, customFields: { ...form.customFields, [cf.key]: e.target.value } })}
                                        className="w-full p-2 border border-gray-200 bg-white rounded-lg text-sm"
                                    />
                                ))}
                            </div>
                        )}
                        <div className="flex justify-end gap-2 pt-2">
                            <button type="button" onClick={() => setShowForm(false)} className="px-4 py-2 text-sm text-gray-600 rounded-lg">Cancel</button>
                            <button type="submit" className="px-4 py-2 text-sm font-bold text-white bg-brand-primary rounded-lg">{editing ? 'Update' : 'Create'}</button>
                        </div>
                    </form>
                </div>
            )}

            {/* Customer 360° Modal */}
            {profile360 && (
                <div className="fixed inset-0 bg-black/40 backdrop-blur-sm z-[1500] flex items-center justify-center p-4">
                    <div className="bg-white w-full max-w-5xl h-full max-h-[88vh] rounded-2xl shadow-2xl overflow-hidden flex flex-col">
                        <div className="p-6 bg-brand-primary text-white flex justify-between items-center">
                            <div>
                                <h2 className="text-2xl font-black m-0">{profile360.customer.name}</h2>
                                <p className="text-xs opacity-85 m-0">
                                    {profile360.customer.email} {profile360.customer.account?.name ? `• ${profile360.customer.account.name}` : ''}
                                </p>
                            </div>
                            <button onClick={() => setProfile360(null)} className="p-2 bg-white/10 rounded-full hover:bg-white/20">
                                <FiX size={20} />
                            </button>
                        </div>

                        {/* 360 KPI Strip */}
                        <div className="grid grid-cols-2 sm:grid-cols-6 gap-3 p-4 bg-gray-50 border-b border-gray-200 text-center">
                            <div className="bg-white p-2.5 rounded-xl border border-gray-100">
                                <div className="text-[10px] uppercase font-bold text-gray-400">Total Spent</div>
                                <div className="text-base font-black text-gray-800">₹{(profile360.metrics?.totalSpent || 0).toLocaleString()}</div>
                            </div>
                            <div className="bg-white p-2.5 rounded-xl border border-gray-100">
                                <div className="text-[10px] uppercase font-bold text-gray-400">Paid</div>
                                <div className="text-base font-black text-emerald-700">₹{(profile360.metrics?.totalPaid || 0).toLocaleString()}</div>
                            </div>
                            <div className="bg-white p-2.5 rounded-xl border border-gray-100">
                                <div className="text-[10px] uppercase font-bold text-gray-400">Orders</div>
                                <div className="text-base font-black text-gray-800">{profile360.metrics?.orderCount || 0}</div>
                            </div>
                            <div className="bg-white p-2.5 rounded-xl border border-gray-100">
                                <div className="text-[10px] uppercase font-bold text-gray-400">Deals</div>
                                <div className="text-base font-black text-gray-800">{profile360.metrics?.dealCount || 0}</div>
                            </div>
                            <div className="bg-white p-2.5 rounded-xl border border-gray-100">
                                <div className="text-[10px] uppercase font-bold text-gray-400">Contracts</div>
                                <div className="text-base font-black text-gray-800">{profile360.metrics?.contractCount || 0}</div>
                            </div>
                            <div className="bg-white p-2.5 rounded-xl border border-gray-100">
                                <div className="text-[10px] uppercase font-bold text-gray-400">Tickets</div>
                                <div className="text-base font-black text-gray-800">{profile360.metrics?.ticketCount || 0}</div>
                            </div>
                        </div>

                        {/* Tabs */}
                        <div className="flex flex-wrap gap-2 px-6 pt-3 border-b border-gray-200 text-xs font-bold">
                            {[
                                { id: 'overview', label: 'Overview & Tags' },
                                { id: 'timeline', label: 'Calls, Emails & Timeline' },
                                { id: 'deals', label: 'Deals & Leads' },
                                { id: 'orders', label: 'Orders, Invoices & Payments' },
                                { id: 'support', label: 'Tickets & Tasks' },
                                { id: 'documents', label: 'Documents & Contracts' },
                            ].map((t) => (
                                <button
                                    key={t.id}
                                    onClick={() => setActive360Tab(t.id as any)}
                                    className={`px-3 py-2 border-b-2 transition ${active360Tab === t.id ? 'border-brand-primary text-brand-primary' : 'border-transparent text-gray-500'}`}
                                >
                                    {t.label}
                                </button>
                            ))}
                        </div>

                        <div className="flex-1 overflow-y-auto p-6">
                            {active360Tab === 'overview' && (
                                <div className="space-y-4 text-sm">
                                    <div className="grid grid-cols-2 gap-3">
                                        <div><b>Phone:</b> {profile360.customer.phone || '—'}</div>
                                        <div><b>Segment:</b> {profile360.customer.segment || '—'}</div>
                                        <div><b>Industry:</b> {profile360.customer.industry || '—'}</div>
                                        <div><b>Location:</b> {profile360.customer.address?.city || '—'} {profile360.customer.address?.country || ''}</div>
                                    </div>
                                    <div className="space-y-2">
                                        <div className="text-xs font-bold uppercase text-gray-400 flex items-center gap-1"><FiTag /> Tags</div>
                                        <div className="flex flex-wrap gap-2">
                                            {(profile360.customer.tags || []).map((t: string) => (
                                                <span key={t} className="px-2.5 py-1 bg-gray-100 rounded-full text-xs flex items-center gap-1">
                                                    #{t}
                                                    <button onClick={() => handleRemoveTag(t)} className="text-gray-400 hover:text-red-500"><FiX size={12} /></button>
                                                </span>
                                            ))}
                                        </div>
                                        <form onSubmit={handleAddTag} className="flex gap-2 max-w-xs">
                                            <input value={newTag} onChange={(e) => setNewTag(e.target.value)} placeholder="Add tag..." className="flex-1 p-2 border border-gray-200 rounded-lg text-xs" />
                                            <button type="submit" className="px-3 py-1.5 bg-brand-primary text-white rounded-lg text-xs font-bold">Add</button>
                                        </form>
                                    </div>
                                </div>
                            )}

                            {active360Tab === 'timeline' && (
                                <div className="space-y-4">
                                    <form onSubmit={handleLogActivity} className="flex gap-2">
                                        <select value={activityType} onChange={(e) => setActivityType(e.target.value as any)} className="p-2.5 border border-gray-200 rounded-lg text-sm">
                                            <option value="call">Call</option>
                                            <option value="email">Email</option>
                                            <option value="meeting">Meeting</option>
                                            <option value="note">Note</option>
                                        </select>
                                        <input value={activityNote} onChange={(e) => setActivityNote(e.target.value)} placeholder="Log a call, email, meeting, or note..." className="flex-1 p-2.5 border border-gray-200 rounded-lg text-sm" />
                                        <button type="submit" className="px-4 py-2 bg-brand-primary text-white rounded-lg text-sm font-bold flex items-center gap-1"><FiActivity /> Log</button>
                                    </form>
                                    <div className="space-y-2 text-xs">
                                        {(profile360.activities || []).map((a: any) => (
                                            <div key={a._id} className="p-3 bg-gray-50 rounded-xl flex justify-between">
                                                <span><b className="uppercase">{a.type}:</b> {a.description}</span>
                                                <span className="text-gray-400">{new Date(a.createdAt).toLocaleString()}</span>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            )}

                            {active360Tab === 'deals' && (
                                <div className="space-y-4 text-xs">
                                    <h4 className="font-bold text-gray-700 uppercase">Deals ({(profile360.deals || []).length})</h4>
                                    {(profile360.deals || []).map((d: any) => (
                                        <div key={d._id} className="p-3 border border-gray-100 rounded-xl flex justify-between">
                                            <span className="font-bold text-gray-800">{d.title}</span>
                                            <span>{d.stage} • ₹{(d.value || 0).toLocaleString()}</span>
                                        </div>
                                    ))}
                                    <h4 className="font-bold text-gray-700 uppercase pt-2">Converted Leads ({(profile360.leads || []).length})</h4>
                                    {(profile360.leads || []).map((l: any) => (
                                        <div key={l._id} className="p-3 border border-gray-100 rounded-xl flex justify-between">
                                            <span className="font-bold">{l.name}</span>
                                            <span>Source: {l.source}</span>
                                        </div>
                                    ))}
                                </div>
                            )}

                            {active360Tab === 'orders' && (
                                <div className="space-y-4 text-xs">
                                    <h4 className="font-bold text-gray-700 uppercase flex items-center gap-1"><FiShoppingBag /> Purchase History ({(profile360.orders || []).length})</h4>
                                    {(profile360.orders || []).map((o: any) => (
                                        <div key={o._id} className="p-3 border border-gray-100 rounded-xl flex justify-between">
                                            <span>Order #{o._id.slice(-6)} ({o.status})</span>
                                            <span className="font-bold">₹{(o.totalAmount || 0).toLocaleString()}</span>
                                        </div>
                                    ))}
                                    <h4 className="font-bold text-gray-700 uppercase pt-2 flex items-center gap-1"><FiFileText /> Invoices ({(profile360.invoices || []).length})</h4>
                                    {(profile360.invoices || []).map((inv: any) => (
                                        <div key={inv._id} className="p-3 border border-gray-100 rounded-xl flex justify-between">
                                            <span className="font-bold">{inv.invoiceNumber} ({inv.status})</span>
                                            <span>₹{(inv.totalAmount || 0).toLocaleString()}</span>
                                        </div>
                                    ))}
                                    <h4 className="font-bold text-gray-700 uppercase pt-2">Payments ({(profile360.payments || []).length})</h4>
                                    {(profile360.payments || []).map((p: any) => (
                                        <div key={p._id} className="p-3 border border-gray-100 rounded-xl flex justify-between">
                                            <span className="uppercase font-semibold">{p.method} ({p.status})</span>
                                            <span className="font-bold text-emerald-700">₹{(p.amount || 0).toLocaleString()}</span>
                                        </div>
                                    ))}
                                </div>
                            )}

                            {active360Tab === 'support' && (
                                <div className="space-y-4 text-xs">
                                    <h4 className="font-bold text-gray-700 uppercase">Support Tickets ({(profile360.tickets || []).length})</h4>
                                    {(profile360.tickets || []).length === 0 ? (
                                        <p className="text-gray-400">No support tickets.</p>
                                    ) : profile360.tickets.map((tk: any) => (
                                        <div key={tk._id} className="p-3 border border-gray-100 rounded-xl flex justify-between">
                                            <span className="font-bold">{tk.ticketNumber} — {tk.subject}</span>
                                            <span className="uppercase">{tk.status} • {tk.priority}</span>
                                        </div>
                                    ))}
                                    <h4 className="font-bold text-gray-700 uppercase pt-2">Tasks & Follow-ups ({(profile360.tasks || []).length})</h4>
                                    {(profile360.tasks || []).length === 0 ? (
                                        <p className="text-gray-400">No tasks linked.</p>
                                    ) : profile360.tasks.map((t: any) => (
                                        <div key={t._id} className="p-3 border border-gray-100 rounded-xl flex justify-between">
                                            <span className="font-semibold">{t.title}</span>
                                            <span>{t.status} • {t.dueDate ? new Date(t.dueDate).toLocaleDateString() : ''}</span>
                                        </div>
                                    ))}
                                </div>
                            )}

                            {active360Tab === 'documents' && (
                                <div className="space-y-4">
                                    {(profile360.contracts || []).length > 0 && (
                                        <div className="space-y-2 text-xs">
                                            <h4 className="font-bold text-gray-700 uppercase">Contracts ({profile360.contracts.length})</h4>
                                            {profile360.contracts.map((ct: any) => (
                                                <div key={ct._id} className="p-3 border border-gray-100 rounded-xl flex justify-between">
                                                    <span className="font-bold">{ct.title}</span>
                                                    <span>{ct.status} • ₹{(ct.value || 0).toLocaleString()}</span>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                    <DocumentManager relatedTo="Customer" relatedId={profile360.customer._id} />
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
