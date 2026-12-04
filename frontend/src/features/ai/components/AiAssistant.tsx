'use client';

import React, { useEffect, useState } from 'react';
import apiClient from '@/core/api/client';
import { FiCpu, FiMail, FiZap, FiCopy, FiCheck } from 'react-icons/fi';

export default function AiAssistant() {
    const [recommendations, setRecommendations] = useState<any[]>([]);
    const [recipientName, setRecipientName] = useState('');
    const [company, setCompany] = useState('');
    const [purpose, setPurpose] = useState('follow-up');
    const [keyPoints, setKeyPoints] = useState('');
    const [draft, setDraft] = useState('');
    const [copied, setCopied] = useState(false);
    const [loadingDraft, setLoadingDraft] = useState(false);

    useEffect(() => {
        apiClient.post('/ai/next-best-action')
            .then((res) => setRecommendations(res.data?.recommendations || []))
            .catch(() => setRecommendations([]));
    }, []);

    const handleDraft = async (e: React.FormEvent) => {
        e.preventDefault();
        setLoadingDraft(true);
        try {
            const res = await apiClient.post('/ai/draft-email', { recipientName, company, purpose, keyPoints });
            setDraft(res.data?.draft || '');
        } catch (err) {
            console.error('Failed to draft email', err);
        } finally {
            setLoadingDraft(false);
        }
    };

    return (
        <div className="p-7.5 max-w-[1200px] mx-auto min-h-[85vh] space-y-6">
            <div>
                <h1 className="text-2xl font-bold text-gray-800 m-0 flex items-center gap-2">
                    <FiCpu className="text-brand-primary" /> AI Sales Assistant
                </h1>
                <p className="text-sm text-gray-500 mt-1">Next-best-action recommendations and AI email drafting</p>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* Next Best Actions */}
                <div className="bg-white p-6 rounded-2xl border border-gray-100 shadow-sm space-y-4">
                    <h2 className="text-lg font-bold text-gray-800 m-0 flex items-center gap-2">
                        <FiZap className="text-amber-500" /> Next-Best-Action Advisor
                    </h2>
                    {recommendations.length === 0 ? (
                        <p className="text-sm text-gray-400">No active leads or open deals to analyze yet.</p>
                    ) : (
                        <div className="space-y-3">
                            {recommendations.map((rec, idx) => (
                                <div key={`${rec.id}-${idx}`} className="p-3.5 rounded-xl bg-gray-50 border border-gray-100 flex items-start justify-between gap-3">
                                    <div>
                                        <div className="text-xs font-bold uppercase text-gray-400">{rec.entity} — {rec.title}</div>
                                        <div className="text-sm font-medium text-gray-800 mt-0.5">{rec.action}</div>
                                    </div>
                                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${rec.priority === 'high' ? 'bg-red-100 text-red-700' : 'bg-blue-100 text-blue-700'}`}>
                                        {rec.priority}
                                    </span>
                                </div>
                            ))}
                        </div>
                    )}
                </div>

                {/* Email Drafter */}
                <div className="bg-white p-6 rounded-2xl border border-gray-100 shadow-sm space-y-4">
                    <h2 className="text-lg font-bold text-gray-800 m-0 flex items-center gap-2">
                        <FiMail className="text-brand-primary" /> AI Email Drafter
                    </h2>
                    <form onSubmit={handleDraft} className="space-y-3">
                        <div className="grid grid-cols-2 gap-3">
                            <input placeholder="Recipient Name" value={recipientName} onChange={(e) => setRecipientName(e.target.value)} className="p-2.5 border border-gray-200 rounded-lg text-sm" />
                            <input placeholder="Company" value={company} onChange={(e) => setCompany(e.target.value)} className="p-2.5 border border-gray-200 rounded-lg text-sm" />
                        </div>
                        <select value={purpose} onChange={(e) => setPurpose(e.target.value)} className="w-full p-2.5 border border-gray-200 rounded-lg text-sm">
                            <option value="follow-up">Follow-up</option>
                            <option value="proposal">Proposal / Quote</option>
                            <option value="onboarding">Customer Onboarding</option>
                        </select>
                        <textarea placeholder="Key points to mention..." value={keyPoints} onChange={(e) => setKeyPoints(e.target.value)} className="w-full p-2.5 border border-gray-200 rounded-lg text-sm h-20" />
                        <button type="submit" disabled={loadingDraft} className="px-4 py-2.5 bg-brand-primary text-white rounded-xl text-sm font-bold disabled:opacity-50">
                            {loadingDraft ? 'Drafting...' : 'Generate Email Draft'}
                        </button>
                    </form>

                    {draft && (
                        <div className="p-4 bg-gray-50 border border-gray-200 rounded-xl space-y-2">
                            <div className="flex justify-between items-center">
                                <span className="text-xs font-bold text-gray-500 uppercase">Generated Draft</span>
                                <button
                                    type="button"
                                    onClick={() => { navigator.clipboard.writeText(draft); setCopied(true); setTimeout(() => setCopied(false), 1500); }}
                                    className="inline-flex items-center gap-1 text-xs font-semibold text-brand-primary"
                                >
                                    {copied ? <FiCheck /> : <FiCopy />} {copied ? 'Copied' : 'Copy'}
                                </button>
                            </div>
                            <pre className="whitespace-pre-wrap text-xs text-gray-800 font-sans m-0">{draft}</pre>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}
