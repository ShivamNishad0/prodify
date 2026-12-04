'use client';

import React, { useEffect, useState } from 'react';
import apiClient from '@/core/api/client';
import { FiSave, FiSend, FiCopy, FiCheck } from 'react-icons/fi';

export function OrganizationTab() {
    const [org, setOrg] = useState<any>(null);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [message, setMessage] = useState('');

    useEffect(() => {
        apiClient.get('/organizations/current')
            .then((res) => setOrg(res.data))
            .catch(() => setOrg(null))
            .finally(() => setLoading(false));
    }, []);

    const handleSave = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!org) return;
        setSaving(true);
        setMessage('');
        try {
            const res = await apiClient.put('/organizations/current', {
                name: org.name,
                gstin: org.gstin,
                phone: org.phone,
                website: org.website,
                settings: org.settings,
            });
            setOrg(res.data);
            setMessage('Organization settings updated.');
        } catch (err: any) {
            setMessage(err.response?.data?.msg || 'Failed to update organization.');
        } finally {
            setSaving(false);
        }
    };

    if (loading) return <p className="text-sm text-gray-500">Loading organization...</p>;
    if (!org) {
        return (
            <div className="text-sm text-gray-500">
                Your account is currently running in legacy single-tenant mode (no Organization linked).
            </div>
        );
    }

    return (
        <form onSubmit={handleSave} className="space-y-4">
            <div className="flex items-center justify-between">
                <h3 className="text-xl font-bold text-gray-800 m-0">Organization Profile</h3>
                <span className="px-3 py-1 rounded-full text-xs font-bold uppercase bg-brand-primary/10 text-brand-primary">
                    {org.subscription?.plan || 'free'} ({org.subscription?.status || 'trialing'})
                </span>
            </div>
            {message && <div className="p-2.5 rounded-lg bg-gray-50 text-xs font-semibold text-gray-700">{message}</div>}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                    <label className="text-xs font-bold text-gray-700 block mb-1">Company Name</label>
                    <input className="w-full p-2.5 border border-gray-200 rounded-lg text-sm" value={org.name || ''} onChange={(e) => setOrg({ ...org, name: e.target.value })} />
                </div>
                <div>
                    <label className="text-xs font-bold text-gray-700 block mb-1">GSTIN</label>
                    <input className="w-full p-2.5 border border-gray-200 rounded-lg text-sm" value={org.gstin || ''} onChange={(e) => setOrg({ ...org, gstin: e.target.value })} placeholder="22AAAAA0000A1Z5" />
                </div>
                <div>
                    <label className="text-xs font-bold text-gray-700 block mb-1">Phone</label>
                    <input className="w-full p-2.5 border border-gray-200 rounded-lg text-sm" value={org.phone || ''} onChange={(e) => setOrg({ ...org, phone: e.target.value })} />
                </div>
                <div>
                    <label className="text-xs font-bold text-gray-700 block mb-1">Website</label>
                    <input className="w-full p-2.5 border border-gray-200 rounded-lg text-sm" value={org.website || ''} onChange={(e) => setOrg({ ...org, website: e.target.value })} />
                </div>
                <div>
                    <label className="text-xs font-bold text-gray-700 block mb-1">Timezone</label>
                    <input className="w-full p-2.5 border border-gray-200 rounded-lg text-sm" value={org.settings?.timezone || 'Asia/Kolkata'} onChange={(e) => setOrg({ ...org, settings: { ...org.settings, timezone: e.target.value } })} />
                </div>
                <div>
                    <label className="text-xs font-bold text-gray-700 block mb-1">Currency</label>
                    <input className="w-full p-2.5 border border-gray-200 rounded-lg text-sm" value={org.settings?.currency || 'INR'} onChange={(e) => setOrg({ ...org, settings: { ...org.settings, currency: e.target.value } })} />
                </div>
            </div>
            <button type="submit" disabled={saving} className="inline-flex items-center gap-2 px-5 py-2.5 bg-brand-primary text-white rounded-xl font-bold text-sm hover:opacity-90 disabled:opacity-50">
                <FiSave /> {saving ? 'Saving...' : 'Save Organization'}
            </button>
        </form>
    );
}

export function TeamInvitesTab() {
    const [invites, setInvites] = useState<any[]>([]);
    const [email, setEmail] = useState('');
    const [role, setRole] = useState('Sales');
    const [lastLink, setLastLink] = useState('');
    const [copied, setCopied] = useState(false);
    const [error, setError] = useState('');

    const loadInvites = () => {
        apiClient.get('/organizations/invites')
            .then((res) => setInvites(res.data || []))
            .catch(() => setInvites([]));
    };

    useEffect(() => {
        loadInvites();
    }, []);

    const handleInvite = async (e: React.FormEvent) => {
        e.preventDefault();
        setError('');
        setLastLink('');
        try {
            const res = await apiClient.post('/organizations/invites', { email, role });
            setLastLink(res.data.inviteUrl || '');
            setEmail('');
            loadInvites();
        } catch (err: any) {
            setError(err.response?.data?.msg || 'Failed to send invite');
        }
    };

    return (
        <div className="space-y-5">
            <h3 className="text-xl font-bold text-gray-800 m-0">Team Invitations</h3>
            <form onSubmit={handleInvite} className="flex flex-wrap gap-3">
                <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="colleague@company.com"
                    className="flex-1 min-w-[200px] p-2.5 border border-gray-200 rounded-lg text-sm"
                />
                <select value={role} onChange={(e) => setRole(e.target.value)} className="p-2.5 border border-gray-200 rounded-lg text-sm">
                    {['Sales', 'Manager', 'Support', 'Accountant', 'Marketing', 'Viewer', 'CEO', 'admin'].map((r) => (
                        <option key={r} value={r}>{r}</option>
                    ))}
                </select>
                <button type="submit" className="inline-flex items-center gap-2 px-4 py-2.5 bg-brand-primary text-white rounded-lg text-sm font-bold">
                    <FiSend /> Send Invite
                </button>
            </form>
            {error && <p className="text-xs text-red-600 font-semibold">{error}</p>}
            {lastLink && (
                <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg flex items-center justify-between gap-2 text-xs">
                    <span className="truncate text-emerald-800">{lastLink}</span>
                    <button
                        type="button"
                        onClick={() => { navigator.clipboard.writeText(lastLink); setCopied(true); setTimeout(() => setCopied(false), 1500); }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 bg-white border border-emerald-300 rounded font-semibold text-emerald-700"
                    >
                        {copied ? <FiCheck /> : <FiCopy />} {copied ? 'Copied' : 'Copy'}
                    </button>
                </div>
            )}
            <div className="divide-y divide-gray-100 border border-gray-100 rounded-xl overflow-hidden">
                {invites.length === 0 ? (
                    <div className="p-4 text-xs text-gray-400 text-center">No invitations sent yet.</div>
                ) : invites.map((inv) => (
                    <div key={inv._id} className="p-3 flex items-center justify-between text-sm">
                        <div>
                            <div className="font-semibold text-gray-800">{inv.email}</div>
                            <div className="text-xs text-gray-400">Role: {inv.role}</div>
                        </div>
                        <span className={`px-2.5 py-0.5 rounded-full text-xs font-bold ${inv.status === 'accepted' ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'}`}>
                            {inv.status}
                        </span>
                    </div>
                ))}
            </div>
        </div>
    );
}

export function AuditLogsTab() {
    const [logs, setLogs] = useState<any[]>([]);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        apiClient.get('/organizations/audit-logs?limit=25')
            .then((res) => setLogs(res.data?.data || []))
            .catch(() => setLogs([]))
            .finally(() => setLoading(false));
    }, []);

    if (loading) return <p className="text-sm text-gray-500">Loading audit logs...</p>;

    return (
        <div className="space-y-4">
            <h3 className="text-xl font-bold text-gray-800 m-0">Security & Audit Logs</h3>
            <div className="overflow-x-auto border border-gray-100 rounded-xl">
                <table className="w-full text-left text-xs">
                    <thead className="bg-gray-50 text-gray-500 uppercase">
                        <tr>
                            <th className="p-3">Time</th>
                            <th className="p-3">User</th>
                            <th className="p-3">Action</th>
                            <th className="p-3">Entity</th>
                            <th className="p-3">Details</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                        {logs.length === 0 ? (
                            <tr><td colSpan={5} className="p-4 text-center text-gray-400">No audit events recorded yet.</td></tr>
                        ) : logs.map((log) => (
                            <tr key={log._id}>
                                <td className="p-3 text-gray-500 whitespace-nowrap">{new Date(log.createdAt).toLocaleString()}</td>
                                <td className="p-3 font-semibold text-gray-800">{log.user?.name || 'System'}</td>
                                <td className="p-3"><span className="px-2 py-0.5 rounded bg-gray-100 font-bold">{log.action}</span></td>
                                <td className="p-3 text-gray-700">{log.entity}</td>
                                <td className="p-3 text-gray-600">{log.details}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </div>
    );
}
