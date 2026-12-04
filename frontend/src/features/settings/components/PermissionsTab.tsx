'use client';

import React, { useEffect, useState } from 'react';
import apiClient from '@/core/api/client';
import { FiShield, FiPlus, FiTrash2 } from 'react-icons/fi';

const MODULES = ['leads', 'customers', 'accounts', 'deals', 'quotations', 'orders', 'invoices', 'payments', 'contracts', 'tickets', 'tasks', 'reports'];
const ACTIONS = ['create', 'read', 'update', 'delete', 'export'];

export function PermissionsTab() {
    const [systemRoles, setSystemRoles] = useState<Record<string, string[]>>({});
    const [customRoles, setCustomRoles] = useState<any[]>([]);
    const [name, setName] = useState('');
    const [recordScope, setRecordScope] = useState<'own' | 'team' | 'all'>('all');
    const [selectedPerms, setSelectedPerms] = useState<string[]>(['leads.read', 'customers.read']);
    const [error, setError] = useState('');

    const loadRoles = () => {
        apiClient.get('/organizations/roles')
            .then((res) => {
                setSystemRoles(res.data?.systemRoles || {});
                setCustomRoles(res.data?.customRoles || []);
            })
            .catch(() => {
                setSystemRoles({});
                setCustomRoles([]);
            });
    };

    useEffect(() => {
        loadRoles();
    }, []);

    const togglePerm = (perm: string) => {
        setSelectedPerms((prev) =>
            prev.includes(perm) ? prev.filter((p) => p !== perm) : [...prev, perm]
        );
    };

    const handleCreate = async (e: React.FormEvent) => {
        e.preventDefault();
        setError('');
        try {
            await apiClient.post('/organizations/roles', {
                name,
                recordScope,
                permissions: selectedPerms,
            });
            setName('');
            loadRoles();
        } catch (err: any) {
            setError(err.response?.data?.msg || 'Failed to create custom role');
        }
    };

    const handleDelete = async (id: string) => {
        try {
            await apiClient.delete(`/organizations/roles/${id}`);
            loadRoles();
        } catch (err) {
            console.error('Failed to delete role', err);
        }
    };

    return (
        <div className="space-y-6">
            <div>
                <h3 className="text-xl font-bold text-gray-800 m-0 flex items-center gap-2">
                    <FiShield className="text-brand-primary" /> Roles & Granular Permissions
                </h3>
                <p className="text-xs text-gray-500 mt-1">Manage system roles and create custom module/action roles for your organization</p>
            </div>

            <form onSubmit={handleCreate} className="p-4 border border-gray-200 rounded-xl space-y-4 bg-gray-50/40">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <input
                        required
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="Custom Role Name (e.g. Regional Lead)"
                        className="p-2.5 bg-white border border-gray-200 rounded-lg text-sm"
                    />
                    <select
                        value={recordScope}
                        onChange={(e) => setRecordScope(e.target.value as 'own' | 'team' | 'all')}
                        className="p-2.5 bg-white border border-gray-200 rounded-lg text-sm"
                    >
                        <option value="all">Record Scope: All Organization</option>
                        <option value="team">Record Scope: Team</option>
                        <option value="own">Record Scope: Own Records Only</option>
                    </select>
                </div>

                <div className="overflow-x-auto bg-white border border-gray-100 rounded-lg">
                    <table className="w-full text-xs text-left">
                        <thead className="bg-gray-50 text-gray-500 uppercase">
                            <tr>
                                <th className="p-2.5">Module</th>
                                {ACTIONS.map((a) => <th key={a} className="p-2.5 text-center">{a}</th>)}
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-100">
                            {MODULES.map((mod) => (
                                <tr key={mod}>
                                    <td className="p-2.5 font-semibold capitalize text-gray-700">{mod}</td>
                                    {ACTIONS.map((act) => {
                                        const perm = `${mod}.${act}`;
                                        return (
                                            <td key={perm} className="p-2.5 text-center">
                                                <input
                                                    type="checkbox"
                                                    checked={selectedPerms.includes(perm)}
                                                    onChange={() => togglePerm(perm)}
                                                />
                                            </td>
                                        );
                                    })}
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>

                {error && <p className="text-xs text-red-600 font-semibold">{error}</p>}

                <button type="submit" className="inline-flex items-center gap-2 px-4 py-2 bg-brand-primary text-white rounded-lg text-sm font-bold">
                    <FiPlus /> Create Custom Role
                </button>
            </form>

            {customRoles.length > 0 && (
                <div className="space-y-2">
                    <h4 className="text-sm font-bold text-gray-700">Custom Organization Roles</h4>
                    <div className="divide-y divide-gray-100 border border-gray-100 rounded-xl">
                        {customRoles.map((r) => (
                            <div key={r._id} className="p-3 flex items-center justify-between text-sm">
                                <div>
                                    <div className="font-bold text-gray-800">{r.name} <span className="text-xs font-normal text-gray-400">({r.recordScope})</span></div>
                                    <div className="text-xs text-gray-500">{(r.permissions || []).length} permissions</div>
                                </div>
                                <button onClick={() => handleDelete(r._id)} className="text-gray-400 hover:text-red-500 p-1.5">
                                    <FiTrash2 />
                                </button>
                            </div>
                        ))}
                    </div>
                </div>
            )}

            <div className="space-y-2">
                <h4 className="text-sm font-bold text-gray-700">Default System Roles</h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {Object.entries(systemRoles).map(([roleName, perms]) => (
                        <div key={roleName} className="p-3 border border-gray-100 rounded-xl bg-gray-50/60">
                            <div className="font-bold text-xs text-gray-800">{roleName}</div>
                            <div className="text-[11px] text-gray-500 mt-1 truncate">{perms.join(', ')}</div>
                        </div>
                    ))}
                </div>
            </div>
        </div>
    );
}
