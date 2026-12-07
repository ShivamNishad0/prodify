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
            <div className="flex flex-wrap gap-3">
                <button type="submit" disabled={saving} className="inline-flex items-center gap-2 px-5 py-2.5 bg-brand-primary text-white rounded-xl font-bold text-sm hover:opacity-90 disabled:opacity-50">
                    <FiSave /> {saving ? 'Saving...' : 'Save Organization'}
                </button>
                {org.verification?.status !== 'verified' && (
                    <button
                        type="button"
                        onClick={async () => {
                            try {
                                const res = await apiClient.post('/organizations/current/verify', { gstin: org.gstin });
                                setOrg(res.data);
                                setMessage('Organization verified successfully.');
                            } catch (err: any) {
                                setMessage(err.response?.data?.msg || 'Verification failed.');
                            }
                        }}
                        className="inline-flex items-center gap-2 px-4 py-2.5 bg-emerald-600 text-white rounded-xl font-bold text-sm hover:bg-emerald-700"
                    >
                        <FiCheck /> Verify Organization & GSTIN
                    </button>
                )}
            </div>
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

export function SubscriptionBillingTab() {
    const [plans, setPlans] = useState<any[]>([]);
    const [subData, setSubData] = useState<any | null>(null);
    const [billingCycle, setBillingCycle] = useState<'monthly' | 'yearly'>('monthly');
    const [msg, setMsg] = useState('');

    const fetchSub = async () => {
        try {
            const [pRes, sRes] = await Promise.all([
                apiClient.get('/organizations/plans'),
                apiClient.get('/organizations/current/subscription').catch(() => ({ data: null })),
            ]);
            setPlans(Array.isArray(pRes.data) ? pRes.data : []);
            setSubData(sRes.data);
        } catch {
            // ignore
        }
    };

    useEffect(() => {
        fetchSub();
    }, []);

    const handleSubscribe = async (planKey: string) => {
        setMsg('');
        try {
            await apiClient.post('/organizations/current/subscribe', {
                plan: planKey,
                billingCycle,
                paymentMethod: 'card',
            });
            setMsg(`Subscription updated to ${planKey.toUpperCase()} (${billingCycle}).`);
            fetchSub();
        } catch (err: any) {
            setMsg(err.response?.data?.msg || 'Subscription update failed.');
        }
    };

    const handleCancel = async () => {
        try {
            await apiClient.post('/organizations/current/cancel-subscription', { reason: 'Cancelled from Billing Console' });
            setMsg('Subscription cancelled.');
            fetchSub();
        } catch (err: any) {
            setMsg(err.response?.data?.msg || 'Cancellation failed.');
        }
    };

    const org = subData?.organization;
    const usage = subData?.usage;
    const invoices = subData?.invoices || [];

    return (
        <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                    <h3 className="text-xl font-bold text-gray-800 m-0">Subscription & Usage</h3>
                    {org && (
                        <p className="text-xs text-gray-500 mt-1 mb-0">
                            Current Plan: <strong className="uppercase">{org.subscription?.plan}</strong> ({org.subscription?.status?.replace(/_/g, ' ')})
                        </p>
                    )}
                </div>
                <div className="flex gap-1 bg-gray-100 p-1 rounded-xl">
                    <button onClick={() => setBillingCycle('monthly')} className={`px-3 py-1 rounded-lg text-xs font-bold ${billingCycle === 'monthly' ? 'bg-white shadow text-brand-primary' : 'text-gray-600'}`}>Monthly</button>
                    <button onClick={() => setBillingCycle('yearly')} className={`px-3 py-1 rounded-lg text-xs font-bold ${billingCycle === 'yearly' ? 'bg-white shadow text-brand-primary' : 'text-gray-600'}`}>Yearly</button>
                </div>
            </div>

            {msg && <div className="p-3 rounded-xl bg-blue-50 text-blue-800 text-xs font-semibold">{msg}</div>}

            {usage && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="p-4 rounded-xl border border-gray-200 bg-gray-50">
                        <div className="text-xs text-gray-500 font-semibold">User Seats</div>
                        <div className="text-lg font-bold text-gray-800 mt-1">{usage.users} / {usage.maxUsers} seats used</div>
                    </div>
                    <div className="p-4 rounded-xl border border-gray-200 bg-gray-50">
                        <div className="text-xs text-gray-500 font-semibold">Storage Usage</div>
                        <div className="text-lg font-bold text-gray-800 mt-1">{usage.storageMB} MB / {usage.maxStorageMB} MB</div>
                    </div>
                </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                {plans.map((p) => {
                    const price = billingCycle === 'yearly' ? p.yearlyPrice : p.monthlyPrice;
                    const isCurrent = org?.subscription?.plan === p.key;
                    return (
                        <div key={p.key} className={`p-4 rounded-2xl border space-y-2 ${isCurrent ? 'border-brand-primary bg-brand-primary/5' : 'border-gray-200 bg-white'}`}>
                            <div className="font-bold text-gray-800 text-base">{p.name}</div>
                            <div className="text-xl font-bold text-brand-primary">₹{price.toLocaleString()}<span className="text-xs text-gray-400">/{billingCycle === 'yearly' ? 'yr' : 'mo'}</span></div>
                            <ul className="text-xs text-gray-600 pl-4 space-y-1 m-0">
                                <li>Up to {p.maxUsers} users</li>
                                <li>{p.maxStorageMB} MB storage</li>
                                <li>CRM: {p.crmTier}</li>
                                <li>Automation: {p.automationTier}</li>
                                <li>Reports: {p.reportsTier}</li>
                            </ul>
                            <button
                                onClick={() => handleSubscribe(p.key)}
                                disabled={isCurrent && org?.subscription?.status === 'active'}
                                className="w-full py-2 mt-2 rounded-xl bg-brand-primary text-white text-xs font-bold disabled:opacity-50"
                            >
                                {isCurrent ? 'Current Plan' : `Select ${p.name}`}
                            </button>
                        </div>
                    );
                })}
            </div>

            {org && org.subscription?.status !== 'cancelled' && (
                <div>
                    <button onClick={handleCancel} className="text-xs text-red-600 font-bold hover:underline">
                        Cancel Subscription
                    </button>
                </div>
            )}

            {invoices.length > 0 && (
                <div className="space-y-2">
                    <h4 className="text-sm font-bold text-gray-800 m-0">Subscription Invoices</h4>
                    <div className="border border-gray-100 rounded-xl overflow-x-auto">
                        <table className="w-full text-left text-xs">
                            <thead className="bg-gray-50 text-gray-500 uppercase">
                                <tr><th className="p-3">Invoice #</th><th className="p-3">Plan</th><th className="p-3">Amount</th><th className="p-3">Status</th></tr>
                            </thead>
                            <tbody className="divide-y divide-gray-100">
                                {invoices.map((inv: any) => (
                                    <tr key={inv._id}>
                                        <td className="p-3 font-bold">{inv.invoiceNumber}</td>
                                        <td className="p-3 capitalize">{inv.plan} ({inv.billingCycle})</td>
                                        <td className="p-3">₹{inv.totalAmount}</td>
                                        <td className="p-3 capitalize font-semibold">{inv.status}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}
        </div>
    );
}

export function SuperAdminTenantsTab() {
    const [data, setData] = useState<any | null>(null);
    const [error, setError] = useState('');

    const fetchTenants = async () => {
        try {
            const res = await apiClient.get('/organizations/admin/tenants');
            setData(res.data);
            setError('');
        } catch (err: any) {
            setError(err.response?.data?.msg || 'Platform Super Admin access required.');
        }
    };

    useEffect(() => {
        fetchTenants();
    }, []);

    if (error) return <div className="p-4 rounded-xl bg-amber-50 text-amber-800 text-xs font-semibold">{error}</div>;
    if (!data) return <p className="text-sm text-gray-500">Loading platform tenants...</p>;

    return (
        <div className="space-y-5">
            <h3 className="text-xl font-bold text-gray-800 m-0">Platform Super Admin Console</h3>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3.5 rounded-xl bg-gray-50 border border-gray-200"><div className="text-xs text-gray-500">Tenants</div><div className="text-xl font-bold">{data.summary?.totalTenants}</div></div>
                <div className="p-3.5 rounded-xl bg-gray-50 border border-gray-200"><div className="text-xs text-gray-500">Active</div><div className="text-xl font-bold text-emerald-600">{data.summary?.activeCount}</div></div>
                <div className="p-3.5 rounded-xl bg-gray-50 border border-gray-200"><div className="text-xs text-gray-500">Suspended</div><div className="text-xl font-bold text-red-600">{data.summary?.suspendedCount}</div></div>
                <div className="p-3.5 rounded-xl bg-gray-50 border border-gray-200"><div className="text-xs text-gray-500">Platform MRR</div><div className="text-xl font-bold text-brand-primary">₹{data.summary?.mrr?.toLocaleString()}</div></div>
            </div>

            <div className="border border-gray-100 rounded-xl overflow-x-auto">
                <table className="w-full text-left text-xs">
                    <thead className="bg-gray-50 text-gray-500 uppercase">
                        <tr><th className="p-3">Organization</th><th className="p-3">Plan</th><th className="p-3">Users</th><th className="p-3">Status</th><th className="p-3 text-right">Action</th></tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                        {data.tenants?.map((t: any) => (
                            <tr key={t._id}>
                                <td className="p-3 font-bold text-gray-800">{t.name} <span className="text-gray-400 font-normal">({t.slug})</span></td>
                                <td className="p-3 capitalize">{t.subscription?.plan || 'free'}</td>
                                <td className="p-3">{t.userCount}</td>
                                <td className="p-3 capitalize font-semibold">{t.isActive ? t.subscription?.status : 'suspended'}</td>
                                <td className="p-3 text-right">
                                    {t.isActive ? (
                                        <button onClick={async () => { await apiClient.post(`/organizations/admin/tenants/${t._id}/suspend`, {}); fetchTenants(); }} className="px-2.5 py-1 bg-red-50 text-red-700 font-bold rounded">Suspend</button>
                                    ) : (
                                        <button onClick={async () => { await apiClient.post(`/organizations/admin/tenants/${t._id}/reactivate`, {}); fetchTenants(); }} className="px-2.5 py-1 bg-emerald-50 text-emerald-700 font-bold rounded">Reactivate</button>
                                    )}
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </div>
    );
}

export function EnterpriseSecurityTab() {
    const [apiKeys, setApiKeys] = useState<any[]>([]);
    const [webhooks, setWebhooks] = useState<any[]>([]);
    const [health, setHealth] = useState<any | null>(null);
    const [newKeyName, setNewKeyName] = useState('');
    const [createdRawKey, setCreatedRawKey] = useState('');
    const [webhookForm, setWebhookForm] = useState({ name: '', url: '' });
    const [mfaSetup, setMfaSetup] = useState<any | null>(null);
    const [mfaCode, setMfaCode] = useState('');
    const [statusMsg, setStatusMsg] = useState('');

    const fetchAll = async () => {
        const [kRes, wRes, hRes] = await Promise.all([
            apiClient.get('/enterprise/api-keys').catch(() => ({ data: [] })),
            apiClient.get('/webhooks').catch(() => ({ data: [] })),
            apiClient.get('/enterprise/monitoring/health').catch(() => ({ data: null })),
        ]);
        setApiKeys(Array.isArray(kRes.data) ? kRes.data : []);
        setWebhooks(Array.isArray(wRes.data) ? wRes.data : []);
        setHealth(hRes.data);
    };

    useEffect(() => {
        fetchAll();
    }, []);

    const handleCreateKey = async (e: React.FormEvent) => {
        e.preventDefault();
        try {
            const res = await apiClient.post('/enterprise/api-keys', { name: newKeyName });
            setCreatedRawKey(res.data?.rawKey || '');
            setNewKeyName('');
            fetchAll();
        } catch (err: any) {
            setStatusMsg(err.response?.data?.msg || 'Failed to create API key');
        }
    };

    const handleCreateWebhook = async (e: React.FormEvent) => {
        e.preventDefault();
        try {
            await apiClient.post('/webhooks', webhookForm);
            setWebhookForm({ name: '', url: '' });
            fetchAll();
        } catch (err: any) {
            setStatusMsg(err.response?.data?.msg || 'Failed to create webhook');
        }
    };

    const handleSetupMfa = async () => {
        try {
            const res = await apiClient.post('/enterprise/mfa/setup');
            setMfaSetup(res.data);
        } catch {
            setStatusMsg('MFA setup failed');
        }
    };

    const handleVerifyMfa = async (e: React.FormEvent) => {
        e.preventDefault();
        try {
            await apiClient.post('/enterprise/mfa/verify', { code: mfaCode });
            setStatusMsg('MFA enabled on your account.');
            setMfaSetup(null);
            setMfaCode('');
        } catch (err: any) {
            setStatusMsg(err.response?.data?.msg || 'Invalid MFA code');
        }
    };

    return (
        <div className="space-y-6">
            <h3 className="text-xl font-bold text-gray-800 m-0">Enterprise API, Security & Monitoring</h3>
            {statusMsg && <div className="p-2.5 rounded-lg bg-blue-50 text-blue-800 text-xs font-semibold">{statusMsg}</div>}

            {health && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="p-3 rounded-xl bg-gray-50 border border-gray-200"><div className="text-xs text-gray-500">System Health</div><div className="text-base font-bold text-emerald-600 capitalize">{health.status}</div></div>
                    <div className="p-3 rounded-xl bg-gray-50 border border-gray-200"><div className="text-xs text-gray-500">Memory RSS</div><div className="text-base font-bold">{health.memoryMB?.rss} MB</div></div>
                    <div className="p-3 rounded-xl bg-gray-50 border border-gray-200"><div className="text-xs text-gray-500">Queue Pending/Retry</div><div className="text-base font-bold">{(health.queue?.queued || 0) + (health.queue?.retrying || 0)}</div></div>
                    <div className="p-3 rounded-xl bg-gray-50 border border-gray-200"><div className="text-xs text-gray-500">Failed Jobs</div><div className="text-base font-bold text-red-600">{health.queue?.failed || 0}</div></div>
                </div>
            )}

            {/* API Keys */}
            <div className="p-4 rounded-xl border border-gray-200 space-y-3">
                <h4 className="text-sm font-bold text-gray-800 m-0">Public API Keys</h4>
                <form onSubmit={handleCreateKey} className="flex gap-2">
                    <input required placeholder="Key Name (e.g. ERP Sync)" value={newKeyName} onChange={(e) => setNewKeyName(e.target.value)} className="flex-1 p-2 border border-gray-200 rounded-lg text-xs" />
                    <button type="submit" className="px-4 py-2 bg-brand-primary text-white rounded-lg text-xs font-bold">Generate Key</button>
                </form>
                {createdRawKey && (
                    <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-xs font-mono break-all">
                        Copy now (shown once): <strong>{createdRawKey}</strong>
                    </div>
                )}
                <div className="space-y-1.5">
                    {apiKeys.map((k) => (
                        <div key={k._id} className="flex justify-between items-center text-xs p-2 bg-gray-50 rounded-lg">
                            <span><strong>{k.name}</strong> ({k.keyPrefix}...) • {k.rateLimitPerMinute}/min</span>
                            <button onClick={async () => { await apiClient.delete(`/enterprise/api-keys/${k._id}`); fetchAll(); }} className="text-red-600 font-bold">Revoke</button>
                        </div>
                    ))}
                </div>
            </div>

            {/* Webhooks */}
            <div className="p-4 rounded-xl border border-gray-200 space-y-3">
                <h4 className="text-sm font-bold text-gray-800 m-0">Signed Webhooks (HMAC-SHA256)</h4>
                <form onSubmit={handleCreateWebhook} className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <input required placeholder="Webhook Name" value={webhookForm.name} onChange={(e) => setWebhookForm({ ...webhookForm, name: e.target.value })} className="p-2 border border-gray-200 rounded-lg text-xs" />
                    <input required type="url" placeholder="https://example.com/hook" value={webhookForm.url} onChange={(e) => setWebhookForm({ ...webhookForm, url: e.target.value })} className="p-2 border border-gray-200 rounded-lg text-xs" />
                    <button type="submit" className="px-4 py-2 bg-brand-primary text-white rounded-lg text-xs font-bold">Add Webhook</button>
                </form>
                <div className="space-y-1.5">
                    {webhooks.map((w) => (
                        <div key={w._id} className="flex justify-between items-center text-xs p-2 bg-gray-50 rounded-lg">
                            <span><strong>{w.name}</strong> → {w.url}</span>
                            <button onClick={async () => { await apiClient.delete(`/webhooks/${w._id}`); fetchAll(); }} className="text-red-600 font-bold">Delete</button>
                        </div>
                    ))}
                </div>
            </div>

            {/* MFA & Backup */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="p-4 rounded-xl border border-gray-200 space-y-2">
                    <h4 className="text-sm font-bold text-gray-800 m-0">Multi-Factor Authentication (MFA)</h4>
                    {!mfaSetup ? (
                        <button type="button" onClick={handleSetupMfa} className="px-3 py-1.5 bg-indigo-600 text-white rounded-lg text-xs font-bold">Setup MFA</button>
                    ) : (
                        <form onSubmit={handleVerifyMfa} className="space-y-2">
                            {mfaSetup.qrCodeDataUrl && (
                                <img src={mfaSetup.qrCodeDataUrl} alt="MFA QR Code" className="w-28 h-28 border rounded" />
                            )}
                            {Array.isArray(mfaSetup.recoveryCodes) && (
                                <div className="text-[10px] text-gray-600 font-mono">
                                    Recovery codes: {mfaSetup.recoveryCodes.join(', ')}
                                </div>
                            )}
                            <div className="flex gap-2">
                                <input required placeholder="6-digit code" value={mfaCode} onChange={(e) => setMfaCode(e.target.value)} className="flex-1 p-1.5 border border-gray-200 rounded text-xs" />
                                <button type="submit" className="px-3 py-1.5 bg-emerald-600 text-white rounded text-xs font-bold">Verify</button>
                            </div>
                        </form>
                    )}
                </div>
                <div className="p-4 rounded-xl border border-gray-200 space-y-2">
                    <h4 className="text-sm font-bold text-gray-800 m-0">Backup & Data Retention</h4>
                    <div className="flex flex-wrap gap-2">
                        <a href="/api/enterprise/backup" target="_blank" rel="noreferrer" className="px-3 py-1.5 bg-gray-800 text-white rounded-lg text-xs font-bold no-underline">Download Backup JSON</a>
                        <button type="button" onClick={async () => { await apiClient.post('/enterprise/compliance/retention', { retentionDays: 365 }); setStatusMsg('Data retention purge completed.'); }} className="px-3 py-1.5 bg-gray-100 text-gray-800 rounded-lg text-xs font-bold">Run Retention (365d)</button>
                    </div>
                </div>
            </div>
        </div>
    );
}
