'use client';

import React, { useState, useEffect, useRef } from 'react';
import {
    FiSearch, FiPlus, FiEdit2, FiTrash2, FiCalendar, FiDownload,
    FiUpload, FiClock, FiCheckSquare, FiRefreshCw, FiX
} from 'react-icons/fi';
import apiClient, { downloadAuthenticatedFile } from '@/core/api/client';

const LEAD_SOURCES = ['website', 'landing_page', 'referral', 'cold_call', 'social_media', 'email_campaign', 'whatsapp', 'ads', 'other'];
const LEAD_STATUSES = ['new', 'attempted', 'contacted', 'qualified', 'nurturing', 'unqualified', 'converted', 'lost'];

const EMPTY_FORM = {
    name: '',
    email: '',
    phone: '',
    company: '',
    designation: '',
    industry: '',
    location: '',
    priority: 'medium',
    source: 'website',
    status: 'new',
    assignedTo: '',
    notes: '',
    budget: '',
    timeline: '',
    need: '',
    decisionMaker: false,
};

export default function LeadsManagement() {
    const [leads, setLeads] = useState<any[]>([]);
    const [users, setUsers] = useState<any[]>([]);
    const [searchTerm, setSearchTerm] = useState('');
    const [statusFilter, setStatusFilter] = useState('');
    const [sourceFilter, setSourceFilter] = useState('');
    const [loading, setLoading] = useState(true);
    const [selectedIds, setSelectedIds] = useState<string[]>([]);
    const [bulkStatus, setBulkStatus] = useState('contacted');
    const [bulkAssignee, setBulkAssignee] = useState('');

    // Modals
    const [showFormModal, setShowFormModal] = useState(false);
    const [editingLead, setEditingLead] = useState<any>(null);
    const [form, setForm] = useState({ ...EMPTY_FORM });
    const [formError, setFormError] = useState('');

    const [followUpLead, setFollowUpLead] = useState<any>(null);
    const [followUpDate, setFollowUpDate] = useState('');
    const [followUpNote, setFollowUpNote] = useState('');

    const [detailLead, setDetailLead] = useState<any>(null);
    const [bannerMsg, setBannerMsg] = useState('');
    const csvInputRef = useRef<HTMLInputElement>(null);

    const fetchLeads = async () => {
        setLoading(true);
        try {
            const params = new URLSearchParams();
            if (statusFilter) params.set('status', statusFilter);
            if (sourceFilter) params.set('source', sourceFilter);
            const qs = params.toString();
            const response = await apiClient.get(`/leads${qs ? `?${qs}` : ''}`);
            setLeads(Array.isArray(response.data) ? response.data : response.data?.data || []);
        } catch (err) {
            console.error('Failed to fetch leads', err);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchLeads();
    }, [statusFilter, sourceFilter]);

    useEffect(() => {
        apiClient.get('/auth/users')
            .then((res) => setUsers(Array.isArray(res.data) ? res.data : []))
            .catch(() => setUsers([]));
    }, []);

    const openCreateModal = () => {
        setEditingLead(null);
        setForm({ ...EMPTY_FORM });
        setFormError('');
        setShowFormModal(true);
    };

    const openEditModal = (lead: any) => {
        setEditingLead(lead);
        setForm({
            name: lead.name || '',
            email: lead.email || '',
            phone: lead.phone || '',
            company: lead.company || '',
            designation: lead.designation || '',
            industry: lead.industry || '',
            location: lead.location || '',
            priority: lead.priority || 'medium',
            source: lead.source || 'website',
            status: lead.status || 'new',
            assignedTo: lead.assignedTo?._id || lead.assignedTo || '',
            notes: lead.notes || '',
            budget: lead.qualification?.budget ? String(lead.qualification.budget) : '',
            timeline: lead.qualification?.timeline || '',
            need: lead.qualification?.need || '',
            decisionMaker: Boolean(lead.qualification?.decisionMaker),
        });
        setFormError('');
        setShowFormModal(true);
    };

    const handleSaveLead = async (e: React.FormEvent) => {
        e.preventDefault();
        setFormError('');
        const payload = {
            name: form.name,
            email: form.email,
            phone: form.phone,
            company: form.company,
            designation: form.designation,
            industry: form.industry,
            location: form.location,
            priority: form.priority,
            source: form.source,
            status: form.status,
            assignedTo: form.assignedTo || null,
            notes: form.notes,
            qualification: {
                budget: Number(form.budget) || 0,
                timeline: form.timeline,
                need: form.need,
                decisionMaker: form.decisionMaker,
            },
        };

        try {
            if (editingLead) {
                await apiClient.put(`/leads/${editingLead._id}`, payload);
                setBannerMsg('Lead updated successfully.');
            } else {
                await apiClient.post('/leads', payload);
                setBannerMsg('Lead created successfully.');
            }
            setShowFormModal(false);
            fetchLeads();
        } catch (err: any) {
            setFormError(err.response?.data?.msg || 'Failed to save lead');
        }
    };

    const handleDelete = async (id: string) => {
        if (!confirm('Delete this lead?')) return;
        try {
            await apiClient.delete(`/leads/${id}`);
            setSelectedIds((prev) => prev.filter((x) => x !== id));
            fetchLeads();
        } catch (err) {
            console.error('Failed to delete lead', err);
        }
    };

    const convertLead = async (id: string) => {
        const createDeal = confirm('Convert lead to Customer & Account? Click OK to also create a Pipeline Deal.');
        try {
            await apiClient.post(`/leads/${id}/convert`, { createDeal });
            setBannerMsg('Lead converted successfully!');
            fetchLeads();
        } catch (error: any) {
            alert(error.response?.data?.msg || 'Cannot convert lead');
        }
    };

    const handleScheduleFollowUp = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!followUpLead || !followUpDate) return;
        try {
            await apiClient.post(`/leads/${followUpLead._id}/follow-up`, {
                dueDate: followUpDate,
                note: followUpNote,
            });
            setBannerMsg(`Follow-up scheduled for ${followUpLead.name}`);
            setFollowUpLead(null);
            setFollowUpDate('');
            setFollowUpNote('');
            fetchLeads();
        } catch (err) {
            console.error('Failed to schedule follow-up', err);
        }
    };

    const openDetails = async (id: string) => {
        try {
            const res = await apiClient.get(`/leads/${id}`);
            setDetailLead(res.data);
        } catch (err) {
            console.error('Failed to load lead details', err);
        }
    };

    const handleBulkAction = async (action: 'update_status' | 'assign' | 'delete') => {
        if (selectedIds.length === 0) return;
        if (action === 'delete' && !confirm(`Delete ${selectedIds.length} selected lead(s)?`)) return;
        try {
            await apiClient.post('/leads/bulk', {
                ids: selectedIds,
                action,
                status: bulkStatus,
                assignedTo: bulkAssignee || null,
            });
            setSelectedIds([]);
            setBannerMsg('Bulk action applied.');
            fetchLeads();
        } catch (err) {
            console.error('Bulk action failed', err);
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
            const res = await apiClient.post('/leads/import', { leads: parsed });
            setBannerMsg(`Imported ${res.data.importedCount} leads (${res.data.skippedDuplicates} duplicates skipped).`);
            fetchLeads();
        } catch (err) {
            console.error('CSV import failed', err);
        } finally {
            if (csvInputRef.current) csvInputRef.current.value = '';
        }
    };

    const getStatusBadge = (status: string) => {
        switch (status) {
            case 'new': return 'bg-blue-100 text-blue-800';
            case 'attempted':
            case 'contacted': return 'bg-yellow-100 text-yellow-800';
            case 'qualified': return 'bg-green-100 text-green-800';
            case 'nurturing': return 'bg-indigo-100 text-indigo-800';
            case 'unqualified':
            case 'lost': return 'bg-red-100 text-red-800';
            case 'converted': return 'bg-purple-100 text-purple-800';
            default: return 'bg-gray-100 text-gray-800';
        }
    };

    const getScoreColor = (score: number) => {
        if (score <= 40) return 'bg-red-500';
        if (score <= 70) return 'bg-yellow-500';
        return 'bg-green-500';
    };

    const filteredLeads = leads.filter((lead) =>
        lead.name?.toLowerCase().includes(searchTerm.toLowerCase()) ||
        lead.email?.toLowerCase().includes(searchTerm.toLowerCase()) ||
        lead.company?.toLowerCase().includes(searchTerm.toLowerCase())
    );

    const toggleSelectAll = () => {
        if (selectedIds.length === filteredLeads.length) setSelectedIds([]);
        else setSelectedIds(filteredLeads.map((l) => l._id));
    };

    return (
        <div className="p-7.5 max-w-[1400px] mx-auto min-h-[90vh]">
            <div className="bg-gradient-to-r from-brand-primary to-brand-primary-dark text-white p-6.25 rounded-[15px] shadow-lg mb-6.25 flex flex-wrap justify-between items-center gap-4">
                <div>
                    <h1 className="m-0 mb-2 text-[32px] font-bold">Lead Management</h1>
                    <p className="m-0 opacity-90">Capture, qualify, score, assign, and convert sales leads</p>
                </div>
                <div className="flex flex-wrap items-center gap-2.5">
                    <input type="file" ref={csvInputRef} accept=".csv" onChange={handleCsvImport} className="hidden" />
                    <button onClick={() => csvInputRef.current?.click()} className="bg-white/15 text-white px-3.5 py-2 rounded-lg text-sm font-semibold flex items-center gap-1.5 hover:bg-white/25 transition">
                        <FiUpload /> Import CSV
                    </button>
                    <button onClick={() => downloadAuthenticatedFile('/leads/export', 'leads_export.csv')} className="bg-white/15 text-white px-3.5 py-2 rounded-lg text-sm font-semibold flex items-center gap-1.5 hover:bg-white/25 transition">
                        <FiDownload /> Export CSV
                    </button>
                    <button onClick={openCreateModal} className="bg-white text-brand-primary px-4 py-2 rounded-lg font-bold flex items-center gap-2 hover:bg-gray-100 transition">
                        <FiPlus /> Add Lead
                    </button>
                </div>
            </div>

            {bannerMsg && (
                <div className="mb-4 px-4 py-2.5 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl text-sm flex justify-between items-center">
                    <span>{bannerMsg}</span>
                    <button onClick={() => setBannerMsg('')}><FiX /></button>
                </div>
            )}

            {/* Search & Filters */}
            <div className="bg-white rounded-[15px] p-5 shadow-md border border-gray-200 flex justify-between items-center gap-4 flex-wrap mb-4">
                <div className="relative flex-1 min-w-[240px]">
                    <FiSearch className="absolute left-[15px] top-1/2 -translate-y-1/2 text-gray-400" />
                    <input
                        className="pl-10 pr-4 py-2.5 border border-gray-200 rounded-lg w-full text-sm outline-none focus:border-brand-primary transition-colors"
                        placeholder="Search leads by name, email, or company..."
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                    />
                </div>
                <div className="flex flex-wrap gap-2.5">
                    <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="p-2.5 border border-gray-200 rounded-lg text-sm capitalize">
                        <option value="">All Statuses</option>
                        {LEAD_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
                    </select>
                    <select value={sourceFilter} onChange={(e) => setSourceFilter(e.target.value)} className="p-2.5 border border-gray-200 rounded-lg text-sm capitalize">
                        <option value="">All Sources</option>
                        {LEAD_SOURCES.map((s) => <option key={s} value={s}>{s.replace('_', ' ')}</option>)}
                    </select>
                </div>
            </div>

            {/* Bulk Actions Bar */}
            {selectedIds.length > 0 && (
                <div className="bg-brand-primary/5 border border-brand-primary/20 rounded-xl p-3 mb-4 flex flex-wrap items-center gap-3 text-sm">
                    <span className="font-bold text-brand-primary flex items-center gap-1.5">
                        <FiCheckSquare /> {selectedIds.length} selected
                    </span>
                    <select value={bulkStatus} onChange={(e) => setBulkStatus(e.target.value)} className="p-1.5 border border-gray-200 rounded bg-white text-xs capitalize">
                        {LEAD_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
                    </select>
                    <button onClick={() => handleBulkAction('update_status')} className="px-3 py-1.5 bg-brand-primary text-white rounded text-xs font-bold">
                        Apply Status
                    </button>
                    <select value={bulkAssignee} onChange={(e) => setBulkAssignee(e.target.value)} className="p-1.5 border border-gray-200 rounded bg-white text-xs">
                        <option value="">Unassigned</option>
                        {users.map((u) => <option key={u._id} value={u._id}>{u.name}</option>)}
                    </select>
                    <button onClick={() => handleBulkAction('assign')} className="px-3 py-1.5 bg-gray-800 text-white rounded text-xs font-bold">
                        Assign Owner
                    </button>
                    <button onClick={() => handleBulkAction('delete')} className="px-3 py-1.5 bg-red-600 text-white rounded text-xs font-bold ml-auto">
                        Delete Selected
                    </button>
                </div>
            )}

            {/* Leads Table */}
            <div className="bg-white rounded-[15px] shadow-md border border-gray-200 p-2.5 overflow-hidden">
                <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-sm">
                        <thead>
                            <tr className="text-left border-b-2 border-gray-50 text-gray-400">
                                <th className="p-[15px]">
                                    <input type="checkbox" checked={filteredLeads.length > 0 && selectedIds.length === filteredLeads.length} onChange={toggleSelectAll} />
                                </th>
                                <th className="p-[15px]">Lead</th>
                                <th className="p-[15px]">Company</th>
                                <th className="p-[15px]">Source</th>
                                <th className="p-[15px]">Status</th>
                                <th className="p-[15px]">Score</th>
                                <th className="p-[15px]">Owner</th>
                                <th className="p-[15px]">Actions</th>
                            </tr>
                        </thead>
                        <tbody>
                            {loading ? (
                                <tr><td colSpan={8} className="text-center p-6 text-gray-400">Loading leads...</td></tr>
                            ) : filteredLeads.length === 0 ? (
                                <tr><td colSpan={8} className="text-center p-6 text-gray-400">No leads found</td></tr>
                            ) : filteredLeads.map((lead) => (
                                <tr key={lead._id} className="border-b border-gray-50 hover:bg-gray-50/50 transition-colors">
                                    <td className="p-[15px]">
                                        <input
                                            type="checkbox"
                                            checked={selectedIds.includes(lead._id)}
                                            onChange={() => setSelectedIds((prev) => prev.includes(lead._id) ? prev.filter((x) => x !== lead._id) : [...prev, lead._id])}
                                        />
                                    </td>
                                    <td className="p-[15px]">
                                        <button onClick={() => openDetails(lead._id)} className="font-semibold text-gray-800 hover:text-brand-primary text-left">
                                            {lead.name}
                                        </button>
                                        <div className="text-xs text-gray-400">{lead.email}</div>
                                    </td>
                                    <td className="p-[15px]">{lead.company || '-'}</td>
                                    <td className="p-[15px] capitalize">{lead.source?.replace('_', ' ')}</td>
                                    <td className="p-[15px]">
                                        <span className={`px-2.5 py-1 rounded-full text-xs font-bold capitalize ${getStatusBadge(lead.status)}`}>
                                            {lead.status}
                                        </span>
                                    </td>
                                    <td className="p-[15px]">
                                        <div className="flex items-center gap-2">
                                            <span className="font-bold">{lead.score}</span>
                                            <div className="w-16 bg-gray-200 rounded-full h-2">
                                                <div className={`h-2 rounded-full ${getScoreColor(lead.score)}`} style={{ width: `${lead.score}%` }}></div>
                                            </div>
                                        </div>
                                    </td>
                                    <td className="p-[15px] text-xs text-gray-600">{lead.assignedTo?.name || 'Unassigned'}</td>
                                    <td className="p-[15px] whitespace-nowrap space-x-1.5">
                                        <button onClick={() => openEditModal(lead)} className="p-1.5 text-gray-500 hover:text-brand-primary rounded" title="Edit">
                                            <FiEdit2 />
                                        </button>
                                        <button onClick={() => setFollowUpLead(lead)} className="p-1.5 text-gray-500 hover:text-amber-600 rounded" title="Schedule Follow-up">
                                            <FiCalendar />
                                        </button>
                                        <button onClick={() => openDetails(lead._id)} className="p-1.5 text-gray-500 hover:text-blue-600 rounded" title="Lifecycle & History">
                                            <FiClock />
                                        </button>
                                        {lead.status !== 'converted' && (
                                            <button onClick={() => convertLead(lead._id)} className="bg-brand-primary text-white px-2.5 py-1 rounded text-xs font-semibold hover:opacity-90">
                                                Convert
                                            </button>
                                        )}
                                        <button onClick={() => handleDelete(lead._id)} className="p-1.5 text-gray-400 hover:text-red-500 rounded" title="Delete">
                                            <FiTrash2 />
                                        </button>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </div>

            {/* Add / Edit Lead Modal */}
            {showFormModal && (
                <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
                    <form onSubmit={handleSaveLead} className="bg-white rounded-2xl p-6 w-full max-w-2xl max-h-[90vh] overflow-y-auto space-y-4 shadow-xl">
                        <div className="flex justify-between items-center">
                            <h2 className="text-lg font-bold text-gray-800 m-0">{editingLead ? 'Edit Lead' : 'Add New Lead'}</h2>
                            <button type="button" onClick={() => setShowFormModal(false)}><FiX /></button>
                        </div>
                        {formError && <div className="p-2.5 bg-red-50 border border-red-200 text-red-700 text-xs rounded-lg font-semibold">{formError}</div>}

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <input required placeholder="Full Name *" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="p-2.5 border border-gray-200 rounded-lg text-sm" />
                            <input required type="email" placeholder="Email *" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="p-2.5 border border-gray-200 rounded-lg text-sm" />
                            <input placeholder="Phone" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="p-2.5 border border-gray-200 rounded-lg text-sm" />
                            <input placeholder="Company" value={form.company} onChange={(e) => setForm({ ...form, company: e.target.value })} className="p-2.5 border border-gray-200 rounded-lg text-sm" />
                            <select value={form.source} onChange={(e) => setForm({ ...form, source: e.target.value })} className="p-2.5 border border-gray-200 rounded-lg text-sm capitalize">
                                {LEAD_SOURCES.map((s) => <option key={s} value={s}>{s.replace('_', ' ')}</option>)}
                            </select>
                            <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })} className="p-2.5 border border-gray-200 rounded-lg text-sm capitalize">
                                {LEAD_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
                            </select>
                            <select value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })} className="p-2.5 border border-gray-200 rounded-lg text-sm">
                                <option value="low">Priority: Low</option>
                                <option value="medium">Priority: Medium</option>
                                <option value="high">Priority: High</option>
                            </select>
                            <select value={form.assignedTo} onChange={(e) => setForm({ ...form, assignedTo: e.target.value })} className="p-2.5 border border-gray-200 rounded-lg text-sm">
                                <option value="">Assign Owner (Unassigned)</option>
                                {users.map((u) => <option key={u._id} value={u._id}>{u.name} ({u.role})</option>)}
                            </select>
                        </div>

                        <div className="p-3.5 bg-gray-50 rounded-xl space-y-2.5">
                            <div className="text-xs font-bold uppercase text-gray-500">Lead Qualification</div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <input type="number" placeholder="Budget (₹)" value={form.budget} onChange={(e) => setForm({ ...form, budget: e.target.value })} className="p-2 border border-gray-200 bg-white rounded-lg text-sm" />
                                <input placeholder="Purchase Timeline (e.g. Q1 2027)" value={form.timeline} onChange={(e) => setForm({ ...form, timeline: e.target.value })} className="p-2 border border-gray-200 bg-white rounded-lg text-sm" />
                                <input placeholder="Requirement / Need" value={form.need} onChange={(e) => setForm({ ...form, need: e.target.value })} className="p-2 border border-gray-200 bg-white rounded-lg text-sm sm:col-span-2" />
                            </div>
                            <label className="inline-flex items-center gap-2 text-xs font-semibold text-gray-700">
                                <input type="checkbox" checked={form.decisionMaker} onChange={(e) => setForm({ ...form, decisionMaker: e.target.checked })} />
                                Decision Maker Confirmed (+10 score)
                            </label>
                        </div>

                        <textarea placeholder="Notes..." value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} className="w-full p-2.5 border border-gray-200 rounded-lg text-sm h-20" />
                        <div className="flex justify-end gap-2">
                            <button type="button" onClick={() => setShowFormModal(false)} className="px-4 py-2 text-sm text-gray-600 rounded-lg hover:bg-gray-100">Cancel</button>
                            <button type="submit" className="px-4 py-2 text-sm font-bold text-white bg-brand-primary rounded-lg">{editingLead ? 'Update Lead' : 'Create Lead'}</button>
                        </div>
                    </form>
                </div>
            )}

            {/* Schedule Follow-up Modal */}
            {followUpLead && (
                <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
                    <form onSubmit={handleScheduleFollowUp} className="bg-white rounded-2xl p-6 w-full max-w-md space-y-3 shadow-xl">
                        <h3 className="text-lg font-bold text-gray-800 m-0">Schedule Follow-up: {followUpLead.name}</h3>
                        <input required type="datetime-local" value={followUpDate} onChange={(e) => setFollowUpDate(e.target.value)} className="w-full p-2.5 border border-gray-200 rounded-lg text-sm" />
                        <textarea placeholder="Follow-up agenda / note..." value={followUpNote} onChange={(e) => setFollowUpNote(e.target.value)} className="w-full p-2.5 border border-gray-200 rounded-lg text-sm h-20" />
                        <div className="flex justify-end gap-2">
                            <button type="button" onClick={() => setFollowUpLead(null)} className="px-4 py-2 text-sm text-gray-600 rounded-lg">Cancel</button>
                            <button type="submit" className="px-4 py-2 text-sm font-bold text-white bg-brand-primary rounded-lg">Save Follow-up</button>
                        </div>
                    </form>
                </div>
            )}

            {/* Lead Lifecycle & History Modal */}
            {detailLead && (
                <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
                    <div className="bg-white rounded-2xl p-6 w-full max-w-lg max-h-[85vh] overflow-y-auto space-y-4 shadow-xl">
                        <div className="flex justify-between items-center">
                            <h3 className="text-lg font-bold text-gray-800 m-0">{detailLead.name} — Lifecycle</h3>
                            <button onClick={() => setDetailLead(null)}><FiX /></button>
                        </div>
                        <div className="text-xs text-gray-600 space-y-1">
                            <div><b>Email:</b> {detailLead.email} | <b>Phone:</b> {detailLead.phone || '-'}</div>
                            <div><b>Qualification Budget:</b> ₹{detailLead.qualification?.budget || 0} | <b>Timeline:</b> {detailLead.qualification?.timeline || '-'}</div>
                            {detailLead.nextFollowUpAt && <div><b>Next Follow-up:</b> {new Date(detailLead.nextFollowUpAt).toLocaleString()}</div>}
                            {detailLead.convertedAt && <div><b>Converted At:</b> {new Date(detailLead.convertedAt).toLocaleString()}</div>}
                        </div>
                        <div>
                            <h4 className="text-xs font-bold uppercase text-gray-400 mb-2">Status History</h4>
                            <div className="space-y-1.5 text-xs">
                                {(detailLead.statusHistory || []).map((h: any, idx: number) => (
                                    <div key={idx} className="p-2 bg-gray-50 rounded flex justify-between">
                                        <span><b>{h.status}</b> — {h.note || 'Updated'}</span>
                                        <span className="text-gray-400">{new Date(h.changedAt).toLocaleDateString()}</span>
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
